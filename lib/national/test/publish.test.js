import test from 'node:test'
import assert from 'node:assert/strict'
import { ciUploadAllowed, refusal, buildCatalog, versionsToPrune } from '../publish.js'

test('only a phmsa version\'s own files may be uploaded', () => {
  for (const ok of ['national/phmsa/20261222-1800/pipeline.json', 'national/phmsa/20261222-1800/gas/2026.json']) assert.equal(ciUploadAllowed(ok), true, ok)
  for (const bad of [undefined, '', 'national/catalog.json', 'national/phmsa/20261222-1800/_entry.json', 'national/padus/20261222-1800/pipeline.json', 'national/constructor/20261222-1800/pipeline.json',
    'national/phmsa/20261101/pipeline.json', 'national/phmsa/20261222-1800/../../catalog.json', 'national/phmsa/20261222-1800/gas/x.json', 'x/national/phmsa/20261222-1800/gas.json']) assert.equal(ciUploadAllowed(bad), false, String(bad))
})

const meta = { name: 'PHMSA', source: { url: 'https://x' }, summary: { liquid: 6657, gas: 3667 } }
const live = { id: 'phmsa', version: '20261101', summary: { liquid: 6657, gas: 3667 } }
const base = { dataset: 'phmsa', version: '20261222-1800', meta, files: ['pipeline.json', 'gas.json'], live }
test('a good version passes; lost data, missing files and old versions are refused', () => {
  assert.equal(refusal(base), null)
  assert.equal(refusal({ ...base, live: null }), null)
  assert.match(refusal({ ...base, files: ['pipeline.json'] }), /gas\.json/)
  assert.match(refusal({ ...base, meta: { ...meta, summary: { liquid: 6000, gas: 3667 } } }), /liquid records fell/)
  assert.match(refusal({ ...base, meta: { ...meta, summary: { liquid: 6657 } } }), /no gas/)
  assert.match(refusal({ ...base, live: { ...live, version: '20261222-1800' } }), /not newer/)
  assert.match(refusal({ ...base, dataset: 'padus' }), /not allowed/)
})

test('the catalog keeps every dataset at its newest version', () => {
  const c = buildCatalog([live, { id: 'padus', version: '4.1-20261102' }, { id: 'phmsa', version: '20261222-1800' }], 'now')
  assert.deepEqual(Object.fromEntries(Object.entries(c.datasets).map(([k, v]) => [k, v.version])), { padus: '4.1-20261102', phmsa: '20261222-1800' })
  assert.deepEqual(versionsToPrune(['20261101', '20261222-1800', '20270101-1600', '20270201-1600', '20270201-1600']), ['20261101'])
})
