"""The habitat shapes behind /spillrisk's counts, as map tiles: opening a habitat lights up its shapes on the map (Josh 2026-12-27).
Same inputs and same rules as prep_shoreline.py and prep_protected.py (their own code is run here), so what lights up is what is counted.
One tile layer per habitat (the theme ids in src/spillrisk/impactDesigns/model.jsx).
Also what is on land (the places prep_land.py and prep_land_more.py count). Homes, property values and roads are large, so they get a file of their own.
B.C. homes are known by neighborhood only: they are counted, never drawn.

usage: data/spillrisk/env/bin/python -I scripts/spillrisk/build_habitat_shapes.py <version> [salish-habitats | salish-land]
out:   data/national/salish-habitats/build/<version>/tiles.pmtiles   served by api/national-tiles?d=salish-habitats
       data/national/salish-land/build/<version>/tiles.pmtiles       homes, value, roads
"""
import json, os, subprocess, sys, importlib.util
import numpy as np, shapely
from shapely.geometry import shape, mapping

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.join(HERE, '..', '..')
src = open(os.path.join(HERE, 'prep_shoreline.py')).read()
P = {'__file__': os.path.join(HERE, 'prep_shoreline.py'), '__name__': 'shapes'}
exec(compile(src.split('# Codes checked against')[0], 'prep_shoreline.py', 'exec'), P)   # its inputs and helpers, without writing its output
spec = importlib.util.spec_from_file_location('prot', os.path.join(HERE, 'prep_protected.py')); Q = importlib.util.module_from_spec(spec); spec.loader.exec_module(Q)

G = lambda feats: [shape(f['geometry']) for f in feats]
load, bc, wa = P['load'], P['bc'], P['wa']


def runs(xy):
    """~10 m pieces (their midpoints, in order along each line) joined back into lines"""
    xy = np.asarray(xy); k = Q.KX, Q.KY
    cut = np.flatnonzero(np.hypot(*(np.diff(xy, axis=0) * k).T) > 30) + 1
    return [shapely.LineString(c if len(c) > 1 else np.vstack([c, c + 4e-5])) for c in np.split(xy, cut)]


xy, clean = P['xy'], shapely.make_valid
themes = {
    'kelp': G(load('friends-bull-kelp-patches.geojson')) + G(P['outside_san_juan'](wa('kelp'))) + G(P['dissolved'](bc('kelp'))),
    'eelgrass': G(load('friends-deepwater-eelgrass.geojson')) + runs(xy[P['has_grass']])
        + G([f for f in P['units'] if f['properties']['PHYIDENT'] in P['zos']]) + G(P['dissolved']([f for f in bc('eelgrass-beds') if f['properties']['presence'] == 'Y'])),
    'herring': G(load('friends-herring-spawning.json')) + G(P['outside_san_juan'](wa('herring'))) + G(bc('herring')),
    'salmon': G([f for f in P['fish'] if P['hrm'](f, 'Ck') > 0.214912 + 5e-6]),
    'beach': G(load('friends-documented-forage-spawning.json')) + runs(xy[P['spawn']]),
    'shore': G(P['geo']) + runs(xy) + G(P['units']),
}
us = shapely.unary_union(Q.shapes('orca-us')).intersection(Q.US_BOX)
ca = shapely.unary_union(Q.shapes('orca-ca')).intersection(Q.CA_BOX); orca = us.union(ca)
# The two countries' maps leave a sliver along the border (9 of 7,401 square miles) that looked like a ship lane: closed here, for drawing only.
themes['orca'] = [orca.union(orca.buffer(0.005).buffer(-0.005).intersection(us.buffer(0.005)).intersection(ca.buffer(0.005)))]
themes['shellfish'] = [clean(shape(f['geometry'])).intersection(Q.US_BOX) for f in Q.read('data/spillrisk/land/raw/wa-more/shellfish.geojson') if f['properties']['CLASS'] in ('Approved', 'Conditional')]
land = Q.pad(False)
themes['protected'] = (runs(Q.near_protected(themes['shore'][:len(P['geo'])], land, shapely.box(-126.5, 47, -122, 49.1))[0])
    + runs(Q.near_protected(G(Q.read('data/spillrisk/wa/raw/shorezone.geojson')), land, Q.US_BOX, Q.county())[0])
    + runs(Q.near_protected(G(P['units']), Q.shapes('parks', 'wildlife', 'national'), Q.CA_BOX)[0]))

# --- on land ---
version, only = sys.argv[1], sys.argv[2:]; sys.argv = ['', 'wa']
L = {'__file__': os.path.join(HERE, 'prep_land_more.py'), '__name__': 'shapes'}
exec(compile(open(L['__file__']).read().split("if part == 'wa':")[0], 'prep_land_more.py', 'exec'), L)
J, reach, county = L['J'], L['reach'], L['county']
rows = {g['id']: g for f in ('land', 'land-wa', 'land-bc') for g in J(f'data/spillrisk/impact/{f}.json')}
names = {}
for f, key in (('fire-stations', 'DESCRIBE_'), ('ferry-landings', 'Island'), ('wa-more/fire', 'name'), ('wa-more/ferries', 'Display')):
    names |= {tuple(np.round(g['geometry']['coordinates'][:2], 5)): g['properties'][key] for g in J(f'data/spillrisk/land/raw/{f}.geojson')['features'] if g['geometry']}
names |= {tuple(np.round(g['geometry']['coordinates'][:2], 5)): g['properties']['TERMINAL_NAME'] for g in J('data/spillrisk/land/raw/bc/ferry.json')}


def spots(kind, *regions):
    """the counted places themselves, each once"""
    got = {(t[0], t[1]): t[2] for g in regions for t in rows[g + kind]['items']}
    return [(shapely.Point(p), {'n': names[p]} if names.get(p) else {'v': round(v, 2)} if kind == 'value' else {}) for p, v in got.items()]


for k in ('water', 'fire'): themes[k] = spots(k, '', 'wa-')
themes['ferry'] = spots('ferry', '', 'wa-', 'bc-'); themes['sea-water'] = spots('sea-water', '')
dry = shapely.unary_union(Q.model_land(shapely.box(-126.5, 47, -122, 49.61)))
us_parks = [clean(shape(f['geometry'])) for f in J('data/spillrisk/impact/padus.geojson')['features'] if f['geometry'] and f['properties']['FeatClass'] in ('Fee', 'Designation')
            and f['properties']['GAP_Sts'] in '123' and f['properties']['Des_Tp'] != 'OCS' and f['properties']['Unit_Nm'] != 'San Juan Islands National Monument']
ca_parks = G([f for f in J('data/spillrisk/land/raw/bc/green.json') if f['geometry']]) + Q.shapes('parks', 'wildlife', 'national')
themes['parks'] = []
for gs, ids in ((us_parks, ('parks', 'wa-parks')), (ca_parks, ('bc-parks',))):   # parks with counted acres in them, dry part only
    gs = [clean(g) for g in gs]; pts = shapely.points(np.array([t[:2] for i in ids for t in rows[i]['items']]))
    hit = np.unique(shapely.STRtree(pts).query(np.array(gs), predicate='intersects')[0])
    themes['parks'] += list(shapely.get_parts(shapely.unary_union([gs[i] for i in hit]).intersection(dry)))
near = lambda g: reach(*shapely.get_coordinates(g).T).any()
sj = G(J('scripts/bake-risks/raw/road-centerlines.geojson')['features'])
wa_roads = [shape(f['geometry']) for f in J('data/spillrisk/land/raw/wa-more/roads.geojson')['features'] if f['properties']['MTFCC'] in ('S1100', 'S1200', 'S1400', 'S1630', 'S1640', 'S1740')]
heavy = {'homes': spots('homes', '', 'wa-'), 'value': spots('value', '', 'wa-'), 'roads': sj + [g for g in wa_roads if not county.contains(g.centroid) and near(g)]}

box = shapely.box(-126.5, 47, -122, 49.61)
for name, layers, limits in (('salish-habitats', themes, ['-r1', '--no-tile-size-limit']), ('salish-land', heavy, ['-r1', '-M', '700000', '--drop-densest-as-needed'])):
    if len(only) and name not in only: continue
    out = os.path.join(ROOT, 'data/national', name, 'build', version); os.makedirs(out, exist_ok=True); args = []
    for t, gs in layers.items():
        path, n = os.path.join(out, t + '.geojsonl'), 0
        with open(path, 'w') as o:
            for g in gs:
                g, p0 = g if isinstance(g, tuple) else (g, {})
                g = clean(g) if g.geom_type.endswith('Polygon') else g
                if not g.intersects(box): continue
                for p in shapely.get_parts(g):
                    if p.geom_type != 'GeometryCollection' and (p.geom_type != 'Point' or t in ('water', 'fire', 'ferry', 'sea-water', 'homes', 'value')):
                        n += 1; o.write(json.dumps({'type': 'Feature', 'properties': p0, 'geometry': mapping(p)}) + '\n')
        print(f'{t:10} {n:7,} shapes', flush=True); args += ['-L', f'{t}:{path}']
    subprocess.run(['tippecanoe', '-q', '-f', '-o', os.path.join(out, 'tiles.pmtiles'), '-Z5', '-z13', '-S4', '--no-tiny-polygon-reduction', '--no-feature-limit', '-P', *limits, *args], check=True)
    for t in layers: os.remove(os.path.join(out, t + '.geojsonl'))
    print(name, round(os.path.getsize(os.path.join(out, 'tiles.pmtiles')) / 1e6, 1), 'MB of map tiles')
