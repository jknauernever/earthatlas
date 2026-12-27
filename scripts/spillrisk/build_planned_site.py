"""Spill scenarios: general shapes of the planned Pacific Link tank terminal and tanker dock (Josh 2026-12-27), for the map up close.

Shapes: Figures 2.2 and 2.3 (conceptual layouts) of Alberta's submission, measured on their 100 m grid dots.
Where the dock is: our estimate. The project's own picture (pacificlinkpipeline.ca, marine_facility.jpg) shows the jetty leaving the
landward west corner of Roberts Bank Terminal 2 and the dock in deep water beyond it. Its perspective does not give distances, so the
dock is set along the edge of the bank, in about 30-40 m of water, at the angle to the jetty that Figure 2.3 draws.
Where the tanks are: the submission gives one approximate point (Table 3.2). The site is set beside it, along the port road; its exact
place and angle are not published.

usage: data/spillrisk/env/bin/python -I scripts/spillrisk/build_planned_site.py    out: src/spillrisk/plannedSite.json
"""
import json, math, os
import numpy as np
ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
LON0, LAT0 = -123.16, 49.02
KX, KY = 111320 * math.cos(math.radians(49.03)) * 1.0017, 111200.0
loc = lambda lo, la: np.array([(lo - LON0) * KX, (la - LAT0) * KY])
geo = lambda p: [round(float(p[0] / KX + LON0), 6), round(float(p[1] / KY + LAT0), 6)]
tee = loc(-123.206, 49.0185)                               # where the jetty meets the dock
x = np.array([0.917, -0.399])                              # along the dock, following the edge of the bank, toward the east
y = np.array([0.399, 0.917])                               # toward land
bend = tee + 1000 * (0.555 * x + 0.832 * y)                # Figure 2.3's jetty angle; lands at Terminal 2's corner

def capsule(cx, cy, w, hh, r, n=6):
    q = []
    for sx, sy, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for k in range(n + 1):
            a = math.radians(a0 + 90 * k / n)
            q.append((cx + sx * (w / 2 - r) + r * math.cos(a), cy + sy * (hh / 2 - r) + r * math.sin(a)))
    return q + q[:1]
strip = lambda p, q, w: (lambda d, m: [p + m, q + m, q - m, p - m, p + m])((q - p), np.array([-(q - p)[1], (q - p)[0]]) / np.linalg.norm(q - p) * w / 2)
circle = lambda c, r, n=28: [(c[0] + r * math.cos(2 * math.pi * k / n), c[1] + r * math.sin(2 * math.pi * k / n)) for k in range(n + 1)]
feats = []
def add(kind, name, pts):
    feats.append(dict(type='Feature', properties=dict(kind=kind, name=name), geometry=dict(type='Polygon', coordinates=[[geo(p) for p in pts]])))

# the dock, Figure 2.3, metres from where the jetty meets it (grid: 135.5 px = 100 m)
g = 100 / 135.5
at = lambda px, py: tee + x * (px - 856) * g + y * (141 - py) * g
poly = lambda pts: [at(*p) for p in pts]
add('dock', 'Tanker dock', poly(capsule((341 + 1345) / 2, 229.5, 1004, 177, 36)))
hull = [(0, -12), (0, 12), (45, 31), (85, 37), (345, 37), (395, 30), (425, 16), (437, 0), (425, -16), (395, -30), (345, -37), (85, -37), (45, -31), (0, -12)]
for i, x0 in enumerate((370, 871), 1):
    add('ship', f'Space for giant tanker {i}', poly([(x0 + a, 367 + b_) for a, b_ in hull]))
add('jetty', 'Small-boat dock', strip(at(1345, 229), at(1545, 148), 14)); add('jetty', 'Small-boat dock', strip(at(1548, 100), at(1582, 180), 34))
add('jetty', 'Jetty', strip(tee, bend, 22))

# the tank site, Figure 2.2 (grid: 132.4 px = 100 m); its west gate toward the shore, its long side along the port road
k = 100 / 132.4
road = loc(-123.1125, 49.0600) - loc(-123.12471, 49.05256)   # the port road's direction there
ex = road / np.linalg.norm(road); ey = np.array([-ex[1], ex[0]])
org = loc(-123.12471, 49.05256) + ey * 60
site = lambda px, py: org + ex * (px - 66) * k + ey * (902 - py) * k
top = -66   # the fence's north side, cut off in the crop measured: 9 squares above the south side
add('site', 'Oil terminal', [site(*p) for p in ((66, 455), (320, top), (1752, top), (1711, 902), (232, 902), (66, 783), (66, 455))])
for i in range(15):
    add('tank', f'Oil tank {i + 1}', circle(site(611 + 172 * (i // 3), 64 + 147 * (i % 3)), 49 * k))
out = dict(type='FeatureCollection', features=feats)
json.dump(out, open(os.path.join(ROOT, 'src/spillrisk/plannedSite.json'), 'w'), separators=(',', ':'))
print('bend', geo(bend), 'dock middle', geo(at(843, 229)), 'ships', geo(at(589, 367)), geo(at(1090, 367)), len(feats), 'shapes', len(json.dumps(out)), 'bytes')
