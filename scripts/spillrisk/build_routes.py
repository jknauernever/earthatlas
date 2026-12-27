"""Spill scenarios: the two tanker routes as wide, general swooshes with an arrow at each end (Josh 2026-12-27: not an exact line).

Writes src/spillrisk/routes.json. The paths join the site positions in points.json (2025 large-tanker traffic; Trans Mountain
Table 5.2.2) with a few hand-placed turns in the shipping channel. General paths, not lanes: never measure from them.
  data/spillrisk/env/bin/python -I scripts/spillrisk/build_routes.py
"""
import json, os
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt, map_coordinates
from shapely.geometry import LineString, Polygon, mapping
from shapely.ops import unary_union
from shapely import STRtree, points as mkpts

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
P = {p['id']: (p['lat'], p['lon']) for p in json.load(open(f'{ROOT}/scripts/spillrisk/points.json'))['points']}
LAT0 = 48.5
KX, KY = 111.32 * np.cos(np.radians(LAT0)), 111.2
OCEAN = [(48.50, -125.35), P['pl-buoy-j'], P['jdf-west'], (48.27, -123.95), P['pl-race-rocks']]
HARO = [(48.27, -123.27), (48.42, -123.19), P['haro'], (48.69, -123.26), (48.735, -123.17), P['boundary-pass'], (48.83, -123.02), P['pl-georgia']]
DOCK = (49.012, -123.20)      # off the Roberts Bank port: about 5 km of causeway and jetty from the terminal; no berth is published
TERMINAL = (49.05256, -123.12471)  # Alberta's submission, Table 3.2: the pipeline's end point

# id, path, width in km, arrow at [start, end]
ROUTES = {
    'pacific-link': [(OCEAN + HARO + [DOCK], 5.2, (1, 1))],
    'today': [
        (OCEAN + HARO + [(49.10, -123.40), (49.24, -123.40), P['burrard'], (49.3145, -123.135), (49.302, -123.09), (49.2945, -123.025), (49.2925, -122.96)], 4.6, (1, 1)),
        (OCEAN[-1:] + [(48.26, -123.15), P['south-lopez'], P['rosario'], (48.575, -122.758), (48.64, -122.75), P['lummi'], (48.85, -122.77)], 3.6, (0, 1)),
        ([P['rosario'], (48.513, -122.70), (48.5215, -122.645), (48.524, -122.61), P['guemes'], (48.514, -122.562)], 2.2, (0, 1)),
        (OCEAN[-1:] + [(48.23, -123.10), (48.16, -122.74), (48.03, -122.62), P['admiralty'], (47.80, -122.44), (47.60, -122.45), (47.42, -122.365), (47.38, -122.37), (47.35, -122.415), (47.325, -122.455), (47.29, -122.44)], 3, (0, 1)),
    ],
}

def spline(pts, step=0.4):
    """Centripetal Catmull-Rom through the points, in km, resampled evenly."""
    q = np.array([[lon * KX, lat * KY] for lat, lon in pts])
    q = np.vstack([2 * q[0] - q[1], q, 2 * q[-1] - q[-2]])
    out = []
    for a, b, c, d in zip(q, q[1:], q[2:], q[3:]):
        t = np.cumsum([0, *(np.sqrt(np.linalg.norm(v)) for v in (b - a, c - b, d - c))])
        s = np.linspace(t[1], t[2], 60)[:, None]
        A1, A2, A3 = [((t[i + 1] - s) * u + (s - t[i]) * v) / (t[i + 1] - t[i]) for i, (u, v) in enumerate([(a, b), (b, c), (c, d)])]
        B1, B2 = ((t[2] - s) * A1 + (s - t[0]) * A2) / (t[2] - t[0]), ((t[3] - s) * A2 + (s - t[1]) * A3) / (t[3] - t[1])
        out.append(((t[2] - s) * B1 + (s - t[1]) * B2) / (t[2] - t[1]))
    line = LineString(np.vstack(out))
    return np.array([line.interpolate(x).coords[0] for x in np.linspace(0, line.length, int(line.length / step))]), line.length

def read_land():
    polys, ring = [], None
    for ln in open(f'{ROOT}/data/spillrisk/forcing/salish_v6_land_osm.bna'):
        if ln.startswith('"'):
            ring = [] if ln.split(',')[1] == '"1"' else None
            if ring is not None: polys.append(ring)
        elif ring is not None and ln.strip():
            x, y = ln.split(',')[:2]; ring.append((float(x) * KX, float(y) * KY))
    polys = [Polygon(r).buffer(0) for r in polys if len(r) > 3]
    mid = LineString([(P[a][1] * KX, P[a][0] * KY) for a in ('pl-race-rocks', 'pl-georgia')])
    return [g for g in polys if g.area < 5e4 and not all(g.contains(mkpts(c)) for c in mid.coords)]   # drops the outline of the model area
LAND = read_land()
TREE = STRtree(LAND)
# distance to land on a 100 m grid: thousands of lookups, too slow against the polygons
X0, X1, Y0, Y1, CELL = -125.7 * KX, -122.1 * KX, 47.15 * KY, 49.45 * KY, 0.1
_im = Image.new('1', (int((X1 - X0) / CELL), int((Y1 - Y0) / CELL)))
_dr = ImageDraw.Draw(_im)
for g in LAND:
    for q in getattr(g, 'geoms', [g]):
        if q.geom_type == 'Polygon' and not q.is_empty: _dr.polygon([(float(x - X0) / CELL, float(y - Y0) / CELL) for x, y in q.exterior.coords], fill=1)
DIST = distance_transform_edt(~np.array(_im)) * CELL
def room(xy):
    """km from each point to the nearest land (0 on land)."""
    return map_coordinates(DIST, [(xy[:, 1] - Y0) / CELL, (xy[:, 0] - X0) / CELL], order=1, mode='nearest')

def smooth(a, n):
    k = np.hanning(2 * n + 3)[1:-1]; k /= k.sum()
    pad = np.pad(a, [(n, n)] + [(0, 0)] * (a.ndim - 1), mode='edge') if a.ndim == 1 else np.vstack([2 * a[0] - a[n:0:-1], a, 2 * a[-1] - a[-2:-n - 2:-1]])
    return np.convolve(pad, k, 'valid') if a.ndim == 1 else np.c_[[np.convolve(pad[:, j], k, 'valid') for j in range(a.shape[1])]].T

def keep_off_land(xy, w):
    """Moves the turns toward the middle of the channel until the full width fits, or the channel is at its widest (Josh 2026-12-27: it must not cross the islands)."""
    ends = xy[0].copy(), xy[-1].copy()
    for _ in range(160):
        d = np.gradient(xy, axis=0); d /= np.linalg.norm(d, axis=1)[:, None] + 1e-9
        n = np.c_[-d[:, 1], d[:, 0]]; r = room(xy); e = 0.25
        side = room(xy + n * e) - room(xy - n * e)
        need = np.clip(w / 2 + 0.5 - r, 0, 1)
        xy = smooth(xy + n * (np.sign(side) * np.minimum(abs(side) / (2 * e), 1) * need * 0.25)[:, None], 3)
        xy[0], xy[-1] = ends
    L = LineString(xy); m = int(L.length / 0.3)
    return np.array([L.interpolate(x).coords[0] for x in np.linspace(0, L.length, m)]), L.length

def swoosh(xy, length, w, arrows):
    d = np.gradient(xy, axis=0); d /= np.linalg.norm(d, axis=1)[:, None]
    n = np.c_[-d[:, 1], d[:, 0]]
    s = np.linspace(0, length, len(xy))
    head = 1.6 * w
    lo, hi = head * 0.8 if arrows[0] else 0, length - (head * 0.8 if arrows[1] else 0)
    k = (s >= lo) & (s <= hi)
    half = (w / 2) * (0.72 + 0.28 * np.cos(np.pi * 2 * (s - lo) / (hi - lo)))   # slimmer in the middle, full at the arrows
    full = np.interp(s, s[k], half[k]) if len(half) != len(xy) else half
    fit = np.minimum(full, np.maximum(room(xy) - 0.35, 0.12))   # never wider than the open water
    fit = np.minimum(fit, smooth(np.array([fit[max(0, i - 8):i + 9].min() for i in range(len(fit))]), 8))
    half = fit
    parts = [LineString(xy[k][i:i + 2]).buffer(float(half[k][i]), 8) for i in range(k.sum() - 1)]
    for on, i, sign in ((arrows[0], 0, -1), (arrows[1], -1, 1)):
        if on:
            j = np.argmin(abs(s - (head if i == 0 else length - head)))
            tip, base = xy[i], xy[j]; u = (tip - base) / np.linalg.norm(tip - base); m = np.array([-u[1], u[0]])
            parts.append(Polygon([tip, base + m * .82 * w, base + u * head * .16, base - m * .82 * w]).buffer(.12 * w).buffer(0))
    return unary_union(parts)

def off_land(g):
    near = [LAND[i].buffer(0.12) for i in TREE.query(g)]
    g = g.difference(unary_union(near)) if near else g
    big = max(getattr(g, 'geoms', [g]), key=lambda q: q.area)
    return unary_union([q for q in getattr(g, 'geoms', [g]) if q.area > 0.3 or q is big])

deg = lambda c: [round(c[0] / KX, 4), round(c[1] / KY, 4)]
def geo(g):
    m = mapping(g.simplify(0.04))
    polys = [m['coordinates']] if m['type'] == 'Polygon' else m['coordinates']
    return {'type': 'MultiPolygon', 'coordinates': [[[deg(c) for c in r] for r in p] for p in polys]}

out = {}
for rid, legs in ROUTES.items():
    lines, shapes = [], []
    for pts, w, arrows in legs:
        xy, L = spline(pts); xy, L = keep_off_land(xy, w); lines.append(xy); shapes.append(swoosh(xy, L, w, arrows))
    out[rid] = {'shape': geo(off_land(unary_union(shapes))), 'line': [c for c in (deg(c) for c in LineString(lines[0]).simplify(0.05).coords) if -124.75 < c[0] < -123.6]}
    final = unary_union([Polygon([(x * KX, y * KY) for x, y in p[0]], [[(x * KX, y * KY) for x, y in h] for h in p[1:]]).buffer(0) for p in out[rid]['shape']['coordinates']])
    over = sum(final.intersection(LAND[i]).area for i in TREE.query(final))
    print(rid, 'pieces', len(getattr(final, 'geoms', [final])), f'{final.area:.0f} km2, over land {over:.3f} km2', 'narrowest room (km):', [round(float(room(xy).min()), 2) for xy in lines])
json.dump(out, open(f'{ROOT}/src/spillrisk/routes.json', 'w'), separators=(',', ':'))
print(os.path.getsize(f'{ROOT}/src/spillrisk/routes.json'), 'bytes')
