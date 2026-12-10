/**
 * The globe viewer's layer contract (docs/briefs/vr-dome-output-plan.md, section 6): what a layer must hand the
 * shared VR / dome / screen viewer. Two JSON Schemas (draft 2020-12), kept as plain objects so the browser and
 * `npm run test:globe` read the same file.
 *
 *   DESCRIPTOR_SCHEMA  one per layer: how to title, color, size, credit, refresh and play it
 *   FEATURE_SCHEMA     one per item: a GeoJSON point Feature with the fields the viewer draws and shows
 *
 * The viewer holds no dataset-specific code. Anything it needs to know about a layer is in these two shapes.
 */

const HEX = '^#[0-9a-fA-F]{6}$'
const HTTP_URL = '^https?://'
// ISO 8601 date-time in UTC, as Date.prototype.toISOString() writes it
const ISO_TIME = '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z$'

export const DESCRIPTOR_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://earthatlas.org/schema/globe/descriptor.json',
  title: 'Globe layer descriptor',
  type: 'object',
  additionalProperties: false,
  required: ['id', 'title', 'unit', 'value_range', 'color_ramp', 'credit', 'refresh_seconds', 'max_features',
    'default_window_days', 'playback'],
  properties: {
    id: { type: 'string', pattern: '^[a-z][a-z0-9-]*$', description: 'Also the subsite in the URL: /{id}/vr' },
    title: { type: 'string', minLength: 1, description: 'Shown as the panel and legend title' },
    unit: { type: 'string', description: 'Unit of `value`, e.g. "M"' },
    unit_before: { type: 'boolean', description: 'True when the unit is written before the number ("M5.8")' },
    value_label: { type: 'string', description: 'What `value` measures, for the legend ("Magnitude")' },
    value_range: {
      type: 'array', prefixItems: [{ type: 'number' }, { type: 'number' }], minItems: 2, maxItems: 2,
      description: 'Smallest and largest value the marker size and legend are scaled to',
    },
    color_ramp: {
      type: 'array', minItems: 2,
      items: { type: 'array', prefixItems: [{ type: 'number' }, { type: 'string', pattern: HEX }], minItems: 2, maxItems: 2 },
      description: 'Stops [value, "#rrggbb"], ascending by value; colors are interpolated between stops',
    },
    credit: {
      type: 'object', additionalProperties: false, required: ['text', 'url'],
      properties: {
        text: { type: 'string', minLength: 1, description: 'One-line source credit' },
        url: { type: 'string', pattern: HTTP_URL },
      },
    },
    refresh_seconds: { type: 'integer', minimum: 30, description: 'How often to reload while showing now' },
    max_features: { type: 'integer', minimum: 1, maximum: 5000, description: 'Hard cap; smallest values are left out first' },
    default_window_days: { type: 'number', exclusiveMinimum: 0, description: 'Days shown at rest' },
    significant_value: { type: 'number', description: 'Items at or above this are "significant" (dome next / previous)' },
    playback: {
      type: 'object', additionalProperties: false, required: ['span_days', 'seconds_at_1x', 'trail_hours'],
      properties: {
        span_days: { type: 'number', exclusiveMinimum: 0, description: 'How far back playback starts' },
        seconds_at_1x: { type: 'number', exclusiveMinimum: 0, description: 'Real seconds to play the whole span at 1x' },
        trail_hours: { type: 'number', exclusiveMinimum: 0, description: 'How long an item stays visible after its moment' },
      },
    },
  },
}

export const FEATURE_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://earthatlas.org/schema/globe/feature.json',
  title: 'Globe layer feature (GeoJSON point)',
  type: 'object',
  required: ['type', 'id', 'geometry', 'properties'],
  properties: {
    type: { const: 'Feature' },
    id: { type: 'string', minLength: 1 },
    geometry: {
      type: 'object', required: ['type', 'coordinates'],
      properties: {
        type: { const: 'Point' },
        coordinates: {
          type: 'array', minItems: 2, maxItems: 3,
          prefixItems: [
            { type: 'number', minimum: -180, maximum: 180, description: 'longitude' },
            { type: 'number', minimum: -90, maximum: 90, description: 'latitude' },
            { type: 'number', description: 'depth in km, optional' },
          ],
        },
      },
    },
    properties: {
      type: 'object',
      required: ['time', 'value', 'label', 'details', 'source_url'],
      properties: {
        time: { type: 'string', pattern: ISO_TIME },
        value: { type: 'number', description: 'Drives size and color' },
        label: { type: 'string', minLength: 1, description: 'One short line shown when the item is selected' },
        details: {
          type: 'array', maxItems: 8,
          items: {
            type: 'object', additionalProperties: false, required: ['name', 'value'],
            properties: { name: { type: 'string', minLength: 1 }, value: { type: 'string', minLength: 1 } },
          },
        },
        source_url: { type: 'string', pattern: HTTP_URL, description: 'The original record' },
      },
    },
  },
}

export const COLLECTION_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://earthatlas.org/schema/globe/collection.json',
  type: 'object',
  required: ['type', 'features'],
  properties: { type: { const: 'FeatureCollection' }, features: { type: 'array', items: { $ref: 'feature.json' } } },
}
