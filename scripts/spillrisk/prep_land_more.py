"""Spill scenarios: what is on land near the shore beyond San Juan County (Josh 2026-12-27), for the Washington State and B.C. tabs.

Washington State = San Juan County's own rows (land.json) plus the rest of the state, so the two are never added on the page.
  wa-homes   state parcels with a residential use code (11 to 19) and a building value; a lot counts once, however many homes are on it
  wa-value   land + building value of every parcel except schools, government and parks (codes 67, 68, 76): the state copy does not mark tax-exempt land
  wa-parks   acres of dry public and trust land managed for nature or nature and other uses (PAD-US 4.1, GAP 1-3, no easements)
  wa-roads   miles of road, public and private (Census TIGER; no trails, walkways or parking lots)
  wa-water   public water systems in use (Department of Health groups A and B), one approximate point each
  wa-fire    fire and ambulance stations (U.S. Geological Survey)
  wa-ferry   ferry terminals, public and private (Department of Transportation)
B.C.
  bc-homes   private dwellings, 2021 census. Known per area of 400 to 700 people, so each area's homes are spread along its local roads
  bc-parks   acres of dry land in national, provincial, regional and local parks and reserves
  bc-ferry   ferry terminals, public and private

Only places within reach of a shore oil landed on in some test are kept, so totals are not region totals.
usage: data/spillrisk/env/bin/python -I scripts/spillrisk/prep_land_more.py {wa|bc}    out: data/spillrisk/impact/land-{wa,bc}.json   (land.json's shape)
"""
import glob, json, os, sys
import numpy as np
import shapely
from scipy.spatial import cKDTree
from shapely.geometry import shape
from shapely.validation import make_valid
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
D = lambda p: os.path.join(ROOT, p)
J = lambda p: json.load(open(D(p)))
KX, KY, ACRE = 111320.0 * np.cos(np.radians(48.57)) * 1.0017, 111200.0, 4046.8564224   # the same flat map as bake_scenarios.land_counts
part = sys.argv[1]
county = shape(J('data/spillrisk/wa/raw/san-juan-county.geojson')['features'][0]['geometry']); shapely.prepare(county)

shore = set()
for f in glob.glob(D('public/spillrisk-data/v2/*--*.json')):
    c = json.load(open(f)).get('coast')
    if c: dl = (c['dlat'], c['dlon']); shore |= set(zip(c['cells'][::2], c['cells'][1::2]))
s = np.array(sorted(shore), float)
tree = cKDTree(np.c_[(s[:, 1] + .5) * dl[1] * KX, (s[:, 0] + .5) * dl[0] * KY])
reach = lambda x, y: np.isfinite(tree.query(np.c_[np.asarray(x) * KX, np.asarray(y) * KY], distance_upper_bound=2.65 * 1609.344)[0])


def park_points(shapes, keep):
    """the middle of every dry ~100 m map square inside a park, with its acres"""
    z = np.load(D('data/spillrisk/impact/land_mask.npz')); st = float(z['step'])
    r, c = np.nonzero(z['land'])
    x = float(z['west']) + (c + .5) * st
    y = np.degrees(2 * np.arctan(np.exp(np.radians(float(z['top']) - (r + .5) * st))) - np.pi / 2)
    ok = reach(x, y); x, y = x[ok], y[ok]
    ok = keep(x, y); x, y = x[ok], y[ok]
    hit = np.unique(shapely.STRtree(shapes).query(shapely.points(x, y), predicate='intersects')[0])
    x, y = x[hit], y[hit]
    w = (st * 111320 * np.cos(np.radians(y))) ** 2 / ACRE   # Mercator squares are square on the ground
    return [[float(a), float(b), float(v), i] for i, (a, b, v) in enumerate(zip(x, y, w))]


if part == 'wa':
    lots = {}
    for f in glob.glob(D('data/spillrisk/land/raw/wa/*.json')):
        for r in json.load(open(f)):
            if r[3] not in lots or r[7] > lots[r[3]][7]: lots[r[3]] = r
    lots = list(lots.values()); ok = reach([r[0] for r in lots], [r[1] for r in lots])
    lots = [r for r, k in zip(lots, ok) if k]
    homes = [[r[0], r[1], 1, r[3]] for r in lots if r[4] and 11 <= r[4] <= 19 and r[6] > 0]
    value = [[r[0], r[1], (r[5] + r[6]) / 1e6, r[3]] for r in lots if r[4] not in (67, 68, 76)]
    pad = [f for f in J('data/spillrisk/impact/padus.geojson')['features'] if f['geometry'] and f['properties']['FeatClass'] in ('Fee', 'Designation') and f['properties']['GAP_Sts'] in '123'
           and f['properties']['Des_Tp'] != 'OCS' and f['properties']['Unit_Nm'] != 'San Juan Islands National Monument']
    parks = park_points([make_valid(shape(f['geometry'])) for f in pad], lambda x, y: ~shapely.contains_xy(county, x, y))
    sj = {g['id']: g['items'] for g in J('data/spillrisk/impact/land.json')}
    rows = [('homes', 'Homes', 'homes', homes), ('value', 'Property value', 'musd', value), ('parks', 'Parks and preserves', 'acres', parks)]
    more = lambda n: [f for f in J(f'data/spillrisk/land/raw/wa-more/{n}.geojson')['features'] if f['geometry']]
    def points(fs, key=None):   # outside the county and within reach
        c = np.array([f['geometry']['coordinates'][:2] for f in fs]); ok = reach(c[:, 0], c[:, 1]) & ~shapely.contains_xy(sj_near, c[:, 0], c[:, 1])
        return [[float(c[i, 0]), float(c[i, 1]), 1, fs[i]['properties'][key] if key else int(i)] for i in np.flatnonzero(ok)]
    sj_near = shapely.buffer(county, 0.003); shapely.prepare(sj_near)   # a station or dock drawn just off the county's outline is still the county's
    water = points([f for f in more('water') if f['properties']['WS_Status'] == 'Active' and f['properties']['WS_Grp'] in ('A', 'B') and f['properties']['County'] != 'SAN JUAN'], 'PwsId')
    fire, ferry = points(more('fire')), points([f for f in more('ferries') if f['properties']['Display'] not in ('Sidney', 'Swartz Bay', 'Tsawwassen', 'Victoria')])   # the list has the B.C. ends too
    KEEP = ('S1100', 'S1200', 'S1400', 'S1630', 'S1640', 'S1740')
    c, i = shapely.get_coordinates(shapely.segmentize(shapely.get_parts(np.array([shape(f['geometry']) for f in more('roads') if f['properties']['MTFCC'] in KEEP])), 0.0015), return_index=True)
    ok = i[1:] == i[:-1]; m, d = ((c[1:] + c[:-1]) / 2)[ok], np.diff(c, axis=0)[ok]
    ok = reach(m[:, 0], m[:, 1]) & ~shapely.contains_xy(county, m[:, 0], m[:, 1])
    mi = np.hypot(d[:, 0] * KX * np.cos(np.radians(m[:, 1])) / np.cos(np.radians(48.57)), d[:, 1] * KY)[ok] / 1609.344
    roads = [[float(a), float(b), float(v), k] for k, ((a, b), v) in enumerate(zip(m[ok], mi))]
    rows += [('roads', 'Roads', 'miles', roads), ('water', 'Public water systems', 'count', water), ('fire', 'Fire and ambulance stations', 'count', fire), ('ferry', 'Ferry terminals', 'count', ferry)]
    for k, _, _, it in rows: print(k, 'outside the county:', len(it)); it += [[t[0], t[1], t[2], f'sj{t[3]}'] for t in sj[k]]
else:
    area = [f for f in J('data/spillrisk/land/raw/bc/areas.json') if f['geometry']]
    count = J('data/spillrisk/land/raw/bc/homes.json')
    polys = np.array([make_valid(shape(f['geometry'])) for f in area]); ids = [f['properties']['DAUID'] for f in area]
    parts = [np.array(l, float)[:, :2] for g in J('data/spillrisk/land/raw/bc/roads.json') for l in (g if isinstance(g[0][0], list) else [g])]
    c, i = shapely.get_coordinates(shapely.segmentize(shapely.linestrings(np.concatenate(parts), indices=np.repeat(np.arange(len(parts)), [len(q) for q in parts])), 0.0012), return_index=True)
    ok = i[1:] == i[:-1]; m, d = ((c[1:] + c[:-1]) / 2)[ok], np.diff(c, axis=0)[ok]; w = np.hypot(d[:, 0] * KX, d[:, 1] * KY)
    q, a = shapely.STRtree(polys).query(shapely.points(m), predicate='within')
    q, first = np.unique(q, return_index=True); a = a[first]
    miles = np.bincount(a, w[q], len(polys)); n = np.array([count.get(k, 0) for k in ids])
    x, y, v = m[q, 0], m[q, 1], w[q] / miles[a] * n[a]
    bare = np.flatnonzero((miles == 0) & (n > 0)); p = shapely.point_on_surface(polys[bare])
    print(f'{len(ids)} areas, {sum(k not in count for k in ids)} without a count, {n.sum():,.0f} homes; {len(bare)} areas with no local road ({n[bare].sum():,.0f} homes) put at one point')
    x, y, v = np.r_[x, shapely.get_x(p)], np.r_[y, shapely.get_y(p)], np.r_[v, n[bare]]
    ok = reach(x, y) & (v > 0)
    homes = [[float(a), float(b), float(c), k] for k, (a, b, c) in enumerate(zip(x[ok], y[ok], v[ok]))]
    g = [make_valid(shape(f['geometry'])) for f in J('data/spillrisk/land/raw/bc/green.json') if f['geometry']]
    g += [make_valid(shape(f['geometry'])) for k in ('parks', 'wildlife', 'national') for f in J(f'data/spillrisk/protected/raw/{k}.geojson')['features'] if f['geometry']]
    parks = park_points(g, lambda x, y: np.ones(len(x), bool))
    fr = [[*f['geometry']['coordinates'][:2], 1, k] for k, f in enumerate(J('data/spillrisk/land/raw/bc/ferry.json'))]
    ok = reach([t[0] for t in fr], [t[1] for t in fr]); ferry = [t for t, k in zip(fr, ok) if k]
    rows = [('homes', 'Homes', 'homes', homes), ('parks', 'Parks and preserves', 'acres', parks), ('ferry', 'Ferry terminals', 'count', ferry)]
out = []
for i, name, unit, it in rows:
    total = sum({t[3]: t[2] for t in it}.values())
    out.append(dict(id=f'{part}-{i}', name=name, unit=unit, total=round(total, 1), items=[[round(t[0], 5), round(t[1], 5), round(t[2], 5), t[3]] for t in it]))
    print(f'{part}-{i:7} {len(it):7} items, {total:,.0f} {unit} within reach')
json.dump(out, open(D(f'data/spillrisk/impact/land-{part}.json'), 'w'), separators=(',', ':'))
