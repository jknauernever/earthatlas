// /spillrisk "How this is sourced" rollup (SourcesFooter) and the source links each value uses inline.
import { createElement as h } from 'react'
import { FRIENDS_PAGE } from '../permits/habitat.js'

export const PYGNOME_URL = 'https://github.com/NOAA-ORR-ERD/PyGNOME'
export const SSCOFS_URL = 'https://tidesandcurrents.noaa.gov/ofs/sscofs/sscofs.html'
export const SSCOFS_ARCHIVE_URL = 'https://registry.opendata.aws/noaa-ofs/'
export const MARINECADASTRE_URL = 'https://hub.marinecadastre.gov/pages/vesseltraffic'
export const OSM_URL = 'https://www.openstreetmap.org/copyright'
export const PADUS_URL = 'https://www.usgs.gov/programs/gap-analysis-project/science/pad-us-data-overview'
export const NMFS_CH_URL = 'https://www.fisheries.noaa.gov/resource/map/national-esa-critical-habitat-mapper'
export const DFO_CH_URL = 'https://open.canada.ca/data/en/dataset/db177a8c-5d7d-49eb-8290-31e6a45d786c'
export const BC_PARKS_URL = 'https://catalogue.data.gov.bc.ca/dataset/bc-parks-ecological-reserves-and-protected-areas'
export const FWS_CH_URL = 'https://ecos.fws.gov/ecp/report/table/critical-habitat.html'
export const FISH_USE_URL = 'https://gis.sanjuancountywa.gov/arcgis/rest/services/Habitat/SRSC_ShorelineFishPresence/MapServer'
export const BC_SHOREZONE_URL = 'https://catalogue.data.gov.bc.ca/dataset/shore-unit-classifications-line'
export const BC_EELGRASS_BANDS_URL = 'https://catalogue.data.gov.bc.ca/dataset/shorezone-biobanding-lines'
export const BC_KELP_URL = 'https://catalogue.data.gov.bc.ca/dataset/kelp-beds-coastal-resource-information-management-system-crims'
export const BC_HERRING_URL = 'https://catalogue.data.gov.bc.ca/dataset/herring-spawn-coastal-resource-information-management-system-crims'
export const ISLANDS_TRUST_EELGRASS_URL = 'https://soggy2.zoology.ubc.ca/geonetwork/srv/api/records/8ca1a898-7a1d-4219-a49b-faf7918d1ca7'
export const WA_SHORE_TYPES_URL = 'https://www.arcgis.com/home/item.html?id=e5754b9b1cde4c20ae7b3839f2539ed8'
export const WA_SHOREZONE_URL = 'https://www.arcgis.com/home/item.html?id=36fc7f33340c4d9ca5497d2ab8e2984a'
export const WA_KELP_URL = 'https://www.arcgis.com/home/item.html?id=fccecc7691da4425aa7a37e1bd07be72'
export const WA_SPAWNING_URL = 'https://geodataservices.wdfw.wa.gov/arcgis/rest/services/ApplicationServices/ForageFishSpawningData/MapServer'
export const WA_SHELLFISH_URL = 'https://services8.arcgis.com/rGGrs6HCnw87OFOT/arcgis/rest/services/Commercial_Shellfish_Growing_Areas/FeatureServer'
const DOH_WATER = 'https://services8.arcgis.com/rGGrs6HCnw87OFOT/arcgis/rest/services/Drinking_Water_Systems/FeatureServer'
const DNR = { publisher: 'Washington State Department of Natural Resources', licence: 'Washington State public data' }
const OGL_BC = { licence: 'Contains information licensed under the Open Government Licence – British Columbia', licenceHref: 'https://www2.gov.bc.ca/gov/content/data/policy-standards/open-data/open-government-licence-bc' }
export const NDBC_46088 = 'https://www.ndbc.noaa.gov/station_page.php?station=46088'

const a = (href, text) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text)

export const SPILLRISK_SOURCES_INTRO = h('span', null,
  'This map shows what could happen if a tanker spilled oil in the Salish Sea. We used ', a(SSCOFS_URL, 'NOAA’s best picture of the wind and currents'),
  ' on real days in 2025. We put them into ', a(PYGNOME_URL, 'NOAA’s oil spill model'), ', a computer program that works out where oil goes. ',
  'Spills on today’s tanker routes are followed for 3 days. Spills on the Pacific Link route are followed for 15 days. We tested each spill ten times.')

export const SPILLRISK_SOURCES = [
  {
    heading: 'Model and forcing',
    sources: [
      { name: 'PyGNOME 1.1.23', href: PYGNOME_URL, publisher: 'NOAA Office of Response and Restoration', licence: 'Public domain (U.S. Government work)', licenceHref: PYGNOME_URL,
        method: 'Run by EarthAtlas: 1,000 particles per run, 15-minute steps, a one-hour release, random-walk diffusion 10,000 cm²/s; evaporation, natural dispersion and emulsification. NOAA has not reviewed or endorsed these runs.' },
      { name: 'SSCOFS nowcast currents and wind', href: SSCOFS_ARCHIVE_URL, publisher: 'NOAA National Ocean Service (NOAA Open Data Dissemination, AWS)', licence: 'Public domain (U.S. Government work)', licenceHref: SSCOFS_ARCHIVE_URL,
        method: 'Surface-layer currents and the model’s 10 m wind, hour by hour, stitched from the archived nowcasts for each period.' },
      { name: 'Buoy 46088 (New Dungeness)', href: NDBC_46088, publisher: 'NOAA National Data Buoy Center', licence: 'Public domain (U.S. Government work)', licenceHref: NDBC_46088,
        method: 'Its 2025 hourly wind picked the two periods (the windiest 72 hours of winter, a median summer 72 hours); its water temperature is the model’s water temperature for each period.' },
      { name: 'Alaska North Slope crude (ADIOS AD00020)', href: 'https://github.com/NOAA-ORR-ERD/noaa-oil-data/blob/production/data/oil/AD/AD00020.json', publisher: 'NOAA ADIOS Oil Database', licence: 'NOAA ADIOS Oil Database terms', licenceHref: 'https://adios.orr.noaa.gov/',
        method: h('span', null, 'The oil’s measured properties drive the weathering. Same record on ', a('https://adios.orr.noaa.gov/oils/AD00020', 'NOAA’s oil website'), ' (can be slow).') },
      { name: 'Spill volumes', href: 'https://www.ecfr.gov/current/title-33/chapter-I/subchapter-O/part-155/subpart-D/section-155.1020', publisher: 'U.S. Code of Federal Regulations; Exxon Valdez Oil Spill Trustee Council', licence: 'Public domain (U.S. Government and State of Alaska works)', licenceHref: 'https://evostc.state.ak.us/oil-spill-facts/q-and-a/',
        method: h('span', null, 'Odd-numbered places: 105,000 gallons (2,500 barrels), the “maximum most probable discharge” a large tanker’s federal response plan must cover (', a('https://www.ecfr.gov/current/title-33/chapter-I/subchapter-O/part-155/subpart-D/section-155.1020', '33 CFR 155.1020'), '). Even-numbered places: 10.8 million gallons (257,000 barrels), the Exxon Valdez spill (', a('https://evostc.state.ak.us/oil-spill-facts/q-and-a/', 'Trustee Council'), '). The model moves the oil the same way at either size; the amount changes how much oil floats, evaporates and comes ashore.') },
      { name: 'Shoreline', href: OSM_URL, publisher: '© OpenStreetMap contributors', licence: 'ODbL 1.0', licenceHref: OSM_URL,
        method: 'The coastline EarthAtlas /ships uses (OSM land minus inland water); oil that reaches it is counted as ashore.' },
      { name: 'Tanker traffic (where the ten places are)', href: MARINECADASTRE_URL, publisher: 'MarineCadastre.gov (NOAA and BOEM)', licence: 'Public domain (U.S. Government work)', licenceHref: MARINECADASTRE_URL,
        method: '2025 AIS positions of tankers 150 m and longer, moving faster than 4 knots; each place is the busiest ~2 km cell of its stretch of route.' },
    ],
  },
  {
    heading: 'What the oil reaches',
    sources: [
      { name: 'Friends of the San Juans habitat', href: FRIENDS_PAGE, publisher: 'Friends of the San Juans, with Washington DNR and WDFW', licence: 'Friends of the San Juans data', licenceHref: FRIENDS_PAGE,
        method: 'Bull kelp, deepwater eelgrass edge, herring spawning grounds, surf smelt and sand lance spawning beaches, and shoreline types (geomorphic shoreforms). San Juan County only.' },
      { name: 'Priority Shorelines for Fish', href: FISH_USE_URL, publisher: 'Beamer & Fresh 2012, Skagit River System Cooperative', licence: 'San Juan County GIS', licenceHref: FISH_USE_URL,
        method: 'Shoreline segments whose model score for a species is in the highest of the three levels /shoreline shows. San Juan County only.' },
      { name: 'Beach Strategies Phase 2 (Washington)', href: WA_SHORE_TYPES_URL, publisher: 'Estuary and Salmon Restoration Program; Washington Department of Fish and Wildlife', licence: 'Washington State public data', licenceHref: WA_SHORE_TYPES_URL,
        method: 'Shoreline types in Puget Sound and the Strait of Juan de Fuca, outside San Juan County, 2023.' },
      { name: 'ShoreZone Inventory (Washington)', href: WA_SHOREZONE_URL, ...DNR, licenceHref: WA_SHOREZONE_URL,
        method: 'All saltwater shoreline north of 47° N outside San Juan County: its length, where eelgrass was recorded (patchy or continuous), and the shoreline types of the outer coast. Aerial survey, 1994–2000.' },
      { name: 'Floating kelp (Washington)', href: WA_KELP_URL, ...DNR, licenceHref: WA_KELP_URL,
        method: 'Bull and giant kelp beds present in at least one survey year of 2020–2024, in acres: the outer coast, the Strait of Juan de Fuca, and the Smith and Minor Islands, Cherry Point and Cypress Island aquatic reserves.' },
      { name: 'Forage fish spawning (Washington)', href: WA_SPAWNING_URL, publisher: 'Washington Department of Fish and Wildlife', licence: 'Washington State public data', licenceHref: WA_SPAWNING_URL,
        method: 'Herring spawning grounds in acres, and beaches where surf smelt or sand lance spawning is documented in miles, outside San Juan County. A beach surveyed more than once counts once.' },
      { name: 'ShoreZone (British Columbia)', href: BC_SHOREZONE_URL, publisher: 'Province of British Columbia', ...OGL_BC,
        method: h('span', null, 'Shoreline types, and the shoreline where the survey recorded eelgrass (', a(BC_EELGRASS_BANDS_URL, 'biobanding'), '), south of 49.6° N. Shoreline the survey did not classify is left out.') },
      { name: 'Kelp beds (British Columbia)', href: BC_KELP_URL, publisher: 'Province of British Columbia, Coastal Resource Information Management System', ...OGL_BC,
        method: 'Bull and giant kelp beds south of 49.6° N, in acres. The records carry no survey date.' },
      { name: 'Herring spawning (British Columbia)', href: BC_HERRING_URL, publisher: 'Province of British Columbia, Coastal Resource Information Management System', ...OGL_BC,
        method: 'Shoreline where herring have spawned, south of 49.6° N, in miles. Most records cover 1937–1986.' },
      { name: 'Eelgrass Inventory 2012–2014', href: ISLANDS_TRUST_EELGRASS_URL, publisher: 'Islands Trust Conservancy', ...OGL_BC,
        method: 'Eelgrass beds around the islands, confirmed by underwater camera, measured along their length. The survey left out the Gulf Islands National Park Reserve and shoreline beside First Nations reserves.' },
      { name: 'ESA critical habitat (NOAA Fisheries)', href: NMFS_CH_URL, publisher: 'NOAA Fisheries', licence: 'Public domain (U.S. Government work)', licenceHref: NMFS_CH_URL,
        method: 'Final designations. U.S. waters only. Southern Resident killer whale critical habitat (2006 and 2021 rules) is measured in square miles from 47° N to the border, the ocean coast included; NOAA leaves out water shallower than 20 feet.' },
      { name: 'Critical habitat under the Species at Risk Act', href: DFO_CH_URL, publisher: 'Fisheries and Oceans Canada', licence: 'Contains information licensed under the Open Government Licence – Canada', licenceHref: 'https://open.canada.ca/en/open-government-licence-canada',
        method: 'Northeast Pacific Southern Resident killer whale, in square miles, south of 49.61° N.' },
      { name: 'Parks, reserves and wildlife areas (British Columbia)', href: BC_PARKS_URL, publisher: 'Province of British Columbia', ...OGL_BC,
        method: 'Provincial parks, ecological reserves and protected areas, wildlife management areas, and national parks and park reserves. Shoreline within 30 m of them, in miles. City and regional parks are not included.' },
      { name: 'Homes, property and services on land (San Juan County)', href: 'https://gis.sanjuancountywa.gov/arcgis/rest/services', publisher: 'San Juan County, Washington', licence: 'San Juan County GIS', licenceHref: 'https://gis.sanjuancountywa.gov/arcgis/rest/services',
        method: 'Assessor parcels, buildings, street addresses, roads, public water systems, fire stations and ferry landings.' },
      { name: 'Current Parcels (Washington)', href: 'https://geo.wa.gov/datasets/wa-geoservices::current-parcels', publisher: 'Washington Technology Solutions (WaTech) and Washington counties', licence: 'Washington State public data', licenceHref: 'https://geo.wa.gov/datasets/wa-geoservices::current-parcels',
        method: 'Outside San Juan County, 2026. Homes: parcels with a residential use code (11–19) and a building value, one per parcel, at the middle of the lot. Property value: market land plus building value, without use codes 67, 68 and 76. Up close, the lots, addresses and values on the map are read live from the same service.' },
      { name: 'Commercial Shellfish Growing Areas (Washington)', href: WA_SHELLFISH_URL, publisher: 'Washington State Department of Health', licence: 'Washington State public data', licenceHref: WA_SHELLFISH_URL,
        method: 'Areas classed Approved or Conditional, in acres, north of 47° N. Prohibited, restricted and unclassified areas are left out.' },
      { name: 'Drinking Water Systems (Washington)', href: DOH_WATER, publisher: 'Washington State Department of Health', licence: 'Washington State public data', licenceHref: DOH_WATER,
        method: 'Active Group A and Group B systems outside San Juan County, one approximate point each.' },
      { name: 'National Structures Dataset', href: 'https://carto.nationalmap.gov/arcgis/rest/services/structures/MapServer', publisher: 'U.S. Geological Survey', licence: 'Public domain (U.S. Government work)', licenceHref: 'https://carto.nationalmap.gov/arcgis/rest/services/structures/MapServer',
        method: 'Fire and ambulance stations in Washington outside San Juan County.' },
      { name: 'TIGER roads', href: 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Transportation/MapServer', publisher: 'U.S. Census Bureau', licence: 'Public domain (U.S. Government work)', licenceHref: 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Transportation/MapServer',
        method: 'Washington roads outside San Juan County, in miles: highways, ramps, local streets, service roads and private roads. Trails, walkways, alleys, driveways and parking lots are left out.' },
      { name: 'Ferry terminals (Washington)', href: 'https://data.wsdot.wa.gov/arcgis/rest/services/Shared/FerryRoutes/MapServer/0', publisher: 'Washington State Department of Transportation', licence: 'Washington State public data, for planning use only', licenceHref: 'https://data.wsdot.wa.gov/arcgis/rest/services/Shared/FerryRoutes/MapServer/0',
        method: 'State and county ferry terminals in Washington outside San Juan County.' },
      { name: '2021 Census of Population and road network (British Columbia)', href: 'https://www12.statcan.gc.ca/census-recensement/2021/dp-pd/prof/index.cfm?Lang=E', publisher: 'Statistics Canada', licence: 'Contains information licensed under the Open Government Licence – Canada', licenceHref: 'https://open.canada.ca/en/open-government-licence-canada',
        method: 'Private dwellings by dissemination area, spread along the local roads (ranks 4 and 5) inside each area by road length.' },
      { name: 'Global ML Building Footprints', href: 'https://github.com/microsoft/GlobalMLBuildingFootprints', publisher: 'Microsoft', licence: 'Open Database License (ODbL)', licenceHref: 'https://opendatacommons.org/licenses/odbl/',
        method: 'Building outlines on the map up close, outside San Juan County, within 2.65 miles of shores oil reached in any test. Traced from aerial and satellite photos by software, February 2026 release; some are missing or out of date.' },
      { name: 'ParcelMap BC Parcel Fabric', href: 'https://catalogue.data.gov.bc.ca/dataset/parcelmap-bc-parcel-fabric', publisher: 'Province of British Columbia, Land Title and Survey Authority', ...OGL_BC,
        method: 'Lot lines on the map up close, read live. Roads, easements and air space are left out, and a strata building is drawn once with its number of units.' },
      { name: 'Local and regional parks, and ferry terminals (British Columbia)', href: 'https://catalogue.data.gov.bc.ca/dataset/local-and-regional-greenspaces', publisher: 'Province of British Columbia', ...OGL_BC,
        method: 'Used for the land counts, with the provincial and national parks and wildlife areas above. Ferry terminals are from the province’s list, public and private.' },
      { name: 'ESA critical habitat (U.S. Fish and Wildlife Service)', href: FWS_CH_URL, publisher: 'U.S. Fish and Wildlife Service', licence: 'Public domain (U.S. Government work)', licenceHref: FWS_CH_URL,
        method: 'Final designations. U.S. only.' },
      { name: 'Protected areas (PAD-US 4.1)', href: PADUS_URL, publisher: 'U.S. Geological Survey Gap Analysis Project', licence: 'Public domain (U.S. Government work)', licenceHref: PADUS_URL,
        method: 'The list of places: every protected area except outer-continental-shelf lease blocks. Protected shoreline, in miles: shoreline within 30 m of land with GAP status 1, 2 or 3, which is managed for nature or for nature and other uses, without the outline drawn around the whole San Juan Islands National Monument. Marine protected areas, in square miles: the water inside them, including the San Juan County/Cypress Island Marine Biological Preserve, which covers most of the county’s water. U.S. only.' },
    ],
  },
]

// Shown when the scenario list has the Pacific Link route points
export const TMX_MODEL_URL = 'https://docs2.cer-rec.gc.ca/ll-eng/llisapi.dll/fetch/2000/90464/90552/548311/956726/2392873/2451003/2393359/B21%2D9_%2D_V8C_TR_8C_12_TR_S9_01_OF_09_MODEL_MAR_SPILLS_%2D_A3S5G9.pdf?nodeid=2393797&vernum=-2'
const TMX_SITES_URL = 'https://transmountain.s3.amazonaws.com/application/V8A_3_of_4_5_TO_8_MAR_TRANS_ASSESS.pdf#page=9'
const ALBERTA_URL = 'https://open.alberta.ca/dataset/a529e3da-6368-43d7-af43-74b1773be517/resource/6e43e4b4-3dfe-4c28-b723-116b6cab19ea/download/west-coast-oil-pipeline-project-submission-to-mpo.pdf'
const LANE_SOURCE = { name: 'Ship lanes on both tanker routes', href: 'https://www.fisheries.noaa.gov/inport/item/39986', publisher: 'NOAA Office of Coast Survey', licence: 'U.S. public data, not for navigation',
  method: 'The official ship lanes (Traffic Separation Schemes), from NOAA’s live chart service, downloaded December 28, 2026. U.S. rules (33 CFR 167.1300 to 167.1332) give the same lanes and directions. We picked the lanes that link the ocean to each dock.' }
const LANE_CA_SOURCE = { name: 'Ship lanes off Vancouver', href: 'https://open.canada.ca/data/en/dataset/6ab2803a-aace-4e60-83ed-44a7e0ccd1d8', publisher: 'Canadian Hydrographic Service, Vessel Traffic Routes', licence: 'Open Government Licence – Canada',
  method: 'The last lanes into Burrard Inlet, which NOAA does not chart. Also used to check lane directions.' }
const LANE_RULE_SOURCE = { name: 'Dotted lines between the lanes', href: 'https://navcen.uscg.gov/sites/default/files/pdf/VTS%20User%20Guides/VTS_PS_UsersManual_(2024).pdf', publisher: 'EarthAtlas, using the U.S. Coast Guard’s Puget Sound ship traffic manual (2024)', licence: 'U.S. public document',
  method: h('span', null, 'Where there is no lane, the dotted line is the middle of real tanker trips from July to December 2025 (see below). A few stretches had too few trips, and no tanker goes to the planned Pacific Link dock yet, so those are our guess. In U.S. waters east of Discovery Island and New Dungeness, ships must keep the center of a caution zone on their left (', a('https://www.law.cornell.edu/cfr/text/33/165.1303', '33 CFR 165.1303'), '). The manual also says to stay at least 0.3 nautical miles off Turn Point (PDF page 46), that ships over 100 meters try to take turns there (page 45), and that in Rosario Strait a tanker of 40,000 tons or more may not meet or pass a ship over 100 meters (page 53).') }
const ROUTE_SOURCE = { name: 'Terminals on the map', href: ALBERTA_URL, publisher: 'EarthAtlas, from the sources named here', licence: 'Public documents',
  method: 'Alberta’s submission describes the shipping route only as running between Roberts Bank and the western entrance of the Juan de Fuca Strait. Pacific Link terminal: the pipeline end point in Alberta’s submission, Table 3.2. The submission gives no position for the tanker dock, so ours is a guess about 5 km offshore. Today’s docks: U.S. Army Corps of Engineers and B.C. government port lists.' }

const TRACK_SOURCE = { name: 'Real tanker trips, 2025', href: 'https://hub.marinecadastre.gov/pages/vesseltraffic', publisher: 'NOAA and BOEM, MarineCadastre.gov', licence: 'Public domain (CC0)',
  method: 'Ship positions sent by radio (AIS), July to December 2025, joined into lines by EarthAtlas. Only ships that report themselves as tankers and that went to the ocean at least once. Trips break where the signal was lost for 30 minutes. With Pacific Link picked, only trips that rounded Turn Point show, cut off where the planned route turns toward its dock. Stretches where a ship left the route, such as to wait or meet a pilot, are hidden. Those ships really went to or from Vancouver.' }

export const ROUTE_SOURCES = { heading: 'Tanker routes', sources: [LANE_SOURCE, LANE_CA_SOURCE, LANE_RULE_SOURCE, TRACK_SOURCE, ROUTE_SOURCE] }

export const PACIFIC_LINK_SOURCES = {
  heading: 'Pacific Link route',
  sources: [
    { name: 'Accident sites', href: TMX_SITES_URL, publisher: 'Trans Mountain Expansion Project application, Volume 8A, Table 5.2.2', licence: 'Public regulatory filing', licenceHref: TMX_SITES_URL,
      method: 'Positions and letters as printed in the table. It gives no position for C, Roberts Bank, so C sits at the planned tanker dock, an EarthAtlas estimate.' },
    { name: 'Terminal and dock shapes', href: ALBERTA_URL, publisher: 'Government of Alberta, West Coast Oil Pipeline submission, Figures 2.2 and 2.3', licence: 'Government of Alberta', licenceHref: ALBERTA_URL,
      method: h('span', null, 'Traced from the conceptual layouts, read as a 100 m grid. The tank site sits at the submission’s approximate pipeline end point (Table 3.2); its angle is assumed. The dock is placed at the edge of the bank beyond Roberts Bank Terminal 2, as pictured by ', a('https://www.pacificlinkpipeline.ca/the-project', 'the project'), '. Positions are EarthAtlas estimates.') },
    { name: 'Release over 13 hours', href: TMX_MODEL_URL, publisher: 'Trans Mountain Expansion Project application, Volume 8C, TR 8C-12', licence: 'Public regulatory filing', licenceHref: TMX_MODEL_URL,
      method: '25% of the oil in the first hour and the rest evenly over the next 12, the release estimated there for a laden tanker accident of 16,500 m³ (about 4.4 million gallons, or 104,000 barrels). EarthAtlas uses it at both volumes; 5,000 particles per run.' },
    { name: '11.4 million gallons (271,600 barrels)', href: ALBERTA_URL, publisher: 'Government of Alberta, West Coast Oil Pipeline submission', licence: 'Government of Alberta', licenceHref: ALBERTA_URL,
      method: h('span', null, 'The submission says more response ships and barges may be needed “to meet an assumed 40,000 tonne marine spill response capacity” (PDF page 10). It covers spills at sea, not from the pipeline on land. Converted at the density of Western Canadian Select, 926.3 kg/m³ (', a('https://www.crudemonitor.ca/crudes/crude.php?acr=WCS', 'CrudeMonitor'), '). It is a response capacity, not a predicted spill.') },
    { name: '92.4 million gallons (2.2 million barrels)', href: 'https://www.ecfr.gov/current/title-33/chapter-I/subchapter-O/part-155/subpart-D/section-155.1020', publisher: 'U.S. Code of Federal Regulations', licence: 'Public domain (U.S. Government work)', licenceHref: 'https://www.ecfr.gov/current/title-33/chapter-I/subchapter-O/part-155/subpart-D/section-155.1020',
      method: h('span', null, 'A very large crude carrier’s entire cargo, the federal “worst case discharge”. One recent ship of this class, the Vive ut Vivas, has cargo tanks of 344,904 m³, about 91 million gallons, or 2.17 million barrels (', a('https://www.bairdmaritime.com/shipping/tankers/vive-ut-vivas-vlcc-review', 'Baird Maritime'), ').') },
    { name: 'Cold Lake Blend (ADIOS AD02070)', href: 'https://github.com/NOAA-ORR-ERD/noaa-oil-data/blob/production/data/oil/AD/AD02070.json', publisher: 'NOAA ADIOS Oil Database', licence: 'NOAA ADIOS Oil Database terms', licenceHref: 'https://adios.orr.noaa.gov/',
      method: h('span', null, 'The page calls it Alberta diluted bitumen. Its measured properties drive the weathering; sinking is not modeled. Same record on ', a('https://adios.orr.noaa.gov/oils/AD02070', 'NOAA’s oil website'), ' (can be slow).') },
  ],
}

export const SPILLRISK_SOURCES_NOTES = [
  { heading: 'What is on land near the oil',
    body: 'We count what stands within 0.7 miles of a shore with oil on it, and then within 2.6 miles. The second number includes the first. On the map, a mustard color marks land that gets this close in at least half of our ten tests. These distances come from a study of people living near a 2007 tanker spill in South Korea. Being this close does not mean a place is harmed. Washington State includes San Juan County, so please do not add the two. In San Juan County, property value is the county Assessor’s value for land and buildings, without tax-exempt land. In the rest of Washington it comes from the state’s copy of county records. That copy does not mark tax-exempt land, so we leave out only schools, government land and parks. A lot with homes on it counts as one home, even if it is an apartment building. In British Columbia, we use the 2021 census, which counts every apartment. It gives homes for areas of about 400 to 700 people, so we spread each area’s homes along its local roads. British Columbia does not share the value of each property as open data, so we leave it out. In Washington, parks and preserves are lands the U.S. Geological Survey lists as managed for nature or for many uses. That includes some working forests. In British Columbia, they are national, provincial, regional and local parks and reserves. Four of the county’s 14 seawater systems have no usable map location, so they are left out.' },
  { heading: 'Why we test each spill ten times',
    body: 'No one can know the exact wind and currents. So the first test uses NOAA’s best picture of them on those days. The other nine change them a little. Wind speed changes by about 20%, wind direction by about 15 degrees, and current speed by about 15%. If all ten tests agree, we can be more sure. EarthAtlas chose these amounts, not NOAA.' },
  { heading: 'What “best estimate” and “could be” mean',
    body: 'We line up the ten results from lowest to highest. The best estimate is the one in the middle. “Could be” gives the lowest and the highest. The real answer could still fall outside them.' },
  { heading: 'When we say oil has reached a place',
    body: 'We split the map into squares about 1,800 feet wide. Kelp, eelgrass, herring spawning grounds, orca habitat and marine protected areas count once oil is in their square, on the water or on shore. Beaches and other shores count only once oil lands in their square. Then we count all of that habitat in the square, in miles or acres. It stays counted, even if the oil moves on. For the list of protected areas and places at-risk animals need, we give the first hour that oil got there in any test. “Likely” means oil got there in 7 or more of the ten tests. Reached means touched by oil. It does not tell us what would die.' },
  { heading: 'How the regions fit together',
    body: 'San Juan County is part of Washington State, so its numbers are already in the Washington numbers. Please do not add the two. Inside the county we use Friends of the San Juans’ surveys. In the rest of the state we use Washington’s own surveys. We count Washington’s shores from about Olympia north. British Columbia was mapped in different ways and in different years, so please do not add it to Washington.' },
  { heading: 'Oil on shore',
    body: 'Once oil lands on a shore in any test, that shore stays red. A stronger red means more oil. In our tests, waves can lift oil off one shore and drop it on another. The same oil can then count in two spots, so please do not add spots together. The number for the most oil on shore at one time covers all shores together. It never counts the same oil twice, and it never goes down. The colored bar shows where the oil is right now, so its “on shore” part can shrink when oil floats away again.' },
  { heading: 'What this map leaves out',
    body: 'In British Columbia, we do not yet count city and regional parks, places that at-risk animals other than orcas need, smelt and sand lance spawning beaches, or priority shorelines for salmon. In Washington outside San Juan County, we do not yet count priority shorelines for salmon, beaches that could be smelt and sand lance habitat, or most of the kelp in Puget Sound. We do not show oil that sinks or mixes deep into the water. We also do not show any spill response. In our tests, a bigger spill does not change where the oil goes. It changes how much floats, lands on shore or turns to gas in the air.' },
]

// /paclink: the same sources without what only today's tanker routes use (Josh 2026-12-28)
export const PACLINK_INTRO = h('span', null,
  'This map shows what could happen if a tanker spilled oil on the planned Pacific Link route. We used ', a(SSCOFS_URL, 'NOAA’s best picture of the wind and currents'),
  ' on real days in 2025. We put them into ', a(PYGNOME_URL, 'NOAA’s oil spill model'), ', a computer program that works out where oil goes. ',
  'We followed each spill for 15 days and tested it ten times.')
const PACLINK_DROP = ['Alaska North Slope crude (ADIOS AD00020)', 'Spill volumes', 'Tanker traffic (where the ten places are)', LANE_CA_SOURCE.name]
const PACLINK_TEXT = {
  'PyGNOME 1.1.23': { method: 'Run by EarthAtlas: 5,000 particles per run, 15-minute steps, a 13-hour release, random-walk diffusion 10,000 cm²/s; evaporation, natural dispersion and emulsification. NOAA has not reviewed or endorsed these runs.' },
  [LANE_SOURCE.name]: { name: 'Ship lanes on the route', method: 'The official ship lanes (Traffic Separation Schemes), from NOAA’s live chart service, downloaded December 28, 2026. U.S. rules (33 CFR 167.1300 to 167.1332) give the same lanes and directions, and Canada’s charts agree. We picked the lanes that link the ocean to the planned dock.' },
  [ROUTE_SOURCE.name]: { method: ROUTE_SOURCE.method.split(' Today’s docks:')[0] },
  [TRACK_SOURCE.name]: { method: TRACK_SOURCE.method.replace('With Pacific Link picked, only trips', 'Only trips') },
}
export const PACLINK_SOURCES = [...SPILLRISK_SOURCES, ROUTE_SOURCES, PACIFIC_LINK_SOURCES].map((s) => ({ ...s, heading: s === ROUTE_SOURCES ? 'Tanker route' : s.heading,
  sources: s.sources.filter((x) => !PACLINK_DROP.includes(x.name)).map((x) => ({ ...x, ...PACLINK_TEXT[x.name] })) }))
