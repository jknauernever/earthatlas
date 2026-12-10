/**
 * npm run test:globe — the globe viewer's layer contract. No network: the quakes layer is run against a saved
 * sample of the USGS feed (fixtures/usgs-2.5-month-sample.geojson) through a stubbed fetch, so the real
 * quakesService code path is what gets checked.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import Ajv2020 from 'ajv/dist/2020.js'
import { DESCRIPTOR_SCHEMA, FEATURE_SCHEMA, COLLECTION_SCHEMA } from '../contract/schema.js'
import { descriptorProblems, capFeatures, byTime, rampColor, formatValue } from '../contract/features.js'
import { GLOBE_LAYERS, globeLayer } from '../layers/index.js'
import quakes, { depthText } from '../layers/quakes.js'
import { MAG_RAMP, magColor } from '../../quakes/quakesService.js'

const ajv = new Ajv2020({ allErrors: true })
const validDescriptor = ajv.compile(DESCRIPTOR_SCHEMA)
ajv.addSchema(FEATURE_SCHEMA)
const validCollection = ajv.compile(COLLECTION_SCHEMA)
const validFeature = ajv.getSchema(FEATURE_SCHEMA.$id)
const why = (v) => ajv.errorsText(v.errors, { separator: '\n  ' })

const SAMPLE = JSON.parse(readFileSync(new URL('./fixtures/usgs-2.5-month-sample.geojson', import.meta.url), 'utf8'))

/** Run a layer's load() with fetch answered from the saved sample. */
async function loadFromSample(layer) {
  const real = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url) => { calls.push(String(url)); return { ok: true, status: 200, json: async () => SAMPLE } }
  try { return { collection: await layer.load(), calls } } finally { globalThis.fetch = real }
}

test('every registered layer has a valid descriptor', () => {
  const ids = Object.keys(GLOBE_LAYERS)
  assert.ok(ids.length > 0)
  for (const id of ids) {
    const { descriptor, load } = GLOBE_LAYERS[id]
    assert.ok(validDescriptor(descriptor), `${id}: ${why(validDescriptor)}`)
    assert.deepEqual(descriptorProblems(descriptor), [], id)
    assert.equal(descriptor.id, id, 'a layer is registered under its own id')
    assert.equal(typeof load, 'function')
  }
  assert.equal(globeLayer('quakes'), quakes)
  assert.equal(globeLayer('nope'), null)
})

test('the schema refuses a broken descriptor', () => {
  const d = quakes.descriptor
  assert.equal(validDescriptor({ ...d, color_ramp: [[0, 'red'], [1, '#ffffff']] }), false, 'a color that is not #rrggbb')
  assert.equal(validDescriptor({ ...d, max_features: 50000 }), false, 'a cap over the headset budget')
  assert.equal(validDescriptor({ ...d, playback: { span_days: 30 } }), false, 'playback without pace and trail')
  assert.equal(validDescriptor({ ...d, popupHtml: '<b>x</b>' }), false, 'a field the contract does not define')
  const { credit: _c, ...noCredit } = d
  assert.equal(validDescriptor(noCredit), false, 'no source credit')
  assert.ok(descriptorProblems({ ...d, value_range: [8, 2.5] }).length > 0)
  assert.ok(descriptorProblems({ ...d, value_range: [2.5, 12] }).length > 0, 'ramp must cover the range')
  assert.ok(descriptorProblems({ ...d, significant_value: 11 }).length > 0)
})

test('quakes: the descriptor is the plan\'s, with colors imported from quakesService', () => {
  const d = quakes.descriptor
  assert.equal(d.color_ramp, MAG_RAMP, 'the ramp is the same object /quakes uses, not a copy')
  assert.deepEqual(d.value_range, [2.5, 8])
  assert.equal(d.refresh_seconds, 300)
  assert.equal(d.max_features, 3000)
  assert.equal(d.default_window_days, 7)
  assert.equal(d.significant_value, 4.5)
  assert.deepEqual(d.playback, { span_days: 30, seconds_at_1x: 30, trail_hours: 48 })
  for (const m of [2.5, 3.7, 5, 6.4, 8]) assert.equal(rampColor(d.color_ramp, m), magColor(m).toLowerCase(), `M${m} is the /quakes color`)
  assert.equal(formatValue(d, 5.83), 'M5.8')
})

test('quakes: the USGS feed maps to valid contract features', async () => {
  const { collection, calls } = await loadFromSample(quakes)
  assert.equal(calls.length, 1)
  assert.match(calls[0], /earthquake\.usgs\.gov\/earthquakes\/feed\/v1\.0\/summary\/2\.5_month\.geojson/, 'the M2.5+ month feed')
  assert.ok(validCollection(collection), why(validCollection))
  assert.equal(collection.features.length, SAMPLE.features.length, 'no quake is lost or invented')
  assert.equal(new Set(collection.features.map((f) => f.id)).size, collection.features.length, 'ids are unique')

  const raw = new Map(SAMPLE.features.map((f) => [f.id, f]))
  for (const f of collection.features) {
    assert.ok(validFeature(f), `${f.id}: ${why(validFeature)}`)
    const u = raw.get(f.id)
    assert.equal(f.properties.value, u.properties.mag)
    assert.equal(Date.parse(f.properties.time), u.properties.time)
    assert.equal(f.geometry.coordinates[0], u.geometry.coordinates[0])
    assert.equal(f.geometry.coordinates[1], u.geometry.coordinates[1])
    assert.equal(f.properties.source_url, u.properties.url, 'links to the USGS event page')
    assert.ok(f.properties.label.startsWith(`M${u.properties.mag.toFixed(1)}, `))
    assert.ok(f.properties.label.endsWith(u.properties.place))
    const names = f.properties.details.map((x) => x.name)
    assert.deepEqual(names.slice(0, 2), ['Depth', 'Time'])
    assert.equal(names.includes('Felt reports'), !!u.properties.felt)
    assert.equal(names.includes('Tsunami'), !!u.properties.tsunami)
  }
})

test('depth reads in miles first, km after', () => {
  assert.equal(depthText(10), '6.2 mi (10 km)')
  assert.equal(depthText(35.4), '22 mi (35 km)')
  assert.equal(depthText(1.6), '1 mi (1.6 km)')
  assert.equal(depthText(600), '373 mi (600 km)')
})

test('the cap leaves out the smallest values first', async () => {
  const { collection } = await loadFromSample(quakes)
  const all = collection.features
  assert.deepEqual(capFeatures(all, all.length + 5), { features: all, dropped: 0 })
  const { features, dropped } = capFeatures(all, 20)
  assert.equal(features.length, 20)
  assert.equal(dropped, all.length - 20)
  const kept = new Set(features.map((f) => f.id))
  const smallestKept = Math.min(...features.map((f) => f.properties.value))
  for (const f of all) if (!kept.has(f.id)) assert.ok(f.properties.value <= smallestKept, 'nothing dropped is larger than something kept')
  assert.deepEqual(features, all.filter((f) => kept.has(f.id)), 'kept features stay in their original order')
})

test('playback order is oldest first', async () => {
  const { collection } = await loadFromSample(quakes)
  const rows = byTime(collection.features)
  assert.equal(rows.length, collection.features.length)
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i].t >= rows[i - 1].t)
})
