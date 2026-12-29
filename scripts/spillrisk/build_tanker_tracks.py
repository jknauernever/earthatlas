"""Real tanker trips, July-December 2025 -> src/spillrisk/tankerTracks.json (loaded only when someone turns the layer on).

Source: the /ships monthly track packs (NOAA MarineCadastre AIS, CC0; scripts/ships/bake-ais/build_tracks.py), read from their public
Blob URLs. Kept: AIS ship types 80-89 (tankers) whose ship went out past 124.4 W at least once in the six months, which leaves out
harbor fuel barges. No names or ids are written. Lines are simplified to about 60 m.
Format: {months: [...], tracks: [[month index, lon0, lat0, dlon, dlat, ...]]}, whole numbers of 1/10,000 degree.
Run: data/spillrisk/env/bin/python -I scripts/spillrisk/build_tanker_tracks.py
"""
import collections, concurrent.futures as cf, gzip, json, os, struct, subprocess
from shapely.geometry import LineString
SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src')
PACKS = json.load(open(os.path.join(SRC, 'ships', 'trackSource.json')))['packs']
MONTHS = [f'2025-{m:02d}' for m in range(7, 13)]

def tankers(month):
    b = subprocess.run(['curl', '-sSf', '-m', '100', PACKS[month]], check=True, capture_output=True).stdout   # this env's Python has no certificates
    assert b[:4] == b'SHTP'
    n = struct.unpack('<I', b[4:8])[0]; off = struct.unpack(f'<{n + 1}I', b[8:12 + 4 * n]); start = 12 + 4 * n
    rows = (json.loads(l) for i in range(n) if off[i + 1] > off[i] for l in gzip.decompress(b[start + off[i]:start + off[i + 1]]).splitlines() if l)
    return [(MONTHS.index(month), t['mmsi'], t['c']) for t in rows if 80 <= (t.get('vtype') or 0) <= 89]

with cf.ThreadPoolExecutor(6) as ex: T = [t for r in ex.map(tankers, MONTHS) for t in r]
west = collections.defaultdict(float)
for _, ship, c in T: west[ship] = min(west[ship], min(p[0] for p in c))
out, ships = [], set()
for m, ship, c in T:
    if west[ship] >= -124.4 or len(c) < 4: continue
    pts = [(round(x * 1e4), round(y * 1e4)) for x, y in LineString(c).simplify(0.0006).coords]
    row = [m, *pts[0]]
    for a, b in zip(pts, pts[1:]):
        if a != b: row += [b[0] - a[0], b[1] - a[1]]
    if len(row) > 3: out.append(row); ships.add(ship)
s = json.dumps({'months': MONTHS, 'ships': len(ships), 'tracks': out}, separators=(',', ':'))
open(os.path.join(SRC, 'spillrisk', 'tankerTracks.json'), 'w').write(s)
print(len(out), 'tracks', len(ships), 'ships', len(s) // 1024, 'KB,', len(gzip.compress(s.encode())) // 1024, 'KB gzipped')
