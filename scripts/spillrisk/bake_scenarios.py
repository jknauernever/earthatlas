"""Spill scenarios: bake the prebaked scenarios (approved points x weather windows) into compact per-scenario JSON.

Each scenario = a 10-member PyGNOME ensemble (run_spill.py) at one point under one real past 72 h of SSCOFS nowcast
currents and model wind. Member 0 is unperturbed; members 1-9 perturb wind speed x N(1, 0.2), wind direction +N(0, 15 deg)
and current speed x U(0.85, 1.15) (our choice, not a published scheme; fixed RNG 42 so a rebake is identical).

  data/spillrisk/env/bin/python -I scripts/spillrisk/bake_scenarios.py [--only point:window,...] [--workers 6]
        [--members 10]   (volume per point: points.json "volume" -> VOLUMES)

A point in the "pacific-link" set (points.json "set") lists several "volumes" and its "windows"; each volume is its own
scenario, <point>--<window>--<volume>, with the set's oil, release profile and particle count (SETS).

Outputs public/spillrisk-data/v2/ (served by vite on localhost; published to Blob later):
  scenarios.json                 index: points, windows, oils, volumes, scenario list, file list
  <point>--<window>.json         where the oil goes, the same at any volume: per hour, cells with the number of runs
                                 that have floating oil in them
                                 (packed, see pack_cells); per cell, the hour each run first
                                 put oil ashore there (coast); impacts by hour
  <point>--<window>--<volume>.json  the oil budget per hour (middle of the ten runs), the most oil ashore so far and the
                                 barrels ashore per cell (both middle/lowest/highest of the ten)
Impacts: Friends' /shoreline layers and B.C.'s open habitat layers in miles and acres (prep_shoreline.py), as the middle, lowest and highest of the ten
runs up to each hour; critical habitat and protected areas by the first hour each is reached (prep_impacts.py).
Raw member runs stay in data/spillrisk/scenarios/ (gitignored). Members already run are skipped (rerun-safe).
"""
import argparse, concurrent.futures as cf, datetime as dt, json, os, subprocess, sys, time
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
PY = os.path.join(ROOT, 'data/spillrisk/env/bin/python')
RUNS = os.path.join(ROOT, 'data/spillrisk/scenarios')
OUT = os.path.join(ROOT, 'public/spillrisk-data/v2')
LAND = os.path.join(ROOT, 'data/spillrisk/forcing/salish_v6_land_osm.bna')
OILS = {
    'AD00020': 'Alaska North Slope crude',
    'AD02070': 'Cold Lake Blend (diluted bitumen)',
}
# How each set of points is run. release: "hours:share,..." (run_spill.py). Pacific Link: the release DNV estimated for a
# laden tanker accident in the Trans Mountain filing (Vol. 8C, TR 8C-12, section 2.0): 25% in hour 1, the rest over 12 h.
SETS = {
    'today': dict(label="Today's tanker routes", oil='AD00020', release='1:1', elements=1000),
    'pacific-link': dict(label='Pacific Link route', oil='AD02070', release='1:0.25,12:0.75', elements=5000),
}
DLAT, DLON = 0.005, 0.0075
FINE = 4   # oil ashore is drawn in squares FINE times smaller each way (~140 m); the runs still agree at that size, floating oil's do not
IN_WATER, ON_LAND = 2, 3
HOURS = 72   # a window can set its own 'hours'

# Weather windows: the 72 h picked from NOAA NDBC buoy 46088 (New Dungeness) 2025 hourly wind (see docs/SPILLRISK_SCENARIOS.md)
WINDOWS = {
    'winter-storm': dict(start='2025-12-17T08', label='Winter storm, Dec 17–20, 2025',
                         why='The windiest 72 hours of winter 2025 at NOAA buoy 46088 (New Dungeness): mean 8.7 m/s, mostly from the southwest.'),
    'summer': dict(start='2025-08-03T07', label='Typical summer, Aug 3–6, 2025',
                   why='A typical summer 72 hours at NOAA buoy 46088 (New Dungeness): mean 5.1 m/s, the summer median, mostly from the southwest.'),
}
DEFAULT_WINDOWS = ('winter-storm', 'summer')
BUOY = 'https://www.ndbc.noaa.gov/station_page.php?station=46088'

# Pacific Link points: the same two starts, carried on to 15 days (the length Trans Mountain modeled)
WINDOWS['winter-15d'] = dict(start=WINDOWS['winter-storm']['start'], hours=360, label='Winter storm, 15 days from Dec 17, 2025',
                             why='Starts with the windiest 72 hours of winter 2025 at NOAA buoy 46088 (New Dungeness) and carries on to Jan 1, 2026.')
WINDOWS['summer-15d'] = dict(start=WINDOWS['summer']['start'], hours=360, label='Typical summer, 15 days from Aug 3, 2025',
                             why='Starts with a typical summer 72 hours at NOAA buoy 46088 (New Dungeness) and carries on to Aug 18, 2025.')
# Chosen because it can carry oil into Admiralty Inlet (Lovel's question, 2026-12-30; docs/SPILLRISK_SCENARIOS.md): what can happen, not what is likely
WINDOWS['may-15d'] = dict(start='2026-05-29T07', hours=360, label='Strong west wind, 15 days from May 29, 2026',
                             why='Picked because it can carry oil into Admiralty Inlet: three days of strong west wind in the strait. Starts at midnight local time.')

# Spill volumes, chosen per point in points.json ("volume"). Josh 2026-11-06: even-numbered points Exxon Valdez size,
# odd-numbered the federal planning size. Sources in docs/SPILLRISK_RESPONSE_TIMES.md.
VOLUMES = {
    'federal': dict(bbl=2500, short='2,500 barrels', label='2,500 barrels, the federal tanker planning size',
                    src='33 CFR 155.1020', url='https://www.law.cornell.edu/cfr/text/33/155.1020'),
    'valdez': dict(bbl=257000, short='257,000 barrels', label='257,000 barrels, as much as the Exxon Valdez',
                   src='EVOS Trustee Council', url='https://evostc.state.ak.us/oil-spill-facts/q-and-a/'),
    # Pacific Link (Lovel's request; full tanker required by Josh 2026-12-25). 40,000 t at 926.3 kg/m3 (Western Canadian
    # Select, CrudeMonitor) = 271,600 bbl. The filing gives it as an assumed response CAPACITY, not a predicted spill.
    'response': dict(bbl=271600, short='271,600 barrels', label='271,600 barrels, the 40,000-tonne spill response capacity assumed in Alberta’s submission',
                     src='Alberta submission', url='https://open.alberta.ca/dataset/a529e3da-6368-43d7-af43-74b1773be517/resource/6e43e4b4-3dfe-4c28-b723-116b6cab19ea/download/west-coast-oil-pipeline-project-submission-to-mpo.pdf'),
    'vlcc': dict(bbl=2200000, short='2.2 million barrels', label='2.2 million barrels, the entire cargo of a very large crude carrier (the U.S. “worst case discharge”)',
                 src='33 CFR 155.1020', url='https://www.law.cornell.edu/cfr/text/33/155.1020'),
}


def win_hours(win):
    return WINDOWS[win].get('hours', HOURS)


def sid(pt, win, vol):
    """scenario id: points with one fixed volume keep <point>--<window>"""
    return f'{pt["id"]}--{win}' + (f'--{vol}' if 'volumes' in pt else '')


def forcing(win):
    s = dt.datetime.strptime(WINDOWS[win]['start'], '%Y-%m-%dT%H')
    return os.path.join(ROOT, f'data/spillrisk/forcing/sscofs-nowcast-{s:%Y%m%dT%H}z-{win_hours(win)}h-surface.nc')


def buoy_water_temp(win):
    """mean sea-surface temperature at buoy 46088 over the window (NDBC stdmet WTMP)"""
    s = dt.datetime.strptime(WINDOWS[win]['start'], '%Y-%m-%dT%H')
    vals = []
    for line in open(os.path.join(ROOT, f'data/spillrisk/wind/46088h{s.year}.txt')):
        if line.startswith('#'):
            continue
        c = line.split()
        t = dt.datetime(int(c[0]), int(c[1]), int(c[2]), int(c[3]), int(c[4]))
        if s <= t <= s + dt.timedelta(hours=win_hours(win)) and float(c[14]) < 90:
            vals.append(float(c[14]))
    return round(float(np.mean(vals)), 1)


def members(n):
    r = np.random.default_rng(42)
    out = []
    for i in range(n):
        ws, wr, cs = (1.0, 0.0, 1.0) if i == 0 else (max(0.4, r.normal(1, 0.2)), r.normal(0, 15), r.uniform(0.85, 1.15))
        out.append((i, round(ws, 3), round(wr, 1), round(cs, 3)))
    return out


def run_member(job):
    pt, win, vol, (i, ws, wr, cs), wtemp = job
    amount, cfg = float(VOLUMES[vol]['bbl']), SETS[pt.get('set', 'today')]
    out = run_path(pt, win, vol, i)
    meta = out.replace('.npz', '.json')
    if os.path.exists(meta):
        m = json.load(open(meta))
        if (m.get('amount_bbl'), m.get('release', '1:1'), m['oil'], m['elements']) == (amount, cfg['release'], cfg['oil'] + '.json', cfg['elements']):
            return out
    os.makedirs(os.path.dirname(out), exist_ok=True)
    cmd = [PY, '-I', os.path.join(ROOT, 'scripts/spillrisk/run_spill.py'), forcing(win), str(pt['lon']), str(pt['lat']),
           str(win_hours(win)), os.path.join(ROOT, f'data/spillrisk/oils/{cfg["oil"]}.json'), out, '--seed', str(i), '--wind-scale', str(ws), '--wind-rot', str(wr), '--cur-scale', str(cs),
           '--land', LAND, '--amount-bbl', str(amount), '--water-temp-c', str(wtemp),
           '--release', cfg['release'], '--elements', str(cfg['elements'])]
    r = subprocess.run(cmd, capture_output=True, text=True, cwd=ROOT)
    if r.returncode:
        raise RuntimeError(f'{out}: {r.stderr[-2000:]}')
    return out


def run_path(pt, win, vol, i):
    """Volume does not move the particles (checked: positions and status identical in all ten Arachne runs), so runs 2-10,
    which only say where oil goes, are run once, at the point's first volume. Run 1 is run at every volume, for its barrels."""
    return os.path.join(RUNS, sid(pt, win, vol if i == 0 or 'volumes' not in pt else pt['volumes'][0]), f'm{i:02d}.npz')


def cell_ids(pos):
    return np.floor(pos[:, 1] / DLAT).astype(np.int32), np.floor(pos[:, 0] / DLON).astype(np.int32)


GAPS = [chr(c) for c in range(35, 126) if c != 92]   # 90 characters that JSON does not escape; '~' = skip 90 more


def impact_layers():
    """prep_shoreline.py's layers, then prep_protected.py's"""
    return [g for n in ('shoreline', 'protected') for g in json.load(open(os.path.join(ROOT, f'data/spillrisk/impact/{n}.json')))]


def pack_cells(idx, k):
    """one hour's cells: idx = sorted positions in the scenario's cell list, as gaps (one character each); k = runs, 1-10, as 0-9"""
    out, prev = [], -1
    for i in idx.tolist():
        g = i - prev - 1
        out.append('~' * (g // 90) + GAPS[g % 90])
        prev = i
    return ''.join(out), ''.join(str(x - 1) for x in k.tolist())


def steps(a, nd):
    """per-hour values -> [[hour, value...], ...] only where something changes. a: columns x hours"""
    out = []
    for h, row in enumerate(np.round(a.T, nd).tolist()):
        if any(row) if not out else row != out[-1][1:]:
            out.append([h, *row])
    return out


def movement(pt, win, n, index, layers, land=True):
    """everything that does not depend on the volume. land=False: without the slow count of what is on land"""
    first_vol = pt.get('volumes', [pt.get('volume')])[0]
    mem = [np.load(run_path(pt, win, first_vol, i)) for i in range(n)]
    H = min(len({k[:4] for k in z.files}) for z in mem)
    key = lambda pos: np.floor(pos[:, 1] / DLAT).astype(np.int64) * 100000 + np.floor(pos[:, 0] / DLON).astype(np.int64) + 50000
    fkey = lambda pos: np.floor(pos[:, 1] / DLAT * FINE).astype(np.int64) * 1000000 + np.floor(pos[:, 0] / DLON * FINE).astype(np.int64) + 500000
    oiled, shored, afloat = [], [], []   # [hour][member] -> cells with any oil / with oil ashore / with floating oil
    landed = [{} for _ in range(n)]      # [member] fine cell -> first hour ashore
    hours, shore_first = [{} for _ in range(H)], [None] * n
    for h in range(H):
        a, b, w = [], [], []
        for m, z in enumerate(mem):
            pos, st = z[f'h{h:03d}_best_pos'], z[f'h{h:03d}_best_status']
            on = st == ON_LAND
            if shore_first[m] is None and on.any():
                shore_first[m] = h
            a.append(np.unique(key(pos[on | (st == IN_WATER)]))); b.append(np.unique(key(pos[on]))); w.append(np.unique(key(pos[st == IN_WATER])))
            for c in np.unique(fkey(pos[on])).tolist():
                landed[m].setdefault(c, h)
        oiled.append(a); shored.append(b); afloat.append(w)
    every = np.unique(np.concatenate([c for a in oiled for c in a]))
    NEVER = 9999
    first = {'water': np.full((n, len(every)), NEVER), 'shore': np.full((n, len(every)), NEVER)}   # first hour, per run and cell
    for h in range(H):
        cnt = np.zeros(len(every), int)
        for m in range(n):
            for how, src in (('water', oiled), ('shore', shored)):
                i = np.searchsorted(every, src[h][m])
                first[how][m, i] = np.minimum(first[how][m, i], h)
            cnt[np.searchsorted(every, afloat[h][m])] += 1
        i = np.flatnonzero(cnt)
        hours[h]['g'], hours[h]['k'] = pack_cells(i, cnt[i])
    # oil ashore is cumulative on the map: per fine cell, the hour each run first put oil ashore there (runs that never did left out)
    fine = sorted(set().union(*landed))
    coast = dict(dlat=DLAT / FINE, dlon=DLON / FINE, cells=[x for c in fine for x in (c // 1000000, c % 1000000 - 500000)],
                 first=[sorted(d[c] for d in landed if c in d) for c in fine],
                 # which run each of those hours belongs to, one digit per hour: the place picker needs one arrival per run
                 runs=[''.join(str(m) for _, m in sorted((d[c], m) for m, d in enumerate(landed) if c in d)) for c in fine])
    at = {int(c): i for i, c in enumerate(every)}
    pos_of = lambda cell: at.get(int(cell[0]) * 100000 + int(cell[1]) + 50000)
    # Friends' and B.C. layers: miles or acres in the cells each run has reached by each hour
    shoreline = []
    for g in layers:
        hit = [(pos_of(c.split(',')), v) for c, v in g['cells'].items()]
        hit = [(i, v) for i, v in hit if i is not None]
        if not hit:
            continue
        ix, v = np.array([i for i, _ in hit]), np.array([v for _, v in hit])
        f = first[g['how']][:, ix]
        by_run = np.array([np.cumsum(np.bincount(f[m][f[m] < H], weights=v[f[m] < H], minlength=H)) for m in range(n)])
        s = steps(np.array([np.median(by_run, 0), by_run.min(0), by_run.max(0)]), 2)
        if s:
            shoreline.append(dict(id=g['id'], by_hour=s))
    # critical habitat and protected areas: the first hour each place is reached in any run, and in at least 7 of 10
    feats, fc = index['features'], {}
    for c, fids in index['cells'].items():
        i = pos_of(c.split(','))
        if i is not None:
            for fid in fids:
                if feats[fid]['layer'] != 'friends':
                    fc.setdefault(fid, []).append(i)
    groups, need = {}, -(-7 * n // 10)
    for fid, ix in fc.items():
        f, h = feats[fid], np.sort(first['water'][:, ix].min(1))
        g = groups.setdefault((f['layer'], f['group']), dict(layer=f['layer'], group=f['group'], src=f['src'], url=f['url'], first=[], first_likely=[]))
        g['first'].append(int(h[0]))
        if h[need - 1] < H:
            g['first_likely'].append(int(h[need - 1]))
    for g in groups.values():
        g['first'].sort(); g['first_likely'].sort()
    hit = [s for s in shore_first if s is not None]
    iy, ix = every // 100000, every % 100000 - 50000
    return dict(id=f'{pt["id"]}--{win}', point=pt['id'], window=win, hours_n=H, members=n, grid=dict(dlat=DLAT, dlon=DLON),
                cells=np.stack([iy, ix], 1).ravel().tolist(),
                shore=dict(members_reaching=len(hit), first_min=min(hit) if hit else None, first_max=max(hit) if hit else None),
                coast=coast, shoreline=shoreline, land=land_counts(coast, H, n) if land else [], impacts=sorted(groups.values(), key=lambda g: (g['first'][0], g['layer'])), hours=hours)


LAND_BANDS = (0.7, 2.6)   # miles from oiled shore (Josh 2026-12-27; the Hebei Spirit health bands, 1.1 and 4.2 km: docs/SPILLRISK_LAND_IMPACTS.md)


def land_layers():
    """San Juan County (prep_land.py), then Washington State, the county included, and B.C. (prep_land_more.py)"""
    out = []
    for region, f in (('sjc', 'land'), ('wa', 'land-wa'), ('bc', 'land-bc')):
        p = os.path.join(ROOT, f'data/spillrisk/impact/{f}.json')
        out += [dict(g, region=region) for g in json.load(open(p))] if os.path.exists(p) else []
    return out


def land_counts(coast, H, n, layers=None):
    """what stands near oiled shore (land_layers). Per hour: [hour, middle/lowest/highest within 0.7 miles, the same for
    2.6 miles, the first included]. Straight-line distance to the middle of the ~140 m squares with oil ashore so far in that run."""
    from scipy.spatial import cKDTree
    layers = layers or land_layers()
    kx, ky = 111320.0 * np.cos(np.radians(48.57)) * 1.0017 / 1609.344, 111200.0 / 1609.344
    c = np.array(coast['cells'], float).reshape(-1, 2)
    xy = np.stack([(c[:, 1] + 0.5) * coast['dlon'] * kx, (c[:, 0] + 0.5) * coast['dlat'] * ky], 1)
    when = np.full((n, len(xy)), H)
    for i, (f, r) in enumerate(zip(coast['first'], coast['runs'])):
        for h, m in zip(f, r):
            when[int(m), i] = h
    out, whole = [], cKDTree(xy[(when < H).any(0)])
    items = [(g, np.array([[t[0] * kx, t[1] * ky] for t in g['items']]), np.array([t[2] for t in g['items']]), np.unique([str(t[3]) for t in g['items']], return_inverse=True)[1]) for g in layers]
    near = [[np.full((n, len(v)), H) for _ in LAND_BANDS] for _, _, v, _ in items]
    can = [[np.isfinite(whole.query(p, distance_upper_bound=mi)[0]) for mi in LAND_BANDS] for _, p, _, _ in items]   # places no run ever gets near
    for m in range(n):   # shore oiled in this run, hour by hour: only what is not yet inside a band is looked up
        for h in np.unique(when[m][when[m] < H]).tolist():
            tree = cKDTree(xy[when[m] == h])
            for (g, p, v, _), bands, ok in zip(items, near, can):
                for b, mi in enumerate(LAND_BANDS):
                    left = np.flatnonzero((bands[b][m] == H) & ok[b])
                    if len(left):
                        bands[b][m, left[np.isfinite(tree.query(p[left], distance_upper_bound=mi)[0])]] = h
    for (g, p, v, key), bands in zip(items, near):
        first = []
        for b in bands:   # an item with several places (a water system's wells) counts once, at its nearest
            k = np.full((n, key.max() + 1), H)
            for m in range(n):
                np.minimum.at(k[m], key, b[m])
            first.append(k)
        worth = np.zeros(key.max() + 1); worth[key] = v
        cum = [np.array([np.cumsum(np.bincount(f[m][f[m] < H], weights=worth[f[m] < H], minlength=H)) for m in range(n)]) for f in first]
        two = (cum[0], cum[1])   # the second includes the first (Josh 2026-12-27)
        s = steps(np.concatenate([[np.median(x, 0), x.min(0), x.max(0)] for x in two]), 0 if g['unit'] != 'miles' else 1)
        if s:
            out.append(dict(id=g['id'], by_hour=s))
    return out


def land_bands(coast, H, n, path):
    """a picture for the map of the land near oiled shore (prep_land_mask.py's grid): red = the hour at least half the runs have oil ashore
    within 0.7 miles, green = the same for 2.6 miles; 0 = never. Hour h is stored as 1 + h * scale, so hours up to 254 are exact."""
    from PIL import Image
    z = np.load(os.path.join(ROOT, 'data/spillrisk/impact/land_mask.npz'))
    land, step, west, top = z['land'], float(z['step']), float(z['west']), float(z['top'])
    if os.path.exists(path):
        os.remove(path)
    c = np.array(coast['cells'], float).reshape(-1, 2)
    lat = np.radians((c[:, 0] + 0.5) * coast['dlat'])
    px = ((c[:, 1] + 0.5) * coast['dlon'] - west) / step
    py = (top - np.degrees(np.log(np.tan(np.pi / 4 + lat / 2)))) / step
    out = []
    for mi in LAND_BANDS:
        when = np.full((n, *land.shape), 9999, np.uint16)
        for i, (f, r) in enumerate(zip(coast['first'], coast['runs'])):
            q = mi * 1609.344 / (step * 111320 * np.cos(lat[i]))
            y0, y1, x0, x1 = max(0, int(py[i] - q)), int(py[i] + q) + 2, max(0, int(px[i] - q)), int(px[i] + q) + 2
            if y1 <= y0 or x1 <= x0 or y0 >= land.shape[0] or x0 >= land.shape[1]:
                continue   # off the grid
            Y, X = np.ogrid[y0:min(y1, land.shape[0]), x0:min(x1, land.shape[1])]
            disc = (Y + 0.5 - py[i]) ** 2 + (X + 0.5 - px[i]) ** 2 <= q * q
            for h, m in zip(f, r):
                w = when[int(m), y0:y1, x0:x1]
                w[disc & (w > h)] = h
        half = (n + 1) // 2 - 1
        rows = [np.partition(when[:, y:y + 200], half, axis=0)[half] for y in range(0, land.shape[0], 200)]
        t = np.concatenate(rows)
        out.append(np.where(land & (t < 9999), 1 + (t * min(1, 254 / H)).astype(int), 0).astype(np.uint8))
    ys, xs = np.nonzero(out[1])
    if not len(ys):
        return None
    a, b, c0, d = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    Image.fromarray(np.stack([out[0][a:b, c0:d], out[1][a:b, c0:d], np.zeros((b - a, d - c0), np.uint8)], 2)).save(path, optimize=True)
    la = lambda y: float(np.degrees(2 * np.arctan(np.exp(np.radians(top - y * step))) - np.pi / 2))
    e, w, n_, s = west + d * step, west + c0 * step, la(a), la(b)
    return dict(scale=min(1, 254 / H), corners=[[round(x, 6), round(y, 6)] for x, y in ((w, n_), (e, n_), (e, s), (w, s))])


def two_figures(x):
    d = 10.0 ** np.maximum(0, np.floor(np.log10(np.maximum(x, 1))) - 1)
    return np.round(x / d) * d


def coast_barrels(pt, win, vol, n):
    """Barrels ashore per ~550 m cell, cumulative: the most each run has had ashore there up to each hour, as the middle, lowest
    and highest of the runs. Runs 2-10 exist at one volume only: their shares of the spill are applied to this one (run 1, which
    exists at both, differs by 0.5% on average, 3% at most). Never add cells up: the model floats oil off one shore onto another."""
    amount, keys, vals = float(VOLUMES[vol]['bbl']), [], []
    for m in range(n):
        path = run_path(pt, win, vol, m)
        z = np.load(path)
        rel = max(b.get('amount_released', 0) for b in json.load(open(path.replace('.npz', '.json')))['budget_kg']) or 1
        H = len({k[:4] for k in z.files})
        ks, vs = [], []
        for h in range(H):
            on = z[f'h{h:03d}_best_status'] == ON_LAND
            iy, ix = cell_ids(z[f'h{h:03d}_best_pos'][on])
            u, i = np.unique(iy.astype(np.int64) * 100000 + ix + 50000, return_inverse=True)
            ks.append(u); vs.append(np.bincount(i, z[f'h{h:03d}_best_mass'][on], len(u)) / rel * amount if h and len(u) else np.zeros(len(u)))
        keys.append(ks); vals.append(vs)
    every = np.unique(np.concatenate([u for ks in keys for u in ks]))
    a = np.zeros((n, H, len(every)))
    for m in range(n):
        for h in range(H):
            a[m, h, np.searchsorted(every, keys[m][h])] = vals[m][h]
    a = np.maximum.accumulate(a, 1)
    q = two_figures(np.stack([np.median(a, 0), a.min(0), a.max(0)], 2))   # hour x cell x (middle, lowest, highest)
    by_hour = []
    for c in range(len(every)):
        ch = np.flatnonzero(np.any(np.diff(q[:, c], axis=0, prepend=0) != 0, 1))
        by_hour.append([int(x) for h in ch for x in (h, *q[h, c])])
    return dict(cells=[x for c in every.tolist() for x in (c // 100000, c % 100000 - 50000)], by_hour=by_hour)


def budget(pt, win, vol, n):
    """the oil budget (PyGNOME mass balance) as shares of the spill, per hour: the middle of the runs, scaled so the parts add up
    to what has been released (the middles alone miss it by up to 3%); and the most oil each run has had ashore at once up to
    that hour, as middle, lowest and highest. Same volume rule for runs 2-10 as coast_barrels."""
    a = []
    for m in range(n):
        b = json.load(open(run_path(pt, win, vol, m).replace('.npz', '.json')))['budget_kg']
        rel = max(x.get('amount_released', 0) for x in b) or 1
        a.append([[x.get(k, 0) / rel for k in ('floating', 'evaporated', 'natural_dispersion', 'beached', 'off_maps')] for x in b])
    a = np.array(a)   # run x hour x part
    mid, out = np.median(a, 0), np.median(a.sum(2), 0)
    mid *= (out / np.maximum(mid.sum(1), 1e-12))[:, None]
    most = np.maximum.accumulate(a[:, :, 3], 1)
    return np.round(mid, 4).tolist(), np.round(np.stack([np.median(most, 0), most.min(0), most.max(0)], 1), 4).tolist()


def volume(pt, win, vol, wtemp, n):
    """one volume: where the oil is (budget) and the barrels ashore, over all runs"""
    amount, cfg = float(VOLUMES[vol]['bbl']), SETS[pt.get('set', 'today')]
    meta = json.load(open(run_path(pt, win, vol, 0).replace('.npz', '.json')))
    bud, most = budget(pt, win, vol, n)
    return dict(id=f'{pt["id"]}--{win}--{vol}', volume=vol, oil=cfg['oil'], release=cfg['release'], start=meta['start'], amount_bbl=amount, amount_label=VOLUMES[vol]['label'], water_temp_c=wtemp,
                budget=bud, ashore_most=most, coast_bbl=coast_barrels(pt, win, vol, n))


def bake(job):
    """write one point x window; returns a line for the log"""
    pt, win, vols, n, wtemp = job
    index = json.load(open(os.path.join(ROOT, 'data/spillrisk/impact/index.json')))
    layers = impact_layers()
    dump = lambda d: json.dump(d, open(os.path.join(OUT, d['id'] + '.json'), 'w'), separators=(',', ':'))
    m = movement(pt, win, n, index, layers)
    m['bands'] = land_bands(m['coast'], m['hours_n'], n, os.path.join(OUT, m['id'] + '--bands.png'))
    dump(m)
    for v in vols:
        dump(volume(pt, win, v, wtemp, n))
    return f'  {m["id"]}: shore {m["shore"]}, {len(m["shoreline"])} shoreline layers, {len(m["impacts"])} other groups'


def land_only(job):
    pt, win, _, n, _ = job
    f = os.path.join(OUT, f'{pt["id"]}--{win}.json')
    d = json.load(open(f))
    d['land'] = land_counts(d['coast'], d['hours_n'], d['members'])
    d['bands'] = land_bands(d['coast'], d['hours_n'], d['members'], f.replace('.json', '--bands.png'))
    json.dump(d, open(f, 'w'), separators=(',', ':'))
    return f'  {d["id"]}: {len(d["land"])} land rows'


def run_one(w):
    return w[0](w[1])


def some_layers(job):
    """count only the named layers and put them in the page file already baked"""
    pt, win, ids, n = job
    f = os.path.join(OUT, f'{pt["id"]}--{win}.json')
    d = json.load(open(f))
    for key, all_, count in (('shoreline', impact_layers(), lambda ls: movement(pt, win, n, dict(features=[], cells={}), ls, land=False)['shoreline']),
                             ('land', land_layers(), lambda ls: land_counts(d['coast'], d['hours_n'], n, ls))):
        ls = [g for g in all_ if g['id'] in ids]
        if ls:
            got = {x['id']: x for x in d[key] if x['id'] not in ids} | {x['id']: x for x in count(ls)}
            d[key] = [got[g['id']] for g in all_ if g['id'] in got]
    json.dump(d, open(f, 'w'), separators=(',', ':'))
    return f'  {d["id"]}: {len(d["shoreline"])} shoreline, {len(d["land"])} land rows'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--only', default='')
    ap.add_argument('--workers', type=int, default=6)
    ap.add_argument('--members', type=int, default=10)
    ap.add_argument('--land-only', action='store_true', help='only redo the "on land" counts in the page files already baked')
    ap.add_argument('--layers', default='', help='only count these layer ids (shoreline or land), into the page files already baked')
    ap.add_argument('--runs-only', action='store_true', help='run the model, write no page files')
    a = ap.parse_args()
    pts = {p['id']: p for p in json.load(open(os.path.join(ROOT, 'scripts/spillrisk/points.json')))['points']}
    todo = [(p, w, v) for w in WINDOWS for p in pts if w in pts[p].get('windows', DEFAULT_WINDOWS)
            for v in pts[p].get('volumes', [pts[p].get('volume')])]
    if a.only:   # point:window or point:window:volume
        want = [tuple(x.split(':')) for x in a.only.split(',')]
        todo = [t for t in todo if any(t[:len(x)] == x for x in want)]
    # the winter 15-day window runs past the 2025 buoy file into Jan 1: the mean is over the hours the file has
    wt = {w: buoy_water_temp(w) for w in WINDOWS}
    jobs = [(pts[p], w, v, m, wt[w]) for p, w, v in todo for m in members(a.members) if m[0] == 0 or v == pts[p].get('volumes', [v])[0]]
    t0 = time.time()
    print(f'{len(todo)} scenarios, {len(jobs)} member runs, {a.workers} workers; water temp {wt}', flush=True)
    with cf.ThreadPoolExecutor(a.workers) as ex:
        jobs = [] if a.land_only or a.layers else jobs
        for k, out in enumerate(ex.map(run_member, jobs), 1):
            if k % 10 == 0 or k == len(jobs):
                print(f'  {k}/{len(jobs)} members, {time.time() - t0:.0f}s', flush=True)
    if a.runs_only:
        return
    os.makedirs(OUT, exist_ok=True)
    pw = {}
    for p, w, v in todo:
        pw.setdefault((p, w), []).append(v)
    with cf.ProcessPoolExecutor(min(a.workers, 6)) as ex:
        work = [(some_layers, (pts[p], w, set(a.layers.split(',')), a.members)) if a.layers else (land_only if a.land_only else bake, (pts[p], w, vs, a.members, wt[w])) for (p, w), vs in pw.items()]
        for line in ex.map(run_one, work):
            print(line, flush=True)
    # index of everything baked so far, in points.json order
    have = lambda x: os.path.exists(os.path.join(OUT, x + '.json'))
    done = [f'{p}--{w}' for p in pts for w in pts[p].get('windows', DEFAULT_WINDOWS) if have(f'{p}--{w}')]
    files = done + [f'{d}--{v}' for d in done for v in pts[d.split('--')[0]].get('volumes', [pts[d.split('--')[0]].get('volume')]) if have(f'{d}--{v}')]
    layers = [{k: g[k] for k in ('id', 'region', 'section', 'name', 'how', 'unit', 'total')} for g in impact_layers()]
    oil = lambda k: dict(id=k, name=OILS[k], adios_name=json.load(open(os.path.join(ROOT, f'data/spillrisk/oils/{k}.json')))['metadata']['name'],
                         url=f'https://github.com/NOAA-ORR-ERD/noaa-oil-data/blob/production/data/oil/AD/{k}.json')   # NOAA's own copy; the adios.orr.noaa.gov page often times out
    json.dump(dict(
        points=list(pts.values()),
        windows=[dict(id=k, **v, water_temp_c=wt[k], buoy_url=BUOY) for k, v in WINDOWS.items()],
        oil=oil('AD00020'), oils={k: oil(k) for k in OILS}, sets=SETS,
        volumes=VOLUMES, shoreline=layers, land=[{k: g[k] for k in ('id', 'name', 'unit', 'total', 'region')} for g in land_layers()],
        scenarios=done, files=files, bands=[f'{d}--bands.png' for d in done if os.path.exists(os.path.join(OUT, f'{d}--bands.png'))], baked=time.strftime('%Y-%m-%d %H:%M'),
    ), open(os.path.join(OUT, 'scenarios.json'), 'w'), indent=1)
    print(f'done in {time.time() - t0:.0f}s', flush=True)


if __name__ == '__main__':
    main()
