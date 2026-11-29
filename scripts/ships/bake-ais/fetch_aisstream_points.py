#!/usr/bin/env python3
"""
Step 1 of the ais-v1 bake: the live AIS recorders' daily Parquet files for one month → cache/points/ais-v1/YYYY-MM-DD.parquet.

Each recorder (scripts/ships/aisstream, Fly.io) writes each finished UTC day in the NOAA MarineCadastre daily-points
schema and uploads it to Blob with an index.json listing the days and their coverage:
  primary  ships/bake-inputs/salish-v6/aisstream/points/YYYY-MM-DD.parquet
  standby  ships/bake-inputs/salish-v6/aisstream-b/points/YYYY-MM-DD.parquet     (since 2026-11-29)
A day only one recorder has is copied as it is. A day both have is merged: every row of both, one row per ship per
second (the primary's when both recorded it), ordered by ship and time as each file already is. So a stretch one
recorder missed is filled from the other. build_tracks.py (SHIPS_REGION=ais-v1) reads the result exactly like NOAA's
cached days. Days already cached from the same source files are skipped.

Run:  SHIPS_REGION=ais-v1 python3 fetch_aisstream_points.py 2026-10      (prints the days fetched; exit 3 = no days)
"""
import json, os, sys, urllib.error, urllib.request
import region

BASE = os.environ.get("AIS_POINTS_BASE", "https://fxj3imydg9misw9w.public.blob.vercel-storage.com/ships/bake-inputs/salish-v6/aisstream")
BASE_B = os.environ.get("AIS_POINTS_BASE_B", BASE + "-b")   # set to "" to read the primary only
ym = sys.argv[1] if len(sys.argv) > 1 else sys.exit(__doc__)
if region.NAME != "ais-v1":
    sys.exit(f"SHIPS_REGION must be ais-v1 (is {region.NAME})")
out = region.R["points"]
os.makedirs(out, exist_ok=True)


def index(base, required):
    try:
        return json.load(urllib.request.urlopen(f"{base}/index.json?t={os.getpid()}", timeout=60)).get("days", {})
    except urllib.error.HTTPError as e:
        # The standby has no index until its first finished day (and none at all before it exists).
        if not required and e.code in (403, 404):
            return {}
        raise


def download(base, d, entry, dst):
    with urllib.request.urlopen(f"{base}/points/{d}.parquet?b={entry.get('built', '')}", timeout=300) as r, open(dst, "wb") as fh:
        fh.write(r.read())
    want = entry.get("bytes")
    if want and os.path.getsize(dst) != want:
        sys.exit(f"{d}: got {os.path.getsize(dst)} bytes from {base}, index says {want}")


sources = [(BASE, index(BASE, True))] + ([(BASE_B, index(BASE_B, False))] if BASE_B else [])
days = sorted({d for _, idx in sources for d in idx if d.startswith(ym + "-")})
if not days:
    print(f"no recorded days in {ym}", file=sys.stderr); sys.exit(3)
for d in days:
    have = [(base, idx[d]) for base, idx in sources if d in idx]
    dst = os.path.join(out, f"{d}.parquet")
    # What the cached file was made from: each source's size and build time. A rebuilt or newly arrived source file redoes the day.
    sig = json.dumps([[e.get("bytes"), e.get("built")] for _, e in have])
    try:
        cached = os.path.exists(dst) and open(dst + ".src").read() == sig
    except OSError:
        cached = False
    # Caches written before the standby existed have no .src: the primary's size alone identified them.
    if not cached and len(have) == 1 and not os.path.exists(dst + ".src") and os.path.exists(dst) and have[0][1].get("bytes") == os.path.getsize(dst):
        cached = True
    if cached:
        continue
    parts = []
    for i, (base, entry) in enumerate(have):
        part = f"{dst}.part{i}"
        download(base, d, entry, part)
        parts.append(part)
    if len(parts) == 1:
        os.replace(parts[0], dst + ".tmp")
        note = f"{have[0][1].get('rows')} rows, {have[0][1].get('minutesRecorded')} of 1440 minutes recorded"
    else:
        import duckdb
        con = duckdb.connect()
        con.execute("SET threads=2; SET preserve_insertion_order=false")
        plist = "[" + ",".join(f"'{p}'" for p in parts) + "]"
        # `rank` is the file's place in the list (primary first), so the primary's row wins a tie.
        con.execute(f"""
          COPY (
            SELECT * EXCLUDE (rank, rn) FROM (
              SELECT *, row_number() OVER (PARTITION BY mmsi, base_date_time ORDER BY rank) AS rn FROM (
                {" UNION ALL ".join(f"SELECT *, {i} AS rank FROM read_parquet('{p}')" for i, p in enumerate(parts))}
              )
            ) WHERE rn = 1
            ORDER BY mmsi, base_date_time
          ) TO '{dst}.tmp' (FORMAT parquet, COMPRESSION zstd)""")
        rows = con.execute(f"SELECT count(*) FROM read_parquet('{dst}.tmp')").fetchone()[0]
        each = [e.get("rows") for _, e in have]
        note = f"{rows} rows merged from {' + '.join(str(n) for n in each)} (primary + standby), " \
               f"{' / '.join(str(e.get('minutesRecorded')) for _, e in have)} of 1440 minutes recorded"
        for p in parts:
            os.remove(p)
    os.replace(dst + ".tmp", dst)
    with open(dst + ".src", "w") as fh:
        fh.write(sig)
    print(f"{d}: {note}")
print(json.dumps({"month": ym, "days": days}))
