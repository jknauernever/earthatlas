"""Building outlines within 2.65 miles of shores oil reached in any test (Josh 2026-12-27): Washington outside San Juan County, and B.C.
San Juan County keeps the county's own outlines. Traced by Microsoft from aerial and satellite photos: some are missing or out of date.

Microsoft Global ML Building Footprints, Open Database License: https://github.com/microsoft/GlobalMLBuildingFootprints
Only the map tiles needed (27 files, 137 MB, 2026-12-27) are downloaded, kept in data/national/salish-buildings/raw/.

usage: python3 -I scripts/spillrisk/build_buildings.py fetch     (standard library)
       data/spillrisk/env/bin/python -I scripts/spillrisk/build_buildings.py tiles     (needs tippecanoe)
out:   data/national/salish-buildings/build/<VERSION>/tiles.pmtiles, layer "buildings", zoom 13 to 15, served by /api/national-tiles
"""
import concurrent.futures as cf, glob, gzip, json, os, subprocess, sys, time, urllib.request as ur
from math import asinh, pi, radians, tan
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
VERSION = '2026-02-03'
HOME = os.path.join(ROOT, 'data/national/salish-buildings'); RAW = os.path.join(HOME, 'raw'); OUT = os.path.join(HOME, 'build', VERSION)
LINKS = 'https://minedbuildings.z5.web.core.windows.net/global-buildings/dataset-links.csv'


def shore():
    s = set()
    for f in glob.glob(os.path.join(ROOT, 'public/spillrisk-data/v2/*--*.json')):
        c = json.load(open(f)).get('coast')
        if c: s |= {((i + .5) * c['dlat'], (j + .5) * c['dlon']) for i, j in zip(c['cells'][::2], c['cells'][1::2])}
    return sorted(s)


def quadkey(la, lo, z=9):
    x, y = int((lo + 180) / 360 * 2 ** z), int((1 - asinh(tan(radians(la))) / pi) / 2 * 2 ** z)
    return ''.join(str(((x >> k) & 1) + 2 * ((y >> k) & 1)) for k in range(z - 1, -1, -1))


def fetch():
    os.makedirs(RAW, exist_ok=True)
    need = {quadkey(la + a, lo + b) for la, lo in shore() for a in (-.04, 0, .04) for b in (-.06, 0, .06)}
    rows = [l.split(',') for l in ur.urlopen(LINKS, timeout=60).read().decode().splitlines()[1:]]
    def one(r):
        path = os.path.join(RAW, f'{r[0]}-{r[1]}.jsonl.gz')
        if not os.path.exists(path):
            for k in range(4):
                try: b = ur.urlopen(r[2], timeout=120).read(); break
                except OSError:
                    if k == 3: raise
                    time.sleep(3)
            open(path + '.part', 'wb').write(b); os.replace(path + '.part', path)
        return os.path.getsize(path)
    with cf.ThreadPoolExecutor(6) as ex:
        n = list(ex.map(one, [r for r in rows if r[1] in need and r[0] in ('Canada', 'UnitedStates')]))
    print(len(n), 'files,', round(sum(n) / 1e6, 1), 'MB')


def tiles():
    import numpy as np, shapely
    from scipy.spatial import cKDTree
    from shapely.geometry import shape
    KX, KY = 111320 * 0.6618, 111200
    s = np.array(shore()); tree = cKDTree(np.c_[s[:, 1] * KX, s[:, 0] * KY])
    county = shape(json.load(open(os.path.join(ROOT, 'data/spillrisk/wa/raw/san-juan-county.geojson')))['features'][0]['geometry']); shapely.prepare(county)
    os.makedirs(OUT, exist_ok=True); tmp = os.path.join(OUT, 'buildings.geojsonl'); seen, all_ = set(), 0
    with open(tmp, 'w') as o:
        for f in sorted(glob.glob(os.path.join(RAW, '*.jsonl.gz'))):
            g = [json.loads(l)['geometry'] for l in gzip.open(f, 'rt')]; all_ += len(g)
            p = np.array([x['coordinates'][0][0][:2] for x in g])
            ok = np.isfinite(tree.query(np.c_[p[:, 0] * KX, p[:, 1] * KY], distance_upper_bound=2.65 * 1609.344)[0]) & ~shapely.contains_xy(county, p[:, 0], p[:, 1])
            for i in np.flatnonzero(ok):
                k = tuple(np.round(p[i], 5))   # the two countries' files share a strip along the border
                if k not in seen: seen.add(k); o.write(json.dumps({'type': 'Feature', 'properties': {}, 'geometry': g[i]}, separators=(',', ':')) + '\n')
    print(f'{all_:,} outlines read, {len(seen):,} kept', flush=True)
    subprocess.run(['tippecanoe', '-q', '-f', '-o', os.path.join(OUT, 'tiles.pmtiles'), '-l', 'buildings', '-Z13', '-z15', '--no-tile-size-limit', '--no-feature-limit', '-P', tmp], check=True)
    os.remove(tmp)
    print(round(os.path.getsize(os.path.join(OUT, 'tiles.pmtiles')) / 1e6, 1), 'MB of map tiles')


{'fetch': fetch, 'tiles': tiles}[sys.argv[1]]()
