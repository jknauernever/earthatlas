#!/usr/bin/env python3
"""
Bake the two "how wet is the ground" replays for /inmotion: rainfall totals and soil wetness, US lower 48, over the past
week: rain every 3 hours, soil every 6. Same tape format as bake-gsmap-tape.py (8-bit PNG per frame + index), 0.04 degree cells (about
2.5 miles).

  rain   NOAA MRMS MultiSensor QPE Pass 2 (radar corrected with rain gauges, 1 km, hourly, about an hour behind), as the rain
         that fell in the 1, 3 and 7 days BEFORE each frame. NOAA publishes 24 h and 72 h totals; 7 days = 72 h + the 72 h
         before that + the 24 h before that. Kinds rain-total-1d / -3d / -7d. byte = round(sqrt(mm) * 10), 0 = no data.
  soil   NOAA National Water Model analysis, SOILSAT_TOP: how full of water the top two soil layers (0-40 cm) are, 1 km. A
         MODEL ESTIMATE. Kind soil-wetness. byte = round(percent), 0 = no data. Each source file is 130 MB; only the
         soil part (about 17 MB) is read, by byte range.

Usage: python scripts/bake-wet-ground.py rain|soil [--limit N]     (--limit 2 locally: the newest two frames)
       python scripts/bake-wet-ground.py mask                      (rebuild wet-ground-mask.json; rarely needed)
Publishes through api/cron/clouds-ingest when CLOUDS_INGEST_URL and CRON_SECRET are set, else into public/dev-data.
"""
import argparse
import base64
import gzip
import http.client
import importlib.util
import io
import json
import os

import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from _rain_common import b64file, publish, read_tape  # noqa: E402

MRMS = "https://noaa-mrms-pds.s3.amazonaws.com"
NWM = "https://noaa-nwm-pds.s3.amazonaws.com"
RAIN_STEP_H, SOIL_STEP_H, DAYS = 3, 6, 7                    # soil changes slowly, and each of its frames is 17 MB to read
BLOCK = 4                                                  # 0.01 -> 0.04 degree
NLAT, NLON = 3500 // BLOCK, 7000 // BLOCK
GRID = {"nLat": NLAT, "nLon": NLON, "lat0": 54.98, "dLat": -0.04, "lon0": -129.98, "dLon": 0.04}
COARSE = 5                                                 # the small first-paint grid: 0.2 degree
RAIN_Q, SOIL_Q = 10, 1
MASK_FILE = os.path.join(HERE, "wet-ground-mask.json")
WINDOWS = {"1d": [("24H", 0)], "3d": [("72H", 0)], "7d": [("72H", 0), ("72H", 72), ("24H", 144)]}
RAIN_SOURCE = "NOAA MRMS MultiSensor QPE Pass 2 (radar corrected with rain gauges), 1 km averaged to 0.04 degrees"
SOIL_SOURCE = "NOAA National Water Model analysis, SOILSAT_TOP (top 0-40 cm of soil), 1 km averaged to 0.04 degrees"


def fetch(url, headers=None, method=None):
    """One request, tried again when the connection drops (NOAA's bucket resets one now and then). A 404 is an answer."""
    for attempt in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers or {}, method=method), timeout=120) as r:
                return r.headers, r.read()
        except urllib.error.HTTPError as e:
            if e.code < 500 or attempt == 3:
                raise
        except (urllib.error.URLError, TimeoutError, ConnectionError, http.client.IncompleteRead):
            if attempt == 3:
                raise
        time.sleep(2 * (attempt + 1))


def slots(step):
    """Frame times, newest first, every `step` hours on the clock."""
    now = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    now -= timedelta(hours=now.hour % step)
    return [now - timedelta(hours=step * i) for i in range(DAYS * 24 // step + 1)]


# ---- rain ----------------------------------------------------------------------------------------------------------------

def decode_grib(raw_gz):
    import eccodes as ec
    h = ec.codes_new_from_message(gzip.decompress(raw_gz))
    try:
        if (ec.codes_get(h, "Ni"), ec.codes_get(h, "Nj")) != (7000, 3500):
            raise RuntimeError("unexpected MRMS grid")
        v = ec.codes_get_values(h).astype(np.float32)
    finally:
        ec.codes_release(h)
    return np.where((v < 0) | (v >= 9990), np.nan, v).reshape(3500, 7000)     # negatives are "no coverage" flags


def block_mean(a):
    b = a.reshape(NLAT, BLOCK, NLON, BLOCK)
    ok = np.isfinite(b)
    n = ok.sum(axis=(1, 3))
    s = np.where(ok, b, 0).sum(axis=(1, 3))
    return np.where(n > 0, s / np.maximum(n, 1), np.nan).astype(np.float32)


def drop_spikes(a):
    """
    Blank a cell that reads far above everything around it: a bad gauge or a radar echo off a mountain. (2026-12-30: one spot
    by Mt. Baker showed 33 inches in 3 days with under 10 anywhere near it.) Left blank, never replaced with a made-up number.
    """
    r = 4
    p = np.pad(np.nan_to_num(a), r, mode="edge")
    hot = np.argwhere(a > 100)                             # only big totals can be spikes worth hiding: over 4 inches
    out, dropped = a.copy(), 0
    for y, x in hot:
        if a[y, x] > 2.5 * np.median(p[y:y + 2 * r + 1, x:x + 2 * r + 1]) + 50:
            out[y, x] = np.nan
            dropped += 1
    return out, dropped


class Totals:
    """NOAA's hourly 24 h / 72 h total files, each fetched once and kept as a 0.04 degree grid."""
    def __init__(self):
        self.got = {}

    def fetch(self, key):
        hours, t = key
        name = f"MultiSensor_QPE_{hours}_Pass2_00.00"
        url = f"{MRMS}/CONUS/{name}/{t:%Y%m%d}/MRMS_{name}_{t:%Y%m%d-%H%M%S}.grib2.gz"
        try:
            return block_mean(decode_grib(fetch(url)[1]))
        except urllib.error.HTTPError as e:
            if e.code == 404:                              # not published (yet)
                return None
            raise

    def load(self, keys):
        want = [k for k in dict.fromkeys(keys) if k not in self.got]
        with ThreadPoolExecutor(4) as ex:
            self.got.update(zip(want, ex.map(self.fetch, want)))


def bake_rain(limit):
    mask = load_mask()
    want = slots(RAIN_STEP_H)[:limit or None]
    tapes = {w: Tape(f"rain-total-{w}", RAIN_SOURCE, "sum of NOAA hourly totals", RAIN_Q, RAIN_STEP_H, limit) for w in WINDOWS}
    totals = Totals()
    try:
        for t in want:
            need = [w for w in WINDOWS if not tapes[w].has(t)]
            if not need:
                continue
            if sum(tp.baked for tp in tapes.values()) >= 3 * MAX_NEW:
                break
            totals.load([(h, t - timedelta(hours=back)) for w in need for h, back in WINDOWS[w]])
            for w in need:
                parts = [totals.got[(h, t - timedelta(hours=back))] for h, back in WINDOWS[w]]
                if any(p is None for p in parts):
                    print(f"  {t:%m-%d %H}Z {w}: NOAA has not published every part yet, skipped")
                    continue
                mm, dropped = drop_spikes(np.sum(parts, axis=0))
                mm[~mask] = np.nan
                tapes[w].add(t, np.sqrt(mm), f"{np.nanmax(mm) / 25.4:.1f} in most, {dropped} stray cells left out")
            # Files older than any later frame can use are dropped, so memory stays flat.
            for k in [k for k in totals.got if k[1] > t + timedelta(hours=1)]:
                del totals.got[k]
    finally:   # as in bake_soil
        for w, tp in tapes.items():
            tp.finish({"window_h": 24 * int(w[0])})


# ---- soil ----------------------------------------------------------------------------------------------------------------

class RangeFile(io.RawIOBase):
    """A remote file read by byte range in 4 MB blocks, for h5py."""
    B = 4 << 20

    def __init__(self, url):
        self.url, self.pos, self.blocks = url, 0, {}
        self.size = int(fetch(url, method="HEAD")[0]["Content-Length"])

    def readable(self): return True
    def seekable(self): return True
    def tell(self): return self.pos

    def seek(self, off, whence=0):
        self.pos = off + (0 if whence == 0 else self.pos if whence == 1 else self.size)
        return self.pos

    def block(self, k):
        if k not in self.blocks:
            end = min(self.size, (k + 1) * self.B) - 1
            self.blocks[k] = fetch(self.url, {"Range": f"bytes={k * self.B}-{end}"})[1]
        return self.blocks[k]

    def prefetch(self, start, length):
        ks = range(start // self.B, (start + length - 1) // self.B + 1)
        with ThreadPoolExecutor(4) as ex:
            list(ex.map(self.block, ks))

    def readinto(self, b):
        n, d = min(len(b), self.size - self.pos), 0
        while d < n:
            k, o = divmod(self.pos, self.B)
            part = self.block(k)[o:o + n - d]
            b[d:d + len(part)] = part
            d += len(part)
            self.pos += len(part)
        return n


_lookup = None


def soil_lookup(xs, ys):
    """For each 0.01 degree cell, the model cell under it (Lambert conformal on a 6370 km sphere, from the file's crs)."""
    global _lookup
    if _lookup is None:
        rad, R = np.radians, 6370000.0
        p1, p2, p0, l0 = rad(30), rad(60), rad(40), -97.0
        f = lambda p: np.tan(np.pi / 4 + p / 2)
        n = np.log(np.cos(p1) / np.cos(p2)) / np.log(f(p2) / f(p1))
        F = np.cos(p1) * f(p1) ** n / n
        lat = rad(54.995 - 0.01 * np.arange(3500))[:, None]
        th = n * rad(-129.995 + 0.01 * np.arange(7000) - l0)[None, :]
        rho, rho0 = R * F / f(lat) ** n, R * F / f(p0) ** n
        col = np.rint((rho * np.sin(th) - xs[0]) / (xs[1] - xs[0])).astype(np.int32)
        row = np.rint((rho0 - rho * np.cos(th) - ys[0]) / (ys[1] - ys[0])).astype(np.int32)
        ok = (col >= 0) & (col < len(xs)) & (row >= 0) & (row < len(ys))
        _lookup = (np.where(ok, row, 0), np.where(ok, col, 0), ok)
    return _lookup


def read_soil(t):
    """Percent full (0-100) on the 0.04 degree grid, or None when NOAA has not published this hour."""
    import h5py
    url = f"{NWM}/nwm.{t:%Y%m%d}/analysis_assim/nwm.t{t:%H}z.analysis_assim.land.tm00.conus.nc"
    try:
        rf = RangeFile(url)
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise
    with h5py.File(rf, "r") as f:
        v = f["SOILSAT_TOP"]
        chunks = [v.id.get_chunk_info(i) for i in range(v.id.get_num_chunks())]
        start = min(c.byte_offset for c in chunks)
        end = max(c.byte_offset + c.size for c in chunks)
        if end - start < 40e6:
            rf.prefetch(start, end - start)
        a, scale, xs, ys = v[0], float(v.attrs["scale_factor"][0]), f["x"][:], f["y"][:]
    r, c, ok = soil_lookup(xs, ys)
    g = a[r, c].astype(np.float32) * scale * 100
    return block_mean(np.where(ok & (g >= 0) & (g <= 100.5), g, np.nan))


def bake_soil(limit):
    tape = Tape("soil-wetness", SOIL_SOURCE, "NOAA model estimate", SOIL_Q, SOIL_STEP_H, limit)
    try:
        for t in slots(SOIL_STEP_H)[:limit or None]:
            if tape.has(t):
                continue
            if tape.baked >= MAX_NEW:
                break
            pct = read_soil(t)
            if pct is None:
                print(f"  {t:%m-%d %H}Z: not published yet, skipped")
                continue
            tape.add(t, pct, f"middle value {np.nanmedian(pct):.0f}% full")
    finally:   # frames that made it are listed even when a later one failed, so the next run goes on from there
        tape.finish({})


# ---- tape ----------------------------------------------------------------------------------------------------------------

MAX_NEW = int(os.environ.get("WET_GROUND_MAX_NEW") or 20)  # frames per run, newest first: a first fill takes three runs


class Tape:
    def __init__(self, kind, source, frame_kind, q, step, limit):
        self.kind, self.source, self.frame_kind, self.q, self.step = kind, source, frame_kind, q, step
        self.frames = {int(f["valid_ms"]): f for f in ([] if limit else read_tape(kind, HERE).get("frames", []))}
        self.files, self.baked, self.newest = [], 0, None

    def has(self, t):
        return int(t.timestamp() * 1000) in self.frames

    def add(self, t, value, note):
        ms = int(t.timestamp() * 1000)
        b = np.where(np.isfinite(value), np.clip(np.round(np.nan_to_num(value) * self.q), 1, 255), 0).astype("uint8")
        buf = io.BytesIO()
        Image.fromarray(b).save(buf, format="PNG", optimize=True)
        path = f"systems/{self.kind}-tape/{t:%Y-%m-%d-%H%M}.png"
        self.files.append(b64file(path, "image/png", buf.getvalue()))
        self.frames[ms] = {"valid_ms": ms, "run_ms": ms, "lead_h": 0, "path": path}
        self.baked += 1
        if self.newest is None or ms > self.newest[0]:
            self.newest = (ms, value)
        print(f"  {t:%m-%d %H}Z {self.kind}: {len(buf.getvalue()) / 1024:.0f} KB, {note}")
        if len(self.files) >= 3:
            publish(self.files, HERE)
            self.files = []

    def finish(self, extra):
        if not self.baked:
            print(f"{self.kind}: nothing new")
            return
        if self.files:
            publish(self.files, HERE)
        now = int(datetime.now(timezone.utc).timestamp() * 1000)
        cutoff = int(slots(self.step)[-1].timestamp() * 1000)
        keep = [self.frames[k] for k in sorted(self.frames) if k >= cutoff]
        prune = [f["path"] for k, f in self.frames.items() if k < cutoff]
        head = {"version": 1, "source": self.source, "fetched_ms": now, **extra}
        index = {**head, "kind": f"{self.kind}-tape", **GRID, "qscale": self.q, "offset": 0, "nodata0": True, "motion": False,
                 "step_ms": self.step * 3600000, "days": DAYS, "frame_kind": self.frame_kind, "frames": keep}
        out = []
        if self.newest and self.newest[0] == keep[-1]["valid_ms"]:
            ms, v = self.newest
            c = v[COARSE // 2::COARSE, COARSE // 2::COARSE]
            meta = {**head, "kind": self.kind, "run_ms": ms, "valid_ms": ms, "scale": 100, "missing": -32768,
                    "nLat": c.shape[0], "nLon": c.shape[1], "lat0": GRID["lat0"] - 0.04 * (COARSE // 2), "dLat": -0.04 * COARSE,
                    "lon0": GRID["lon0"] + 0.04 * (COARSE // 2), "dLon": 0.04 * COARSE}
            grid = np.where(np.isfinite(c), np.round(np.nan_to_num(c) * 100), -32768).astype("<i2").tobytes()
            out = [b64file(f"systems/{self.kind}-meta.json", "application/json", json.dumps(meta).encode()),
                   b64file(f"systems/{self.kind}-grid.bin", "application/octet-stream", grid)]
        publish(out + [b64file(f"systems/{self.kind}-tape.json", "application/json", json.dumps(index).encode())], HERE,
                prune=prune[:64] or None)
        print(f"{self.kind}: {len(keep)} frames, {self.baked} new, {len(prune)} pruned")


# ---- where the rain totals can be trusted --------------------------------------------------------------------------------

def load_mask():
    with open(MASK_FILE) as fh:
        m = json.load(fh)
    good = np.unpackbits(np.frombuffer(base64.b64decode(m["bits"]), dtype=np.uint8))[:m["nx"] * m["ny"]].reshape(m["ny"], m["nx"])
    # 0.25 degree cells onto the 0.04 grid, by cell centre
    r = ((np.arange(NLAT) + 0.5) * 0.04 / 0.25).astype(int)
    c = ((np.arange(NLON) + 0.5) * 0.04 / 0.25).astype(int)
    return good[r[:, None], c[None, :]].astype(bool)


def bake_mask():
    """
    The ground US weather radar can see (bake-mrms.py's own rule), joined over the past five days so one radar being down for
    repairs never cuts a hole. Kept in the repo: the same edge in every frame, so nothing at the border flickers.
    """
    spec = importlib.util.spec_from_file_location("bake_mrms", os.path.join(HERE, "bake-mrms.py"))
    mrms = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mrms)
    now = datetime.now(timezone.utc) - timedelta(hours=2)
    good, used = None, []
    for back in range(5):
        g, info = mrms.coverage_mask(int((now - timedelta(days=back)).timestamp() * 1000))
        good = g if good is None else good | g
        used.append(info["source"])
    with open(MASK_FILE, "w") as fh:
        json.dump({"deg": 0.25, "north": 55, "west": -130, "nx": good.shape[1], "ny": good.shape[0], "source": used,
                   "bits": base64.b64encode(np.packbits(good.astype(np.uint8), axis=None).tobytes()).decode()}, fh)
    print(f"mask: {good.mean():.1%} of the box")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("what", choices=["rain", "soil", "mask"])
    ap.add_argument("--limit", type=int, default=0)
    a = ap.parse_args()
    {"rain": lambda: bake_rain(a.limit), "soil": lambda: bake_soil(a.limit), "mask": bake_mask}[a.what]()
