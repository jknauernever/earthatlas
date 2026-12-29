"""Spill scenarios: the official ship lanes of both tanker routes, ocean to dock (Lovel 2026-12-28: the real Traffic
Separation Schemes, not a drawn arrow). Writes src/spillrisk/lanes.json.

Shapes: NOAA Office of Coast Survey, "Shipping Fairways, Lanes, and Zones" (InPort 39986), read from its live service. The zip on the same
page is a 2020 copy: it stops at the border and lacks the lanes off Victoria and in the Strait of Georgia past 48.97 N.
Direction: right-hand traffic, as 33 CFR 167.1300-1332 sets out for each lane, and checked against the bearings (ORIENT) in the
Canadian Hydrographic Service's "Vessel Traffic Routes" (Open Government Licence - Canada). Where there is no lane, a dotted line: our estimate.
  data/spillrisk/env/bin/python -I scripts/spillrisk/build_lanes.py [--fetch]
"""
import json, math, os, subprocess, sys
import numpy as np
import shapely
from shapely.geometry import LineString, Point, mapping, shape
from shapely.ops import unary_union

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.join(ROOT, 'data/spillrisk/lanes'); os.makedirs(RAW, exist_ok=True)
AREA = 'where=1%3D1&geometry=-126.5,47,-122,49.6&geometryType=esriGeometryEnvelope&inSR=4326&outFields=*&outSR=4326&f=geojson'
SRC = {'noaa': 'https://encdirect.noaa.gov/arcgis/rest/services/NavigationChartData/MarineTransportation/MapServer/0/query?',
       'chs': 'https://egisp.dfo-mpo.gc.ca/arcgis/rest/services/open_data_donnees_ouvertes/vessel_traffic_routes_en/MapServer/4/query?'}
for k, u in SRC.items():
    if '--fetch' in sys.argv or not os.path.exists(f'{RAW}/{k}.geojson'):
        subprocess.run(['curl', '-sSf', '-m', '25', '--retry', '1', '-o', f'{RAW}/{k}.geojson', u + AREA], check=True)
load = lambda k: [(shape(f['geometry']).buffer(0), f['properties']) for f in json.load(open(f'{RAW}/{k}.geojson'))['features']]
KX, KY = 111.32 * math.cos(math.radians(48.6)), 111.2
km = lambda g: shapely.transform(g, lambda c: c * [KX, KY])
deg = lambda g: shapely.transform(g, lambda c: c / [KX, KY])

# Each route is a set of trips from the ocean to a dock: points down the middle of the lanes, then points on to the dock. The points only
# choose which lanes belong and tell which way is in; the lanes themselves are the official shapes.
OCEAN = [(-125.16, 48.495), (-124.73, 48.488), (-123.94, 48.258), (-123.48, 48.240)]
SW = [(-125.115, 48.385), (-125.025, 48.475)]     # the other way in from the ocean
HARO = [(-123.40, 48.365), (-123.33, 48.376), (-123.20, 48.41), (-123.185, 48.48), (-123.215, 48.55), (-123.235, 48.645), (-123.215, 48.705), (-123.02, 48.785),
        (-123.01, 48.85), (-123.16, 48.935), (-123.235, 48.985)]
EAST = [(-123.43, 48.230), (-123.27, 48.2175)]
ROSARIO = [(-123.11, 48.2735), (-123.0, 48.319), (-122.976, 48.3295), (-122.95, 48.341), (-122.802, 48.4035), (-122.755, 48.44), (-122.737, 48.46), (-122.75, 48.60),
           (-122.716, 48.66), (-122.713, 48.676), (-122.7275, 48.694), (-122.7615, 48.737), (-122.775, 48.755)]
SOUND = [(-123.11, 48.206), (-122.879, 48.196), (-122.83, 48.191), (-122.782, 48.182), (-122.6615, 48.113), (-122.639, 48.0405), (-122.636, 48.031), (-122.6285, 48.022),
         (-122.580, 47.9645), (-122.503, 47.931), (-122.4925, 47.923), (-122.489, 47.9135), (-122.444, 47.774), (-122.438, 47.765), (-122.44, 47.755), (-122.462, 47.6715),
         (-122.464, 47.661), (-122.463, 47.651), (-122.4535, 47.586), (-122.451, 47.576), (-122.4475, 47.566), (-122.405, 47.448), (-122.354, 47.3855), (-122.445, 47.3315), (-122.456, 47.325)]
VANCOUVER = [(-123.30, 49.018), (-123.364, 49.059), (-123.378, 49.07), (-123.36, 49.143), (-123.332, 49.244), (-123.265, 49.314), (-123.233, 49.319), (-123.201, 49.3215)]
ROUTES = {
    'pacific-link': [(OCEAN + HARO, [(-123.206475, 49.017999)])],      # plannedSite.json, where we placed the planned dock
    'today': [
        (OCEAN + HARO + VANCOUVER, [(-123.16, 49.3185), (-123.1424, 49.3173), (-123.1201, 49.3055), (-123.1087, 49.304), (-123.094, 49.3008), (-123.0848, 49.2979), (-123.0478, 49.2979), (-123.0375, 49.2946), (-123.0033, 49.2954),
                                      (-122.9946, 49.2997), (-122.9793, 49.2997), (-122.963, 49.2946), (-122.9499, 49.291)]),   # Westridge
        (OCEAN + EAST + ROSARIO, [(-122.795, 48.82), (-122.758, 48.8606)]),        # Cherry Point
        (OCEAN + EAST + SOUND, [(-122.4557, 47.2998), (-122.4329, 47.2847), (-122.428, 47.2847), (-122.4144, 47.279), (-122.395, 47.2664)]),           # Tacoma
    ],
}
SPURS = {'today': [[(-122.785, 48.79), (-122.75, 48.812), (-122.7194, 48.8261)],    # Ferndale
                   [(-122.742, 48.508), (-122.7275, 48.5162), (-122.7106, 48.5201), (-122.6367, 48.5201), (-122.6144, 48.5266), (-122.5976, 48.5266), (-122.574, 48.5089)]]}   # Anacortes, by Guemes Channel
sw = km(LineString(SW))

chs = [(km(g), p) for g, p in load('chs')]
noaa = load('noaa')
def is_lane(p): return 'Lanes' in p['THEMELAYER']
# one lane, both ways: Haro Strait and Boundary Pass (Canada's chart) and Rosario Strait (33 CFR 167.1321)
TWO_WAY = unary_union([g for g, p in chs if p.get('OBJL') == 152] + [km(g) for g, p in noaa if is_lane(p) and g.bounds[0] < -122.75 and -122.72 < g.bounds[2] < -122.70 and 48.44 < g.bounds[1] < 48.47 and g.bounds[3] > 48.64])
def parts(g):
    """NOAA draws some neighboring lanes as one shape, joined at a point (at the ocean end, one marked 'Outbound' that holds an eastbound lane). Split them."""
    cut = [q for q in getattr(km(g).buffer(-0.06, join_style='mitre'), 'geoms', []) if q.area > 0.3]
    return [q.buffer(0.06, join_style='mitre') for q in cut] if len(cut) > 1 else [q for q in getattr(km(g), 'geoms', [km(g)]) if q.area > 0.01]
SHAPES = [q for g, p in noaa if is_lane(p) for q in parts(g)]
# off Vancouver only Canada charts the lanes
for turn in ((192,), (8,), (76, 80), (256, 267)):
    SHAPES.append(unary_union([g.buffer(0.02) for g, p in chs if p.get('OBJL') == 148 and p.get('ORIENT') in turn and g.bounds[1] > 49.1 * KY]))
CARE = [km(g) for g, p in noaa if p['THEMELAYER'] == 'Precautionary Areas' and km(g).area < 130]   # not "ND", 300 km2 with no marked middle
RB = km(Point(-122.7533, 48.44))
# "Keep the center to port" (33 CFR 165.1303) covers U.S. waters east of Discovery Island - New Dungeness. Named in the mouseover only for the
# zones there where 2025 tankers plainly do it (HS, RA, SA, C and Puget Sound's); not the Canadian ones, "CA", "GS" or Turn Point's.
LEFT = [g for g in CARE if any(g.contains(km(Point(c))) for c in ((-123.186, 48.504), (-122.976, 48.329), (-122.83, 48.191), (-122.713, 48.676), (-122.636, 48.031), (-122.492, 47.923),
                                                                (-122.438, 47.765), (-122.464, 47.661), (-122.451, 47.576), (-122.456, 47.325)))]
TURN_POINT = km(Point(-123.23742, 48.68873))

def side(line, p, d=0.05):
    """+1 when p lies to the right of the way in"""
    s = line.project(p); a, b = line.interpolate(max(0, s - d)), line.interpolate(s + d); q = line.interpolate(s)
    return 1 if (b.x - a.x) * (p.y - q.y) - (b.y - a.y) * (p.x - q.x) < 0 else -1
def middle(g, line, step, start):
    """points down the middle of a lane, with the bearing of the way in"""
    at = [line.project(Point(c)) for c in g.exterior.coords]
    for s in np.arange(start, line.length, step):
        if not min(at) - 1 <= s <= max(at) + 1: continue
        q, a, b = line.interpolate(s), line.interpolate(max(0, s - .4)), line.interpolate(min(line.length, s + .4))
        t = math.atan2(b.x - a.x, b.y - a.y); n = (math.cos(t), -math.sin(t))
        cut = LineString([(q.x - 9 * n[0], q.y - 9 * n[1]), (q.x + 9 * n[0], q.y + 9 * n[1])]).intersection(g)
        if cut.length > 0.25:
            c = max(getattr(cut, 'geoms', [cut]), key=lambda x: x.length)
            m = c.interpolate(.5, normalized=True)
            if g.contains(m): yield m, math.degrees(t) % 360
def ends(k, line):
    m = [q for q, _ in middle(k, line, 0.1, 0.0)]      # step in by half a lane's width: the end edges are slanted
    n = min(len(m) // 3, round(5 * k.area / LineString(m).length)); return m[n], m[-1 - n]
def rounded(pts):
    pts = np.array([[q.x, q.y] for q in pts])
    for _ in range(4 if len(pts) > 2 else 0):   # round the corners, ends fixed
        q = np.empty((2 * len(pts) - 2, 2)); q[0::2] = .75 * pts[:-1] + .25 * pts[1:]; q[1::2] = .25 * pts[:-1] + .75 * pts[1:]
        pts = np.vstack([pts[:1], q[1:-1], pts[-1:]])
    return LineString(pts)
# Between lanes the way across is our estimate, drawn dotted, within the Coast Guard's rules (VTS Puget Sound User's Manual 2024):
# keep the center of a precautionary area to port, except "RB" (33 CFR 165.1303), and stay at least 0.3 nautical miles off Turn Point. The
# areas themselves are not drawn (Josh 2026-12-28: Turn Point's runs to the Stuart Island shore and looked like part of the lane).
TURN = [km(Point(t)) for t in ((-123.2536, 48.692), (-123.2265, 48.709))]
def across(a, b, way):
    """a and b in the order of the way in"""
    if a.y < km(Point(0, 48.67)).y < b.y and a.x < km(Point(-123.1, 0)).x: return [a, *TURN, b]
    if way == 'out': a, b = b, a
    pts = [a, b]; L = LineString([a, b])
    for g in CARE:
        c = g.centroid
        if g.contains(RB) or L.intersection(g).length < 0.5 * min(L.length, 2 * math.sqrt(g.area / math.pi)): continue
        off = 0.22 * math.sqrt(g.area / math.pi); s = L.project(c)
        if side(L, c) > 0 or L.distance(c) < off:       # the center would be to starboard, or run over: go round it
            u = ((b.x - a.x) / L.length, (b.y - a.y) / L.length); pts = [a, Point(c.x + u[1] * off * 1.8, c.y - u[0] * off * 1.8), b]
    return pts[::-1] if way == 'out' else pts

# Then each dotted line moves to the middle of the real tanker trips through that gap (Josh 2026-12-28): the middle ship, going the same way,
# every half kilometer. tankerTracks.json (build_tanker_tracks.py) holds the trips, points in time order. Where fewer than 8 trips went, ours stays.
TRIPS, MONTH = [], []
TRACKS = json.load(open(f'{ROOT}/src/spillrisk/tankerTracks.json'))
for m, x, y, *r in TRACKS['tracks']:
    MONTH.append(m)
    TRIPS.append(LineString(np.column_stack([(x + np.r_[0, np.cumsum(r[0::2])]) / 1e4 * KX, (y + np.r_[0, np.cumsum(r[1::2])]) / 1e4 * KY])))
TRIP_TREE = shapely.STRtree(TRIPS)
def centered(line, way, dock):
    """line runs the way in; way None = ships both ways share it. Returns (line, number of trips used)"""
    got = 0
    for _ in range(2):
        a, b = Point(line.coords[0]), Point(line.coords[-1])
        near = [t for t in (TRIPS[i] for i in TRIP_TREE.query(line.buffer(2.5))) if t.distance(a) < 2 and t.distance(b) < 2]
        n = max(4, round(line.length / 0.5)); at, off, used = np.linspace(0, line.length, n + 1), [], set()
        for s in at:
            q, p0, p1 = line.interpolate(s), line.interpolate(max(0, s - .4)), line.interpolate(min(line.length, s + .4))
            h = math.hypot(p1.x - p0.x, p1.y - p0.y); ux, uy = (p1.x - p0.x) / h, (p1.y - p0.y) / h
            cut = LineString([(q.x - 3 * uy, q.y + 3 * ux), (q.x + 3 * uy, q.y - 3 * ux)]); here = []
            for i, t in enumerate(near):
                x = t.intersection(cut); best = None
                for c in getattr(x, 'geoms', [x]):
                    if c.geom_type != 'Point': continue
                    w = t.project(c); e, f = t.interpolate(max(0, w - .2)), t.interpolate(w + .2)
                    cos = ((f.x - e.x) * ux + (f.y - e.y) * uy) / (math.hypot(f.x - e.x, f.y - e.y) or 1)
                    if (abs(cos) if way is None else cos if way == 'in' else -cos) < .6: continue
                    d = (c.x - q.x) * uy - (c.y - q.y) * ux
                    if best is None or abs(d) < abs(best): best = d
                if best is not None: here.append(best); used.add(i)
            off.append((np.median(here) if len(here) >= 8 else np.nan, q, ux, uy))
        o = np.array([x[0] for x in off])
        if np.isnan(o).mean() > .3: return line, 0
        o = np.interp(at, at[~np.isnan(o)], o[~np.isnan(o)])
        if dock: o[-1] = 0      # it still ends at the dock
        o = np.convolve(np.pad(o, 1, 'edge'), [.25, .5, .25], 'valid') if not dock else np.r_[np.convolve(np.pad(o, 1, 'edge'), [.25, .5, .25], 'valid')[:-1], 0]
        line = LineString([(q.x + d * uy, q.y - d * ux) for d, (_, q, ux, uy) in zip(o, off)]); got = len(used)
    return rounded([Point(c) for c in line.coords]), got

def build(rid):
    out, arrows, lanes = [], [], []
    for n_leg, (guide, dock) in enumerate(ROUTES[rid]):
        path = km(LineString(guide)); mine = []
        for k in SHAPES:
            west = k.bounds[0] < -125.05 * KX; line = sw if west and k.bounds[1] < 48.45 * KY else path
            if not west and k.intersection(path.buffer(3.6 if k.centroid.x < -123.38 * KX or k.centroid.y > 48.85 * KY else 2.0)).area / k.area < 0.5: continue
            if k.centroid.distance(km(Point(-123.44, 48.195))) < 3.5: continue       # the lanes into Port Angeles (33 CFR 167.1312)
            kind = 'both' if k.intersection(TWO_WAY).area > k.area / 2 else 'in' if sum(side(line, m) for m, _ in middle(k, line, 0.5, 0.0)) > 0 else 'out'
            mine.append((kind, k, line, west))
            if any(k is x[1] for x in lanes): continue
            lanes.append((kind, k, line, west))
            out.append({'type': 'Feature', 'properties': {'kind': kind, **({'rule': 'rosario'} if kind == 'both' and k.centroid.x > -122.9 * KX else {})}, 'geometry': mapping(deg(k.simplify(0.01)))})
            for i, (m, b) in enumerate(middle(k, line, 2.2, 0.0)):
                q = deg(m); arrows.append({'type': 'Feature', 'properties': {'way': kind, 'rot': round((b + 180) % 360 if kind == 'out' else b), 'n': i}, 'geometry': {'type': 'Point', 'coordinates': [q.x, q.y]}})
        links = []
        for way in ('in', 'out'):
            main = sorted((x for x in mine if x[0] in (way, 'both') and not x[3]), key=lambda x: path.project(x[1].centroid))
            links += [(across(ends(k, l)[1], ends(main[0][1], path)[0], way), way, False) for w, k, l, west in mine if west and w == way]
            links += [(across(ends(a[1], path)[1], ends(b[1], path)[0], way), None if a[0] == b[0] == 'both' else way, False) for a, b in zip(main, main[1:])]
            last = ends(main[-1][1], path)[1]; to = [km(Point(d)) for d in dock]
            links.append((across(last, to[0], way) + to[1:], way, True))
        for pts in links + ([([km(Point(q)) for q in spur], None, True) for spur in SPURS.get(rid, [])] if n_leg == len(ROUTES[rid]) - 1 else []): out.append(pts)
    allk = unary_union([x[1] for x in lanes]); seen = []; done = []
    for f in out:
        if isinstance(f, dict): done.append(f); continue
        pts, way, dock = f; g, trips = rounded(pts), 0
        if not (rid == 'pacific-link' and g.interpolate(.5, normalized=True).y > 48.95 * KY):   # no tanker goes to the planned dock yet
            new, trips = centered(g, way, dock)
            if not trips or any(new.intersection(LAND[i]).length > g.intersection(LAND[i]).length + .01 for i in TREE.query(new)): trips = 0
            else:
                c = g.interpolate(.5, normalized=True); print(f'  {rid} {way or "both ways"} {round(c.x / KX, 3)},{round(c.y / KY, 3)}: {trips} trips, moved up to {g.hausdorff_distance(new):.2f} km'); g = new
        g = g.difference(allk); g = max(getattr(g, 'geoms', [g]), key=lambda x: x.length)
        if g.length < 0.3 or any(g.hausdorff_distance(x) < 0.15 for x in seen): continue
        seen.append(g); rule = 'turn' if g.distance(TURN_POINT) < 2 else 'left' if any(g.intersection(z).length > 0.4 * g.length for z in LEFT) else None
        done.append({'type': 'Feature', 'properties': {'kind': 'guess', **({'rule': rule} if rule else {}), **({'real': 1} if trips else {})}, 'geometry': mapping(deg(g.simplify(0.01)))})
    return done, arrows
# nothing may touch land
LAND, ring = [], None
for ln in open(f'{ROOT}/data/spillrisk/forcing/salish_v6_land_osm.bna'):
    if ln.startswith('"'):
        ring = [] if ln.split(',')[1] == '"1"' else None
        if ring is not None: LAND.append(ring)
    elif ring is not None and ln.strip(): ring.append([float(v) for v in ln.split(',')[:2]])
LAND = [km(shapely.Polygon(r).buffer(0)) for r in LAND if len(r) > 3]; LAND = [g for g in LAND if g.area < 5e4 and not g.contains(km(Point(-123.24, 48.6)))]
TREE = shapely.STRtree(LAND)
rnd = lambda c: [round(c[0], 5), round(c[1], 5)] if isinstance(c[0], (int, float)) else [rnd(x) for x in c]
# keep only arrows that agree with Canada's official bearings, where Canada charts the lane (a corner can throw one off)
def agrees(f):
    q = km(shape(f['geometry']))
    got = [float(p['ORIENT']) for g, p in chs if p.get('OBJL') == 148 and p.get('ORIENT') and g.contains(q)]
    return None if not got or TWO_WAY.contains(q) else min(abs((f['properties']['rot'] - o + 180) % 360 - 180) for o in got) < 35
from collections import Counter
res = {}
for rid in ROUTES:
    out, arrows = build(rid)
    for f in out:
        g = km(shape(f['geometry'])); d = LAND[TREE.nearest(g)].distance(g)
        ends_at = unary_union([km(Point(dock[-1])).buffer(1) for _, dock in ROUTES[rid]] + [km(Point(x[-1])).buffer(1) for x in SPURS.get(rid, [])])
        hit = g.difference(ends_at).intersection(unary_union([LAND[i] for i in TREE.query(g)]))   # docks are on shore, of course
        if d < 0.3: print(rid, f['properties']['kind'], [round(v, 2) for v in shape(f['geometry']).bounds], f'{d:.2f} km from land', f'<-- ON LAND {hit.length:.2f} km, {hit.area:.3f} km2 {[round(v, 3) for v in deg(hit).bounds]}' if not hit.is_empty else '')
    for f in out + arrows: f['geometry']['coordinates'] = rnd(f['geometry']['coordinates'])
    v = [agrees(f) for f in arrows]; print(rid, 'direction check:', v.count(True), 'agree,', v.count(False), 'dropped,', v.count(None), 'not charted by Canada or two-way')
    arrows = [f for f, x in zip(arrows, v) if x is not False]
    print(rid, Counter(f['properties']['kind'] for f in out), Counter(f['properties'].get('rule') for f in out))
    res[rid] = {'shapes': {'type': 'FeatureCollection', 'features': out}, 'arrows': {'type': 'FeatureCollection', 'features': arrows}}
# With Pacific Link picked, the map shows only the trips along its route (Josh 2026-12-28): trips that round Turn Point, ended where the route
# turns off for the planned dock (they really went on to Vancouver). Detours are left out too: the route is cut into 3 km steps, and a trip
# shows in a step only if it stayed near the lanes and went straight through, so pilot stops, waiting loops and strays drop out cleanly.
route = [(f['properties'], km(shape(f['geometry']))) for f in res['pacific-link']['shapes']['features']]
near = unary_union([g.buffer(0.7 if p['kind'] != 'guess' else 1.3) for p, g in route if g.bounds[1] < 48.95 * KY])
shapely.prepare(near); turn = unary_union([g for p, g in route if p.get('rule') == 'turn'])
def straight(t, spine, step, east=1e9):
    """the stretches of a trip that follow the spine"""
    P = shapely.get_coordinates(shapely.segmentize(t, 0.15)); pts = shapely.points(P)
    s = shapely.line_locate_point(spine, pts); ok = shapely.contains(near, pts) & (P[:, 1] < 48.965 * KY) & (P[:, 0] < east); bin_ = np.floor(s / step).astype(int)
    cuts = np.r_[0, np.flatnonzero(np.diff(bin_)) + 1, len(bin_)]; keep = []
    for a, b in zip(cuts, cuts[1:]):
        if not ok[a:b].all(): continue
        q = P[a:min(b + 1, len(P))]; long_ = np.hypot(*np.diff(q, axis=0).T).sum() if len(q) > 1 else 0
        if s[a:b].max() - s[a:b].min() < 0.75 * step or long_ > 1.35 * step: continue
        if keep and keep[-1][1] == a: keep[-1][1] = b
        else: keep.append([a, b])
    return [q for q in (LineString(P[a:min(b + 1, len(P))]).simplify(0.03) for a, b in keep) if q.length >= 2 * step]
main_line, sw_line = rounded([km(Point(c)) for c in OCEAN + HARO]), rounded([km(Point(c)) for c in SW + OCEAN[1:2]])   # sw_line: the two slanted lanes at the ocean end
rows, used, slanted = [], 0, 0
for m, t in zip(MONTH, TRIPS):
    if t.distance(turn) > 1.5: continue
    used += 1; slant = straight(t, sw_line, 2.0, -124.85 * KX); slanted += bool(slant)
    for q in straight(t, main_line, 3.0) + slant:
        c = [(round(x / KX * 1e4), round(y / KY * 1e4)) for x, y in q.coords]; row = [m, *c[0]]
        for u, v in zip(c, c[1:]):
            if u != v: row += [v[0] - u[0], v[1] - u[1]]
        rows.append(row)
print('trips by the slanted ocean lanes:', slanted)
json.dump({'months': TRACKS['months'], 'trips': used, 'tracks': rows}, open(f'{ROOT}/src/spillrisk/tankerTracksPacificLink.json', 'w'), separators=(',', ':'))
print('Pacific Link trips:', used, 'pieces', len(rows), os.path.getsize(f'{ROOT}/src/spillrisk/tankerTracksPacificLink.json') // 1024, 'KB')
res['line'] = [[-124.95, 48.552], [-123.7, 48.189]]   # where the route's name hangs
json.dump(res, open(f'{ROOT}/src/spillrisk/lanes.json', 'w'), separators=(',', ':'))
print(os.path.getsize(f'{ROOT}/src/spillrisk/lanes.json'), 'bytes')
