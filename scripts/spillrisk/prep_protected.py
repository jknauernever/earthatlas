"""Spill scenarios: Southern Resident critical habitat and protected areas on the scenario grid, one method in all three regions.
Run after prep_shoreline.py's inputs are fetched, with fetch_protected.py's, and prep_impacts.py's padus.geojson.

  orca             acres of critical habitat: NOAA Fisheries (U.S.), Fisheries and Oceans Canada (B.C.)
  protected-shore  miles of shoreline within NEAR metres of protected land. PAD-US GAP status 1 to 3 (managed for nature, or for
                   nature and other uses; 4 = no known mandate, such as ball fields); B.C.'s parks, reserves and wildlife areas
  shellfish        acres of commercial shellfish growing area the state lists as open to harvest all year (Approved) or part of it
                   (Conditional), fetch_land_wa_more.py. Washington only
  protected-water  acres of PAD-US marine protected areas, without land. U.S. only
Washington includes San Juan County. Ends at 47 N and 49.61 N like the other layers.

usage: data/spillrisk/env/bin/python -I scripts/spillrisk/prep_protected.py
out:   data/spillrisk/impact/protected.json   (same shape as shoreline.json; bake_scenarios.py reads both)
"""
import json, math, os
from concurrent.futures import ProcessPoolExecutor
import numpy as np
import shapely
from shapely.geometry import shape, box
from shapely.validation import make_valid

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
D = lambda *p: os.path.join(ROOT, *p)
DLAT, DLON, MI, ACRE, M_LAT, NEAR = 0.005, 0.0075, 1609.344, 4046.8564224, 111200.0, 30
m_lon = lambda lat: 111320.0 * np.cos(np.radians(lat)) * 1.0017
KX, KY = float(m_lon(48.5)), M_LAT
US_BOX, CA_BOX = box(-126.5, 47.0, -122, 49.1), box(-126.21, 48.2, -122.7, 49.61)
read = lambda path: [f for f in json.load(open(D(path)))['features'] if f['geometry']]
shapes = lambda *names: [make_valid(shape(f['geometry'])) for n in names for f in read(f'data/spillrisk/protected/raw/{n}.geojson')]
county = lambda: shape(read('data/spillrisk/wa/raw/san-juan-county.geojson')[0]['geometry'])


def areas(g):
    """acres per cell, clipping by halves so a big outline is never cut against every cell"""
    cells = {}
    def go(g, y0, y1, x0, x1):
        if g.is_empty or not g.area:
            return
        if y1 - y0 == 1 and x1 - x0 == 1:
            cells[f'{y0},{x0}'] = float(g.area * M_LAT * m_lon((y0 + 0.5) * DLAT) / ACRE)
            return
        if y1 - y0 >= x1 - x0:
            m = (y0 + y1) // 2; parts = [(y0, m, x0, x1), (m, y1, x0, x1)]
        else:
            m = (x0 + x1) // 2; parts = [(y0, y1, x0, m), (y0, y1, m, x1)]
        for a, b, c, d in parts:
            go(shapely.clip_by_rect(g, c * DLON, a * DLAT, d * DLON, b * DLAT), a, b, c, d)
    x0, y0, x1, y1 = g.bounds
    go(g, math.floor(y0 / DLAT), math.floor(y1 / DLAT) + 1, math.floor(x0 / DLON), math.floor(x1 / DLON) + 1)
    return cells


def near_protected(lines, protected, inside=None, outside=None):
    """the ~10 m pieces of these lines within NEAR metres of the protected land: their midpoints and miles"""
    c, i = shapely.get_coordinates(shapely.segmentize(shapely.get_parts(np.array(lines)), 0.0001), return_index=True)
    ok = i[1:] == i[:-1]
    mid, d = ((c[1:] + c[:-1]) / 2)[ok], np.diff(c, axis=0)[ok]
    mi = np.hypot(d[:, 0] * m_lon(mid[:, 1]), d[:, 1] * M_LAT) / MI
    keep = shapely.contains_xy(inside, mid[:, 0], mid[:, 1])
    if outside is not None:
        keep &= ~shapely.contains_xy(outside, mid[:, 0], mid[:, 1])
    mid, mi = mid[keep], mi[keep]
    land = shapely.transform(shapely.get_parts(np.array(protected)), lambda q: q * (KX, KY))
    hit = np.unique(shapely.STRtree(land).query(shapely.points(mid * (KX, KY)), predicate='dwithin', distance=NEAR)[0])
    return mid[hit], mi[hit]


def touching(*a):
    """their miles per cell"""
    mid, mi = near_protected(*a)
    cells = {}
    for (x, y), v in zip(mid.tolist(), mi.tolist()):
        k = f'{math.floor(y / DLAT)},{math.floor(x / DLON)}'
        cells[k] = cells.get(k, 0) + v
    return cells


def model_land(area):
    """the model's coastline (land_bna.py: "polygon.ring" headers, ring 0 = land, others = inland water), only what lies in this area"""
    rings, it = {}, iter(open(D('data/spillrisk/forcing/salish_v6_land_osm.bna')))
    for head in it:
        name, _, n = head.rsplit(',', 2)
        ring = np.array([next(it).split(',') for _ in range(abs(int(n)))], float)
        if name != '"Map Bounds"' and len(ring) > 3:
            rings.setdefault(name.strip('"').split('.')[0], []).append(ring)
    return [make_valid(shapely.Polygon(r[0], r[1:])) for r in rings.values() if shapely.box(*r[0].min(0), *r[0].max(0)).intersects(area)]


def pad(marine):
    return [make_valid(shape(f['geometry'])) for f in read('data/spillrisk/impact/padus.geojson')
            if f['properties']['Des_Tp'] != 'OCS' and f['properties']['GAP_Sts'] in '123'
            and not (f['properties']['Des_Tp'] == 'NM' and f['properties']['Unit_Nm'] == 'San Juan Islands National Monument')   # an outline around the whole county; its parcels are BLM fee land
            and (f['properties']['FeatClass'] == 'Marine') == marine]


def orca():
    us = shapely.unary_union(shapes('orca-us')).intersection(US_BOX)
    ca = shapely.unary_union(shapes('orca-ca')).intersection(CA_BOX).difference(us)
    return {'orca': areas(us.intersection(county())), 'wa-orca': areas(us), 'bc-orca': areas(ca)}


def shore_us():
    land, sj = pad(False), county()
    mine = touching([shape(f['geometry']) for f in read('public/shoreline-data/friends-shoreline-geology.json')], land, box(-126.5, 47, -122, 49.1))
    rest = touching([shape(f['geometry']) for f in read('data/spillrisk/wa/raw/shorezone.geojson')], land, US_BOX, sj)
    for k, v in mine.items():
        rest[k] = rest.get(k, 0) + v
    return {'protected-shore': mine, 'wa-protected-shore': rest}


def shore_bc():
    units = {json.dumps(f['geometry']): f for f in read('data/spillrisk/bc/raw/shore-units.geojson') if f['properties']['REP_TYPE_NAME'] != '- NONE -'}
    return {'bc-protected-shore': touching([shape(f['geometry']) for f in units.values()], shapes('parks', 'wildlife', 'national'), CA_BOX)}


def water():
    m = shapely.unary_union(pad(True)).intersection(US_BOX)
    m = m.difference(shapely.unary_union(model_land(m)))
    return {'protected-water': areas(m.intersection(county())), 'wa-protected-water': areas(m)}


def shellfish():
    m = shapely.unary_union([make_valid(shape(f['geometry'])) for f in read('data/spillrisk/land/raw/wa-more/shellfish.geojson') if f['properties']['CLASS'] in ('Approved', 'Conditional')]).intersection(US_BOX)
    return {'shellfish': areas(m.intersection(county())), 'wa-shellfish': areas(m)}


NAMES = {'shellfish': ('Shellfish growing areas open to harvest', 'water', 'acres'), 'orca': ('Southern Resident killer whale critical habitat', 'water', 'acres'), 'protected-shore': ('Protected shoreline', 'shore', 'miles'),
         'protected-water': ('Marine protected areas', 'water', 'acres')}
if __name__ == '__main__':
    with ProcessPoolExecutor(4) as ex:
        got = {k: v for job in [ex.submit(f) for f in (orca, shore_us, shore_bc, water, shellfish)] for k, v in job.result().items()}
    out = []
    for i, cells in got.items():
        region = i[:2] if i[:3] in ('wa-', 'bc-') else 'sjc'
        n, how, unit = NAMES[i if region == 'sjc' else i[3:]]
        out.append(dict(id=i, region=region, section='protected', name=n, how=how, unit=unit, total=round(sum(cells.values()), 3), cells={k: round(v, 5) for k, v in cells.items()}))
        print(f'{i:20} {out[-1]["total"]:12.1f} {unit}, {len(cells)} cells')
    json.dump(out, open(D('data/spillrisk/impact/protected.json'), 'w'), separators=(',', ':'))
