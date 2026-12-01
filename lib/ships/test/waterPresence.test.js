/**
 * Ships in the water (pure; offline): which side of the US/Canada boundary a position is on, runs → day pieces → passages, and a
 * ship's per-area figures. Places are REAL coordinates; runs, pieces and stops are SYNTHETIC (built by hand to exercise the rule).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sideOf, mergePassages, piecesOf, pieceSplitter, shipWaters, WATER_RULE, WATER_LIMITS } from '../waterPresence.js'
import { SALISH_SEA_LIMITS } from '../salishSea.js'

const T = (s) => Date.parse(s)
const run = (side, a, b, stopped_s = 0, n = 10) => ({ side, t0: T(a), t1: T(b), n, stopped_s })

test('sideOf: REAL places fall on their side of NOAA boundary B0098; outside the limits is null', () => {
  const us = { 'Friday Harbor': [-123.013, 48.537], 'Turn Point light': [-123.237, 48.689], 'Point Roberts marina': [-123.065, 48.975],
    'Cherry Point': [-122.76, 48.863], Seattle: [-122.35, 47.6], 'Port Angeles': [-123.43, 48.13], 'Neah Bay': [-124.6, 48.37] }
  const ca = { Victoria: [-123.4, 48.42], Sidney: [-123.39, 48.65], Vancouver: [-123.1, 49.3], Tsawwassen: [-123.13, 49.006], 'East Point, Saturna': [-123.045, 48.79] }
  for (const [k, [x, y]] of Object.entries(us)) assert.equal(sideOf(x, y), 'US', k)
  for (const [k, [x, y]] of Object.entries(ca)) assert.equal(sideOf(x, y), 'CA', k)
  assert.equal(sideOf(-122.9, 46.9), null, 'south of the limit')
  assert.equal(sideOf(-125.9, 49.15), null, 'Tofino: west of the limit')
  assert.equal(sideOf(null, 48), null)
  assert.equal(sideOf('-123.4', '48.42'), 'CA', 'Postgres numerics arrive as strings')
})

test('the limits are the report\'s Salish Sea limits', () => {
  assert.equal(WATER_LIMITS.south, SALISH_SEA_LIMITS.south)
  assert.equal(WATER_LIMITS.west, SALISH_SEA_LIMITS.west)
})

test('mergePassages (SYNTHETIC): away for 60 minutes or less is the same passage, longer starts a new one', () => {
  const a = { t0: T('2026-06-15T10:00:00Z'), t1: T('2026-06-15T10:30:00Z'), observed_s: 1800, stopped_s: 0, n: 30 }
  const b = { t0: T('2026-06-15T11:30:00Z'), t1: T('2026-06-15T11:40:00Z'), observed_s: 600, stopped_s: 60, n: 10 }   // exactly 60 min later
  const c = { t0: T('2026-06-15T12:40:01Z'), t1: T('2026-06-15T13:00:00Z'), observed_s: 1199, stopped_s: 0, n: 20 }  // 60 min 1 s later
  const out = mergePassages([c, a, b])
  assert.equal(out.length, 2)
  assert.deepEqual({ ...out[0] }, { t0: a.t0, t1: b.t1, observed_s: 2400, stopped_s: 60, n: 40, parts: 2 })
  assert.equal(out[1].t0, c.t0)
  assert.equal(WATER_RULE.passageGapMinutes, 60)
})

test('piecesOf (SYNTHETIC outbound ship zigzagging over the line): per side and day; time is first to last position of each run', () => {
  const runs = [
    run('CA', '2026-06-15T18:42:00Z', '2026-06-15T19:22:00Z'), run('US', '2026-06-15T19:23:00Z', '2026-06-15T19:25:00Z'),
    run('CA', '2026-06-15T19:26:00Z', '2026-06-15T20:14:00Z'), run('US', '2026-06-15T20:15:00Z', '2026-06-15T20:45:00Z'),
    run('CA', '2026-06-15T20:58:00Z', '2026-06-15T23:54:00Z'), run('US', '2026-06-15T23:55:00Z', '2026-06-15T23:59:00Z'),
    run('US', '2026-06-16T00:00:00Z', '2026-06-16T03:00:00Z'),
  ]
  const p = piecesOf(runs)
  const of = (side, day) => p.filter((x) => x.side === side && x.day === day)
  assert.equal(of('CA', '2026-06-15').length, 1, 'three CA runs under 60 min apart are one piece')
  assert.equal(of('CA', '2026-06-15')[0].observed_s, (40 + 48 + 176) * 60, 'the minutes between runs are not counted')
  assert.equal(of('US', '2026-06-15').length, 2, 'Turn Point (20:15-20:45) then the Strait of Juan de Fuca 3 h 10 min later')
  assert.equal(of('US', '2026-06-16').length, 1, 'a new UTC day is a new piece')
  assert.throws(() => piecesOf([run('US', '2026-06-15T23:00:00Z', '2026-06-16T01:00:00Z')]), /one UTC day/)
  assert.throws(() => piecesOf([run('XX', '2026-06-15T01:00:00Z', '2026-06-15T02:00:00Z')]), /US or CA/)
})

test('pieceSplitter (SYNTHETIC): groups by MMSI and carries the broadcast static values', () => {
  const got = []
  const s = pieceSplitter((p) => got.push(p))
  s.push('111111111', run('US', '2026-06-15T01:00:00Z', '2026-06-15T02:00:00Z', 600), { name: 'A', imo: 'IMO1', type: 70, length: 200 })
  s.push('222222222', run('CA', '2026-06-15T01:00:00Z', '2026-06-15T01:30:00Z'), { name: 'B', imo: null, type: 80, length: null })
  s.end()
  assert.deepEqual(got.map((p) => [p.mmsi, p.name, p.side, p.observed_s, p.stopped_s]), [['111111111', 'A', 'US', 3600, 600], ['222222222', 'B', 'CA', 1800, 0]])
})

test('shipWaters (SYNTHETIC): a Vancouver ship passes through Washington waters; its Canadian passage has the call', () => {
  const piece = (side, a, b, stopped_s = 0) => ({ side, t0: T(a), t1: T(b), observed_s: (T(b) - T(a)) / 1000, stopped_s })
  const pieces = [
    piece('US', '2026-05-31T20:00:00Z', '2026-05-31T23:59:00Z'),   // inbound, Strait of Juan de Fuca, last day of May
    piece('US', '2026-06-01T00:00:00Z', '2026-06-01T01:00:00Z'),   // the same passage after midnight
    piece('CA', '2026-06-01T01:01:00Z', '2026-06-01T23:59:00Z', 36000),
    piece('CA', '2026-06-02T00:00:00Z', '2026-06-02T12:00:00Z', 30000),
    piece('US', '2026-06-02T09:00:00Z', '2026-06-02T09:30:00Z'),   // outbound at Turn Point
    piece('US', '2026-06-02T13:00:00Z', '2026-06-02T17:00:00Z'),   // outbound, Strait of Juan de Fuca: 3.5 h after Turn Point
  ]
  const stops = [{ side: 'CA', t0: T('2026-06-01T08:00:00Z'), t1: T('2026-06-02T04:00:00Z') }]
  const w = shipWaters(pieces, stops)
  assert.equal(w.US.passages, 3); assert.equal(w.US.through, 3); assert.equal(w.US.called, false)
  assert.ok(Math.abs(w.US.hours - (3 + 59 / 60 + 1 + 0.5 + 4)) < 1e-9)
  assert.equal(w.US.throughHours, w.US.hours)
  assert.deepEqual(Object.keys(w.US.byMonth).sort(), ['2026-05', '2026-06'])
  assert.equal(w.US.byMonth['2026-05'].p, 1, 'the inbound passage counts in the month it began')
  assert.equal(w.US.byMonth['2026-06'].p, 2)
  assert.ok(Math.abs(w.US.byMonth['2026-06'].h - 5.5) < 1e-9, 'hours fall in the month they happened')
  assert.equal(w.CA.passages, 1); assert.equal(w.CA.through, 0); assert.equal(w.CA.called, true); assert.equal(w.CA.throughHours, 0)
  assert.ok(Math.abs(w.CA.stoppedHours - 66000 / 3600) < 1e-9)
  assert.equal(w.ALL.passages, 1, 'one visit to the Salish Sea'); assert.equal(w.ALL.through, 0)
  assert.ok(Math.abs(w.ALL.hours - (w.US.hours + w.CA.hours)) < 1e-9)
  assert.equal(shipWaters(pieces.filter((p) => p.side === 'US')).CA, undefined, 'no time, no area')
  // stopped an hour or more in total with no listed call (a berth outside the terminal list): not passing through
  const docked = shipWaters(pieces.filter((p) => p.side === 'CA'))
  assert.equal(docked.CA.through, 0); assert.equal(docked.CA.called, true)
  const brief = shipWaters([piece('CA', '2026-06-03T01:00:00Z', '2026-06-03T04:00:00Z', 3599)])
  assert.equal(brief.CA.through, 1); assert.equal(brief.CA.called, false)
})
