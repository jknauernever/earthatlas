"""Spill scenarios: San Juan County street addresses for the map up close (house numbers and the lot readout).

From the county's address points (data/shoreline/raw/addresses.geojson, scripts for /shoreline fetch it): number, street, place, parcel.
No names of people. Run after prep_land.py. usage: python3 -I scripts/spillrisk/prep_addresses.py    out: public/spillrisk-data/v2/addresses.json
"""
import collections, json, os
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
streets, rows, seen = {}, [], set()
status = collections.Counter()
for f in json.load(open(os.path.join(ROOT, 'data/shoreline/raw/addresses.geojson')))['features']:
    p = {k: (v.strip() if isinstance(v, str) else v) for k, v in f['properties'].items()}
    num = ' '.join(x for x in (p['ADDRNUM'], p['ADDRNUMSUF']) if x)
    status[p['STATUS']] += 1
    if not num or not p['FULLADDR'].startswith(num) or p['STATUS'] not in ('Current', ''):
        continue
    x, y = f['geometry']['coordinates'][:2]
    street = p['FULLADDR'][len(num):].strip()
    key = (num, street, round(x, 4), round(y, 4))
    if key in seen:
        continue
    seen.add(key)
    rows.append([round(x, 5), round(y, 5), num, streets.setdefault(street, len(streets)), p['PIN'] or ''])
out = os.path.join(ROOT, 'public/spillrisk-data/v2/addresses.json')
# homes and their assessed value (dollars; null where tax-exempt), as counted under "On land" (prep_land.py)
land = {x['id']: x['items'] for x in json.load(open(os.path.join(ROOT, 'data/spillrisk/impact/land.json')))}
val = {i[3]: round(i[2] * 1e6) for i in land['value']}
homes = {i[3]: val.get(i[3]) for i in land['homes']}
print(len(homes), 'homes,', sum(v is None for v in homes.values()), 'without a value')
json.dump(dict(streets=list(streets), points=rows, homes=homes), open(out, 'w'), separators=(',', ':'))
print(status, len(rows), 'addresses,', len(streets), 'streets,', os.path.getsize(out), 'bytes')
