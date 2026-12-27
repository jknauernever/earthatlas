"""Spill scenarios: what is on land near the shore, San Juan County (Josh 2026-12-27: "On land", two bands).

  homes      parcels the Assessor lists as residential with a building on them, at the lot's largest building; one per parcel number
  value      land + building value of every parcel that is not tax-exempt, $ million; same place; one per parcel number (a parcel number
             can have several shapes, each carrying the full value: adding shapes would count it more than once)
  parks      acres of public and trust land managed for nature or nature and other uses (PAD-US 4.1, GAP 1-3, no easements)
  roads      miles of road, public and private
  water      public water systems in use, at their sources in use
  sea-water  the ones among them that take water from the sea
  fire, ferry   fire stations; state ferry landings

inputs: data/shoreline/raw/{parcels,buildings}.geojson (scripts/shoreline/fetch-county.mjs), scripts/bake-risks/raw/road-centerlines.geojson,
        data/spillrisk/impact/padus.geojson, data/spillrisk/land/raw/*.geojson (San Juan County GIS)
usage:  data/spillrisk/env/bin/python -I scripts/spillrisk/prep_land.py
out:    data/spillrisk/impact/land.json   [{id, name, unit, total, items: [[lon, lat, value, key], ...]}]; items sharing a key count once
"""
import json, os
import numpy as np
import shapely
from shapely.geometry import shape
from shapely.validation import make_valid

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
read = lambda p: [f for f in json.load(open(os.path.join(ROOT, p)))['features'] if f['geometry']]
MI, ACRE, KY = 1609.344, 4046.8564224, 111200.0
KX = 111320.0 * np.cos(np.radians(48.57)) * 1.0017
usd = lambda p, k: int((p[k] or '0').strip() or 0)
county = shape(read('data/spillrisk/wa/raw/san-juan-county.geojson')[0]['geometry'])
shapely.prepare(county)
inside = lambda x, y: bool(shapely.contains_xy(county, x, y))

biggest = {}
for f in read('data/shoreline/raw/buildings.geojson'):
    pin, a = (f['properties']['PIN'] or '').strip(), f['properties']['Sq_Ft'] or 0
    if pin and a > biggest.get(pin, (0,))[0]:
        c = shape(f['geometry']).centroid
        biggest[pin] = (a, c.x, c.y)
lots = {}
for f in read('data/shoreline/raw/parcels.geojson'):
    pin, g = (f['properties']['PIN'] or '').strip(), shape(f['geometry'])
    if pin and (pin not in lots or g.area > lots[pin][1].area):
        lots[pin] = (f['properties'], g)
homes, value, off = [], [], 0
for pin, (p, g) in lots.items():
    if pin in biggest:
        x, y = biggest[pin][1:]
    else:
        q = make_valid(g).representative_point(); x, y = q.x, q.y; off += 1
    code = (p['Use_Code'] or '').strip()
    if code[:1] == '1' and code != '1801' and usd(p, 'Bldg_Value') > 0:   # 1801 = nothing on it to live in
        homes.append([x, y, 1, pin])
    if (p['Tax_Status'] or '').strip() != 'EX':
        v = usd(p, 'Land_Value') + usd(p, 'Bldg_Value')
        if v:
            value.append([x, y, v / 1e6, pin])

land = [make_valid(shape(f['geometry'])) for f in read('data/spillrisk/impact/padus.geojson') if f['properties']['FeatClass'] in ('Fee', 'Designation')
        and f['properties']['GAP_Sts'] in '123' and f['properties']['Des_Tp'] != 'OCS' and f['properties']['Unit_Nm'] != 'San Juan Islands National Monument']
land = shapely.unary_union([g for g in land if g.intersects(county)])
# only what is dry: the county's own parcels outline the islands, tidelands left out by the shoreline types' land
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from prep_protected import model_land
dry = shapely.unary_union(model_land(county))
land = land.intersection(county).intersection(dry)
parks, step = [], 100.0
x0, y0, x1, y1 = land.bounds
shapely.prepare(land)
xs, ys = np.arange(x0, x1, step / KX), np.arange(y0, y1, step / KY)
X, Y = np.meshgrid(xs, ys)
hit = shapely.contains_xy(land, X, Y)
acres = land.area * KX * KY / ACRE
parks = [[float(x), float(y), acres / hit.sum(), i] for i, (x, y) in enumerate(zip(X[hit], Y[hit]))]

roads = []
for f in read('scripts/bake-risks/raw/road-centerlines.geojson'):
    c, i = shapely.get_coordinates(shapely.segmentize(shapely.get_parts(np.array([shape(f['geometry'])])), 0.0015), return_index=True)
    ok = i[1:] == i[:-1]
    m, d = ((c[1:] + c[:-1]) / 2)[ok], np.diff(c, axis=0)[ok]
    roads += [[float(a), float(b), float(v), len(roads) + k] for k, ((a, b), v) in enumerate(zip(m, np.hypot(d[:, 0] * KX, d[:, 1] * KY) / MI))]

at = lambda f: f['geometry']['coordinates'][:2]
src = [f for f in read('data/spillrisk/land/raw/water-sources.geojson') if f['properties']['PwsStatusI'] == f['properties']['SrcStatusI'] == 'A']
water = [[*at(f), 1, f['properties']['PwsId']] for f in src]
sea = [[*at(f), 1, f['properties']['PwsId']] for f in src if f['properties']['SrcType'] == 'SE']
fire = [[*at(f), 1, i] for i, f in enumerate(read('data/spillrisk/land/raw/fire-stations.geojson'))]
ferry = [[*at(f), 1, i] for i, f in enumerate(read('data/spillrisk/land/raw/ferry-landings.geojson'))]

out = []
for i, name, unit, items in [('homes', 'Homes', 'homes', homes), ('value', 'Property value', 'musd', value), ('parks', 'Parks and preserves', 'acres', parks), ('roads', 'Roads', 'miles', roads),
                             ('water', 'Public water systems', 'count', water), ('sea-water', 'Water systems that use seawater', 'count', sea), ('fire', 'Fire stations', 'count', fire), ('ferry', 'State ferry landings', 'count', ferry)]:
    n0 = len(items)
    items = [t for t in items if inside(t[0], t[1])]
    total = sum({t[3]: t[2] for t in items}.values())
    out.append(dict(id=i, name=name, unit=unit, total=round(total, 1), items=[[round(t[0], 5), round(t[1], 5), round(t[2], 5), t[3]] for t in items]))
    print(f'{i:10} {len(items):6} items ({n0 - len(items)} outside the county), total {total:,.1f} {unit}')
print('parcels without a building shape:', off, 'of', len(lots))
json.dump(out, open(os.path.join(ROOT, 'data/spillrisk/impact/land.json'), 'w'), separators=(',', ':'))
