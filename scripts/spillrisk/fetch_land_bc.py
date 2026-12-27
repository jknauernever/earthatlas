"""Spill scenarios: what is on land in B.C. near shores oil reached in any test (Josh 2026-12-27). All open data.

  areas     2021 census dissemination areas (400 to 700 people each)   Statistics Canada   Open Government Licence - Canada
  homes     private dwellings in each (census profile, characteristic 4)  Statistics Canada   same
  roads     2021 road network, local streets and roads (ranks 4 and 5)  Statistics Canada   same; only to place the homes inside an area
  green     local and regional parks                                    B.C. government     Open Government Licence - British Columbia
  ferry     ferry terminals                                             B.C. government     same
Provincial and national parks are already here (fetch_protected.py).

usage: python3 -I scripts/spillrisk/fetch_land_bc.py [areas|homes|roads|places]     (standard library only; areas first, then the rest can run side by side)     out: data/spillrisk/land/raw/bc/*.json
"""
import concurrent.futures as cf, glob, json, os, sys, time, urllib.parse as up, urllib.request as ur
from math import floor
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
OUT = os.path.join(ROOT, 'data/spillrisk/land/raw/bc')
GEO = 'https://geo.statcan.gc.ca/geo_wa/rest/services/2021/'
WDS = 'https://api.statcan.gc.ca/census-recensement/profile/sdmx/rest/data/STC_CP,DF_DA/A5.'
WFS = 'https://openmaps.gov.bc.ca/geo/pub/wfs?'
REACH = 0.055


def get(url, accept='*/*'):
    for k in range(4):
        try: return ur.urlopen(ur.Request(url, headers={'User-Agent': 'Mozilla/5.0', 'Accept': accept}), timeout=100).read()
        except OSError as e:
            if k == 3: raise SystemExit(f'gave up: {e} {url[:160]}')
            time.sleep(2 * (k + 1))


def esri(layer, box, fields, off):
    out, at = [], 0
    while True:
        d = json.loads(get(GEO + layer + '/query?' + up.urlencode(dict(where='1=1', geometry=','.join(map(str, box)), geometryType='esriGeometryEnvelope', inSR=4326, outSR=4326, outFields=fields,
                                                                      geometryPrecision=5, maxAllowableOffset=off, resultOffset=at, f='geojson'))))
        if 'features' not in d: raise SystemExit(str(d)[:300])
        out += d['features']; at += len(d['features'])
        if not d['features'] or not (d.get('exceededTransferLimit') or (d.get('properties') or {}).get('exceededTransferLimit')): return out


def save(name, d):
    json.dump(d, open(os.path.join(OUT, name + '.json'), 'w'), separators=(',', ':')); print(name, len(d), flush=True)


have = lambda name: os.path.exists(os.path.join(OUT, name + '.json'))
load = lambda name: json.load(open(os.path.join(OUT, name + '.json')))


def bounds(g):
    pts = [p for poly in (g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]) for p in poly[0]]
    x, y = [p[0] for p in pts], [p[1] for p in pts]
    return min(x), min(y), max(x), max(y)


os.makedirs(OUT, exist_ok=True)
near = set()
for f in glob.glob(os.path.join(ROOT, 'public/spillrisk-data/v2/*--*.json')):
    c = json.load(open(f)).get('coast')
    if c:
        for i, j in zip(c['cells'][::2], c['cells'][1::2]):
            la, lo = (i + .5) * c['dlat'], (j + .5) * c['dlon']
            near |= {(floor((la + dy) * 10), floor((lo + dx) * 10)) for dy in (-REACH, 0, REACH) for dx in (-REACH * 1.5, 0, REACH * 1.5)}
near = sorted(b for b in near if b[0] >= 482)
box = lambda b: (b[1] / 10, b[0] / 10, (b[1] + 1) / 10, (b[0] + 1) / 10)
part = sys.argv[1]
with cf.ThreadPoolExecutor(6) as ex:
    if part == 'areas':
        das = {f['properties']['DAUID']: f for fs in ex.map(lambda b: esri('Cartographic_boundary_files/MapServer/12', box(b), 'DAUID,DGUID,PRUID', 0.0001), near) for f in fs if f['properties']['PRUID'] == '59'}
        save('areas', list(das.values()))
    if part == 'homes':
        ids = sorted(f['properties']['DGUID'] for f in load('areas'))
        def want(i):   # saved as it goes: the census service is slow at times
            if not have(f'homes-{i}'):
                ls = [l.split(',') for l in get(WDS + '+'.join(ids[i:i + 100]) + '.1.4.1', 'text/csv').decode().splitlines()]
                r, v = ls[0].index('REF_AREA'), ls[0].index('OBS_VALUE')
                save(f'homes-{i}', {l[r][-8:]: float(l[v]) for l in ls[1:] if l[v]})
            return load(f'homes-{i}')
        homes = {}
        for d in ex.map(want, range(0, len(ids), 100)): homes.update(d)
        save('homes', homes)
    if part == 'roads':
        wide = set(near)
        for f in load('areas'):
            x0, y0, x1, y1 = bounds(f['geometry'])
            if (x1 - x0) * (y1 - y0) < 0.5: wide |= {(i, j) for i in range(floor(y0 * 10), floor(y1 * 10) + 1) for j in range(floor(x0 * 10), floor(x1 * 10) + 1)}
        jobs = [(r, b) for r in (3, 4) for b in sorted(wide)]
        roads = {f['properties']['NGD_UID']: f['geometry']['coordinates'] for fs in ex.map(lambda j: esri(f'Road_Network_File/MapServer/{j[0]}', box(j[1]), 'NGD_UID', 0.0003), jobs) for f in fs if f['geometry']}
        save('roads', list(roads.values()))
    if part == 'places':
        for name, t in (('green', 'WHSE_BASEMAPPING.GBA_LOCAL_REG_GREENSPACES_SP'), ('ferry', 'WHSE_IMAGERY_AND_BASE_MAPS.GSR_FERRY_TERMINALS_SV')):
            d = json.loads(get(WFS + up.urlencode(dict(service='WFS', version='2.0.0', request='GetFeature', typeNames='pub:' + t, srsName='EPSG:4326', outputFormat='application/json', bbox='-126.4,48.2,-122.7,49.75,EPSG:4326'))))
            if len(d['features']) < d['numberMatched']: raise SystemExit(f'{name}: only {len(d["features"])} of {d["numberMatched"]}')
            save(name, d['features'])
