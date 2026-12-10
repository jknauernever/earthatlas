/**
 * Layers the globe viewer can show, by id. The id is the subsite in the URL (/quakes/vr) and matches the id the
 * same data has in /inmotion's src/systems/layerDefs.js. Each entry is { descriptor, load(signal) }
 * (contract: ../contract/schema.js). To add a layer: one module here, one line below, nothing in the viewer.
 */
import quakes from './quakes.js'

export const GLOBE_LAYERS = { quakes }

export const globeLayer = (id) => GLOBE_LAYERS[id] || null
