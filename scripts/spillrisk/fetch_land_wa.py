"""Spill scenarios: Washington tax parcels near shores oil reached in any test (Josh 2026-12-27: homes and property value beyond San Juan County).

Washington State Current Parcels, WaTech, open data: https://geo.wa.gov/datasets/wa-geoservices::current-parcels
One small query per 0.1-degree box with oiled shore in it or beside it; attributes and the middle of the lot only, no shapes. Boxes already saved are skipped.
No owner names (the open copy has none). usage: python3 -I scripts/spillrisk/fetch_land_wa.py [--limit N]
out: data/spillrisk/land/raw/wa/<box>.json   [[lon, lat, county, parcel, use code, land $, building $, lot area], ...]
"""
import argparse, concurrent.futures as cf, glob, json, os, time, urllib.parse as up, urllib.request as ur
from math import floor
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
URL = 'https://services.arcgis.com/jsIt88o09Q0r1j8h/arcgis/rest/services/Current_Parcels/FeatureServer/0/query'
OUT = os.path.join(ROOT, 'data/spillrisk/land/raw/wa')
REACH = 0.055   # degrees; more than 2.6 miles north-south, and 0.055*1.5 east-west


def boxes():
    s = set()
    for f in glob.glob(os.path.join(ROOT, 'public/spillrisk-data/v2/*--*.json')):
        c = json.load(open(f)).get('coast')
        if not c: continue
        x = c['cells']
        for i, j in zip(x[::2], x[1::2]):
            la, lo = (i + .5) * c['dlat'], (j + .5) * c['dlon']
            s |= {(floor((la + dy) * 10), floor((lo + dx) * 10)) for dy in (-REACH, 0, REACH) for dx in (-REACH * 1.5, 0, REACH * 1.5)}
    return sorted(b for b in s if b[0] < 491 and b[1] >= -1250)   # Washington: south of 49.1 N, east of 125 W


def ask(q):
    for k in range(5):
        try:
            r = json.load(ur.urlopen(ur.Request(URL, data=up.urlencode(q).encode(), headers={'User-Agent': 'Mozilla/5.0'}), timeout=90))
            if 'error' not in r: return r
            err = r['error']
        except Exception as e: err = e
        time.sleep(2 * (k + 1))
    raise SystemExit(f'gave up: {err}')


def one(b):
    path = os.path.join(OUT, f'{b[0]}_{b[1]}.json')
    if os.path.exists(path): return 0, 0
    rows, at, calls = [], 0, 0
    while True:
        r = ask(dict(where="FIPS_NR<>'055' AND (VALUE_LAND>0 OR VALUE_BLDG>0)", geometry=f'{b[1]/10},{b[0]/10},{(b[1]+1)/10},{(b[0]+1)/10}', geometryType='esriGeometryEnvelope', inSR=4326, outSR=4326,
                     outFields='FIPS_NR,PARCEL_ID_NR,LANDUSE_CD,VALUE_LAND,VALUE_BLDG,Shape__Area', returnGeometry='false', returnCentroid='true', orderByFields='OBJECTID', resultOffset=at, resultRecordCount=2000, f='json'))
        calls += 1
        for f in r['features']:
            a, c = f['attributes'], f.get('centroid')
            if c: rows.append([round(c['x'], 5), round(c['y'], 5), a['FIPS_NR'], a['PARCEL_ID_NR'], a['LANDUSE_CD'], a['VALUE_LAND'] or 0, a['VALUE_BLDG'] or 0, round(a['Shape__Area'] or 0)])
        at += len(r['features'])
        if not r.get('exceededTransferLimit') or not r['features']: break
    json.dump(rows, open(path + '.part', 'w'), separators=(',', ':')); os.replace(path + '.part', path)
    return calls, len(rows)


ap = argparse.ArgumentParser(); ap.add_argument('--limit', type=int); a = ap.parse_args()
os.makedirs(OUT, exist_ok=True)
B = boxes()[:a.limit]
with cf.ThreadPoolExecutor(5) as ex: got = list(ex.map(one, B))
print(len(B), 'boxes,', sum(g[0] for g in got), 'calls,', sum(g[1] for g in got), 'parcels')
