"""Spill scenarios: how many miles and acres of each Friends of the San Juans /shoreline layer sit in each scenario grid
cell (0.005 deg lat x 0.0075 deg lon, ~550 m), once. The bake adds up the cells the oil reaches, hour by hour.
Then the same for British Columbia (region 'bc'), from the open layers fetch_bc.py saves: a separate set, never added to
San Juan County's, because the two were surveyed differently.
And for Washington State north of 47 N (region 'wa'): Friends' layers inside San Juan County plus the state layers fetch_wa.py saves outside it
(the two never overlap), so San Juan County is a part of Washington's numbers (Josh 2026-12-26).

Lines are cut into ~10 m pieces, each counted in the cell of its midpoint; polygons are cut on the cell edges. Lengths and
areas use a local equirectangular scale at each piece's latitude (checked against the layers' own lengths and acres).
  how = 'water'   oil floating or ashore in the cell counts (kelp, eelgrass, herring grounds)
  how = 'shore'   only oil that has come ashore in the cell counts (spawning beaches, fish shorelines, shoreline types)

usage: data/spillrisk/env/bin/python -I scripts/spillrisk/prep_shoreline.py
out:   data/spillrisk/impact/shoreline.json  [{id, region, section, name, how, unit, total, cells: {"iy,ix": miles or acres}}]
"""
import json, math, os
import numpy as np
import shapely
import shapely.affinity
from shapely.geometry import shape, box
from shapely.validation import make_valid

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
SRC = os.path.join(ROOT, 'public/shoreline-data')
DLAT, DLON = 0.005, 0.0075
MI, ACRE = 1609.344, 4046.8564224
M_LAT = 111200.0   # metres per degree of latitude near 48.5 N
m_lon = lambda lat: 111320.0 * np.cos(np.radians(lat)) * 1.0017   # ... of longitude, WGS84 at these latitudes


def load(name):
    return [f for f in json.load(open(os.path.join(SRC, name)))['features'] if f['geometry']]


def lines(feats):
    cells = {}
    for f in feats:
        g = shape(f['geometry'])
        for part in getattr(g, 'geoms', [g]):
            c = shapely.get_coordinates(shapely.segmentize(part, 0.0001))
            if len(c) < 2:
                continue
            mid, d = (c[1:] + c[:-1]) / 2, np.diff(c, axis=0)
            L = np.hypot(d[:, 0] * m_lon(mid[:, 1]), d[:, 1] * M_LAT) / MI
            for iy, ix, v in zip(np.floor(mid[:, 1] / DLAT).astype(int), np.floor(mid[:, 0] / DLON).astype(int), L):
                k = f'{iy},{ix}'
                cells[k] = cells.get(k, 0) + float(v)
    return cells


def areas(feats):
    cells = {}
    for f in feats:
        g = make_valid(shape(f['geometry']))
        x0, y0, x1, y1 = g.bounds
        for iy in range(math.floor(y0 / DLAT), math.floor(y1 / DLAT) + 1):
            for ix in range(math.floor(x0 / DLON), math.floor(x1 / DLON) + 1):
                a = g.intersection(box(ix * DLON, iy * DLAT, (ix + 1) * DLON, (iy + 1) * DLAT)).area
                if a:
                    k = f'{iy},{ix}'
                    cells[k] = cells.get(k, 0) + float(a * M_LAT * m_lon((iy + 0.5) * DLAT) / ACRE)
    return cells


# /shoreline's own levels and groups (src/shoreline/shorelineLayers.js: FISH_SPECIES, fishTier, SHOREFORM_GROUP_OF)
SPECIES = [('Ck', 'Juvenile Chinook salmon', 0.214912), ('Chum', 'Juvenile chum salmon', 0.611842), ('Pk', 'Juvenile pink salmon', 0.477273),
           ('Herr', 'Pacific herring', 0.208333), ('Smelt', 'Surf smelt', 0.2), ('Lance', 'Pacific sand lance', 0.27778), ('Hex', 'Greenlings and cods', 0.614035)]
FORMS = [('feeder', 'Feeder bluffs', ('FBE', 'FB', 'HFBE', 'HFB', 'PFB')), ('transport', 'Transport zones', ('TZ',)), ('barrier', 'Barrier beaches', ('BAB',)),
         ('pocket', 'Pocket beaches', ('Pocket Beach',)), ('embayment', 'Embayments (estuaries, lagoons)', ('Embayments - Estuary', 'Embayments - Lagoon')),
         ('rocky', 'Rocky shoreline', ('Rocky Shoreline',)), ('artificial', 'Artificial shoreline', ('ART',))]

fish, geo = load('fish-use.geojson'), load('friends-shoreline-geology.json')
hrm = lambda f, c: float(f['properties'].get('HRM_' + c) or 0)
groups = [
    ('kelp', 'habitat', 'Bull kelp', 'water', 'acres', areas(load('friends-bull-kelp-patches.geojson'))),
    ('eelgrass', 'habitat', 'Deepwater eelgrass edge', 'water', 'miles', lines(load('friends-deepwater-eelgrass.geojson'))),
    ('herring', 'habitat', 'Herring spawning grounds', 'water', 'acres', areas(load('friends-herring-spawning.json'))),
    ('forage-doc', 'habitat', 'Smelt and sand lance spawning beaches (documented)', 'shore', 'miles', lines(load('friends-documented-forage-spawning.json'))),
    ('forage-pot', 'habitat', 'Smelt and sand lance spawning beaches (potential)', 'shore', 'miles', lines(load('friends-potential-forage-spawning.json'))),
    *((f'fish-{c.lower()}', 'fish', n, 'shore', 'miles', lines([f for f in fish if hrm(f, c) > t + 5e-6])) for c, n, t in SPECIES),
    ('shore-all', 'form', 'All shoreline', 'shore', 'miles', lines(geo)),
    *((f'form-{i}', 'form', n, 'shore', 'miles', lines([f for f in geo if f['properties'].get('PIAT_shoreforms') in codes])) for i, n, codes in FORMS),
]

# British Columbia, clipped to the cells of the box that was fetched
BC = os.path.join(ROOT, 'data/spillrisk/bc/raw')
BC_BOX = (-126.21, 48.2, -122.7, 49.61)   # fetch_bc.py BOX
bc = lambda name: json.load(open(os.path.join(BC, name + '.geojson')))['features']


def in_box(cells):
    x0, y0, x1, y1 = BC_BOX
    ok = lambda iy, ix: y0 <= (iy + 0.5) * DLAT <= y1 and x0 <= (ix + 0.5) * DLON <= x1
    return {k: v for k, v in cells.items() if ok(*map(int, k.split(',')))}


def dissolved(feats):
    """overlapping survey polygons as one, so no water is counted twice"""
    g = shapely.unary_union([make_valid(shape(f['geometry'])) for f in feats])
    return [dict(geometry=shapely.geometry.mapping(x)) for x in getattr(g, 'geoms', [g]) if x.area]


def strips(feats):
    """the island eelgrass survey draws each bed as a strip ~9 m wide along a GPS line: its length is real, its area is not.
    Length from each strip's perimeter and area (P/2 = L + w, A = L w), shared over the cells by area"""
    cells = {}
    for f in feats:
        g = shape(f['geometry'])
        k = m_lon(g.centroid.y)
        half, a = shapely.affinity.scale(g, k, M_LAT, origin=(0, 0)).length / 2, g.area * k * M_LAT
        mi = (half + math.sqrt(max(0, half * half - 4 * a))) / 2 / MI
        part = areas([f])
        for c, v in part.items():
            cells[c] = cells.get(c, 0) + mi * v / sum(part.values())
    return cells


# A shore unit's line is repeated once per across-shore component: keep each line once. Lines with no type are not ShoreZone
# survey: they outline land it did not map, San Juan County's islands included.
units = list({json.dumps(f['geometry']): f for f in bc('shore-units') if f['properties']['REP_TYPE_NAME'] != '- NONE -'}.values())
zos = {f['properties']['PHYIDENT'] for f in bc('eelgrass-bands')}
BC_FORMS = [('rock', 'Rock cliffs and platforms', ('Rock Cliff', 'Rock Platform')),
            ('rock-beach', 'Rock with beaches', ('Rock with Gravel Beach', 'Rock, Sand and Gravel Beach', 'Rock with Sand Beach')),
            ('gravel', 'Gravel, and sand and gravel', ('Gravel Beach', 'Gravel Flat', 'Sand and Gravel Beach', 'Sand and Gravel Flat')),
            ('sand', 'Sand beaches and flats', ('Sand Beach', 'Sand Flat')), ('mud', 'Mud flats', ('Mud Flat',)),
            ('estuary', 'Estuaries, marshes and lagoons', ('Estuary, Marsh or Lagoon',)), ('made', 'Man-made shoreline', ('Man-made',))]
bc_groups = [(i, s, n, h, u, in_box(c)) for i, s, n, h, u, c in [
    ('bc-kelp', 'habitat', 'Kelp beds', 'water', 'acres', areas(dissolved(bc('kelp')))),
    ('bc-eelgrass', 'habitat', 'Shoreline with eelgrass', 'water', 'miles', lines([f for f in units if f['properties']['PHYIDENT'] in zos])),
    ('bc-eelgrass-beds', 'habitat', 'Eelgrass beds surveyed around the islands', 'water', 'miles', strips(dissolved([f for f in bc('eelgrass-beds') if f['properties']['presence'] == 'Y']))),
    ('bc-herring', 'habitat', 'Herring spawning shoreline', 'water', 'miles', lines(bc('herring'))),
    ('bc-shore-all', 'form', 'All shoreline', 'shore', 'miles', lines(units)),
    *((f'bc-form-{i}', 'form', n, 'shore', 'miles', lines([f for f in units if f['properties']['REP_TYPE_NAME'] in t])) for i, n, t in BC_FORMS),
]]

# Washington. Beach Strategies and WDFW's spawning beaches are drawn on the ShoreZone shoreline (within 5 m), so everything is
# measured along that one line in ~10 m pieces: a beach surveyed many times counts once.
WA = os.path.join(ROOT, 'data/spillrisk/wa/raw')
wa = lambda name: [f for f in json.load(open(os.path.join(WA, name + '.geojson')))['features'] if f['geometry']]
WA_SOUTH = 47.0   # the model's cells end here; the oil that travels farthest comes ashore at 47.7
SAN_JUAN = shape(wa('san-juan-county')[0]['geometry'])
KX, KY = float(m_lon(48.2)), M_LAT   # one scale for distances only


def pieces(feats):
    """midpoints (lon, lat), miles and feature number of every ~10 m piece"""
    xy, mi, no = [], [], []
    for n, f in enumerate(feats):
        g = shape(f['geometry'])
        for part in getattr(g, 'geoms', [g]):
            c = shapely.get_coordinates(shapely.segmentize(part, 0.0001))
            if len(c) > 1:
                mid, d = (c[1:] + c[:-1]) / 2, np.diff(c, axis=0)
                xy.append(mid); mi.append(np.hypot(d[:, 0] * m_lon(mid[:, 1]), d[:, 1] * M_LAT) / MI); no.append(np.full(len(mid), n))
    return np.concatenate(xy), np.concatenate(mi), np.concatenate(no)


def nearest(xy, feats, within=5):
    """for each point, the number of the nearest line feature within so many metres, or -1"""
    segs, no = [], []
    for n, f in enumerate(feats):
        g = shape(f['geometry'])
        for part in getattr(g, 'geoms', [g]):
            c = shapely.get_coordinates(part) * (KX, KY)
            if len(c) > 1:
                segs.append(np.stack([c[:-1], c[1:]], 1)); no.append(np.full(len(c) - 1, n))
    a, b = shapely.STRtree(shapely.linestrings(np.concatenate(segs))).query_nearest(shapely.points(xy * (KX, KY)), max_distance=within, all_matches=False)
    out = np.full(len(xy), -1)
    out[a] = np.concatenate(no)[b]
    return out


def outside_san_juan(feats):
    north = box(-126.5, WA_SOUTH, -122, 49.1).difference(SAN_JUAN)
    return [dict(geometry=shapely.geometry.mapping(x)) for f in dissolved(feats) for x in [shape(f['geometry']).intersection(north)] if x.area]


sz, bs = wa('shorezone'), wa('shore-types')
xy, mi, unit = pieces(sz)
keep = (xy[:, 1] >= WA_SOUTH) & ~shapely.contains_xy(SAN_JUAN, xy[:, 0], xy[:, 1])
xy, mi, unit = xy[keep], mi[keep], unit[keep]
form = np.array([f['properties']['Shoretype'] for f in bs] + [''])[nearest(xy, bs)]   # '' where Beach Strategies has none: the outer coast
sz_type = np.array([f['properties']['BC_NAME'] or '' for f in sz])[unit]
grass = {f['properties']['UNIT_ID'] for f in wa('eelgrass') if f['properties']['EELGRASS'] in ('PATCHY', 'CONTINUOUS')}
has_grass = np.array([f['properties']['UNIT_ID'] in grass for f in sz])[unit]
spawn = nearest(xy, wa('smelt') + wa('sand-lance')) >= 0


def along(pick):
    cells = {}
    for iy, ix, v in zip(np.floor(xy[pick, 1] / DLAT).astype(int).tolist(), np.floor(xy[pick, 0] / DLON).astype(int).tolist(), mi[pick].tolist()):
        cells[f'{iy},{ix}'] = cells.get(f'{iy},{ix}', 0) + v
    return cells


# Codes checked against Friends' own types where both cover San Juan County (NAD-B = rocky, AS = barrier beach, NAD-LE = embayment)
WA_FORMS = [('feeder', 'Feeder bluffs', ('FBE', 'FB', 'FB-T')), ('transport', 'Transport zones', ('TZ',)), ('barrier', 'Barrier beaches', ('AS',)),
            ('pocket', 'Pocket beaches', ('PB', 'PB-AR')), ('embayment', 'Embayments and river deltas', ('NAD-LE', 'NAD-D')),
            ('rocky', 'Rocky shoreline', ('NAD-B',)), ('artificial', 'Artificial shoreline', ('NAD-AR',))]


def coast_type(name):
    if ' with ' in name:
        return 'rock-beach'
    for i, words in (('rock', ('Rock',)), ('made', ('Man-made',)), ('mud', ('Mud',)), ('marsh', ('Organics',)), ('gravel', ('Gravel', 'Sand and gravel')), ('sand', ('Sand',))):
        if name.startswith(words):
            return i
    return 'other'


kind = np.array([coast_type(f['properties']['BC_NAME'] or '') for f in sz])[unit]
WA_COAST = [('rock', 'Rock cliffs and platforms'), ('rock-beach', 'Rock with beaches'), ('gravel', 'Gravel, and sand and gravel'), ('sand', 'Sand beaches and flats'),
            ('mud', 'Mud flats'), ('marsh', 'Marshes and fine sediment'), ('made', 'Man-made shoreline')]
wa_groups = [g for g in [
    ('wa-kelp', 'habitat', 'Floating kelp beds', 'water', 'acres', areas(outside_san_juan(wa('kelp')))),
    ('wa-eelgrass', 'habitat', 'Shoreline with eelgrass', 'water', 'miles', along(has_grass)),
    ('wa-herring', 'habitat', 'Herring spawning grounds', 'water', 'acres', areas(outside_san_juan(wa('herring')))),
    ('wa-forage', 'habitat', 'Smelt and sand lance spawning beaches (documented)', 'shore', 'miles', along(spawn)),
    ('wa-shore-all', 'form', 'All shoreline', 'shore', 'miles', along(slice(None))),
    *((f'wa-form-{i}', 'form', n, 'shore', 'miles', along(np.isin(form, codes))) for i, n, codes in WA_FORMS),
    *((f'wa-coast-{i}', 'coast', n, 'shore', 'miles', along((form == '') & (kind == i))) for i, n in WA_COAST),
] if g[5]]
# Washington = San Juan County (Friends) + the rest (state layers, cut at the county line)
IN_SJC = {g[0]: g for g in groups}
for g in wa_groups:
    mine = IN_SJC.get({'wa-forage': 'forage-doc'}.get(g[0], g[0][3:]))
    if mine:
        assert mine[3:5] == g[3:5], g[0]
        for c, x in mine[5].items():
            g[5][c] = g[5].get(c, 0) + x
out = [dict(id=i, region=r, section=s, name=n, how=h, unit=u, total=round(sum(c.values()), 3), cells={k: round(v, 5) for k, v in c.items()})
       for r, gs in (('sjc', groups), ('wa', wa_groups), ('bc', bc_groups)) for i, s, n, h, u, c in gs]
json.dump(out, open(os.path.join(ROOT, 'data/spillrisk/impact/shoreline.json'), 'w'), separators=(',', ':'))

# check against the layers' own lengths and areas (Friends' Shape_* and LENGTH fields are in feet)
FT = 5280
src = {'kelp': sum(f['properties']['acres'] for f in load('friends-bull-kelp-patches.geojson')),
       'eelgrass': sum(f['properties']['LENGTH'] for f in load('friends-deepwater-eelgrass.geojson')) / FT,
       'shore-all': sum(f['properties']['Shape_Length'] for f in geo) / FT,
       'forage-pot': sum(f['properties']['Shape_Length'] for f in load('friends-potential-forage-spawning.json')) / FT,
       'herring': sum(f['properties']['Shape_Area'] for f in load('friends-herring-spawning.json')) / 43560,
       # B.C. sources: the whole features, so slightly more than the part inside the box
       'bc-kelp': sum(f['properties']['FEATURE_AREA_SQM'] for f in bc('kelp')) / ACRE,
       'bc-herring': sum(f['properties']['FEATURE_LENGTH_M'] for f in bc('herring')) / MI,
       'bc-shore-all': sum(f['properties']['FEATURE_LENGTH_M'] for f in units) / MI}
for g in out:
    print(f"{g['id']:15} {g['total']:9.1f} {g['unit']:6} {len(g['cells']):5} cells" + (f"   source {src[g['id']]:.1f}" if g['id'] in src else ''))
print('fish shoreline, all levels', round(sum(lines(fish).values()), 1), 'source', round(sum(f['properties']['Length_km'] for f in fish) * 1000 / MI, 1))
typed = sum(g['total'] for g in out if g['id'].startswith(('wa-form-', 'wa-coast-')))
print(f"Washington shoreline with a type: {typed:.1f} mi of {mi.sum() + sum(IN_SJC['shore-all'][5].values()):.1f}; no type: {sorted(set(sz_type[(form == '') & (kind == 'other')]))}")
