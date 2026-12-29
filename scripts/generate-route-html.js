// Generates per-route HTML files in dist/ so Vercel can serve unique OG/SEO
// tags for specific routes (and crawlers — which don't run JS — see them).
// Currently handles /forestmonitor; trivially extensible to other routes.
//
// Runs after `vite build`. Reads dist/index.html, patches title + meta
// tags + structured data, writes dist/<route>.html. A matching rewrite in
// vercel.json maps the route path → the route HTML file.

import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const DIST = path.resolve(__dirname, '..', 'dist')
const INDEX = path.join(DIST, 'index.html')

const ROUTES = [
  {
    out: 'forestmonitor.html',
    url: 'https://earthatlas.org/forestmonitor',
    title: 'Forest Monitor — Near-real-time global forest disturbance · EarthAtlas',
    description:
      'Track forest loss anywhere on Earth, updated every 12 hours. 30-meter NASA OPERA DIST-ALERT data with crop-aware cause inference, named-fire context, and per-pixel diagnostics.',
    image: 'https://earthatlas.org/forestmonitor-social.png',
    imageAlt: 'EarthAtlas Forest Monitor — near-real-time forest disturbance mapped globally',
    keywords:
      'forest disturbance, deforestation map, NASA OPERA, DIST-ALERT, near-real-time forest monitoring, satellite forest loss, MTBS, NIFC fire perimeters, USDA Cropland Data Layer, MapBiomas',
  },
  {
    out: 'fire.html',
    url: 'https://earthatlas.org/fire',
    title: 'FireApp — Wildfire risk & fuels · EarthAtlas',
    description:
      'Explore wildfire hazard potential, vegetation fuel state, and land cover across the United States and beyond. An EarthAtlas tool.',
    // TODO: replace with a dedicated fire-social.png once designed; the generic
    // EarthAtlas card is the stopgap so the OG tags aren't broken at launch.
    image: 'https://earthatlas.org/earthatlas-social.jpg',
    imageAlt: 'EarthAtlas FireApp — wildfire hazard potential, fuels, and land cover',
    keywords:
      'wildfire risk map, wildfire hazard potential, WHP, fire fuels, NAIP NDVI vegetation, land cover, wildland urban interface, USDA Forest Service, fire risk United States',
  },
  {
    out: 'quakes.html',
    url: 'https://earthatlas.org/quakes',
    title: 'Quakes — Live earthquake map · EarthAtlas',
    description:
      'Explore worldwide earthquakes from the past 30 days — search any location, set a radius, filter by time, and inspect magnitude and depth. Live USGS data. An EarthAtlas tool.',
    // TODO: dedicated quakes-social.png; generic EarthAtlas card as stopgap.
    image: 'https://earthatlas.org/earthatlas-social.jpg',
    imageAlt: 'EarthAtlas Quakes — live worldwide earthquake map from USGS data',
    keywords:
      'earthquake map, live earthquakes, USGS earthquakes, seismic activity, recent earthquakes near me, magnitude, earthquake tracker, real-time earthquakes',
  },
  {
    out: 'sanjuan-docks.html',
    url: 'https://earthatlas.org/sanjuan-docks',
    title: 'Docks & dock permits — San Juan County · EarthAtlas',
    description:
      'Every known dock in San Juan County, WA, with its county and state permit history — from OpenStreetMap, the Friends of the San Juans shoreline survey, WDFW and county permits, and docks found in the 2025 county aerial photos. An EarthAtlas tool.',
    // TODO: dedicated sanjuan-docks-social.png; generic EarthAtlas card as stopgap.
    image: 'https://earthatlas.org/earthatlas-social.jpg',
    imageAlt: 'EarthAtlas dock map of San Juan County, Washington',
    keywords:
      'San Juan County docks, dock permits, WDFW HPA, shoreline permits, San Juan Islands, overwater structures, Friends of the San Juans, nearshore habitat',
  },
  {
    out: 'permits.html',
    url: 'https://earthatlas.org/permits',
    title: 'PermitTracker: water permits, San Juan County · EarthAtlas',
    description:
      'Clean Water Act permits and related actions in San Juan County, WA, joined across the Army Corps, Ecology, EPA, WDFW, San Juan County, the Town of Friday Harbor and NOAA, with violations, impaired waters and shellfish areas. Every value links to its source. An EarthAtlas tool.',
    // TODO: dedicated permits-social.png; generic EarthAtlas card as stopgap.
    image: 'https://earthatlas.org/earthatlas-social.jpg',
    imageAlt: 'EarthAtlas PermitTracker map of water permits in San Juan County, Washington',
    keywords:
      'Clean Water Act permits, Section 404, Section 401 water quality certification, NPDES, San Juan County, San Juan Islands, Army Corps permits, Ecology, shoreline permits, 303(d), shellfish',
  },
  {
    out: 'species-of-concern.html',
    url: 'https://earthatlas.org/species-of-concern',
    title: 'Species of Concern — listed species near any spot · EarthAtlas',
    description:
      'Click any spot in Washington to see the endangered, threatened, sensitive and candidate species recorded nearby — state and federal lists, with every record linked to iNaturalist, GBIF, eBird or the whale-sighting network that reported it. An EarthAtlas tool.',
    image: 'https://earthatlas.org/earthatlas-social.jpg',
    imageAlt: 'EarthAtlas map listing the species of concern recorded near a point in Washington State',
    keywords:
      'species of concern, endangered species, threatened species, Washington State, WDFW, ESA, priority habitats and species, rare plants, iNaturalist, eBird, GBIF',
  },
  {
    out: 'spills.html',
    url: 'https://earthatlas.org/spills',
    title: 'Fossil Fuel Spills & Releases — U.S. oil spill reports and pipeline accidents · EarthAtlas',
    description:
      'Oil and petroleum spills reported to the National Response Center across the U.S. since 2015, with the listed species and protected areas near each one, plus every U.S. oil and gas pipeline accident reported to PHMSA since 2010. An EarthAtlas tool.',
    image: 'https://earthatlas.org/earthatlas-social.jpg',
    imageAlt: 'EarthAtlas Fossil Fuel Spills & Releases map: oil spill reports and pipeline accidents across the U.S.',
    keywords:
      'Lake Michigan, oil spill, National Response Center, NRC, Environmental Sensitivity Index, ESI, NOAA, endangered species, Great Lakes',
  },
  {
    out: 'spills-reports.html',
    url: 'https://earthatlas.org/spills/reports',
    title: 'Fossil Fuel Spills & Releases report — oil spill reports and pipeline accidents by year · EarthAtlas',
    description:
      'Oil spill reports to the National Response Center and U.S. pipeline accidents reported to PHMSA, year by year: where the oil went, the shorelines, listed species and protected areas near each report, and the largest pipeline accidents. Every number links to its source. An EarthAtlas report.',
    image: 'https://earthatlas.org/earthatlas-social.jpg',
    imageAlt: 'EarthAtlas Fossil Fuel Spills & Releases report: charts of oil spill reports and pipeline accidents by year',
    keywords:
      'oil spill report, pipeline accidents, PHMSA, National Response Center, NRC, Lake Michigan, Environmental Sensitivity Index, endangered species, protected areas, natural gas incidents',
  },
  {
    out: 'risks.html',
    url: 'https://earthatlas.org/risks',
    title: 'Sea-Level Rise Risks — San Juan County flooding scenarios · EarthAtlas',
    description:
      'Coastal flooding and erosion risk in San Juan County, WA: the four flood extents from the County’s 2024 sea-level-rise assessment (2 or 5 feet of sea-level rise with the 1-year or 100-year storm), the roads at risk of flooding and the places most at risk of erosion. An EarthAtlas tool.',
    image: 'https://earthatlas.org/earthatlas-social.jpg',
    imageAlt: 'EarthAtlas map of sea-level rise flood scenarios in San Juan County, Washington',
    keywords:
      'sea-level rise, coastal flooding, San Juan County, San Juan Islands, flood map, 100-year storm, erosion, climate change, Environmental Science Associates, vulnerability assessment',
  },
  {
    out: 'spillrisk.html',
    url: 'https://earthatlas.org/spillrisk',
    title: 'Oil Spill Scenarios — Salish Sea tanker routes, hour by hour · EarthAtlas',
    description:
      'See where oil could go, hour by hour, if a tanker spilled it in the Salish Sea. Pick a place, a season and a spill size. The map uses real wind and currents and shows the kelp, beaches, fish and orca waters the oil could reach. It also shows how soon spill response crews would have to arrive. An EarthAtlas tool.',
    image: 'https://earthatlas.org/earthatlas-social.jpg',
    imageAlt: 'EarthAtlas map of a modeled oil spill spreading through the San Juan Islands',
    keywords:
      'oil spill, oil spill model, Salish Sea, San Juan Islands, tanker, Rosario Strait, Haro Strait, PyGNOME, SSCOFS, Southern Resident killer whales, critical habitat, oil spill response time, Exxon Valdez',
  },
  {
    out: 'paclink.html',
    url: 'https://earthatlas.org/paclink',
    title: 'Pacific Link Oil Spill Scenarios — hour by hour · EarthAtlas',
    description:
      'See where oil could go, hour by hour, if a tanker spilled it on the planned Pacific Link route between Roberts Bank and the ocean. Pick a place, a season and a spill size, up to a full tanker. The map uses real wind and currents and shows the kelp, beaches, fish, orca waters and homes the oil could reach. An EarthAtlas tool.',
    image: 'https://earthatlas.org/earthatlas-social.jpg',
    imageAlt: 'EarthAtlas map of a modeled oil spill spreading through the San Juan Islands',
    keywords:
      'Pacific Link, oil pipeline, Roberts Bank, oil spill, oil spill model, Salish Sea, San Juan Islands, tanker, VLCC, Turn Point, Haro Strait, Boundary Pass, Southern Resident killer whales',
  },
  {
    out: 'shoreline.html',
    url: 'https://earthatlas.org/shoreline',
    title: 'Salish Sea Explorer: Shoreline Ecosystems — San Juan County · EarthAtlas',
    description:
      'San Juan County’s marine shoreline for property owners: bull kelp, eelgrass, forage fish spawning beaches, priority shorelines for salmon and forage fish, shoreforms and shoreline structures from Friends of the San Juans, over County property lines and buildings. An EarthAtlas tool.',
    image: 'https://earthatlas.org/earthatlas-social.jpg',
    imageAlt: 'Salish Sea Explorer: Shoreline Ecosystems map of San Juan County shoreline habitat',
    keywords:
      'San Juan County, San Juan Islands, shoreline, forage fish, surf smelt, sand lance, herring, bull kelp, eelgrass, salmon, feeder bluff, shoreline armor, Friends of the San Juans',
  },
  {
    out: 'shoreline-reports.html',
    url: 'https://earthatlas.org/shoreline/reports',
    title: 'Shoreline data by island — San Juan County · Salish Sea Explorer: Shoreline Ecosystems · EarthAtlas',
    description:
      'Everything the Shoreline Ecosystems map shows, counted for each of the San Juan Islands: bull kelp, eelgrass, forage fish spawning beaches, priority shorelines for fish, shoreforms, armor, docks and buoys from Friends of the San Juans, with County parcels and buildings. Every number links to its source. An EarthAtlas report.',
    image: 'https://earthatlas.org/earthatlas-social.jpg',
    imageAlt: 'Salish Sea Explorer: Shoreline Ecosystems report of shoreline data by island in San Juan County',
    keywords:
      'San Juan Islands, Orcas Island, Lopez Island, San Juan Island, shoreline armor, docks, mooring buoys, bull kelp, eelgrass, forage fish, Friends of the San Juans, shoreline report',
  },
  {
    out: 'shoreline-stories.html',
    url: 'https://earthatlas.org/shoreline/stories',
    title: 'Stories · Salish Sea Explorer: Shoreline Ecosystems · EarthAtlas',
    description:
      'Short, illustrated walks through the Shoreline Ecosystems map of the San Juan Islands, with every number from the map’s own shoreline counts. An EarthAtlas tool.',
    image: 'https://earthatlas.org/earthatlas-social.jpg',
    imageAlt: 'Salish Sea Explorer: Shoreline Ecosystems stories',
    keywords:
      'San Juan Islands, shoreline, forage fish, salmon, orcas, Friends of the San Juans, story map',
  },
  {
    out: 'shoreline-story-beaches-that-feed-orcas.html',
    url: 'https://earthatlas.org/shoreline/stories/beaches-that-feed-orcas',
    title: 'The beaches that feed orcas · Friends of the San Juans',
    description:
      'How the San Juan Islands’ beaches feed forage fish, young Chinook salmon and Southern Resident orcas, and what shoreline armoring does to them, in seven chapters on the live shoreline map. A Friends of the San Juans story.',
    image: 'https://earthatlas.org/earthatlas-social.jpg',
    imageAlt: 'The beaches that feed orcas: a story on the Shoreline Ecosystems map',
    keywords:
      'San Juan Islands, forage fish, surf smelt, sand lance, juvenile Chinook, Southern Resident orcas, shoreline armoring, feeder bluffs, Fisherman Bay, Friends of the San Juans',
  },
  {
    out: 'carbon.html',
    url: 'https://earthatlas.org/carbon',
    title: 'Carbon — Land carbon calculator · EarthAtlas',
    description:
      'Draw any parcel and estimate the carbon stored in its vegetation and soil — from measured satellite datasets (NASA/ORNL biomass, OpenLandMap soil, ESA WorldCover). An EarthAtlas tool.',
    // TODO: dedicated carbon-social.png; generic EarthAtlas card as stopgap.
    image: 'https://earthatlas.org/earthatlas-social.jpg',
    imageAlt: 'EarthAtlas Carbon — draw a parcel to estimate its stored land carbon from satellite data',
    keywords:
      'land carbon calculator, carbon storage estimate, above-ground biomass, soil organic carbon, CO2e, NASA ORNL biomass, OpenLandMap, ESA WorldCover, draw parcel carbon, forest carbon map',
  },
  {
    out: 'birdsong.html',
    url: 'https://earthatlas.org/birdsong',
    title: 'Birdsong — Live bird-audio map · EarthAtlas',
    description:
      'Hear what birds are calling anywhere on Earth — a live map of BirdWeather’s global acoustic monitoring network. Pan to any place for its stations, recent detections with playable audio, and most-heard species. An EarthAtlas tool.',
    // TODO: dedicated birdsong-social.png; generic EarthAtlas card as stopgap.
    image: 'https://earthatlas.org/earthatlas-social.jpg',
    imageAlt: 'EarthAtlas Birdsong — live map of bird-call detections from the BirdWeather acoustic network',
    keywords:
      'bird sounds map, bird call identification, BirdWeather, BirdNET, bird song detection, acoustic bird monitoring, live bird detections, what bird is singing, citizen science birds, bird audio map',
  },
  {
    out: 'happywhale.html',
    url: 'https://earthatlas.org/happywhale',
    title: 'HappyWhale — Whale encounters & individual journeys · EarthAtlas',
    description:
      'Explore whale encounters from HappyWhale’s photo-ID network — search any coast, filter by species and time, and follow a named whale’s journey across oceans. An EarthAtlas tool.',
    // TODO: dedicated happywhale-social.png; generic EarthAtlas card as stopgap.
    image: 'https://earthatlas.org/earthatlas-social.jpg',
    imageAlt: 'EarthAtlas HappyWhale — whale encounter map with photo-identified individual journeys',
    keywords:
      'whale sightings map, HappyWhale, whale encounters, humpback whale tracking, whale photo ID, individual whale identification, whale migration map, whale watching sightings, fluke identification',
  },
  {
    out: 'shiptraffic.html',
    url: 'https://earthatlas.org/shiptraffic',
    title: 'Ship Traffic & Whales — Salish Sea · EarthAtlas',
    description:
      'Explore vessel traffic by class against observed whale presence across the Salish Sea, for any month/year range — with a derived interaction surface showing where heavy traffic overlaps whales. Real iNaturalist + OBIS cetacean sightings. An EarthAtlas tool.',
    image: 'https://earthatlas.org/earthatlas-social.jpg',
    imageAlt: 'EarthAtlas Ship Traffic & Whales — Salish Sea vessel traffic vs. whale presence',
    keywords:
      'Salish Sea vessel traffic, ship strike risk, whale ship interaction, AIS vessel density, San Juan Islands orcas, Southern Resident killer whales, MarineCadastre AIS, cetacean sightings map, iNaturalist whales, OBIS, Haro Strait shipping',
  },
  {
    out: 'whalewatch.html',
    url: 'https://earthatlas.org/whalewatch',
    title: 'Whale Watch — Salish Sea whale-watching boats · EarthAtlas',
    description:
      'Where the Salish Sea’s whale-watching boats went over the last 12 months: the tracks of the Pacific Whale Watch Association members’ boats, each tied to its company by an official record. Search any ship to add it. An EarthAtlas tool.',
    image: 'https://earthatlas.org/earthatlas-social.jpg',
    imageAlt: 'EarthAtlas Whale Watch — tracks of the Salish Sea whale-watching boats',
    keywords:
      'whale watching boats, Salish Sea whale watching, San Juan Islands whale watching, Pacific Whale Watch Association, whale watch boat tracks, AIS boat tracks, orca whale watching, Haro Strait, Victoria whale watching',
  },
  {
    out: 'ships.html',
    url: 'https://earthatlas.org/ships',
    title: 'Ships — the open record of every ship · EarthAtlas',
    description:
      'The open record of every ship: where it’s sailed, what it’s burned, and the impact it may leave behind. Look up any ship by name, IMO, MMSI or call sign for its tracks, port calls, emissions and identity history (names, flags, owners), each value linked to its source. Powered by Global Fishing Watch. An EarthAtlas tool.',
    image: 'https://earthatlas.org/ships-social.jpg',
    imageAlt: 'EarthAtlas Ships — the open record of every ship: ship tracks on a map with one ship’s voyage highlighted and its vessel profile (identity, flag history, owners, port calls, emissions over time)',
    keywords:
      'ship tracking, vessel tracks, ship emissions, ship environmental impact, ship identity, vessel lookup, IMO number lookup, MMSI lookup, vessel history, ship name changes, flag changes, ship ownership, Global Fishing Watch vessels, AIS identity',
  },
  {
    out: 'inmotion.html',
    url: 'https://earthatlas.org/inmotion',
    title: 'In Motion — Earth’s systems, animated · EarthAtlas',
    description:
      'Watch Earth’s systems in motion — global winds animated as flowing particles on a live globe, with plain-language explanations of what you’re seeing and where every value comes from. An EarthAtlas tool.',
    image: 'https://earthatlas.org/inmotion-social.jpg',
    imageWidth: 1920,
    imageHeight: 1080,
    imageAlt: 'EarthAtlas In Motion — live global wind streams flowing over a 3D globe seen from space',
    keywords:
      'global wind map, animated wind map, earth wind visualization, NOAA GFS winds, jet stream map, trade winds, wind particle animation, earth systems, live globe, weather globe',
  },
]

function patchHead(html, r) {
  // Title
  html = html.replace(/<title>[^<]*<\/title>/, `<title>${r.title}</title>`)
  // Canonical
  html = html.replace(
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/,
    `<link rel="canonical" href="${r.url}" />`,
  )
  // Meta description
  html = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/,
    `<meta name="description" content="${r.description}" />`,
  )

  // OG block — replace each tag individually so other meta tags survive.
  html = html.replace(/<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/, `<meta property="og:url" content="${r.url}" />`)
  html = html.replace(/<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/, `<meta property="og:title" content="${r.title}" />`)
  html = html.replace(/<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/, `<meta property="og:description" content="${r.description}" />`)
  html = html.replace(/<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/, `<meta property="og:image" content="${r.image}" />`)
  html = html.replace(/<meta\s+property="og:image:alt"\s+content="[^"]*"\s*\/?>/, `<meta property="og:image:alt" content="${r.imageAlt}" />`)
  // Dimensions default to the template's 1200×630; routes with differently
  // sized cards must say so or Facebook mis-renders the first share.
  html = html.replace(/<meta\s+property="og:image:width"\s+content="[^"]*"\s*\/?>/, `<meta property="og:image:width" content="${r.imageWidth || 1200}" />`)
  html = html.replace(/<meta\s+property="og:image:height"\s+content="[^"]*"\s*\/?>/, `<meta property="og:image:height" content="${r.imageHeight || 630}" />`)

  // Twitter card
  html = html.replace(/<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/, `<meta name="twitter:title" content="${r.title}" />`)
  html = html.replace(/<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/, `<meta name="twitter:description" content="${r.description}" />`)
  html = html.replace(/<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/, `<meta name="twitter:image" content="${r.image}" />`)

  // Add keywords meta if not present, else replace
  if (/<meta\s+name="keywords"/.test(html)) {
    html = html.replace(
      /<meta\s+name="keywords"\s+content="[^"]*"\s*\/?>/,
      `<meta name="keywords" content="${r.keywords}" />`,
    )
  } else {
    html = html.replace(
      /<meta\s+name="description"/,
      `<meta name="keywords" content="${r.keywords}" />\n    <meta name="description"`,
    )
  }

  return html
}

// Every page with a map saves a picture of its view for link previews (src/lib/shareCard.js: autoViewCard, or
// scheduleViewCard with the page's own capture). The build fails on a map that doesn't, so no page ships without it.
// Not page views: maps inside a popup or modal, and helpers that only mention the constructor.
const NO_VIEW_CARD = {
  'src/shoreline/propertyPopup.js': 'mini map inside a property popup',
  'src/components/SpeciesMapModal.jsx': 'map inside a modal over another page',
  'src/components/MapView.jsx': 'not imported by any page',
  'src/utils/webglSupport.js': 'mentions the constructor in a comment',
  'src/ships/GeneralReport.jsx': 'small map card partway down a report page, not the page view',
  'src/collections/LocationPicker.jsx': 'place picker inside the "Edit this map" dialog',
  'src/collections/ImportSheet.jsx': 'import preview inside the "Edit this map" dialog',
  'src/globe/tiles/proofLayers.js': 'hidden map that paints tiles for the globe viewer, never shown as a page view',
}
async function checkViewCards() {
  const root = path.resolve(__dirname, '..')
  const files = (await fs.readdir(path.join(root, 'src'), { recursive: true })).filter((f) => /\.(jsx?|tsx?)$/.test(f)).map((f) => `src/${f}`)
  const missing = []
  for (const f of files) {
    const src = await fs.readFile(path.join(root, f), 'utf8')
    if (src.includes('new mapboxgl.Map(') && !NO_VIEW_CARD[f] && !/autoViewCard|scheduleViewCard/.test(src)) missing.push(f)
  }
  if (missing.length) {
    console.error(`[generate-route-html] these maps never save a view picture for link previews; add autoViewCard(map) (src/lib/shareCard.js):\n  ${missing.join('\n  ')}`)
    process.exit(1)
  }
}

async function main() {
  await checkViewCards()
  let template
  try {
    template = await fs.readFile(INDEX, 'utf8')
  } catch (e) {
    console.error(`[generate-route-html] dist/index.html not found — run after vite build. ${e.message}`)
    process.exit(0) // don't break the build if dist/ doesn't exist yet
  }

  for (const r of ROUTES) {
    const html = patchHead(template, r)
    const outPath = path.join(DIST, r.out)
    await fs.writeFile(outPath, html, 'utf8')
    const size = (await fs.stat(outPath)).size
    console.log(`[generate-route-html] wrote dist/${r.out} (${(size / 1024).toFixed(1)} KB)`)
  }
}

main().catch((e) => {
  console.error('[generate-route-html] failed:', e)
  process.exit(1)
})
