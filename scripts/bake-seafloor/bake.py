#!/usr/bin/env python3
"""
Seafloor depth bake (src/lib/seafloor.js, api/seafloor-tiles.js): NOAA NCEI CUDEM 1/9 arc-second tiles -> three PMTiles
archives and an index.json.

  seafloor-depth-<stamp>.pmtiles     PNG tiles, each pixel the depth in tenths of a meter: depth = (R*65536 + G*256 + B) * 0.1,
                                     land and no-data = 0. The browser colors them and reads the depth under the pointer.
  seafloor-shade-<stamp>.pmtiles     PNG tiles, hillshade brightness 0-255 in every channel (180 = flat, also on land).
  seafloor-contours-<stamp>.pmtiles  vector tiles: layer `ct` = depth lines every 10 m, layer `cs` = every 2 m down to 20 m
                                     (10 m multiples left to `ct`). Each line carries `elev` (negative meters).
  index.json                         what the site loads first: stamp, bounds, zooms, file names, the CUDEM tiles used.

Nothing is downloaded whole: the CUDEM tiles are cloud-optimized GeoTIFFs on NOAA's public S3 bucket, read in pieces
through one GDAL mosaic. Depths stay in the source's NAVD88 heights.

Rules learned on the one-tile proof (2026-11-30):
  * The source CRS is NAD83 + NAVD88 height. Warping that to Web Mercator shifts every height about 21 m to ellipsoid
    heights (land under ~21 m became sea). The mosaic is therefore declared plain EPSG:4269.
  * Every zoom level is made from elevation resampled to that zoom, then encoded. Encoded tiles are never resampled.
  * No partial transparency in tile alpha (tilers threshold it). Shading is a brightness value instead.
  * NOAA's files declare their CRS in two ways; a plain mosaic silently drops the minority (found on a two-tile run).
    The mosaic allows the difference and the bake stops if any tile is missing from it.
  * NOAA's grid carries fine vertical stripes and dots on flat seabed, and shading exaggerates them. The elevation is
    smoothed over about 8 m (SMOOTH_M) before SHADING only (Josh 2026-11-30, picked from light vs strong on one tile);
    the depth values and the depth lines are never smoothed.

Usage (needs GDAL with Python bindings, numpy, Pillow, `pmtiles`, and `tippecanoe` on PATH):
  python3 scripts/bake-seafloor/bake.py --region salish-us --out bake-out            # the full region (CI only)
  python3 scripts/bake-seafloor/bake.py --region salish-us --limit 1 --out bake-out  # the first CUDEM tile only (a check)
  python3 scripts/bake-seafloor/bake.py --only ncei19_n48x75_w123x25_2024v1 --out public/dev-data/seafloor
--limit / --only bakes are marked `sample: true` in index.json; upload.mjs refuses to publish a sample.
"""
import argparse
import io
import json
import math
import os
import re
import shutil
import subprocess
import tempfile
import time
import urllib.request

import numpy as np
from PIL import Image
from osgeo import gdal
from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import Writer

gdal.UseExceptions()

S3 = 'https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com'
PREFIX = 'dem/NCEI_ninth_Topobathy_2014_8483'
CUDEM_URL = 'https://www.ncei.noaa.gov/metadata/geoportal/rest/metadata/item/gov.noaa.ngdc.mgg.dem:199919/html'
REGIONS = {
    # The US side of the Salish Sea: 43 tiles, 8.1 GB at the source (listed 2026-11-30).
    'salish-us': {'area': 'Salish Sea, US waters', 'folders': ['wash_bellingham', 'wash_juandefuca', 'wash_pugetsound']},
}
MINZ, MAXZ, BLOCK_Z = 9, 15, 10
MARGIN = 8                 # extra pixels warped around each block so shading has no seam at block edges
FLAT = 180                 # hillshade brightness of level ground
SMOOTH_M = 8               # Gaussian sigma, in meters, applied to elevation before shading (not to depth or depth lines)
MERC = 20037508.342789244
SHALLOW_LEVELS = [-18, -16, -14, -12, -8, -6, -4, -2]


def log(*a):
    print(*a, flush=True)


def list_tiles(folders):
    """Every CUDEM GeoTIFF in the region's folders: [(name, url, (w, s, e, n))]. Names carry the NW corner, tiles are 0.25 deg."""
    out = []
    for folder in folders:
        with urllib.request.urlopen(f'{S3}/?list-type=2&prefix={PREFIX}/{folder}/') as r:
            xml = r.read().decode()
        if '<IsTruncated>true' in xml:
            raise SystemExit(f'S3 listing for {folder} is truncated; add paging before trusting this bake')
        for key in re.findall(r'<Key>([^<]+\.tif)</Key>', xml):
            name = key.rsplit('/', 1)[1][:-4]
            m = re.match(r'ncei19_n(\d+)x(\d+)_w(\d+)x(\d+)_', name)
            if not m:
                raise SystemExit(f'unexpected CUDEM file name: {key}')
            n, w = float(f'{m[1]}.{m[2]}'), -float(f'{m[3]}.{m[4]}')
            out.append((name, f'{S3}/{key}', (w, n - 0.25, w + 0.25, n)))
    return sorted(out)


def tile_bounds_merc(z, x, y):
    size = 2 * MERC / 2 ** z
    return (-MERC + x * size, MERC - (y + 1) * size, -MERC + (x + 1) * size, MERC - y * size)


def lonlat_to_tile(lon, lat, z):
    n = 2 ** z
    x = (lon + 180) / 360 * n
    rad = math.radians(lat)
    y = (1 - math.log(math.tan(rad) + 1 / math.cos(rad)) / math.pi) / 2 * n
    return x, y


def blocks_for(tiles, z):
    """The (x, y) tiles at zoom z that touch any source tile."""
    got = set()
    for _, _, (w, s, e, n) in tiles:
        x0, y0 = lonlat_to_tile(w + 1e-9, n - 1e-9, z)
        x1, y1 = lonlat_to_tile(e - 1e-9, s + 1e-9, z)
        for x in range(int(x0), int(x1) + 1):
            for y in range(int(y0), int(y1) + 1):
                got.add((x, y))
    return sorted(got)


def warp(mosaic, bounds, res, resample, margin=0):
    """Elevation (float32, -9999 = none) for a Web Mercator box at `res` meters per pixel, read from the mosaic."""
    w, s, e, n = bounds
    pad = margin * res
    ds = gdal.Warp('', mosaic, format='MEM', dstSRS='EPSG:3857', outputBounds=(w - pad, s - pad, e + pad, n + pad),
                   xRes=res, yRes=res, resampleAlg=resample, dstNodata=-9999, outputType=gdal.GDT_Float32,
                   multithread=True, warpOptions=['NUM_THREADS=ALL_CPUS'])
    return ds


def smoothed(ds, elev, res):
    """A copy of the warped block with its elevation Gaussian-smoothed (sigma SMOOTH_M), for shading. Coarse zooms, where
    one pixel is already several sigmas wide, come back untouched."""
    sigma = SMOOTH_M / res
    if sigma < 0.3:
        return ds
    radius = min(MARGIN - 1, int(math.ceil(3 * sigma)))
    k = np.exp(-0.5 * (np.arange(-radius, radius + 1) / sigma) ** 2)
    k = (k / k.sum()).astype(np.float32)
    a = np.where(elev > -9000, elev, 0).astype(np.float32)
    for axis in (0, 1):
        # np.roll wraps at the array edge; the wrap stays inside the MARGIN that is cut off afterwards.
        a = sum(w * np.roll(a, i - radius, axis=axis) for i, w in enumerate(k))
    out = gdal.GetDriverByName('MEM').CreateCopy('', ds)
    out.GetRasterBand(1).WriteArray(a.astype(np.float32))
    return out


def png(arr):
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, format='PNG', compress_level=6)
    return buf.getvalue()


class Spool:
    """Tiles written to a temp file as they are made; PMTiles needs them in tile-id order at the end."""
    def __init__(self, work, name):
        self.path = os.path.join(work, f'{name}.spool')
        self.f = open(self.path, 'wb')
        self.index = []     # (tileid, offset, length)
        self.zooms = {}

    def add(self, z, x, y, data):
        self.index.append((zxy_to_tileid(z, x, y), self.f.tell(), len(data)))
        self.f.write(data)
        self.zooms[z] = self.zooms.get(z, 0) + 1

    def write(self, out, name, bounds):
        self.f.close()
        w, s, e, n = bounds
        e7 = lambda v: int(round(v * 1e7))
        with open(self.path, 'rb') as src, open(out, 'wb') as dst:
            wr = Writer(dst)
            for tid, off, length in sorted(self.index):
                src.seek(off)
                wr.write_tile(tid, src.read(length))
            wr.finalize({
                'tile_type': TileType.PNG, 'tile_compression': Compression.NONE, 'min_zoom': MINZ, 'max_zoom': MAXZ,
                'min_lon_e7': e7(w), 'min_lat_e7': e7(s), 'max_lon_e7': e7(e), 'max_lat_e7': e7(n),
                'center_zoom': MINZ, 'center_lon_e7': e7((w + e) / 2), 'center_lat_e7': e7((s + n) / 2),
            }, {'name': name, 'format': 'png'})
        os.remove(self.path)


def emit_block(z, bz, bx, by, ds, elev, res, depth, shade):
    """Cut one warped block (with its MARGIN) into depth and shade tiles. Returns how many tiles had water."""
    water = (elev < 0) & (elev > -9000)
    if not water[MARGIN:-MARGIN, MARGIN:-MARGIN].any():
        return 0
    per = 2 ** (z - bz)                     # output tiles per block side
    hs = gdal.DEMProcessing('', smoothed(ds, elev, res), 'hillshade', format='MEM', multiDirectional=True, zFactor=4, computeEdges=True)
    bright = hs.GetRasterBand(1).ReadAsArray()
    bright = np.where(water, np.maximum(bright, 1), FLAT).astype(np.uint8)
    tenths = np.where(water, np.round(-elev * 10), 0).astype(np.uint32)
    rgb = np.dstack([(tenths >> 16) & 255, (tenths >> 8) & 255, tenths & 255]).astype(np.uint8)
    made = 0
    for ty in range(per):
        for tx in range(per):
            r0, c0 = MARGIN + ty * 256, MARGIN + tx * 256
            if not water[r0:r0 + 256, c0:c0 + 256].any():
                continue                    # all land or no data: the server answers with an empty tile
            x, y = bx * per + tx, by * per + ty
            depth.add(z, x, y, png(rgb[r0:r0 + 256, c0:c0 + 256]))
            g = bright[r0:r0 + 256, c0:c0 + 256]
            shade.add(z, x, y, png(np.dstack([g, g, g])))
            made += 1
    return made


def save_halved(elev, bounds, res, path):
    """The block's elevation at half resolution (2x2 mean of the valid cells), kept on disk for the zoomed-out levels."""
    core = elev[MARGIN:-MARGIN, MARGIN:-MARGIN]
    h, w = core.shape
    quads = core.reshape(h // 2, 2, w // 2, 2)
    valid = quads > -9000
    count = valid.sum(axis=(1, 3))
    total = np.where(valid, quads, 0).sum(axis=(1, 3), dtype=np.float64)
    half = np.where(count > 0, total / np.maximum(count, 1), -9999).astype(np.float32)
    ds = gdal.GetDriverByName('GTiff').Create(path, w // 2, h // 2, 1, gdal.GDT_Float32, ['COMPRESS=DEFLATE', 'PREDICTOR=3', 'TILED=YES'])
    ds.SetGeoTransform((bounds[0], res * 2, 0, bounds[3], 0, -res * 2))
    ds.SetProjection('EPSG:3857')
    ds.GetRasterBand(1).SetNoDataValue(-9999)
    ds.GetRasterBand(1).WriteArray(half)
    ds.FlushCache()


def bake_rasters(mosaic, tiles, depth, shade, work):
    """The top zoom is read from NOAA once. Every zoomed-out level is then made from a half-resolution copy kept on local
    disk, never from S3 again: the mixed-CRS mosaic has no overviews, so going back to the source for each level re-read
    everything at full resolution (4 minutes per level for two tiles on the 2026-11-30 test).
    Returns the local half-resolution mosaic (one zoom below the top), which the contours also use."""
    res = 2 * MERC / 2 ** MAXZ / 256
    blocks = blocks_for(tiles, BLOCK_Z)
    t0, made, halves = time.time(), 0, []
    for bx, by in blocks:
        bounds = tile_bounds_merc(BLOCK_Z, bx, by)
        ds = warp(mosaic, bounds, res, 'bilinear', MARGIN)
        elev = ds.GetRasterBand(1).ReadAsArray()
        if not (elev > -9000).any():
            continue
        path = os.path.join(work, f'half-{bx}-{by}.tif')
        save_halved(elev, bounds, res, path)
        halves.append(path)
        made += emit_block(MAXZ, BLOCK_Z, bx, by, ds, elev, res, depth, shade)
    log(f'  z{MAXZ}: {made} tiles from {len(blocks)} blocks in {time.time() - t0:.0f} s (read from NOAA)')
    if not halves:
        raise SystemExit('no elevation was read from the source')
    local = os.path.join(work, 'local.vrt')
    gdal.BuildVRT(local, halves, srcNodata=-9999, VRTNodata=-9999)
    for z in range(MAXZ - 1, MINZ - 1, -1):
        bz = min(z, BLOCK_Z)
        res = 2 * MERC / 2 ** z / 256
        t0, made = time.time(), 0
        zblocks = blocks_for(tiles, bz)
        for bx, by in zblocks:
            ds = warp(local, tile_bounds_merc(bz, bx, by), res, 'average', MARGIN)
            elev = ds.GetRasterBand(1).ReadAsArray()
            made += emit_block(z, bz, bx, by, ds, elev, res, depth, shade)
        log(f'  z{z}: {made} tiles from {len(zblocks)} blocks in {time.time() - t0:.0f} s (local)')
    return local


def bake_contours(local, tiles, work, out):
    """Depth lines per z10 block (so no huge raster is ever held), gathered into two line-delimited GeoJSON files. Read from
    the local half-resolution mosaic (about 9.6 m cells at this latitude's Web Mercator scale), not from S3."""
    files = {'ct': os.path.join(work, 'ct.geojsonl'), 'cs': os.path.join(work, 'cs.geojsonl')}
    handles = {k: open(p, 'w') for k, p in files.items()}
    counts = {'ct': 0, 'cs': 0}
    for bx, by in blocks_for(tiles, BLOCK_Z):
        base = 2 * MERC / 2 ** (MAXZ - 1) / 256      # the local mosaic's own cell size
        for layer, res, args in (('ct', base * 2, ['-i', '10']), ('cs', base, ['-fl', *map(str, SHALLOW_LEVELS)])):
            ds = warp(local, tile_bounds_merc(BLOCK_Z, bx, by), res, 'average', 2)
            elev = ds.GetRasterBand(1).ReadAsArray()
            if not ((elev < 0) & (elev > -9000)).any():
                continue
            tif, raw, ll = (os.path.join(work, n) for n in ('c.tif', 'c_raw.geojson', 'c_ll.geojsonl'))
            for p in (tif, raw, ll):
                if os.path.exists(p):
                    os.remove(p)
            gdal.Translate(tif, ds)
            subprocess.run(['gdal_contour', '-q', *args, '-a', 'elev', '-f', 'GeoJSON', tif, raw], check=True)
            # No -where here: a block whose water crosses none of the levels gives a layer with no `elev` field at all, and
            # ogr2ogr then fails on the filter (the first full run, 2026-12-01). The elev < 0 test is done on each line below.
            subprocess.run(['ogr2ogr', '-q', '-f', 'GeoJSONSeq', '-t_srs', 'EPSG:4326',
                            '-simplify', str(res * 0.75), '-lco', 'COORDINATE_PRECISION=5', ll, raw], check=True)
            if not os.path.exists(ll):
                continue
            with open(ll) as f:
                for line in f:
                    line = line.strip().lstrip('\x1e')
                    if not line:
                        continue
                    elev = (json.loads(line).get('properties') or {}).get('elev')
                    if elev is None or elev >= 0:
                        continue
                    handles[layer].write(line + '\n')
                    counts[layer] += 1
    for h in handles.values():
        h.close()
    log(f'  contour lines: {counts["ct"]} at 10 m, {counts["cs"]} shallow')
    if not counts['ct'] and not counts['cs']:
        raise SystemExit('no contour lines were made')
    # Lines show from zoom 13 (src/lib/seafloor.js); tiles from z12 so a fractional zoom just under 13 has them ready.
    subprocess.run(['tippecanoe', '-q', '-o', out, '--force', '-Z12', '-z14', '--no-tile-size-limit', '--no-feature-limit',
                    '--no-line-simplification', '-L', f'ct:{files["ct"]}', '-L', f'cs:{files["cs"]}'], check=True)
    return counts


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--region', default='salish-us', choices=sorted(REGIONS))
    ap.add_argument('--limit', type=int, help='only the first N CUDEM tiles (a check; marked sample)')
    ap.add_argument('--only', help='only these CUDEM tile names, comma-separated (a check; marked sample)')
    ap.add_argument('--out', required=True)
    ap.add_argument('--stamp', default=time.strftime('%Y%m%d', time.gmtime()))
    args = ap.parse_args()
    if not shutil.which('tippecanoe'):
        raise SystemExit('tippecanoe is not on PATH')

    region = REGIONS[args.region]
    tiles = list_tiles(region['folders'])
    total = len(tiles)
    if args.only:
        want = set(args.only.split(','))
        tiles = [t for t in tiles if t[0] in want]
        if len(tiles) != len(want):
            raise SystemExit(f'--only: found {len(tiles)} of {len(want)} names')
    if args.limit:
        tiles = tiles[:args.limit]
    sample = len(tiles) != total
    log(f'{args.region}: {len(tiles)} of {total} CUDEM tiles{" (SAMPLE)" if sample else ""}')

    os.makedirs(args.out, exist_ok=True)
    gdal.SetConfigOption('GDAL_DISABLE_READDIR_ON_OPEN', 'EMPTY_DIR')
    gdal.SetConfigOption('CPL_VSIL_CURL_ALLOWED_EXTENSIONS', '.tif')
    gdal.SetConfigOption('GDAL_HTTP_MAX_RETRY', '5')
    gdal.SetConfigOption('GDAL_HTTP_RETRY_DELAY', '3')
    gdal.SetConfigOption('GDAL_CACHEMAX', '1024')
    with tempfile.TemporaryDirectory(prefix='seafloor-') as work:
        mosaic = os.path.join(work, 'mosaic.vrt')
        # outputSRS drops the NAVD88 vertical part, so no warp ever converts heights (see the rules above).
        # allowProjectionDifference: NOAA's files do not all declare their CRS the same way (2017 files: plain NAD83; 2021 and
        # 2024 files: NAD83 + NAVD88 height). Without it GDAL silently drops every file that differs from the first.
        gdal.BuildVRT(mosaic, [f'/vsicurl/{url}' for _, url, _ in tiles], outputSRS='EPSG:4269', srcNodata=-9999, VRTNodata=-9999,
                      allowProjectionDifference=True)
        with open(mosaic) as f:
            in_mosaic = f.read().count('<SourceFilename')
        if in_mosaic != len(tiles):
            raise SystemExit(f'mosaic holds {in_mosaic} of {len(tiles)} CUDEM tiles; refusing to bake with holes')
        w = min(t[2][0] for t in tiles); s = min(t[2][1] for t in tiles)
        e = max(t[2][2] for t in tiles); n = max(t[2][3] for t in tiles)
        bounds = (w, s, e, n)

        names = {k: f'seafloor-{k}-{args.stamp}{"-sample" if sample else ""}.pmtiles' for k in ('depth', 'shade', 'contours')}
        depth, shade = Spool(work, 'depth'), Spool(work, 'shade')
        log('raster tiles')
        local = bake_rasters(mosaic, tiles, depth, shade, work)
        if not depth.index:
            raise SystemExit('no water tiles were made')
        zooms = dict(sorted(depth.zooms.items()))
        depth.write(os.path.join(args.out, names['depth']), 'seafloor depth', bounds)
        shade.write(os.path.join(args.out, names['shade']), 'seafloor shade', bounds)
        log('contours')
        lines = bake_contours(local, tiles, work, os.path.join(args.out, names['contours']))

    index = {
        'version': f'{args.stamp}{"-sample" if sample else ""}', 'sample': sample, 'region': args.region,
        'area': region['area'] if not sample else f'{region["area"]} (test: {len(tiles)} of {total} tiles)',
        'bounds': [round(v, 4) for v in bounds], 'minzoom': MINZ, 'maxzoom': MAXZ,
        'files': names, 'datum': 'NAVD88',
        'encoding': {'depth': 'meters = (R*65536 + G*256 + B) * 0.1; 0 = land or no data', 'shade': f'brightness 0-255, {FLAT} = flat'},
        'contours': {'layers': {'ct': 'every 10 m', 'cs': 'every 2 m down to 20 m'}, 'minzoom': 12, 'maxzoom': 14, 'lines': lines},
        'tilesPerZoom': zooms,
        'source': {'name': 'NOAA NCEI CUDEM 1/9 arc-second', 'url': CUDEM_URL, 'tiles': [t[0] for t in tiles]},
        'bakedAt': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
        'bytes': {k: os.path.getsize(os.path.join(args.out, f)) for k, f in names.items()},
    }
    with open(os.path.join(args.out, 'index.json'), 'w') as f:
        json.dump(index, f, indent=1)
    log(json.dumps({'tilesPerZoom': zooms, 'bytes': index['bytes'], 'lines': lines}))


if __name__ == '__main__':
    main()
