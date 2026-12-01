#!/usr/bin/env python3
"""
Ships in the water, step 1 of 2 (lib/ships/waterPresence.js has the rule; Josh 2026-12-01, asked for by Lovel Pratt, Friends of the
San Juans): how long each large ship was in Washington waters and in British Columbia waters of the Salish Sea, whether or not it
called anywhere. Input: the salish-v6 points cache (MarineCadastre daily points, CC0; fetch_points.py).

For each day file: positions inside the Salish Sea limits (lib/ships/data/usCanadaWaterBoundary.json "limits") of every MMSI whose
most common AIS ship type that day is passenger, cargo or tanker (60-89), each put on the US or the Canadian side of the
US/Canada boundary (the same file's "us_waters_ring": NOAA Office of Coast Survey line B0098). Per MMSI in time order, a RUN is
consecutive positions on the same side no more than GAP_S apart; a run's time is last minus first position, split into under
way and stopped (speed over ground < 0.5 kn at the earlier of each pair of positions). Time across a longer silence, across the
boundary, or across midnight UTC is not counted (never filled in).
Joining runs into passages (lib/ships/waterPresence.js mergePassages) happens in step 2 (scripts/ships/water-presence.mjs).

Run (from this directory):
  python3 water_presence.py --days 2026-06-15            # prove on one day first
  python3 water_presence.py                              # every cached day (resumable: finished days are skipped)
  python3 water_presence.py --export                     # runs.csv (sorted by mmsi, time) + meta.json
WATERS_POINTS / WATERS_OUT override the points cache and the output folder (a local proof without the offload drive).
Memory: DuckDB capped at 2 GB, 4 threads; one day file at a time.
"""
import os, sys, json, glob, datetime as dt
import duckdb

HERE = os.path.dirname(os.path.abspath(__file__))
REGION = "salish-v6"
POINTS = os.environ.get("WATERS_POINTS") or os.path.join(HERE, "cache", "points", REGION)
OUT = os.environ.get("WATERS_OUT") or os.path.join(HERE, "cache", "water-presence")
BOUNDARY = os.path.join(HERE, "..", "..", "..", "lib", "ships", "data", "usCanadaWaterBoundary.json")
BAKE_VERSION = "wp1"          # lib/ships/waterPresence.js WATER_BAKE_VERSION
GAP_S = 600                   # WATER_RULE.gapMinutes
SOG_KN = 0.5                  # WATER_RULE.sogKn
TYPES = (60, 89)              # WATER_RULE.aisTypes


def connect():
    con = duckdb.connect()
    con.execute("SET memory_limit='2GB'")
    con.execute("SET threads=4")
    con.execute("SET preserve_insertion_order=false")
    return con


def boundary():
    with open(BOUNDARY) as f:
        return json.load(f)


def in_ring_sql(ring):
    """Even-odd point-in-polygon over the ring's edges, as one SQL expression on (lon, lat)."""
    terms = []
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        if y1 == y2:
            continue
        terms.append(f"(((({y1!r} > lat) <> ({y2!r} > lat)) AND lon < ({x2!r} - {x1!r}) * (lat - {y1!r}) / ({y2!r} - {y1!r}) + {x1!r})::INT)")
    return "((" + " + ".join(terms) + ") % 2 = 1)"


def runs_sql(file, bj):
    L = bj["limits"]
    return f"""
WITH p AS (
  SELECT mmsi, base_date_time AS t, latitude AS lat, longitude AS lon, sog, vessel_name, imo, vessel_type, length
    FROM read_parquet('{file}')
   WHERE mmsi IS NOT NULL AND base_date_time IS NOT NULL
     AND latitude BETWEEN {L['south']} AND {L['north']} AND longitude BETWEEN {L['west']} AND {L['east']}
), st AS (
  SELECT mmsi, mode(vessel_type) AS type, mode(vessel_name) AS name, mode(imo) AS imo, mode(length) AS length FROM p GROUP BY mmsi
), k AS (
  SELECT DISTINCT ON (p.mmsi, p.t) p.mmsi, p.t, p.sog, {in_ring_sql(bj['us_waters_ring']['coordinates'])} AS us
    FROM p JOIN st USING (mmsi) WHERE st.type BETWEEN {TYPES[0]} AND {TYPES[1]}
), o AS (
  SELECT *, lag(t) OVER w AS pt, lag(us) OVER w AS pus, lag(sog) OVER w AS psog FROM k WINDOW w AS (PARTITION BY mmsi ORDER BY t)
), r AS (
  SELECT *, (pt IS NULL OR us <> pus OR epoch(t) - epoch(pt) > {GAP_S}) AS first,
         sum(CASE WHEN pt IS NULL OR us <> pus OR epoch(t) - epoch(pt) > {GAP_S} THEN 1 ELSE 0 END) OVER (PARTITION BY mmsi ORDER BY t) AS run
    FROM o
), g AS (
  SELECT mmsi, CASE WHEN us THEN 'US' ELSE 'CA' END AS side, min(t) AS t0, max(t) AS t1, count(*) AS n,
         coalesce(sum(CASE WHEN NOT first AND psog < {SOG_KN} THEN epoch(t) - epoch(pt) END), 0)::BIGINT AS stopped_s
    FROM r GROUP BY mmsi, us, run
)
SELECT g.mmsi, g.side, g.t0, g.t1, g.n, g.stopped_s, st.name, st.imo, st.type, st.length
  FROM g JOIN st USING (mmsi)
"""


def month_range(a, b):
    y, m = map(int, a.split("-")); y2, m2 = map(int, b.split("-"))
    while (y, m) <= (y2, m2):
        yield f"{y:04d}-{m:02d}"
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)


def days_in_month(ym):
    y, m = map(int, ym.split("-"))
    nxt = dt.date(y + (m == 12), 1 if m == 12 else m + 1, 1)
    return (nxt - dt.date(y, m, 1)).days


def runs_dir():
    return os.path.join(OUT, f"runs-{BAKE_VERSION}")


def export(con, bj):
    files = sorted(glob.glob(os.path.join(runs_dir(), "*.parquet")))   # explicit list: skips macOS "._" files on the external drive
    if not files:
        sys.exit(f"no runs in {runs_dir()}: run the bake first")
    days = [os.path.basename(f)[:10] for f in files]
    src = "[" + ",".join("'" + f.replace("'", "''") + "'" for f in files) + "]"
    csv = os.path.join(OUT, "runs.csv")
    con.execute(f"""COPY (SELECT mmsi, side, strftime(t0, '%Y-%m-%dT%H:%M:%SZ') AS t0, strftime(t1, '%Y-%m-%dT%H:%M:%SZ') AS t1, n, stopped_s,
                            name, imo, type, length FROM read_parquet({src}) ORDER BY mmsi, t0) TO '{csv}' (HEADER, DELIMITER ',')""")
    n, ships, hours = con.execute(f"SELECT count(*), count(DISTINCT mmsi), sum(epoch(t1) - epoch(t0)) / 3600 FROM read_parquet({src})").fetchone()
    months = []
    for ym in month_range(min(days)[:7], max(days)[:7]):
        got = sum(1 for d in days if d.startswith(ym))
        months.append(dict(month=ym, days=got, of=days_in_month(ym), complete=got == days_in_month(ym)))
    meta = dict(bake_version=BAKE_VERSION, baked_at=dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                input=dict(source="marinecadastre-ais", region=REGION, limits=bj["limits"], boundary=bj["id"], boundary_retrieved=bj["retrieved"],
                           timestamps="base_date_time, UTC as MarineCadastre publishes it (stored without a zone marker in the cache)"),
                rule=dict(gapSeconds=GAP_S, sogKn=SOG_KN, aisTypes=list(TYPES)), days=days, months=months, runs=n)
    with open(os.path.join(OUT, "meta.json"), "w") as f:
        json.dump(meta, f, indent=1)
    print(f"export: {n:,} runs, {ships:,} MMSIs, {hours:,.0f} ship-hours from {len(days)} days → {csv}; complete months: {sum(m['complete'] for m in months)}")


def main():
    args = sys.argv[1:]
    bj = boundary()
    con = connect()
    os.makedirs(runs_dir(), exist_ok=True)
    if "--export" in args:
        return export(con, bj)
    if "--days" in args:
        files = [os.path.join(POINTS, f"{d}.parquet") for d in args[args.index("--days") + 1:]]
    else:
        files = sorted(glob.glob(os.path.join(POINTS, "*.parquet")))
    for i, f in enumerate(files, 1):
        day = os.path.basename(f)[:10]
        out = os.path.join(runs_dir(), f"{day}.parquet")
        if os.path.exists(out):
            continue
        if not os.path.exists(f):
            print(f"{day}: no points file, skipped", flush=True)
            continue
        con.execute(f"COPY ({runs_sql(f.replace(chr(39), chr(39) * 2), bj)}) TO '{out}.tmp' (FORMAT parquet)")
        os.replace(out + ".tmp", out)
        n, ships = con.execute("SELECT count(*), count(DISTINCT mmsi) FROM read_parquet(?)", [out]).fetchone()
        print(f"[{i}/{len(files)}] {day}: {n:,} runs of {ships:,} ships", flush=True)
    print(f"done → {runs_dir()}")


if __name__ == "__main__":
    main()
