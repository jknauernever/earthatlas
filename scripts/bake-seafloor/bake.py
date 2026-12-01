#!/usr/bin/env python3
"""
Seafloor depth bake (src/lib/seafloor.js, api/seafloor-tiles.js). Three stacked tiers, each a pair of PMTiles archives of
value tiles, plus depth lines and an index.json:

  tier  zooms   where                              made from (best first)                     run
  h     13-15   the US waters of the Salish Sea    NOAA CUDEM 1/9 arc-second, then m's data   --region salish
  m     8-13    the whole Salish Sea               NRCan west coast model 10 m, then GEBCO    --region salish
  g     0-8     the world                          GEBCO 2026, 15 arc-second                  --region world

  seafloor-depth-<stamp>.pmtiles  (m: mdepth, g: gdepth)
        PNG tiles, each pixel the depth in tenths of a meter: depth = (R*65536 + G*256 + B) * 0.1, land and no-data = 0.
        The browser colors them and reads the depth under the pointer.
  seafloor-shade-<stamp>.pmtiles  (m: mshade, g: gshade)
        PNG tiles: R and G = hillshade brightness 0-255 (180 = flat, also on land); B = which source the pixel's depth came
        from (SOURCES below; 0 = none). The browser draws R and reads B for the credit under the pointer.
  seafloor-contours-<stamp>.pmtiles
        vector tiles: layer `ct` = depth lines every 10 m, layer `cs` = every 2 m down to 20 m (10 m multiples left to
        `ct`). Each line carries `elev` (negative meters). Never drawn from GEBCO cells (450 m cells make false detail).
  index.json
        what the site loads first: for each tier its stamp, zooms, file names and the tiles it covers.

How the tiers fit without ever drawing two depths over each other (a see-through tint drawn twice would be twice as dark):
each tier covers a fixed set of whole tiles at its lowest zoom (its footprint), every pixel in that footprint is filled
from the best source that has it, and the tier below leaves those same tiles out at its top zoom. The browser switches all
three sources to the next zoom at the same moment, so one tier hands over to the next on a tile edge.

Sources, and the zero each measures depth from (they differ; nothing is shifted, and the site says which applies):
  1  NOAA NCEI CUDEM 1/9 arc-second, public S3, read in pieces. NAVD88.
  2  Natural Resources Canada, Canada west coast topo-bathymetric digital elevation model, version 2 (2025), 10 m.
     One 7.9 GB GeoTIFF fetched whole by fetch_nrcan.py (it cannot be read in pieces). Canadian Hydrographic Service
     chart datum. Open Government Licence - Canada.
  3  GEBCO_2026 Grid, 15 arc-second, read in pieces from CEDA. Mean sea level (assumed, per GEBCO). Its type-identifier
     grid marks land (TID 0), which keeps dry land below sea level (Death Valley, polders) from being drawn as sea.

Rules learned on the proofs (2026-11-30, 2026-12-01):
  * CUDEM's CRS is NAD83 + NAVD88 height. Warping that to Web Mercator shifts every height about 21 m to ellipsoid
    heights (land under ~21 m became sea). The CUDEM mosaic is therefore declared plain EPSG:4269.
  * Every zoom level is made from elevation resampled to that zoom, then encoded. Encoded tiles are never resampled.
  * No partial transparency in tile alpha (tilers threshold it). Shading is a brightness value instead.
  * NOAA's files declare their CRS in two ways; a plain mosaic silently drops the minority (found on a two-tile run).
    The mosaic allows the difference and the bake stops if any tile is missing from it.
  * NOAA's grid carries fine vertical stripes and dots on flat seabed, and shading exaggerates them. The elevation is
    smoothed over about 8 m (SMOOTH_M) before SHADING only (Josh 2026-11-30); depth values and depth lines never are.
  * Remote sources are read once, at the top zoom. Lower zooms and the depth lines come from a copy kept on local disk.

Usage (needs GDAL with Python bindings, numpy, Pillow, `pmtiles`, and `tippecanoe` on PATH):
  python3 scripts/bake-seafloor/fetch_nrcan.py --out nrcan.tif
  python3 scripts/bake-seafloor/bake.py --region salish --nrcan nrcan.tif --out bake-out          # CI only
  python3 scripts/bake-seafloor/bake.py --region world --out bake-out                             # CI only
  python3 scripts/bake-seafloor/bake.py --region salish --nrcan nrcan.tif --blocks 161/351,161/350 --out public/dev-data/seafloor
  python3 scripts/bake-seafloor/bake.py --region world --blocks 2/5 --out public/dev-data/seafloor
--blocks limits the bake to those blocks (z10 x/y for salish, z4 x/y for world) and marks it `sample: true`; upload.mjs
refuses to publish a sample. index.json in --out is merged, so a world bake and a salish bake can share one folder.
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
GEBCO = 'https://dap.ceda.ac.uk/bodc/gebco/global/gebco_2026'
SRC_CUDEM, SRC_NRCAN, SRC_GEBCO = 1, 2, 3
SOURCES = {
    SRC_CUDEM: {'name': 'NOAA NCEI CUDEM 1/9 arc-second', 'datum': 'NAVD88'},
    SRC_NRCAN: {'name': 'Natural Resources Canada west coast topo-bathymetric DEM v2', 'datum': 'CHS chart datum'},
    SRC_GEBCO: {'name': 'GEBCO_2026 Grid', 'datum': 'mean sea level'},
}
REGIONS = {
    # The Salish Sea. `mid` is tier m's footprint as z8 tiles (x, y): Olympia to Discovery Passage, Cape Flattery to
    # Everett. Tier g leaves exactly these tiles out at z8, so changing this list means re-baking the world too.
    # `folders` are the CUDEM tiles of tier h: the US side, 43 tiles, 8.1 GB at the source (listed 2026-11-30).
    'salish': {
        'area': 'Salish Sea',
        'folders': ['wash_bellingham', 'wash_juandefuca', 'wash_pugetsound'],
        'mid': [(38, 86), (39, 86), (40, 86), (39, 87), (40, 87), (39, 88), (40, 88), (41, 88), (40, 89), (41, 89)],
    },
    'world': {'area': 'World ocean'},
}
HI, MID, WORLD = (13, 15), (8, 13), (0, 8)
BLOCK_Z = 10               # the salish bake works in z10 blocks
WORLD_BLOCK_Z = 4          # the world bake reads GEBCO in z4 blocks
MARGIN = 8                 # extra pixels around each block so shading has no seam at block edges
FLAT = 180                 # hillshade brightness of level ground
SMOOTH_M = 8               # Gaussian sigma, in meters, applied to elevation before shading (not to depth or depth lines)
LAND_CAP = 20              # land higher than this is stored as this in the local copy (only its nearness to water matters)
MERC = 20037508.342789244
SHALLOW_LEVELS = [-18, -16, -14, -12, -8, -6, -4, -2]
NONE = -9999.0


def log(*a):
    print(*a, flush=True)


def res_at(z):
    return 2 * MERC / 2 ** z / 256


def zfactor(z):
    """Vertical exaggeration for shading. 4 from zoom 9 in (the approved Salish Sea look); more when zoomed out, where a
    pixel is kilometers wide and real slopes all but vanish."""
    return 4.0 if z >= 9 else 4.0 * 2 ** ((9 - z) * 0.6)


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


def tile_bounds_lonlat(z, x, y):
    n = 2 ** z
    lat = lambda yy: math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * yy / n))))
    return (x / n * 360 - 180, lat(y + 1), (x + 1) / n * 360 - 180, lat(y))


def lonlat_to_tile(lon, lat, z):
    n = 2 ** z
    x = (lon + 180) / 360 * n
    rad = math.radians(lat)
    y = (1 - math.log(math.tan(rad) + 1 / math.cos(rad)) / math.pi) / 2 * n
    return x, y


def tiles_touching(boxes, z):
    """The (x, y) tiles at zoom z that touch any lon/lat box."""
    got = set()
    for w, s, e, n in boxes:
        x0, y0 = lonlat_to_tile(w + 1e-9, n - 1e-9, z)
        x1, y1 = lonlat_to_tile(e - 1e-9, s + 1e-9, z)
        for x in range(int(x0), int(x1) + 1):
            for y in range(int(y0), int(y1) + 1):
                got.add((x, y))
    return got


def at_zoom(tiles, z_from, z_to):
    """A tile set moved to another zoom: its children when zooming in, its ancestors when zooming out."""
    if z_to >= z_from:
        k = 2 ** (z_to - z_from)
        return {(x * k + i, y * k + j) for x, y in tiles for i in range(k) for j in range(k)}
    k = 2 ** (z_from - z_to)
    return {(x // k, y // k) for x, y in tiles}


def bbox_of(tiles, z):
    boxes = [tile_bounds_lonlat(z, x, y) for x, y in tiles]
    return (min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes))


def warp(src, bounds, res, resample, margin=0, dtype=gdal.GDT_Float32, nodata=NONE, src_nodata=None):
    """One band of `src` for a Web Mercator box at `res` meters per pixel, as an in-memory dataset."""
    w, s, e, n = bounds
    pad = margin * res
    return gdal.Warp('', src, format='MEM', dstSRS='EPSG:3857', outputBounds=(w - pad, s - pad, e + pad, n + pad),
                     xRes=res, yRes=res, resampleAlg=resample, srcNodata=src_nodata, dstNodata=nodata, outputType=dtype,
                     multithread=True, warpOptions=['NUM_THREADS=ALL_CPUS'])


def warp_array(*a, **k):
    """warp(), as an array. The dataset must outlive the band read (GDAL's Python bindings free it otherwise)."""
    ds = warp(*a, **k)
    return ds.GetRasterBand(1).ReadAsArray()


def smoothed(ds, elev, res):
    """A copy of the block with its elevation Gaussian-smoothed (sigma SMOOTH_M), for shading. Coarse zooms, where one
    pixel is already several sigmas wide, come back untouched."""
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
    def __init__(self, work, name, zooms):
        self.path = os.path.join(work, f'{name}.spool')
        self.f = open(self.path, 'wb')
        self.index = []     # (tileid, offset, length)
        self.zooms = {}
        self.minz, self.maxz = zooms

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
                'tile_type': TileType.PNG, 'tile_compression': Compression.NONE, 'min_zoom': self.minz, 'max_zoom': self.maxz,
                'min_lon_e7': e7(w), 'min_lat_e7': e7(s), 'max_lon_e7': e7(e), 'max_lat_e7': e7(n),
                'center_zoom': self.minz, 'center_lon_e7': e7((w + e) / 2), 'center_lat_e7': e7((s + n) / 2),
            }, {'name': name, 'format': 'png'})
        os.remove(self.path)


def emit_block(z, bz, bx, by, ds, elev, src, res, depth, shade, keep=None):
    """Cut one block (with its MARGIN) into depth and shade tiles. `keep(x, y)` picks which tiles of the block this tier
    owns. Returns how many tiles were written (tiles without water are not: the server answers those with an empty tile)."""
    water = (elev < 0) & (elev > -9000)
    if not water[MARGIN:-MARGIN, MARGIN:-MARGIN].any():
        return 0
    per = 2 ** (z - bz)                     # output tiles per block side
    hs = gdal.DEMProcessing('', smoothed(ds, elev, res), 'hillshade', format='MEM', multiDirectional=True, zFactor=zfactor(z), computeEdges=True)
    bright = hs.GetRasterBand(1).ReadAsArray()
    bright = np.where(water, np.maximum(bright, 1), FLAT).astype(np.uint8)
    tenths = np.where(water, np.round(-elev * 10), 0).astype(np.uint32)
    rgb = np.dstack([(tenths >> 16) & 255, (tenths >> 8) & 255, tenths & 255]).astype(np.uint8)
    who = np.where(water, src, 0).astype(np.uint8)
    made = 0
    for ty in range(per):
        for tx in range(per):
            x, y = bx * per + tx, by * per + ty
            if keep and not keep(x, y):
                continue
            r0, c0 = MARGIN + ty * 256, MARGIN + tx * 256
            if not water[r0:r0 + 256, c0:c0 + 256].any():
                continue
            depth.add(z, x, y, png(rgb[r0:r0 + 256, c0:c0 + 256]))
            g = bright[r0:r0 + 256, c0:c0 + 256]
            shade.add(z, x, y, png(np.dstack([g, g, who[r0:r0 + 256, c0:c0 + 256]])))
            made += 1
    return made


class Local:
    """Elevation and source ids kept on local disk as the remote sources are read, for the zoomed-out levels and the depth
    lines. Elevation is stored as int16 in `unit` meters (0.1 for the Salish Sea, 1 for the world) with land capped at
    LAND_CAP, which shrinks the files several-fold; only how near land is to water matters for shading."""
    def __init__(self, work, unit):
        self.work, self.unit, self.elev_files, self.src_files = work, unit, [], []
        self.elev = self.src = None

    def save(self, name, elev, src, bounds, res, halve):
        """Store a block's core (no margin). halve: keep it at half resolution (2x2 mean of the valid cells)."""
        if halve:
            h, w = elev.shape
            quads = elev.reshape(h // 2, 2, w // 2, 2)
            valid = quads > -9000
            count = valid.sum(axis=(1, 3))
            total = np.where(valid, quads, 0).sum(axis=(1, 3), dtype=np.float64)
            elev = np.where(count > 0, total / np.maximum(count, 1), NONE)
            src, res = src[::2, ::2], res * 2
        ok = elev > -9000
        stored = np.where(ok, np.clip(np.round(np.minimum(elev, LAND_CAP) / self.unit), -32767, 32767), -32768).astype(np.int16)
        for kind, arr, dtype, nodata, files in (('e', stored, gdal.GDT_Int16, -32768, self.elev_files),
                                                ('s', np.where(ok, src, 0).astype(np.uint8), gdal.GDT_Byte, 0, self.src_files)):
            path = os.path.join(self.work, f'{kind}-{name}.tif')
            ds = gdal.GetDriverByName('GTiff').Create(path, arr.shape[1], arr.shape[0], 1, dtype, ['COMPRESS=DEFLATE', 'PREDICTOR=2', 'TILED=YES'])
            ds.SetGeoTransform((bounds[0], res, 0, bounds[3], 0, -res))
            ds.SetProjection('EPSG:3857')
            ds.GetRasterBand(1).SetNoDataValue(nodata)
            ds.GetRasterBand(1).WriteArray(arr)
            ds.FlushCache()
            files.append(path)

    def build(self):
        if not self.elev_files:
            raise SystemExit('no elevation was read from the sources')
        self.elev, self.src = os.path.join(self.work, 'local-e.vrt'), os.path.join(self.work, 'local-s.vrt')
        gdal.BuildVRT(self.elev, self.elev_files, srcNodata=-32768, VRTNodata=-32768, resolution='highest')
        gdal.BuildVRT(self.src, self.src_files, srcNodata=0, VRTNodata=0, resolution='highest')

    def read(self, bounds, res, margin):
        """(dataset in meters, elevation array, source-id array) for a box, averaged down from the local copy."""
        ds = warp(self.elev, bounds, res, 'average', margin, src_nodata=-32768)
        raw = ds.GetRasterBand(1).ReadAsArray()
        elev = np.where(raw > -9000, raw * self.unit, NONE).astype(np.float32)
        ds.GetRasterBand(1).WriteArray(elev)
        src = warp_array(self.src, bounds, res, 'near', margin, dtype=gdal.GDT_Byte, nodata=0, src_nodata=0)
        return ds, elev, src


# ─── Sources ────────────────────────────────────────────────────────────────────────────────────────────────────────────
def gebco_mosaics(work):
    """GEBCO 2026 elevation and its type-identifier grid, each as a mosaic of the eight 90-degree GeoTIFFs on CEDA."""
    out = []
    for folder, stem in (('ice_surface_elevation', 'gebco_2026'), ('type_identifier_grid', 'gebco_2026_tid')):
        files = [f'/vsicurl/{GEBCO}/{folder}/geotiff/{stem}_n{n:.1f}_s{n - 90:.1f}_w{w:.1f}_e{w + 90:.1f}_geotiff.tif'
                 for n in (90, 0) for w in (-180, -90, 0, 90)]
        path = os.path.join(work, f'{stem}.vrt')
        gdal.BuildVRT(path, files)
        with open(path) as f:
            if f.read().count('<SourceFilename') != 8:
                raise SystemExit(f'the {stem} mosaic does not hold all eight GEBCO tiles')
        out.append(path)
    return out


def gebco_block(gebco, bounds, res, margin):
    """GEBCO elevation for a box, with cells its type-identifier grid calls land (0) kept out of the water."""
    elev_vrt, tid_vrt = gebco
    ds = warp(elev_vrt, bounds, res, 'bilinear', margin)
    elev = ds.GetRasterBand(1).ReadAsArray()
    tid = warp_array(tid_vrt, bounds, res, 'near', margin, dtype=gdal.GDT_Byte, nodata=255)
    elev = np.where((tid == 0) & (elev > -9000), np.maximum(elev, 1.0), elev).astype(np.float32)
    ds.GetRasterBand(1).WriteArray(elev)
    return ds, elev


def merged_block(S, bounds, res, with_cudem):
    """Elevation for a box from the best source that has each pixel: CUDEM, then the NRCan model, then GEBCO."""
    ds = warp(S['nrcan'], bounds, res, 'bilinear', MARGIN)
    elev = ds.GetRasterBand(1).ReadAsArray()
    elev = np.where(np.isfinite(elev) & (elev > -9000) & (elev < 9000), elev, NONE).astype(np.float32)
    src = np.where(elev > -9000, SRC_NRCAN, 0).astype(np.uint8)
    if with_cudem:
        c = warp_array(S['cudem'], bounds, res, 'bilinear', MARGIN)
        m = c > -9000
        elev[m], src[m] = c[m], SRC_CUDEM
    if (src == 0).any():
        g = gebco_block(S['gebco'], bounds, res, MARGIN)[1]
        m = (src == 0) & (g > -9000)
        elev[m], src[m] = g[m], SRC_GEBCO
    ds.GetRasterBand(1).WriteArray(elev)
    return ds, elev, src


def has_water(elev):
    core = elev[MARGIN:-MARGIN, MARGIN:-MARGIN]
    return bool(((core < 0) & (core > -9000)).any())


# ─── The Salish Sea: tiers h and m ──────────────────────────────────────────────────────────────────────────────────────
def bake_salish(S, blocks, hi_blocks, hi_fp, spools, local):
    """blocks: every z10 block to bake. hi_blocks: those that touch CUDEM. hi_fp: tier h's footprint as z13 tiles."""
    hd, hs, md, ms = spools
    in_hi = lambda z: (lambda x, y: (x >> (z - HI[0]), y >> (z - HI[0])) in hi_fp)
    t0, made = time.time(), 0
    for i, (bx, by) in enumerate(sorted(blocks)):
        bounds = tile_bounds_merc(BLOCK_Z, bx, by)
        hi = (bx, by) in hi_blocks
        z = HI[1] if hi else MID[1]
        ds, elev, src = merged_block(S, bounds, res_at(z), hi)
        if not has_water(elev):
            continue
        local.save(f'{bx}-{by}', elev[MARGIN:-MARGIN, MARGIN:-MARGIN], src[MARGIN:-MARGIN, MARGIN:-MARGIN], bounds, res_at(z), halve=hi)
        if hi:
            made += emit_block(z, BLOCK_Z, bx, by, ds, elev, src, res_at(z), hd, hs, in_hi(z))
        if i % 10 == 9:
            log(f'  read {i + 1} of {len(blocks)} blocks, {time.time() - t0:.0f} s')
    log(f'  z{HI[1]}: {made} tiles, all sources read in {time.time() - t0:.0f} s')
    local.build()
    for z in range(HI[1] - 1, MID[0] - 1, -1):
        bz = min(z, BLOCK_Z)
        t0, made_h, made_m = time.time(), 0, 0
        for bx, by in sorted(at_zoom(blocks, BLOCK_Z, bz)):
            if z > MID[1] and (bx, by) not in hi_blocks:
                continue
            ds, elev, src = local.read(tile_bounds_merc(bz, bx, by), res_at(z), MARGIN)
            if z >= HI[0]:
                made_h += emit_block(z, bz, bx, by, ds, elev, src, res_at(z), hd, hs, in_hi(z))
            if z == MID[1]:
                made_m += emit_block(z, bz, bx, by, ds, elev, src, res_at(z), md, ms, lambda x, y: (x, y) not in hi_fp)
            elif z < MID[1]:
                made_m += emit_block(z, bz, bx, by, ds, elev, src, res_at(z), md, ms)
        log(f'  z{z}: {made_h} tier-h tiles, {made_m} tier-m tiles in {time.time() - t0:.0f} s (local)')


def bake_contours(local, blocks, hi_blocks, work, out):
    """Depth lines per z10 block (so no huge raster is ever held), gathered into two line-delimited GeoJSON files. Read from
    the local copy; cells that came from GEBCO are blanked first."""
    files = {'ct': os.path.join(work, 'ct.geojsonl'), 'cs': os.path.join(work, 'cs.geojsonl')}
    handles = {k: open(p, 'w') for k, p in files.items()}
    counts = {'ct': 0, 'cs': 0}
    for bx, by in sorted(blocks):
        fine = res_at(HI[1] - 1) if (bx, by) in hi_blocks else res_at(MID[1])     # the local copy's own cell size here
        for layer, res, args in (('ct', res_at(MID[1]), ['-i', '10']), ('cs', fine, ['-fl', *map(str, SHALLOW_LEVELS)])):
            ds, elev, src = local.read(tile_bounds_merc(BLOCK_Z, bx, by), res, 2)
            elev = np.where(src == SRC_GEBCO, NONE, elev).astype(np.float32)
            if not ((elev < 0) & (elev > -9000)).any():
                continue
            ds.GetRasterBand(1).WriteArray(elev)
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
                    level = (json.loads(line).get('properties') or {}).get('elev')
                    if level is None or level >= 0:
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


def run_salish(args, work, stamp):
    region = REGIONS[args.region]
    if not args.nrcan or not os.path.exists(args.nrcan):
        raise SystemExit('--nrcan <WestCoastDEM_Version2_Elevation.tif> is required (scripts/bake-seafloor/fetch_nrcan.py)')
    if not shutil.which('tippecanoe'):
        raise SystemExit('tippecanoe is not on PATH')
    mid_fp = set(region['mid'])
    all_blocks = at_zoom(mid_fp, MID[0], BLOCK_Z)
    tiles = list_tiles(region['folders'])
    total = len(tiles)
    blocks = all_blocks
    if args.blocks:
        blocks = {tuple(int(v) for v in b.split('/')) for b in args.blocks.split(',')}
        if not blocks <= all_blocks:
            raise SystemExit('--blocks: not all inside the region')
        tiles = [t for t in tiles if tiles_touching([t[2]], BLOCK_Z) & blocks]
    sample = blocks != all_blocks
    hi_fp = tiles_touching([t[2] for t in tiles], HI[0])
    # CUDEM's 0.25-degree boxes overhang the footprint by slivers of dry land (south of 47.04 N, east of 122.34 W north of
    # 48.92 N; checked 2026-12-01). Tier h keeps to the footprint, or tier g would have to leave three more tiles out.
    inside = {t for t in hi_fp if (t[0] >> (HI[0] - MID[0]), t[1] >> (HI[0] - MID[0])) in mid_fp}
    log(f'tier h footprint: {len(inside)} z{HI[0]} tiles ({len(hi_fp) - len(inside)} outside the region dropped)')
    hi_fp = inside
    hi_blocks = at_zoom(hi_fp, HI[0], BLOCK_Z) & blocks
    if sample:
        hi_fp = {t for t in hi_fp if (t[0] >> (HI[0] - BLOCK_Z), t[1] >> (HI[0] - BLOCK_Z)) in blocks}
    log(f'{args.region}: {len(blocks)} of {len(all_blocks)} blocks, {len(hi_blocks)} with CUDEM ({len(tiles)} of {total} CUDEM tiles){" (SAMPLE)" if sample else ""}')

    S = {'nrcan': args.nrcan, 'gebco': gebco_mosaics(work)}
    S['cudem'] = os.path.join(work, 'cudem.vrt')
    # outputSRS drops the NAVD88 vertical part, so no warp ever converts heights (see the rules above).
    # allowProjectionDifference: NOAA's files do not all declare their CRS the same way (2017 files: plain NAD83; 2021 and
    # 2024 files: NAD83 + NAVD88 height). Without it GDAL silently drops every file that differs from the first.
    gdal.BuildVRT(S['cudem'], [f'/vsicurl/{url}' for _, url, _ in tiles], outputSRS='EPSG:4269', srcNodata=NONE, VRTNodata=NONE,
                  allowProjectionDifference=True)
    with open(S['cudem']) as f:
        in_mosaic = f.read().count('<SourceFilename')
    if in_mosaic != len(tiles):
        raise SystemExit(f'mosaic holds {in_mosaic} of {len(tiles)} CUDEM tiles; refusing to bake with holes')

    tag = f'{stamp}{"-sample" if sample else ""}'
    names = {k: f'seafloor-{k}-{tag}.pmtiles' for k in ('depth', 'shade', 'mdepth', 'mshade', 'contours')}
    spools = [Spool(work, 'depth', HI), Spool(work, 'shade', HI), Spool(work, 'mdepth', MID), Spool(work, 'mshade', MID)]
    local = Local(work, 0.1)
    log('raster tiles')
    bake_salish(S, blocks, hi_blocks, hi_fp, spools, local)
    if not spools[0].index or not spools[2].index:
        raise SystemExit('a tier came out with no water tiles')
    hi_bounds = bbox_of(hi_fp, HI[0])
    mid_bounds = bbox_of(at_zoom(blocks, BLOCK_Z, MID[0]) if sample else mid_fp, MID[0])
    zooms = {'h': dict(sorted(spools[0].zooms.items())), 'm': dict(sorted(spools[2].zooms.items()))}
    for sp, key, b in zip(spools, ('depth', 'shade', 'mdepth', 'mshade'), (hi_bounds, hi_bounds, mid_bounds, mid_bounds)):
        sp.write(os.path.join(args.out, names[key]), f'seafloor {key}', b)
    log('contours')
    lines = bake_contours(local, blocks, hi_blocks, work, os.path.join(args.out, names['contours']))

    r4 = lambda b: [round(v, 4) for v in b]
    xy = lambda ts: [f'{x}/{y}' for x, y in sorted(ts)]
    part = {
        # Top level = tier h, in the shape the first release of the site reads (a browser tab still open on the old code).
        'version': tag, 'sample': sample, 'region': args.region,
        'area': region['area'] if not sample else f'{region["area"]} (test: {len(blocks)} of {len(all_blocks)} blocks)',
        'bounds': r4(hi_bounds), 'minzoom': HI[0], 'maxzoom': HI[1],
        'files': {k: names[k] for k in ('depth', 'shade', 'contours')},
        'encoding': {'depth': 'meters = (R*65536 + G*256 + B) * 0.1; 0 = land or no data',
                     'shade': f'R, G = brightness 0-255, {FLAT} = flat; B = source id'},
        'sources': {str(k): v for k, v in SOURCES.items()},
        'contours': {'layers': {'ct': 'every 10 m', 'cs': 'every 2 m down to 20 m'}, 'minzoom': 12, 'maxzoom': 14, 'lines': lines,
                     'bounds': r4(mid_bounds)},
        'cudemTiles': [t[0] for t in tiles],
        'bakedAt': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
        'bytes': {k: os.path.getsize(os.path.join(args.out, f)) for k, f in names.items()},
    }
    tiers = {
        'h': {'version': tag, 'depth': 'depth', 'shade': 'shade', 'minzoom': HI[0], 'maxzoom': HI[1], 'bounds': r4(hi_bounds),
              'footprintZoom': HI[0], 'footprint': xy(hi_fp), 'tilesPerZoom': zooms['h']},
        'm': {'version': tag, 'depth': 'mdepth', 'shade': 'mshade', 'minzoom': MID[0], 'maxzoom': MID[1], 'bounds': r4(mid_bounds),
              'footprintZoom': MID[0], 'footprint': xy(at_zoom(blocks, BLOCK_Z, MID[0]) if sample else mid_fp), 'tilesPerZoom': zooms['m']},
    }
    return part, tiers


# ─── The world: tier g ──────────────────────────────────────────────────────────────────────────────────────────────────
def run_world(args, work, stamp):
    hole = set()
    for r in REGIONS.values():
        hole |= set(r.get('mid', []))
    all_blocks = {(x, y) for x in range(2 ** WORLD_BLOCK_Z) for y in range(2 ** WORLD_BLOCK_Z)}
    blocks = all_blocks
    if args.blocks:
        blocks = {tuple(int(v) for v in b.split('/')) for b in args.blocks.split(',')}
    sample = blocks != all_blocks
    log(f'world: {len(blocks)} of {len(all_blocks)} blocks{" (SAMPLE)" if sample else ""}; {len(hole)} z{WORLD[1]} tiles left to the regions')
    gebco = gebco_mosaics(work)
    tag = f'{stamp}{"-sample" if sample else ""}'
    names = {k: f'seafloor-{k}-{tag}.pmtiles' for k in ('gdepth', 'gshade')}
    depth, shade = Spool(work, 'gdepth', WORLD), Spool(work, 'gshade', WORLD)
    local = Local(work, 1.0)
    z, t0, made = WORLD[1], time.time(), 0
    for i, (bx, by) in enumerate(sorted(blocks)):
        bounds = tile_bounds_merc(WORLD_BLOCK_Z, bx, by)
        ds, elev = gebco_block(gebco, bounds, res_at(z), MARGIN)
        if not has_water(elev):
            continue
        src = np.where(elev > -9000, SRC_GEBCO, 0).astype(np.uint8)
        local.save(f'{bx}-{by}', elev[MARGIN:-MARGIN, MARGIN:-MARGIN], src[MARGIN:-MARGIN, MARGIN:-MARGIN], bounds, res_at(z), halve=True)
        made += emit_block(z, WORLD_BLOCK_Z, bx, by, ds, elev, src, res_at(z), depth, shade, lambda x, y: (x, y) not in hole)
        if i % 16 == 15:
            log(f'  read {i + 1} of {len(blocks)} blocks, {time.time() - t0:.0f} s')
    log(f'  z{z}: {made} tiles in {time.time() - t0:.0f} s (read from GEBCO)')
    local.build()
    for z in range(WORLD[1] - 1, -1, -1):
        bz = max(0, z - 4)
        t0, made = time.time(), 0
        for bx, by in sorted(at_zoom(blocks, WORLD_BLOCK_Z, bz)):
            ds, elev, src = local.read(tile_bounds_merc(bz, bx, by), res_at(z), MARGIN)
            made += emit_block(z, bz, bx, by, ds, elev, src, res_at(z), depth, shade)
        log(f'  z{z}: {made} tiles in {time.time() - t0:.0f} s (local)')
    if not depth.index:
        raise SystemExit('no water tiles were made')
    zooms = dict(sorted(depth.zooms.items()))
    bounds = (-180, -85.0511, 180, 85.0511)
    depth.write(os.path.join(args.out, names['gdepth']), 'seafloor gdepth', bounds)
    shade.write(os.path.join(args.out, names['gshade']), 'seafloor gshade', bounds)
    tier = {'version': tag, 'sample': sample, 'depth': 'gdepth', 'shade': 'gshade', 'minzoom': WORLD[0], 'maxzoom': WORLD[1],
            'hole': [f'{x}/{y}' for x, y in sorted(hole)], 'tilesPerZoom': zooms,
            'bakedAt': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
            'bytes': {k: os.path.getsize(os.path.join(args.out, f)) for k, f in names.items()}}
    return {}, {'g': tier}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--region', default='salish', choices=sorted(REGIONS))
    ap.add_argument('--nrcan', help='path to WestCoastDEM_Version2_Elevation.tif (salish only)')
    ap.add_argument('--blocks', help='only these blocks, comma-separated x/y (z10 for salish, z4 for world); a check, marked sample')
    ap.add_argument('--out', required=True)
    ap.add_argument('--work', help='folder for the working files (default: the system temp folder); needs several GB')
    ap.add_argument('--stamp', default=time.strftime('%Y%m%d', time.gmtime()))
    args = ap.parse_args()

    os.makedirs(args.out, exist_ok=True)
    gdal.SetConfigOption('GDAL_DISABLE_READDIR_ON_OPEN', 'EMPTY_DIR')
    gdal.SetConfigOption('CPL_VSIL_CURL_ALLOWED_EXTENSIONS', '.tif')
    gdal.SetConfigOption('GDAL_HTTP_MAX_RETRY', '5')
    gdal.SetConfigOption('GDAL_HTTP_RETRY_DELAY', '3')
    gdal.SetConfigOption('GDAL_CACHEMAX', '1024')
    with tempfile.TemporaryDirectory(prefix='seafloor-', dir=args.work) as work:
        part, tiers = (run_world if args.region == 'world' else run_salish)(args, work, args.stamp)

    # index.json is merged, so the world and the regions can be baked apart: each run replaces only its own tiers.
    path = os.path.join(args.out, 'index.json')
    index = {}
    if os.path.exists(path):
        with open(path) as f:
            index = json.load(f)
    index = {**index, **part, 'tiers': {**index.get('tiers', {}), **tiers}}
    with open(path, 'w') as f:
        json.dump(index, f, indent=1)
    log(json.dumps({k: {'tilesPerZoom': t['tilesPerZoom']} for k, t in tiers.items()}))
    if part:
        log(json.dumps({'bytes': part['bytes'], 'lines': part['contours']['lines']}))


if __name__ == '__main__':
    main()
