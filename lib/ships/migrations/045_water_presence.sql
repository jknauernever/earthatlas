-- /ships: ships in the water (Josh 2026-12-01; asked for by Lovel Pratt, Friends of the San Juans, for the scrubber report): how long
-- each large ship was in Washington waters and in British Columbia waters of the Salish Sea, whether or not it called anywhere.
-- Additive only: two new tables. Code: lib/ships/waterPresence.js (rule, store, report read), scripts/ships/bake-ais/water_presence.py
-- (runs per day), scripts/ships/water-presence.mjs (import). Rules: src/ships/CLAUDE.md.
--
--   evidence        MarineCadastre AIS daily points (CC0), the bake-ais Parquet cache (positions never go in Postgres)
--   derived         water_presence: one row per MMSI, side of the US/Canada boundary and UTC day PIECE = that day's runs of positions on
--                   that side, joined while no more than 60 minutes apart. observed_s counts only time between consecutive positions on
--                   the same side no more than 10 minutes apart (never filled across a silence, the boundary or midnight UTC).
--                   Evidence class 'inferred'. The ais_* columns are what the ship BROADCAST (AIS self-reported).
--   bake record     source_records row (source 'earthatlas-water-presence', entity kind 'water_presence_bake'): rule, limits, the
--                   boundary line used (NOAA Office of Coast Survey B0098) and the days read. Each row links to it.
--   interpretation  read time only (lib/ships/waterPresence.js): which ship held the MMSI, passages (pieces joined across days), and
--                   whether a passage had a terminal call or anchorage stay on that side.

CREATE TABLE {{S}}.water_presence (
  id                bigserial PRIMARY KEY,
  bake_version      text NOT NULL,
  mmsi              text NOT NULL CHECK (mmsi ~ '^\d{1,9}$'),
  side              text NOT NULL CHECK (side IN ('US', 'CA')),   -- US = Washington waters, CA = British Columbia waters, inside the limits
  day               date NOT NULL,                   -- UTC day of the piece
  t0                timestamptz NOT NULL,            -- first position of the piece (UTC, as MarineCadastre publishes)
  t1                timestamptz NOT NULL,            -- last position of the piece
  observed_s        integer NOT NULL,                -- seconds between consecutive same-side positions <= 10 min apart
  stopped_s         integer NOT NULL,                -- the part of observed_s at speed over ground < 0.5 kn
  n_points          integer NOT NULL,
  ais_name          text,                            -- AIS reported (most frequent that day)
  ais_imo           text,                            -- AIS reported
  ais_vessel_type   integer,                         -- AIS reported ship-and-cargo type code (most frequent that day)
  ais_length        real,                            -- AIS reported, metres
  evidence_class    text NOT NULL DEFAULT 'inferred' CHECK (evidence_class = 'inferred'),
  source_id         text NOT NULL DEFAULT 'earthatlas-water-presence' REFERENCES {{S}}.sources(id),
  bake_record_id    bigint NOT NULL REFERENCES {{S}}.source_records(id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (t1 >= t0),
  UNIQUE (bake_version, mmsi, side, t0)
);
CREATE INDEX water_presence_mmsi_idx ON {{S}}.water_presence (mmsi, t0);
CREATE INDEX water_presence_day_idx ON {{S}}.water_presence (bake_version, day);

-- One row per imported bake version: the months it fully covers.
CREATE TABLE {{S}}.water_presence_bakes (
  bake_version      text PRIMARY KEY,
  source_id         text NOT NULL REFERENCES {{S}}.sources(id),
  bake_record_id    bigint NOT NULL REFERENCES {{S}}.source_records(id),
  months            text[] NOT NULL,                 -- 'YYYY-MM' months with every day's points read
  rule              jsonb NOT NULL,
  imported_at       timestamptz NOT NULL DEFAULT now()
);
