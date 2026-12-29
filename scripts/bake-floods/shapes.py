"""/inmotion Flooding: NOAA's foot-by-foot flood shapes for a gauge, as ONE picture of "how high must the river be to wet this spot".

  uv run --no-project --with numpy --with scipy --with pillow --with shapely python scripts/bake-floods/shapes.py [GAUGE ...]

With no gauge named it does the ones in shapes.json. --week does every gauge in floods.json that has NOAA shapes and is not done yet
(about 11 requests a gauge, four gauges at a time; safe to stop and run again), at most --limit N of them. A gauge refused is tried
again after 30 days. Writes LOCAL files only, under FLOODS_DIR or public/dev-data/systems (publish.mjs uploads them): flood-shapes/<ID>.png (the picture), flood-shapes/<ID>.json (the dotted line) and flood-shapes.json (the list).

Source: NOAA static_stage_based_catfim (experimental): the area likely under water at each foot of river level. Between two mapped
levels each spot is placed by its distance to the two edges, so the water's edge glides between NOAA's shapes instead of jumping.
Nothing is drawn beyond the highest level NOAA mapped.

Below NOAA's lowest shape the river widens from its normal channel (USGS National Hydrography Dataset outline) at its usual level (the
middle of the last 30 days of readings) to that shape; where USGS has no outline, from the middle of that shape. That stretch is OUR blend, not a NOAA map; the legend note says so.
`risk` is the edge of NOAA's shape at the gauge's official flood level: the dotted line.

NOAA's library is experimental, and many shapes carry pieces of OTHER rivers: Shermans Dale PA's reaches Hershey, 27 miles away, on a
different creek. Only the water joined to the gauge's own stretch is kept (own_reach).

Some gauges' shapes SHRINK as the river rises (Cranston RI: 8.2 km2 at 10 ft, 3.2 at 12). One bad shape is
left out; so is a gauge whose shapes cover a whole basin. A hole of more than 3 ft ends the usable run, and a gauge left with fewer than three levels is refused.
"""
import json, math, os, random, statistics, sys, threading, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt as edt, gaussian_filter
from shapely.geometry import Point, box, shape
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(os.environ.get('FLOODS_DIR') or ROOT / 'public/dev-data/systems')
S = 'https://maps.water.noaa.gov/server/rest/services/fim_libs/static_stage_based_catfim/MapServer'
LAYERS = (2, 3, 5, 6, 8, 9, 11, 12)      # every foot, and the four official flood levels
R, LONG_SIDE, DROP = 6378137, 2000, 0.05
mx = lambda x: R * math.radians(x)
my = lambda y: R * math.log(math.tan(math.pi / 4 + math.radians(y) / 2))
inv = lambda X, Y: [round(math.degrees(X / R), 6), round(math.degrees(2 * math.atan(math.exp(Y / R)) - math.pi / 2), 6)]


def fetch(layer, lid):
    q = urllib.parse.urlencode(dict(where=f"ahps_lid='{lid.lower()}'", outFields='*', outSR=4326, geometryPrecision=6, f='geojson'))
    for i in range(3):
        try:
            d = json.load(urllib.request.urlopen(f'{S}/{layer}/query?{q}', timeout=60))
            if 'error' in d: raise RuntimeError(d['error'].get('message'))
            return d.get('features', [])
        except Exception as e:
            err = e; time.sleep(1 + i)
    raise RuntimeError(f'{lid} layer {layer}: {err}')


NHD = 'https://hydro.nationalmap.gov/arcgis/rest/services/nhd/MapServer/9/query'
NWPS = 'https://api.water.noaa.gov/nwps/v1/gauges'
CACHE = Path(__file__).parent / 'cache'


def get(url, tries=4, timeout=25, data=None):
    for i in range(tries):
        try: return json.load(urllib.request.urlopen(url, data, timeout=timeout))
        except Exception as e: err = e; time.sleep(1 + 2 * i)
    raise RuntimeError(f'{url[:90]}: {err}')


def channel(lid, b):
    """The river at its normal width. The service is slow and the outline does not change: kept once fetched."""
    f = CACHE / f'{lid}-channel.json'
    if not f.exists():
        q = urllib.parse.urlencode(dict(where='FTYPE=460', geometry=','.join(map(str, b)), geometryType='esriGeometryEnvelope', inSR=4326, outSR=4326, outFields='FTYPE', geometryPrecision=6, f='geojson'))
        d = get(f'{NHD}?{q}')
        if 'features' not in d: raise RuntimeError(f'{lid}: no river outline: {str(d)[:120]}')
        CACHE.mkdir(exist_ok=True); f.write_text(json.dumps(d))
    return unary_union([shape(x['geometry']).buffer(0) for x in json.loads(f.read_text())['features'] if x.get('geometry')]).intersection(box(*b))


def own_reach(lid, lv, at):
    """Each level cut down to the pieces that belong to the stretch of river the gauge stands on."""
    near = 0.0015                                                   # about 150 m: side pools and braids still count as joined
    al = unary_union([g.buffer(near) for g in lv.values()])
    own = min(getattr(al, 'geoms', [al]), key=lambda g: g.distance(at))
    if own.distance(at) > 0.008: print(f'  {lid}: its shapes are nowhere near the gauge; refused'); return {}
    out = {k: unary_union([g for g in getattr(v, 'geoms', [v]) if g.geom_type == 'Polygon' and g.intersects(own)]) for k, v in lv.items()}
    before, after = max(v.area for v in lv.values()), max(v.area for v in out.values())
    if after < before * 0.97: print(f'  {lid}: left out {100 * (1 - after / before):.0f}% of the shape, which lies on other stretches or rivers')
    return {k: v for k, v in out.items() if not v.is_empty}


def bake(lid):
    page = get(f'{NWPS}/{lid}')
    flood = (page.get('flood') or {}).get('categories', {}).get('minor', {}).get('stage')
    lv = {}
    for l in LAYERS:
        for f in fetch(l, lid):
            p = f['properties']; st = p.get('interval_stage') or p.get('stage')
            if st and f.get('geometry'): lv[float(st)] = shape(f['geometry']).buffer(0)
    if lv: lv = own_reach(lid, lv, Point(page['longitude'], page['latitude']))
    # The longest run of levels whose area never really shrinks; what falls outside it is a bad shape.
    alls = sorted(lv); best = {}
    for i, k in enumerate(alls):
        c = [best[j] for j in alls[:i] if lv[j].area <= lv[k].area * (1 + DROP)]
        best[k] = max(c, key=len, default=[]) + [k]
    ks = max(best.values(), key=len, default=[])
    bad = [k for k in alls if k not in ks]
    if bad: print(f"  {lid}: left out the shapes at {', '.join(f'{k:g}' for k in bad)} ft (they do not fit the ones above and below)")
    gap = next((i for i in range(1, len(ks)) if ks[i] - ks[i - 1] > 3), None)
    if gap: ks = ks[:gap]
    if len(ks) < 3: print(f'  {lid}: only {len(ks)} usable levels; refused'); return None
    b = [f(lv[k].bounds[i] for k in ks) for i, f in enumerate((min, min, max, max))]
    x0, y0, x1, y1 = mx(b[0]) - 80, my(b[1]) - 80, mx(b[2]) + 80, my(b[3]) + 80
    res = max(x1 - x0, y1 - y0) / LONG_SIDE; w, h = math.ceil((x1 - x0) / res), math.ceil((y1 - y0) / res)

    def ras(g):
        im = Image.new('L', (w, h), 0); d = ImageDraw.Draw(im); tr = lambda c: [((mx(p[0]) - x0) / res, (y1 - my(p[1])) / res) for p in c]
        for p in getattr(g, 'geoms', [g]):
            if p.geom_type != 'Polygon' or p.is_empty: continue
            d.polygon(tr(p.exterior.coords), fill=1)
            for i in p.interiors: d.polygon(tr(i.coords), fill=0)
        return np.array(im, bool)

    # A spot wet at one level stays wet above it.
    M, acc = [], np.zeros((h, w), bool)
    for k in ks: acc = acc | ras(lv[k]); M.append(acc.copy())
    lo, hi = ks[0], ks[-1]
    dry = hi + 1.5
    wet = np.full((h, w), dry, float)
    rd = sorted(p['primary'] for p in get(f'{NWPS}/{lid}/stageflow/observed')['data'] if p['primary'] > -900)
    normal, floor = min(statistics.median(rd), lo - 1), min(rd[0], lo - 1) - 0.3
    C = ras(channel(lid, b)) & M[0]
    if C.sum() < 200:
        o = edt(M[0]); s = 1 - 0.9 * np.minimum(1, o / np.percentile(o[M[0]], 95)); C[:] = False
    else: a, o = edt(~C), edt(M[0]); s = a / (a + o + 1e-6)
    wet[M[0]] = normal + (lo - normal) * np.clip(s[M[0]], 0.02, 1)          # our blend: normal river to the lowest shape
    if C.any(): wet[C] = floor - np.minimum(edt(C)[C] * 0.35, 1.5)                      # the river itself: only sets how deep the blue looks
    for i in range(len(ks) - 1):
        band = M[i + 1] & ~M[i]; a, o = edt(~M[i]), edt(M[i + 1]); s = a / (a + o + 1e-6)
        wet[band] = ks[i] + (ks[i + 1] - ks[i]) * np.clip(s[band], 0.02, 1)
    wet = gaussian_filter(wet, 0.8)
    base = floor - 1.6; span = dry - base
    im = np.clip((wet - base) / span * 255, 0, 255).round().astype('uint8')
    # Some of NOAA's shapes are a filled-in basin, not a river (Valdosta GA: the same 160 km2 at every level; Pinetta FL: 145 km2 at
    # 14 ft below flood level). Drawing those would show whole towns under water.
    ha = math.cos(math.radians((b[1] + b[3]) / 2)) ** 2 * res * res / 1e6
    first, river = M[0].sum() * ha, max(C.sum() * ha, 0.3)
    if (hi - lo >= 5 and M[-1].sum() < 1.2 * M[0].sum()) or (flood and flood - lo >= 2 and first > 50 and first > 30 * river):
        print(f'  {lid}: {first:.0f} km2 wet already at {lo:g} ft (flood level {flood}); not a believable shape; refused'); return None
    (OUT / 'flood-shapes').mkdir(parents=True, exist_ok=True)
    f = OUT / 'flood-shapes' / f'{lid}.png'; Image.fromarray(im).convert('RGB').save(f, optimize=True)
    rk = min(ks, key=lambda k: abs(k - (flood or -99)))
    risk = []
    if flood and abs(rk - flood) <= 0.5:
        g = lv[rk].buffer(0.00004).simplify(0.00005)
        for p in getattr(g, 'geoms', [g]):
            if p.geom_type != 'Polygon' or p.is_empty: continue
            for ring in [p.exterior, *p.interiors]:
                if ring.length > 0.012: risk.append([[round(x, 5), round(y, 5)] for x, y in ring.coords])
    (OUT / 'flood-shapes' / f'{lid}.json').write_text(json.dumps(dict(risk=risk)))
    k2 = math.cos(math.radians((b[1] + b[3]) / 2)) ** 2 * res * res / 1e6
    km2 = [round(float(m.sum() * k2), 2) for m in M]
    print(f'  {lid}: normal {normal:.1f} ft = {C.sum() * k2:.2f} km2, risk line {rk:g} ft with {sum(map(len, risk))} points; {len(ks)} levels {lo:g}-{hi:g} ft, {km2[0]} to {km2[-1]} km2, {w}x{h}, {f.stat().st_size // 1024} KB')
    return dict(id=lid, img=f'flood-shapes/{lid}.png', lo=lo, hi=hi, base=base, span=span, levels=ks, km2=km2, normal=round(normal, 2), floor=round(floor, 2), riskAt=rk if risk else None,
                coords=[inv(x0, y1), inv(x0 + w * res, y1), inv(x0 + w * res, y1 - h * res), inv(x0, y1 - h * res)])


idx, lock = OUT / 'flood-shapes.json', threading.Lock()
index = lambda: json.loads(idx.read_text()) if idx.exists() else {'zones': []}
listed = lambda: index()['zones']


def week():
    """The gauges in this week's file, read in feet, that have NOAA shapes and are not prepared yet."""
    ids = [g['id'] for g in json.loads((OUT / 'floods.json').read_text())['gauges'] if g['u'] == 'ft']
    have = set()
    for l in (2, 5):
        for i in range(0, len(ids), 60):
            w = ','.join(f"'{x.lower()}'" for x in ids[i:i + 60])
            q = urllib.parse.urlencode(dict(where=f'ahps_lid IN ({w})', outFields='ahps_lid', returnGeometry='false', returnDistinctValues='true', f='json'))
            have |= {f['attributes']['ahps_lid'].upper() for f in get(f'{S}/{l}/query', timeout=90, data=q.encode())['features']}
    no = {i for i, t in index().get('refused', {}).items() if time.time() * 1000 - t < 30 * 864e5}
    ids = sorted(have - no - {z['id'] for z in listed()}); random.shuffle(ids)   # so rivers that keep failing never hold up the rest
    return ids


def one(lid):
    try: z = bake(lid)
    except Exception as e: print(f'  {lid}: failed: {str(e)[:160]}', flush=True); return False
    with lock:   # saved after every gauge, so a stopped run keeps what it has
        d, now = index(), int(time.time() * 1000)
        zones = [x for x in d['zones'] if x['id'] != lid] + ([z] if z else [])
        refused = {k: v for k, v in d.get('refused', {}).items() if k != lid} | ({} if z else {lid: now})
        tmp = idx.with_suffix('.tmp'); tmp.write_text(json.dumps(dict(version=1, kind='flood-shapes', fetched_ms=now, zones=zones, refused=refused))); tmp.replace(idx)
    return True if z else None


argv = sys.argv[1:]; limit = int(argv.pop(argv.index('--limit') + 1)) if '--limit' in argv else None
args = [a for a in argv if not a.startswith('--')]
ids = [a.upper() for a in args] or (week() if '--week' in sys.argv else json.loads((Path(__file__).parent / 'shapes.json').read_text())['gauges'])
if limit is not None and len(ids) > limit: print(f'{len(ids)} to do; the first {limit} now'); ids = ids[:limit]
print(len(ids), 'gauges to prepare', flush=True)
with ThreadPoolExecutor(4) as ex: done = list(ex.map(one, ids))
print(f'{done.count(True)} prepared, {done.count(None)} refused, {done.count(False)} failed; {len(listed())} gauges in flood-shapes.json')
if len(done) >= 3 and done.count(False) == len(done): sys.exit('every gauge failed: a source is down, or has changed')
