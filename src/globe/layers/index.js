/**
 * Layers the globe viewer can show, by id. The id is the subsite in the URL (/quakes/vr) and matches the id the
 * same data has in /inmotion's src/systems/layerDefs.js. Each entry is { descriptor, load(signal) }
 * (contract: ../contract/schema.js). To add a layer: one module here, one line below, nothing in the viewer.
 */
import quakes from './quakes.js'

export const GLOBE_LAYERS = { quakes }

export const globeLayer = (id) => GLOBE_LAYERS[id] || null

/**
 * Subsites whose view is the layer catalog (./catalog.js) on the websites' own map, not one point layer. Each
 * borrows a point layer as one of its datasets, the way /inmotion itself lists earthquakes among its layers:
 *
 *   title      what the page and the VR panel are called
 *   points     the point layer it carries (an id above) and whether it starts on
 *   earth      the Earth it opens on, when the address does not say ('mapbox': the websites' map)
 *   layers     the catalog layers it opens with, when the address does not say
 *   catalog    its own layer catalog, when it is not /inmotion's (a function that loads it)
 *   home       { lon, lat, zoom }: the place and map zoom it opens on
 *   brand      a lib/brand.js id whose logo the page chip, the dome's label and the headset panel carry
 *   noPoints   its point layer is not offered (the viewer needs one to run, but this site has no use for it)
 */
export const GLOBE_SITES = {
  inmotion: { id: 'inmotion', title: 'Earth systems', points: 'quakes', pointsOn: false, earth: 'mapbox', layers: ['sst'] },
  shoreline: {
    id: 'shoreline', title: 'Shoreline Ecosystems', brand: 'friends', points: 'quakes', pointsOn: false, noPoints: true, earth: 'mapbox',
    // every layer on, as /shoreline opens (each shows from its own zoom)
    layers: ['kelp', 'eelgrass', 'parcels', 'buildings', 'fish', 'herring', 'fdoc', 'fpot', 'geology', 'armor', 'docks', 'buoys', 'ramps', 'railway', 'groins', 'pilings', 'seafloor'],
    catalog: () => import('./shoreline.js').then((m) => m.loadCatalog()),
    home: { lon: -123.0, lat: 48.605, zoom: 9.8 },       // /shoreline's own opening view
  },
}

export const globeSite = (id) => GLOBE_SITES[id] || null
