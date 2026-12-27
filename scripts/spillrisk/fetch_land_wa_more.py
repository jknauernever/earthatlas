"""Spill scenarios: water systems, fire stations, roads, ferries and shellfish growing areas in Washington (Josh 2026-12-27). All public services.

  water      drinking water systems, one point each, approximate  Washington State Department of Health   (contacts, phones and emails are never asked for)
  fire       fire and ambulance stations                          U.S. Geological Survey, National Structures Dataset
  roads      roads near shores oil reached in any test            U.S. Census Bureau, TIGER
  ferries    ferry terminals, public and private                  Washington State Department of Transportation   ("for planning use only")
  shellfish  commercial shellfish growing areas, with their class  Washington State Department of Health

usage: python3 -I scripts/spillrisk/fetch_land_wa_more.py     (standard library only)     out: data/spillrisk/land/raw/wa-more/*.geojson
"""
import concurrent.futures as cf, glob, json, os, time, urllib.parse as up, urllib.request as ur
from math import floor
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
OUT = os.path.join(ROOT, 'data/spillrisk/land/raw/wa-more')
DOH = 'https://services8.arcgis.com/rGGrs6HCnw87OFOT/arcgis/rest/services/'
TIGER = 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Transportation/MapServer/'
AREA, REACH = (-125, 46.95, -121.9, 49.05), 0.055


def ask(url, box, fields, where='1=1', **more):
    out = []
    while True:
        q = up.urlencode(dict(where=where, geometry=','.join(map(str, box)), geometryType='esriGeometryEnvelope', inSR=4326, outSR=4326, outFields=fields, geometryPrecision=5, resultOffset=len(out), f='geojson', **more)).encode()
        for k in range(4):
            try:
                d = json.loads(ur.urlopen(ur.Request(url + '/query', data=q, headers={'User-Agent': 'Mozilla/5.0'}), timeout=80).read())
                if 'features' in d: break
                err = d
            except OSError as e: err = e
            time.sleep(2 * (k + 1))
        else: raise SystemExit(f'gave up: {err} {url}')
        out += d['features']
        if not d['features'] or not (d.get('exceededTransferLimit') or (d.get('properties') or {}).get('exceededTransferLimit')): return out


def roads():
    near = set()
    for f in glob.glob(os.path.join(ROOT, 'public/spillrisk-data/v2/*--*.json')):
        c = json.load(open(f)).get('coast')
        if c:
            for i, j in zip(c['cells'][::2], c['cells'][1::2]):
                la, lo = (i + .5) * c['dlat'], (j + .5) * c['dlon']
                near |= {(floor((la + dy) * 5), floor((lo + dx) * 5)) for dy in (-REACH, 0, REACH) for dx in (-REACH * 1.5, 0, REACH * 1.5)}
    jobs = [(layer, (x / 5, y / 5, (x + 1) / 5, (y + 1) / 5)) for y, x in sorted(near) if 47 * 5 - 1 <= y < 49.1 * 5 and x >= -626 for layer in (2, 6, 8)]
    with cf.ThreadPoolExecutor(6) as ex:
        got = {f['properties']['OID']: f for fs in ex.map(lambda j: ask(TIGER + str(j[0]), j[1], 'OID,MTFCC'), jobs) for f in fs if f['geometry']}
    return list(got.values())


JOBS = dict(
    water=lambda: ask(DOH + 'Drinking_Water_Systems/FeatureServer/0', AREA, 'PwsId,WS_Grp,WS_Status,County', orderByFields='OBJECTID'),
    fire=lambda: ask('https://carto.nationalmap.gov/arcgis/rest/services/structures/MapServer/16', AREA, 'name,city', "state='WA'"),
    ferries=lambda: ask('https://data.wsdot.wa.gov/arcgis/rest/services/Shared/FerryRoutes/MapServer/0', AREA, 'Display,Owner'),
    shellfish=lambda: ask(DOH + 'Commercial_Shellfish_Growing_Areas/FeatureServer/0', AREA, 'OBJECTID,NAME,CLASS,Region,ACRES', orderByFields='OBJECTID'),
    roads=roads)
if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    with cf.ThreadPoolExecutor(5) as ex:
        for name, r in {n: ex.submit(f) for n, f in JOBS.items()}.items():
            fs = r.result()
            json.dump(dict(type='FeatureCollection', features=fs), open(os.path.join(OUT, f'{name}.geojson'), 'w'), separators=(',', ':'))
            print(name, len(fs), flush=True)
