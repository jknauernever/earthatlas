#!/usr/bin/env python3
"""
Stream order for the national 3DHP files, whose own streamorder column is almost entirely empty (FY26 files).

  uv run --no-project --with pyogrio --with pyarrow --with shapely --with numba python scripts/national/rivers/order.py <out.npz> A.gdb [B.gdb …]

Strahler's rule along the network: a line nothing flows into is 1; where two of the same order meet, the next is one higher. Lines
join where their ends share a point, and run the way they were drawn (flowdirection 1). Where a river splits, the branch on the same
mainstem carries the order on; the others are given the same order but count for nothing where they rejoin, so side channels do not
raise it (a canal leaving a river does not take its order). Loops are broken at the line fed by the largest river so far. On 16,929 lines in Virginia whose order the USGS service does
have, 99% match; the rest are mostly tiny side lines of large rivers that come out too big.
Output: id (the id3dhp code read as base 36, sorted) and order.
"""
import sys, time
import numba as nb, numpy as np, pyarrow as pa, pyogrio, shapely


def read(path):
    ids, stems, named, canal, a, b = [], [], [], [], [], []
    with pyogrio.open_arrow(path, layer='hydro_3dhp_all_flowline', columns=['id3dhp', 'mainstemid', 'gnisid', 'featuretypelabel'], batch_size=65536, use_pyarrow=True) as (meta, reader):
        gcol = meta['geometry_name'] or 'wkb_geometry'
        for batch in reader:
            g = shapely.from_wkb(np.asarray(batch.column(gcol).to_numpy(zero_copy_only=False)))
            n = shapely.get_num_coordinates(g); ok = n > 1
            xy = np.round(shapely.get_coordinates(g[ok]) * 100).astype(np.int64)                # centimeters
            end = np.cumsum(n[ok]); start = end - n[ok]; key = lambda p: p[:, 0] * 4_000_000_007 + p[:, 1]
            ids.append(np.array([int(s, 36) for s, k in zip(batch.column('id3dhp').to_pylist(), ok) if k], np.int64))
            stems.append(np.array([hash(s) if s else 0 for s, k in zip(batch.column('mainstemid').to_pylist(), ok) if k], np.int64))
            canal.append(np.array([s == 'Canal' for s in batch.column('featuretypelabel').to_pylist()], np.bool_)[ok]); named.append(np.asarray(batch.column('gnisid').is_valid())[ok]); a.append(key(xy[start])); b.append(key(xy[end - 1]))
    return [np.concatenate(v) for v in (ids, stems, named, canal, a, b)]


@nb.njit
def strahler(src, dst, stem, named, canal, nodes):
    m = len(src); order = np.zeros(m, np.int16); show = np.zeros(m, np.int16); seen = np.zeros(nodes, np.bool_); forced = 0; rest = 0
    first = np.zeros(nodes + 1, np.int64); wait = np.zeros(nodes, np.int32)
    for e in range(m): first[src[e] + 1] += 1; wait[dst[e]] += 1
    for i in range(nodes): first[i + 1] += first[i]
    out = np.empty(m, np.int64); at = first[:-1].copy()
    for e in range(m): out[at[src[e]]] = e; at[src[e]] += 1
    top = np.zeros(nodes, np.int16); ties = np.zeros(nodes, np.int32); side = np.zeros(nodes, np.int16); lead = np.full(nodes, -1, np.int64); fed = wait > 0
    stack = np.empty(nodes, np.int64); k = 0
    for i in range(nodes):
        if wait[i] == 0: stack[k] = i; k += 1
    while True:
        if k == 0:                                      # only loops are left: open one, at a place a finished river already reaches
            while rest < nodes and (seen[rest] or lead[rest] < 0): rest += 1
            if rest == nodes:
                left = np.flatnonzero(~seen)
                again = left[lead[left] >= 0]
                if len(again): rest = again[0]
                elif len(left): rest = left[0]
                else: break
            stack[0] = rest; k = 1; forced += 1
            if rest + 1 < nodes and lead[rest] >= 0: rest += 1
            else: rest = 0
        k -= 1; i = stack[k]; lo, hi = first[i], first[i + 1]
        if seen[i]: continue
        seen[i] = True
        if lo == hi: continue
        o = 1 if not fed[i] else top[i] + 1 if ties[i] > 1 and top[i] > 0 else top[i]
        best = out[lo]; score = -1
        for j in range(lo, hi):
            e = out[j]; s = (2 if lead[i] >= 0 and stem[e] != 0 and stem[e] == stem[lead[i]] else 0) + (1 if named[e] else 0)
            if s > score: best, score = e, s
        for j in range(lo, hi):
            e = out[j]; order[e] = o if e == best or not fed[i] else 0; show[e] = order[e] if canal[e] else max(o, side[i]); d = dst[e]
            if seen[d]: continue
            if show[e] > order[e] and show[e] > side[d]: side[d] = show[e]
            if order[e] > top[d]: top[d], ties[d], lead[d] = order[e], 1, e
            elif order[e] == top[d]:
                ties[d] += 1
                if lead[d] < 0: lead[d] = e
            wait[d] -= 1
            if wait[d] == 0: stack[k] = d; k += 1
    return show, forced


if __name__ == '__main__':
    out, *paths = sys.argv[1:]; ids_, orders_ = [], []
    for p in paths:
        t = time.time(); ids, stem, named, canal, a, b = read(p); print(p.split('/')[-1], len(ids), f'lines read in {time.time() - t:.0f} s', flush=True)
        keys, ends = np.unique(np.concatenate([a, b]), return_inverse=True); m = len(ids)
        order, forced = strahler(ends[:m], ends[m:], stem, named, canal, len(keys))
        print('  loops opened:', forced, '| orders', dict(zip(*(v.tolist() for v in np.unique(order, return_counts=True)))), f'| {time.time() - t:.0f} s', flush=True)
        ids_.append(ids); orders_.append(np.maximum(order, 1))
    ids, order = np.concatenate(ids_), np.concatenate(orders_); s = np.argsort(ids, kind='stable'); np.savez(out, id=ids[s], order=order[s].astype(np.int8))
