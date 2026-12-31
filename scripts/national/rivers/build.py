#!/usr/bin/env python3
"""
Rivers and streams (docs/NATIONAL_DATA.md): one PMTiles archive, two sources by zoom.

  uv run --no-project --with shapely --with scipy --with pyogrio --with pyarrow --with pyproj python scripts/national/rivers/build.py <version> --medium A.geojson [B.geojson …] --high C.geojson

  zooms 3-10   NHDPlus V2 (USGS and EPA): bigger rivers first, every one of its streams by zoom 10. The feature id is the COMID,
               the stream id NOAA's National Water Model also uses.
  zooms 11-13  3DHP (USGS): the most detailed national map, every creek by zoom 12. Mapbox stretches zoom 13 beyond that.

Files may be GeoJSON, or anything GDAL reads (a .gdb folder, a .gpkg): those are read in pieces, worked on
several at a time, and the build stops if the pieces don't add up to the whole file. (ogr2ogr is not used: it takes about 5 GB of memory
per 300,000 of these lines.) NHDPlus V2 has
no Alaska, so 3DHP lines there (north of 50) also draw zooms 3-10. If 3DHP's files hold nothing for Hawaii and Puerto Rico (south of
24.4), NHDPlus V2's lines carry on to the top zoom there. National inputs: 3DHP's yearly CONUS and Alaska geodatabases, and EPA's
NHDPlus V2.1 seamless geodatabases (Lower48, HI_PR_VI_PI); links in docs/NATIONAL_DATA.md.
With --area (a test build) the medium lines outside the high files' bounding box carry on to the top zoom, so rivers don't vanish
there on zooming in. Working files go to data/national/rivers/work (about 60 GB for the whole US) and are removed at the end.

Layer `r`: the lines. o = stream order (1 = a creek nothing flows into), n = name if it has one.
Layer `names`: the same rivers joined into long lines per name and smoothed for each zoom, never drawn: the map writes the name
along them, and will not write along a line that wiggles. The two never share a zoom, so a
river is never drawn twice where the sources disagree by a few meters.
"""
import argparse, json, math, re, shutil, subprocess, sys, tempfile, time, zlib
from collections import defaultdict
from concurrent.futures import FIRST_COMPLETED, ProcessPoolExecutor, wait
from pathlib import Path
import numpy as np, pyogrio, pyproj, shapely
from scipy.ndimage import gaussian_filter1d
from shapely import STRtree, from_wkb, to_wkb
from shapely.geometry import LineString, box, shape, mapping
from shapely.ops import linemerge, unary_union

ROOT = Path(__file__).resolve().parents[3]
SPLIT, TOP = 11, 13
MEDIUM_FROM = {1: 10, 2: 9, 3: 8, 4: 7, 5: 6, 6: 4}      # by stream order; larger rivers from zoom 3
HIGH_FROM = {1: 12}                                      # everything else from SPLIT
COASTLINE = 56600


ALASKA, ISLANDS = 50, 24.4                               # latitudes: north of, south of
BUCKETS = 64
PIECE, WORKERS = 200_000, 6


def look(path):
    """(layer, columns by our names, how many lines) of a file's river lines."""
    for layer, kind in pyogrio.list_layers(path):
        if not kind or 'Line' not in kind and kind != 'Unknown': continue
        info = pyogrio.read_info(path, layer=layer); have = {f.lower(): f for f in info['fields']}
        cols = {ours: have[k] for ours, names in dict(id=('comid', 'id3dhp'), name=('gnis_name', 'gnisidlabel'), order=('streamorder', 'streamorde'), fcode=('fcode',)).items() for k in names if k in have}
        if {'id', 'name', 'order'} <= cols.keys(): print(Path(path).name, layer, cols, info['features'], 'lines', flush=True); return layer, cols, info['features']
    sys.exit(f'no river lines with a stream order in {path}')


def batches(path):
    layer, cols, _ = look(path)
    with pyogrio.open_arrow(path, layer=layer, columns=list(cols.values()), batch_size=PIECE, use_pyarrow=True) as (meta, reader):
        for b in reader: yield b, {k: v for k, v in cols.items()}, meta['geometry_name'] or 'wkb_geometry', meta['crs']


def rows(batch, medium, orders=None):
    """(stream id, order, name, shape) of every line to draw."""
    b, cols, gcol, crs = batch
    g = shapely.force_2d(shapely.from_wkb(b.column(gcol).to_numpy(zero_copy_only=False)))
    to = pyproj.Transformer.from_crs(crs, 4326, always_xy=True)
    g = shapely.transform(g, lambda xy: np.round(np.column_stack(to.transform(xy[:, 0], xy[:, 1])), 6))
    v = {k: b.column(c).to_pylist() for k, c in cols.items()}
    keys = np.array([int(x) for x in v['id']] if medium else [int(x, 36) for x in v['id']], np.int64)
    o = np.array([max(int(x or 1), 1) for x in v['order']])
    if orders:
        at = np.minimum(np.searchsorted(orders[0], keys), len(orders[0]) - 1); hit = orders[0][at] == keys; o[hit] = orders[1][at][hit]
    use = ~shapely.is_missing(g) & ~shapely.is_empty(g) & (shapely.length(g) > 0)
    for i in np.flatnonzero(use):
        if 'fcode' in v and v['fcode'][i] == COASTLINE: continue
        name = (v['name'][i] or '').strip()
        if medium and lat(g[i]) < ISLANDS and re.search(r'\d', name): name = ''       # EPA's Hawaii file has codes for some names ("Lumaha33", "00358654")
        yield int(keys[i]), int(o[i]), name, g[i]


def smooth(line, zoom):
    """The line with every bend smaller than about 14 screen pixels at this zoom evened out; None when too short for a name."""
    px = 360 / (512 * 2 ** zoom); k = math.cos(math.radians(line.centroid.y)); xy = np.array(line.coords)[:, :2] * [k, 1]
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(xy, axis=0).T))]
    if d[-1] < 45 * px: return None
    n = max(int(d[-1] / (5 * px)), 8); at = np.linspace(0, d[-1], n)
    pts = np.stack([gaussian_filter1d(np.interp(at, d, xy[:, i]), 14 * px / (d[-1] / n), mode='nearest') for i in (0, 1)], 1) / [k, 1]
    return LineString(pts.round(6))


def feature(layer, geom, props, lo, hi, fid=None):
    return json.dumps({'type': 'Feature', **({'id': fid} if fid else {}), 'tippecanoe': {'layer': layer, 'minzoom': lo, 'maxzoom': hi}, 'properties': props, 'geometry': mapping(geom)}) + '\n'


def zooms(o, medium):
    return (max(3, MEDIUM_FROM.get(o, 3)), SPLIT - 1) if medium else (HIGH_FROM.get(o, SPLIT), TOP)


def lat(g): return (g if g.geom_type == 'LineString' else g.geoms[0]).coords[0][1]


def draw(args):
    """One piece as tippecanoe input: its lines, and its named lines sorted into buckets for the labels."""
    batch, source, zoomset, where, tmp, tag, order = args      # source: are the lines NHDPlus V2 or 3DHP; zoomset: which zooms they draw at
    orders = [np.load(f'{order}.{k}.npy', mmap_mode='r') for k in ('id', 'order')] if order and source == 'high' else None
    medium, seen = zoomset == 'medium', set(); n = islands = north = 0
    names = defaultdict(list)
    with open(f'{tmp}/{tag}.ndjson', 'w') as fh:
        for key, o, name, g in rows(batch, source == 'medium', orders):
            y = lat(g)
            if key in seen or (where == 'alaska' and y <= ALASKA) or (where == 'islands' and y >= ISLANDS) or (isinstance(where, tuple) and box(*where).contains(g.centroid)): continue
            seen.add(key); n += 1; islands += y < ISLANDS; north += y > ALASKA
            fh.write(feature('r', g, {'o': o, **({'n': name} if name else {})}, *zooms(o, medium), key if source == zoomset == 'medium' else None))
            if name: names[zlib.crc32(name.encode()) % BUCKETS].append(json.dumps([o, name, to_wkb(g, hex=True)]) + '\n')
    for b, ls in names.items(): Path(f'{tmp}/{tag}-{b}.names').write_text(''.join(ls))
    return n, islands, north, batch[0].num_rows, tag


def spread(pool, jobs):
    """Run draw over the jobs, never holding more than a few pieces in memory."""
    going = set()
    for job in jobs:
        if len(going) >= WORKERS + 2:
            done, going = wait(going, return_when=FIRST_COMPLETED)
            for d in done: yield d.result()
        going.add(pool.submit(draw, job))
    for d in going: yield d.result()


def label_bucket(args):
    """The name lines of one bucket of named rivers (all pieces of a name are in the same bucket)."""
    srcs, dst, medium = args
    named = defaultdict(list)
    for src in srcs:
        for line in open(src): o, name, wkb = json.loads(line); named[name].append((o, from_wkb(wkb)))
        Path(src).unlink()
    with open(dst, 'w') as fh:
        for name, parts in named.items():
            geoms = [g for _, g in parts]; tree = STRtree(geoms); orders = np.array([o for o, _ in parts])
            merged = linemerge([l for g in geoms for l in (g.geoms if g.geom_type == 'MultiLineString' else [g])])
            for line in (merged.geoms if merged.geom_type == 'MultiLineString' else [merged]):
                near = tree.query(line, predicate='dwithin', distance=1e-7)
                o = int(orders[near].max()) if len(near) else 1
                lo, hi = zooms(o, medium)
                for z in range(lo, hi + 1):
                    if (even := smooth(line, z)) is not None: fh.write(feature('names', even, {'o': o, 'n': name}, z, z))


def write(pool, jobs, zoomset, tmp, order, tag=None):
    """jobs: (path, source, where). Returns tippecanoe's input files, how many lines, and totals per path: [drawn, on the islands, in Alaska]."""
    tag = tag or zoomset; tags, owner, per, read = [], {}, {j[0]: [0, 0, 0] for j in jobs}, defaultdict(int)
    def work():
        for path, source, where in jobs:
            for b in batches(path):
                tags.append(t := f'{tag}-{len(tags)}'); owner[t] = path; yield b, source, zoomset, where, tmp, t, order
    for i, (*sums, rd, t) in enumerate(spread(pool, work()), 1):
        read[owner[t]] += rd; per[owner[t]] = [x + y for x, y in zip(per[owner[t]], sums)]
        if i % 20 == 0: print(f'{tag}: {sum(v[0] for v in per.values())} lines, {time.strftime("%H:%M")}', flush=True)
    for path in per:
        if read[path] != (want := look(path)[2]): sys.exit(f'{path}: read {read[path]} lines of {want}')      # never build a map from half a file
    buckets = [([f for t in tags if Path(f := f'{tmp}/{t}-{b}.names').exists()], f'{tmp}/{tag}-{b}.labels.ndjson', zoomset == 'medium') for b in range(BUCKETS)]
    list(pool.map(label_bucket, buckets))
    return [f for f in [*(f'{tmp}/{t}.ndjson' for t in tags), *(d for _, d, _ in buckets)] if Path(f).stat().st_size], sum(v[0] for v in per.values()), per


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('version'); ap.add_argument('--medium', nargs='+', required=True); ap.add_argument('--high', nargs='+', required=True)
    ap.add_argument('--coverage', default='United States'); ap.add_argument('--area', action='store_true', help='a test build of a small area')
    ap.add_argument('--order', help='the stream orders order.py worked out for the high files')
    a = ap.parse_args()
    out = ROOT / 'data/national/rivers/build' / a.version
    if out.exists(): sys.exit(f'{out} exists: a version is never overwritten')
    work = ROOT / 'data/national/rivers/work'; work.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=work) as tmp, ProcessPoolExecutor(WORKERS) as pool:
        if a.order:
            z = np.load(a.order); a.order = f'{tmp}/order'
            for k in ('id', 'order'): np.save(f'{a.order}.{k}.npy', z[k])
        parts, count, north = [], {}, []
        for tag in ('high', 'medium'):
            medium = tag == 'medium'
            jobs = [(p, tag, None) for p in (a.medium if medium else a.high)] + ([(p, 'high', 'alaska') for p in north] if medium else [])
            if not medium and a.area:
                b = unary_union([box(*g.bounds) for p in a.high for x in batches(p) for *_, g in rows(x, False)]).bounds
                jobs += [(p, 'medium', b) for p in a.medium]
            files, count[tag], per = write(pool, jobs, tag, tmp, a.order)
            if not medium:
                north = [p for p in a.high if per[p][2]]
                if not a.area and not sum(v[1] for v in per.values()):
                    more, n, _ = write(pool, [(p, 'medium', 'islands') for p in a.medium], 'high', tmp, a.order, 'islands')
                    print('3DHP has nothing for Hawaii and Puerto Rico; NHDPlus V2 lines carried on there:', n, flush=True); files += more; count[tag] += n
            lo, hi = (3, SPLIT - 1) if medium else (SPLIT, TOP); mb = f'{tmp}/{tag}.mbtiles'
            print(tag, count[tag], 'lines; making tiles', time.strftime('%H:%M'), flush=True)
            subprocess.run(['tippecanoe', '-q', '-P', '-t', tmp, '-o', mb, f'-Z{lo}', f'-z{hi}', '--drop-densest-as-needed', '--no-tiny-polygon-reduction', '--simplification=4', '--buffer=8', *files], check=True)
            for f in files: Path(f).unlink()
            parts.append(mb)
        subprocess.run(['tile-join', '-q', '-o', f'{tmp}/tiles.pmtiles', '--no-tile-size-limit', *parts], check=True)   # the parts share no zoom, so no tile is merged
        out.mkdir(parents=True); shutil.move(f'{tmp}/tiles.pmtiles', out / 'tiles.pmtiles')
    (out / 'dataset.json').write_text(json.dumps(dict(
        name='Rivers and streams', summary='US rivers and streams with their names: main rivers zoomed out, every mapped creek zoomed in.',
        source=dict(name='USGS 3D Hydrography Program (3DHP) and NHDPlus Version 2 (USGS and EPA)', url='https://www.usgs.gov/3d-hydrography-program/access-3dhp-data-products',
                    parts=[dict(name='NHDPlus Version 2', by='USGS and U.S. EPA', url='https://www.epa.gov/waterdata/nhdplus-national-hydrography-dataset-plus', license='Public domain'),
                           dict(name='3D Hydrography Program (3DHP)', by='USGS', url='https://www.usgs.gov/3d-hydrography-program/access-3dhp-data-products', license='Public domain')]),
        license='Public domain', coverage=a.coverage, cadence='When USGS re-issues 3DHP (yearly files)', split=SPLIT, minzoom=3, maxzoom=TOP, lines=count), indent=1))
    print(count, f'{(out / "tiles.pmtiles").stat().st_size / 1e6:.1f} MB →', out)


if __name__ == '__main__': main()
