"""Spill scenarios: what shoreline and water habitat is near one spot, for the place card's "Shore and water" tab.

  data/spillrisk/env/bin/python -I scripts/spillrisk/bake_nearby.py [--only point--window,...] [--workers 5]

Outputs in public/spillrisk-data/v2/ (read only when someone opens the tab):
  nearby.json                    miles or acres of each habitat per ~550 m square (the same squares and amounts as the page's totals:
                                 prep_shoreline.py, prep_protected.py). Washington's layers already include San Juan County.
  lots-sjc.json                  what San Juan County and Friends' shoreline survey say about each lot (data/shoreline/build/detail); no owner names or sales.
  <point>--<window>--water.json  per square with water habitat, the hour each of the ten runs first had oil there (floating or ashore).
                                 Oil on shore needs no file: the page file's "coast" has every run's hour.
  land.json                      homes, property value, parks... per square (Washington's and B.C.'s layers), for "Current map" in the right-hand box
  <point>--<window>--land.json   per square with something on land, the hour each run first had oil on shore within 0.7 and within 2.6 miles,
                                 measured from the middle of what stands in the square, so counts differ slightly from the page's own
Needs the model runs in data/spillrisk/scenarios/ and the page files already baked (bake_scenarios.py).
"""
import argparse, concurrent.futures as cf, glob, json, os, sys, time
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bake_scenarios as B

# one Washington + one B.C. layer per habitat, San Juan County's own where only it has one; then kinds of shore and fish use
KEEP = ['orca', 'kelp', 'herring', 'eelgrass', 'shellfish', 'shore-all', 'protected-shore', 'protected-water']
SJC_ONLY = ['fish-ck', 'fish-chum', 'fish-pk', 'forage-pot']
B36 = '0123456789abcdefghijklmnopqrstuvwxyz'


def keep(g):
    i = g['id']
    return i in SJC_ONLY or i in ('forage-doc', 'wa-forage') or '-form-' in i or i.replace('wa-', '').replace('bc-', '') in KEEP


def nearby(layers):
    out = []
    for g in layers:
        c = sorted((*map(int, k.split(',')), v) for k, v in g['cells'].items())
        y, x = [a for a, _, _ in c], [b for _, b, _ in c]
        d = lambda s: [s[0]] + [b - a for a, b in zip(s, s[1:])]
        out.append(dict(id=g['id'], region=g['region'], how=g['how'], unit=g['unit'], name=g['name'],
                        y=d(y), x=d(x), v=[round(v * 100) for _, _, v in c]))   # hundredths; y and x as differences
    return dict(dlat=B.DLAT, dlon=B.DLON, layers=out)


def lots():
    """parcel number -> [use, building value, waterfront feet, feet to shore, kind of shore, feet of hard armor, docks]; None where not known"""
    uses, forms, out = [], [], {}
    ix = lambda lst, v: None if not v else (lst.index(v) if v in lst else (lst.append(v), len(lst) - 1)[1])
    num = lambda v: round(float(v or 0)) or None
    for f in sorted(glob.glob(os.path.join(B.ROOT, 'data/shoreline/build/detail/*.json'))):
        for r in json.load(open(f)).values():
            q, ns = r['p'], r.get('ns') or {}
            m = ns.get('mods') or {}
            out[q['PIN']] = [ix(uses, q.get('Descriptio')), num(q.get('Bldg_Value')), num(q.get('WF_LGTH')), (ns.get('shore') or {}).get('distFt'),
                             ix(forms, (ns.get('shoreform') or {}).get('code')), num((m.get('armor') or {}).get('lengthFt')), len(m.get('docks') or []) or None]
    return dict(uses=uses, forms=forms, lots=out)


def water(job):
    pt, win, cells, n = job
    first_vol = pt.get('volumes', [pt.get('volume')])[0]
    code = lambda y, x: y * 100000 + x + 50000
    want = np.unique(np.array([code(y, x) for y, x in cells]))
    first = np.full((n, len(want)), 9999)
    for m in range(n):
        z = np.load(B.run_path(pt, win, first_vol, m))
        for h in range(len({k[:4] for k in z.files})):
            pos, st = z[f'h{h:03d}_best_pos'], z[f'h{h:03d}_best_status']
            pos = pos[(st == B.ON_LAND) | (st == B.IN_WATER)]
            if not len(pos):
                continue
            k = np.unique(code(np.floor(pos[:, 1] / B.DLAT).astype(np.int64), np.floor(pos[:, 0] / B.DLON).astype(np.int64)))
            i = np.searchsorted(want, k); ok = i < len(want); i = i[ok][want[i[ok]] == k[ok]]
            first[m, i] = np.minimum(first[m, i], h)
    hit = np.flatnonzero((first < 9999).any(0))
    enc = lambda h: '..' if h == 9999 else B36[h // 36] + B36[h % 36]   # two characters per run
    out = dict(cells=[int(v) for c in want[hit] for v in (c // 100000, c % 100000 - 50000)], first=[''.join(enc(h) for h in first[:, j]) for j in hit])
    f = os.path.join(B.OUT, f'{pt["id"]}--{win}--water.json')
    json.dump(out, open(f, 'w'), separators=(',', ':'))
    return f'  {pt["id"]}--{win}: {len(hit)} squares, {os.path.getsize(f) / 1e3:.0f} KB'


def land():
    """land layers per square, and one point per square: the average place of what stands there. A water system with several wells counts at its first."""
    cells, at = {}, {}
    for g in B.land_layers():
        if g['region'] == 'sjc':   # inside Washington's
            continue
        c, seen = cells.setdefault(g['id'], {}), set()
        for x, y, v, key in g['items']:
            if g['unit'] == 'count' and key in seen:
                continue
            seen.add(key)
            k = (int(np.floor(y / B.DLAT)), int(np.floor(x / B.DLON)))
            c[k] = c.get(k, 0) + v
            a = at.setdefault(k, [0, 0, 0]); a[0] += x; a[1] += y; a[2] += 1
    d = lambda s: [s[0]] + [b - a for a, b in zip(s, s[1:])]
    out = []
    for g in B.land_layers():
        if g['id'] in cells:
            c = sorted(cells[g['id']].items())
            out.append(dict(id=g['id'], unit=g['unit'], name=g['name'], y=d([k[0] for k, _ in c]), x=d([k[1] for k, _ in c]), v=[round(v * 100) for _, v in c]))
    return dict(dlat=B.DLAT, dlon=B.DLON, layers=out), sorted((k, a[0] / a[2], a[1] / a[2]) for k, a in at.items())


def land_hours(job):
    from scipy.spatial import cKDTree
    s, spots, n = job
    coast = json.load(open(os.path.join(B.OUT, f'{s}.json')))['coast']
    kx, ky = 111320.0 * np.cos(np.radians(48.57)) * 1.0017 / 1609.344, 111200.0 / 1609.344   # as land_counts
    c = np.array(coast['cells'], float).reshape(-1, 2)
    xy = np.stack([(c[:, 1] + 0.5) * coast['dlon'] * kx, (c[:, 0] + 0.5) * coast['dlat'] * ky], 1)
    when = np.full((n, len(xy)), 9999)
    for i, (f, r) in enumerate(zip(coast['first'], coast['runs'])):
        for h, m in zip(f, r):
            when[int(m), i] = h
    p = np.array([[x * kx, y * ky] for _, x, y in spots])
    got = np.full((2, n, len(p)), 9999)
    for m in range(n):
        for h in np.unique(when[m][when[m] < 9999]).tolist():
            tree = cKDTree(xy[when[m] == h])
            for b, mi in enumerate(B.LAND_BANDS):
                left = np.flatnonzero(got[b, m] == 9999)
                if len(left):
                    got[b, m, left[np.isfinite(tree.query(p[left], distance_upper_bound=mi)[0])]] = h
    hit = np.flatnonzero((got < 9999).any((0, 1)))
    enc = lambda h: '..' if h == 9999 else B36[h // 36] + B36[h % 36]
    out = dict(cells=[int(v) for j in hit for v in spots[j][0]], near=[''.join(enc(h) for h in got[0, :, j]) for j in hit], far=[''.join(enc(h) for h in got[1, :, j]) for j in hit])
    f = os.path.join(B.OUT, f'{s}--land.json')
    json.dump(out, open(f, 'w'), separators=(',', ':'))
    return f'  {s}: {len(hit)} land squares, {os.path.getsize(f) / 1e3:.0f} KB'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--only', default=''); ap.add_argument('--workers', type=int, default=5)
    a = ap.parse_args()
    t0 = time.time()
    layers = [g for g in B.impact_layers() if keep(g)]
    f = os.path.join(B.OUT, 'nearby.json')
    json.dump(nearby(layers), open(f, 'w'), separators=(',', ':'))
    print(f'nearby.json: {len(layers)} layers, {os.path.getsize(f) / 1e3:.0f} KB', flush=True)
    f = os.path.join(B.OUT, 'lots-sjc.json')
    d = lots()
    json.dump(d, open(f, 'w'), separators=(',', ':'))
    print(f'lots-sjc.json: {len(d["lots"])} lots, {os.path.getsize(f) / 1e3:.0f} KB; shore codes {d["forms"]}', flush=True)
    cells = sorted({tuple(map(int, k.split(','))) for g in layers if g['how'] == 'water' for k in g['cells']})
    pts = {p['id']: p for p in json.load(open(os.path.join(B.ROOT, 'scripts/spillrisk/points.json')))['points']}
    idx = os.path.join(B.OUT, 'scenarios.json'); index = json.load(open(idx))
    todo = [s for s in index['scenarios'] if not a.only or s in a.only.split(',')]
    with cf.ProcessPoolExecutor(a.workers) as ex:
        for line in ex.map(water, [(pts[s.split('--')[0]], s.split('--')[1], cells, 10) for s in todo]):
            print(line, flush=True)
    d, spots = land()
    f = os.path.join(B.OUT, 'land.json')
    json.dump(d, open(f, 'w'), separators=(',', ':'))
    print(f'land.json: {len(spots)} squares, {os.path.getsize(f) / 1e3:.0f} KB', flush=True)
    with cf.ProcessPoolExecutor(a.workers) as ex:
        for line in ex.map(land_hours, [(s, spots, 10) for s in todo]):
            print(line, flush=True)
    index['nearby'] = ['nearby', 'lots-sjc', 'land'] + [f'{s}--{k}' for s in index['scenarios'] for k in ('water', 'land') if os.path.exists(os.path.join(B.OUT, f'{s}--{k}.json'))]
    json.dump(index, open(idx, 'w'), indent=1)
    print(f'done in {time.time() - t0:.0f}s', flush=True)


if __name__ == '__main__':
    main()
