"""Spill scenarios: which ~100 m map squares are land, for the "near shore with oil on it" shading (bake_scenarios.py land_bands).

A Web Mercator grid, so the picture lines up with the map. Land: the same OpenStreetMap coast the oil model uses.
usage: data/spillrisk/env/bin/python -I scripts/spillrisk/prep_land_mask.py    out: data/spillrisk/impact/land_mask.npz, and src/spillrisk/landMask.png for
the page (landEdges.js tells a zone's inland edge from its shore with it; the grid numbers there must match these)
"""
import math, os
import numpy as np
from PIL import Image, ImageDraw
from shapely.geometry import Point, Polygon
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
STEP, WEST, EAST, SOUTH, NORTH = 0.00135, -126.5, -122.0, 46.9, 49.7
my = lambda lat: math.degrees(math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)))
TOP = my(NORTH)
im = Image.new('1', (round((EAST - WEST) / STEP), round((TOP - my(SOUTH)) / STEP)))
draw, rings, ring = ImageDraw.Draw(im), [], None
for ln in open(os.path.join(ROOT, 'data/spillrisk/forcing/salish_v6_land_osm.bna')):
    if ln.startswith('"'):
        ring = [] if ln.split(',')[1] == '"1"' else None
        if ring is not None: rings.append(ring)
    elif ring is not None and ln.strip():
        x, y = ln.split(',')[:2]; ring.append((float(x), float(y)))
sea = [Point(-123.21, 48.53), Point(-123.25, 48.95)]   # Haro Strait and the Strait of Georgia: a ring around both is the model's edge
for r in rings:
    if len(r) > 3 and not all(Polygon(r).buffer(0).contains(p) for p in sea):
        draw.polygon([((x - WEST) / STEP, (TOP - my(y)) / STEP) for x, y in r], fill=1)
a = np.asarray(im)
np.savez_compressed(os.path.join(ROOT, 'data/spillrisk/impact/land_mask.npz'), land=a, step=STEP, west=WEST, top=TOP)
im.save(os.path.join(ROOT, 'src/spillrisk/landMask.png'), optimize=True)
print(a.shape, f'{a.mean():.0%} land')
