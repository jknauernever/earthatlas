/**
 * EarthAtlas ship-type taxonomy + crosswalks from each source's vocabulary
 * (pure; no I/O). Decisions and open points: docs/SHIP_CLASSIFICATION.md
 * (groups/classes and ranking decided by Josh 2026-09-25).
 *
 * This is an INTERPRETATION layer. Every source's raw type stays its own claim
 * (AIS code, GFW type, Wikidata class); nothing here is written back as a claim.
 * Two levels: `group` (coarse, what every source can say) and `class`
 * (specific; null when the source can't be that specific: AIS "70" is cargo,
 * but which kind of cargo ship it doesn't say).
 */

export const GROUPS = {
  passenger: 'Passenger',
  cargo: 'Cargo',
  tanker: 'Tanker',
  tug_tow: 'Tug / tow',
  government: 'Government',
  port_service: 'Port service',
  offshore: 'Offshore energy',
  fishing: 'Fishing',
  research: 'Research & survey',
  naval: 'Naval',
  recreational: 'Pleasure & sailing',
  other: 'Other',
  non_vessel: 'Not a vessel',
  unknown: 'Unknown',
}

export const CLASSES = {
  cruise_ship: ['passenger', 'Cruise ship'],
  ferry: ['passenger', 'Ferry (passenger / ro-pax / car)'],
  high_speed_craft: ['passenger', 'High-speed craft'],
  excursion: ['passenger', 'Excursion / tour boat'],
  // Josh 2026-10-19: a whale-watching boat is its own kind (the /whalewatch fleet); other tour words stay excursion.
  whale_watching: ['passenger', 'Whale watching boat'],
  other_passenger: ['passenger', 'Other passenger ship'],
  container_ship: ['cargo', 'Container ship'],
  bulk_carrier: ['cargo', 'Bulk carrier'],
  general_cargo: ['cargo', 'General cargo / multi-purpose'],
  reefer: ['cargo', 'Refrigerated cargo (reefer)'],
  roro_cargo: ['cargo', 'Ro-ro cargo'],
  vehicle_carrier: ['cargo', 'Vehicle carrier'],
  heavy_lift: ['cargo', 'Heavy-lift ship'],
  livestock_carrier: ['cargo', 'Livestock carrier'],
  oil_tanker: ['tanker', 'Oil tanker'],
  chemical_tanker: ['tanker', 'Chemical tanker'],
  oil_chemical_tanker: ['tanker', 'Oil / chemical tanker'],
  lng_carrier: ['tanker', 'LNG carrier'],
  lpg_carrier: ['tanker', 'LPG carrier'],
  gas_carrier: ['tanker', 'Gas carrier (unspecified)'],
  bunker_tanker: ['tanker', 'Bunkering tanker'],
  other_tanker: ['tanker', 'Other tanker'],
  tug: ['tug_tow', 'Tug'],
  towing: ['tug_tow', 'Towing / pushing'],
  pilot: ['port_service', 'Pilot boat'],
  search_rescue: ['government', 'Search & rescue'],
  patrol: ['government', 'Patrol / law enforcement / coast guard'],
  icebreaker: ['government', 'Icebreaker'],
  buoy_tender: ['government', 'Buoy tender'],
  pollution_response: ['government', 'Pollution response'],
  dredger: ['port_service', 'Dredger'],
  salvage: ['port_service', 'Salvage'],
  port_tender: ['port_service', 'Port tender'],
  training: ['government', 'Training ship'],
  offshore_support: ['offshore', 'Offshore support (PSV / AHTS / crew transfer)'],
  offshore_construction: ['offshore', 'Offshore construction (crane / pipelay / cable / diving)'],
  offshore_unit: ['offshore', 'Drilling / production unit (rig, drillship, FPSO, FSRU)'],
  seismic_survey: ['research', 'Seismic survey'],
  research_vessel: ['research', 'Research / survey vessel'],
  fishing_vessel: ['fishing', 'Fishing vessel'],
  trawler: ['fishing', 'Trawler'],
  fish_carrier: ['fishing', 'Fish carrier / live-fish carrier'],
  fish_factory: ['fishing', 'Fish factory ship'],
  warship: ['naval', 'Warship'],
  naval_auxiliary: ['naval', 'Naval auxiliary'],
  yacht: ['recreational', 'Yacht'],
  sailing_vessel: ['recreational', 'Sailing vessel'],
  museum_ship: ['other', 'Museum ship'],
  wig: ['other', 'Wing-in-ground craft'],
}

/** Every group gets an explicit "type not known" class: `<group>_unspecified`. */
export const unspecified = (group) => `${group}_unspecified`
const UNSPECIFIED_LABEL = {
  passenger: 'Passenger, type not known', cargo: 'Cargo, type not known', tanker: 'Tanker, type not known',
  tug_tow: 'Tug / tow, type not known', government: 'Government, type not known', port_service: 'Port service, type not known',
  offshore: 'Offshore, type not known', fishing: 'Fishing, type not known', research: 'Research, type not known',
  naval: 'Naval, type not known', recreational: 'Pleasure craft, type not known', other: 'Other, type not known',
  non_vessel: 'Not a vessel', unknown: 'Type not known',
}

/**
 * THE list the UI filters and the track bake both use: stable ids + English
 * labels, groups in display order, each with its classes and its
 * `<group>_unspecified` bucket last. Ids never change meaning; labels may.
 */
export const TAXONOMY = Object.entries(GROUPS).map(([id, label]) => ({
  id, label,
  classes: [
    ...Object.entries(CLASSES).filter(([, [g]]) => g === id).map(([cid, [, clabel]]) => ({ id: cid, label: clabel })),
    { id: unspecified(id), label: UNSPECIFIED_LABEL[id] },
  ],
}))
export const TAXONOMY_VERSION = '2026-10-19' // + passenger · whale_watching

/** Label of a group or class id (including `<group>_unspecified`). */
export function labelOf(id) {
  if (GROUPS[id]) return GROUPS[id]
  if (CLASSES[id]) return CLASSES[id][1]
  return UNSPECIFIED_LABEL[String(id).replace(/_unspecified$/, '')] ?? null
}

/**
 * AIS hazardous-cargo category (self-declared by the ship). In the WIG (2x),
 * HSC (4x), passenger (6x), cargo (7x), tanker (8x) and other (9x) ranges the
 * second digit 1–4 means "carrying dangerous goods, harmful substances or marine
 * pollutants", category A–D (ITU-R M.1371 / NOAA code tables; newer ITU text names
 * them IMO hazard or pollutant categories X, Y, Z, OS). null otherwise.
 */
export function aisHazard(code) {
  const c = Number(code)
  if (!Number.isInteger(c) || c < 20 || c > 99) return null
  const tens = Math.floor(c / 10), unit = c % 10
  if (![2, 4, 6, 7, 8, 9].includes(tens) || unit < 1 || unit > 4) return null
  return { category: 'ABCD'[unit - 1], code: c, basis: 'AIS ship-and-cargo type, self-declared by the ship' }
}

const r = (group, cls = null, note = null) => ({ group, class: cls, ...(note ? { note } : {}) })

/**
 * AIS "ship and cargo type" (ITU-R M.1371) + USCG extended codes (MarineCadastre).
 * Extended-code groups follow NOAA's table in docs/MARINECADASTRE_AIS.md; the
 * individual 1001–1025 names are not all verified (see the doc).
 */
export function fromAisCode(code) {
  const m = aisGroup(code)
  const h = aisHazard(code)
  return h ? { ...m, hazardous_cargo: h } : m
}
function aisGroup(code) {
  const c = Number(code)
  if (!Number.isInteger(c) || c <= 0) return r('unknown')
  if (c >= 20 && c <= 29) return r('other', 'wig')
  if (c === 30) return r('fishing')
  if (c === 31 || c === 32) return r('tug_tow', 'towing')
  if (c === 33) return r('port_service', 'dredger', 'AIS 33 = dredging OR underwater operations')
  if (c === 34) return r('port_service', null, 'AIS 34 = diving operations (judgement: port service)')
  if (c === 35) return r('naval', null, 'AIS 35 = military operations')
  if (c === 36) return r('recreational', 'sailing_vessel')
  if (c === 37) return r('recreational')
  if (c >= 40 && c <= 49) return r('passenger', 'high_speed_craft', 'AIS 4x = high-speed craft; some carry cargo only')
  if (c === 50) return r('port_service', 'pilot')
  if (c === 51) return r('government', 'search_rescue')
  if (c === 52) return r('tug_tow', 'tug')
  if (c === 53) return r('port_service', 'port_tender')
  if (c === 54) return r('government', 'pollution_response')
  if (c === 55) return r('government', 'patrol')
  if (c === 58) return r('government', null, 'AIS 58 = medical transport (judgement: government)')
  if (c === 59) return r('government', null, 'AIS 59 = noncombatant ship (RR Resolution No. 18)')
  if (c >= 60 && c <= 69) return r('passenger')
  if (c >= 70 && c <= 79) return r('cargo')
  if (c >= 80 && c <= 89) return r('tanker')
  if (c >= 90 && c <= 99) return r('other')
  if ([1001, 1002].includes(c)) return r('fishing')
  if ([1003, 1004, 1016].includes(c)) return r('cargo')
  if ([1012, 1013, 1014, 1015].includes(c)) return r('passenger')
  if ([1017, 1024].includes(c)) return r('tanker')
  if (c === 1019) return r('recreational')
  if ([1023, 1025].includes(c)) return r('tug_tow')
  if (c === 1021) return r('non_vessel', null, 'SAR aircraft')
  if (c >= 1001 && c <= 1025) return r('other')
  return r('unknown') // 1–19, 38–39, 56–57, 100–999, 255…: reserved / not a type
}

/** GFW vessel types (docs/GFW_VESSELS_API.md), from shiptype / combinedSourcesInfo. */
const GFW = {
  PASSENGER: r('passenger'),
  CARGO: r('cargo'),
  CARRIER: r('cargo', 'reefer', 'GFW "carrier" = refrigerated cargo vessels that tranship catch'),
  BUNKER: r('tanker', 'bunker_tanker'),
  FISHING: r('fishing'),
  SEISMIC_VESSEL: r('research', 'seismic_survey'),
  SUPPORT: r('other', null, 'GFW "support": meaning not documented beyond the name (UNVERIFIED)'),
  GEAR: r('non_vessel', null, 'GFW "gear": AIS-equipped fishing gear / net buoys'),
  OTHER: r('other'),
  OTHER_NON_FISHING: r('other'), // GFW v5 (2026-10): replaces most OTHER
  DISCREPANCY: r('unknown', null, 'GFW sources disagree'),
  INSUFFICIENT_DATA: r('unknown', null, 'GFW v5: fewer than 500 AIS positions a year to classify'),
  INACTIVE: r('unknown'), // GFW v5
  NA: r('unknown'),
}
export function fromGfwType(t) {
  return GFW[String(t || '').toUpperCase()] ?? r('unknown')
}

/**
 * Wikidata P31 classes (Q-id → group/class). Covers every class used by at
 * least ~12 IMO-bearing items on 2026-09-25 (docs/SHIP_CLASSIFICATION.md).
 * Classes that describe propulsion, hull form or fate rather than a type
 * ("ship", "motor ship", "steamship", "catamaran", "shipwreck") map to null:
 * they are true but say nothing about the ship's job.
 */
export const WIKIDATA_CLASSES = {
  Q11446: null, Q1229765: null, Q402092: null, Q12859788: null, Q178193: null, Q190403: null,
  Q852190: null, Q2447856: null, Q130326199: null, Q628983: r('port_service', null, 'working vessel (judgement)'), Q3337312: r('port_service', null, 'service vessel (judgement)'),
  Q39804: r('passenger', 'cruise_ship'), Q18916020: r('passenger', 'cruise_ship', 'river cruise ship'),
  Q25653: r('passenger', 'ferry'), Q2072352: r('passenger', 'ferry'), Q1760328: r('passenger', 'ferry'),
  Q3784092: r('passenger', 'ferry'), Q3276983: r('passenger', 'ferry'), Q109936535: r('passenger', 'ferry'),
  Q15262: r('passenger', 'ferry', 'train ferry; some carry freight only'),
  Q1617851: r('passenger', 'high_speed_craft'), Q17416980: r('passenger', 'excursion'),
  Q1272711: r('passenger', 'excursion'), Q1121471: r('passenger', 'excursion'),
  Q2055880: r('passenger'), Q697196: r('passenger', 'other_passenger', 'ocean liner'),
  Q1922243: r('passenger', 'other_passenger', 'passenger-cargo ship'),
  Q105999: r('cargo'), Q17210: r('cargo', 'container_ship'), Q353699: r('cargo', 'container_ship'),
  Q2477625: r('cargo', 'container_ship'), Q15276: r('cargo', 'bulk_carrier'),
  Q189323: r('cargo', 'bulk_carrier', 'cement carrier'), Q1165999: r('cargo', 'bulk_carrier', 'lake freighter'),
  Q7448069: r('cargo', 'bulk_carrier', 'self-discharger'), Q15272: r('cargo', 'bulk_carrier', 'ore-bulk-oil carrier'),
  Q1752434: r('cargo', 'general_cargo'), Q1917626: r('cargo', 'general_cargo'), Q1797381: r('cargo', 'general_cargo'),
  Q1504307: r('cargo', 'reefer'), Q473932: r('cargo', 'roro_cargo', 'Wikidata ro-ro also covers some ro-pax'),
  Q1123401: r('cargo', 'roro_cargo'), Q356847: r('cargo', 'vehicle_carrier'), Q7918428: r('cargo', 'vehicle_carrier'),
  Q1151009: r('cargo', 'heavy_lift'), Q15266: r('cargo', 'livestock_carrier'),
  Q14970: r('tanker'), Q14928: r('tanker', 'oil_tanker'), Q2135586: r('tanker', 'oil_tanker'),
  Q15254: r('tanker', 'chemical_tanker'), Q15247: r('tanker', 'lng_carrier'), Q2928814: r('tanker', 'lpg_carrier'),
  Q3758612: r('tanker', 'gas_carrier'), Q1009600: r('tanker', 'bunker_tanker'), Q1470795: r('tanker', 'other_tanker'),
  Q191826: r('tug_tow', 'tug'), Q19292005: r('tug_tow', 'tug'), Q820385: r('tug_tow', 'tug'),
  Q939770: r('port_service', 'pilot'), Q11997320: r('government', 'search_rescue', 'many rescue boats are run by charities (RNLI, DGzRS); still grouped as government'), Q331795: r('government', 'patrol'),
  Q11479409: r('government', 'patrol', 'offshore patrol vessel; navies operate many'), Q1797385: r('government', 'patrol'),
  Q14978: r('government', 'icebreaker'), Q544823: r('government', 'icebreaker'), Q1623035: r('government', 'buoy_tender'),
  Q115497568: r('government', 'pollution_response'), Q11903334: r('government', 'pollution_response'),
  Q5810820: r('port_service', 'dredger'), Q2550720: r('port_service', 'dredger'), Q820378: r('port_service', 'salvage'),
  Q660668: r('government', 'training'), Q15888: r('government', null, 'hospital ship'),
  Q1201871: r('offshore', 'offshore_support'), Q557281: r('offshore', 'offshore_support'),
  Q117112843: r('offshore', 'offshore_support'), Q117674967: r('offshore', 'offshore_support'),
  Q114409407: r('offshore', 'offshore_support'), Q5461999: r('offshore', 'offshore_support', 'flotel'),
  Q970092: r('offshore', 'offshore_construction'), Q1131532: r('offshore', 'offshore_construction'),
  Q348741: r('offshore', 'offshore_construction'), Q776704: r('offshore', 'offshore_construction'),
  Q1361559: r('offshore', 'offshore_construction'),
  Q1571437: r('offshore', 'offshore_unit'), Q509222: r('offshore', 'offshore_unit'), Q1430652: r('offshore', 'offshore_unit'),
  Q15252: r('offshore', 'offshore_unit'), Q10387679: r('offshore', 'offshore_unit', 'FSRU'),
  Q689880: r('offshore', 'offshore_unit', 'oil platform'), Q12688575: r('offshore', 'offshore_unit'),
  Q391022: r('research', 'research_vessel'), Q1303735: r('research', 'research_vessel'),
  Q19267382: r('research', 'research_vessel'),
  Q1420024: r('fishing', 'fishing_vessel'), Q326561: r('fishing', 'trawler'), Q1678525: r('fishing', 'fish_carrier'),
  Q108815497: r('fishing', 'fish_carrier', 'stun-and-bleed vessel'), Q431858: r('fishing', 'fish_factory'),
  Q161705: r('naval', 'warship'), Q2607934: r('naval', 'warship'), Q11229656: r('naval', 'warship'),
  Q162986: r('naval', 'naval_auxiliary'), Q2518299: r('naval', 'naval_auxiliary'), Q1286790: r('naval', 'naval_auxiliary'),
  Q671079: r('naval', 'naval_auxiliary'),
  Q21505397: r('recreational', 'yacht'), Q443802: r('recreational', 'yacht'), Q170173: r('recreational', 'yacht'),
  Q170483: r('recreational', 'sailing_vessel'), Q204577: r('recreational', 'sailing_vessel'),
  Q3112873: r('recreational', 'sailing_vessel'), Q1581130: r('recreational', 'sailing_vessel'),
  Q4847899: r('recreational', 'sailing_vessel'), Q216057: r('recreational', 'sailing_vessel'),
  Q575727: r('other', 'museum_ship'),
}

/** undefined = class not in the crosswalk yet; null = known, but not a type. */
export function fromWikidataClass(qid) {
  return Object.prototype.hasOwnProperty.call(WIKIDATA_CLASSES, qid) ? WIKIDATA_CLASSES[qid] : undefined
}

/**
 * Wikimedia Commons type categories (Josh, 2026-09-27: the Cathlamet's Commons category sits in "Issaquah class
 * ferries", "Automobile ferries", "Washington State Ferries vessels"; none of our other sources says ferry).
 * A ship's own Commons category is filed under type categories; we read those, never operator / builder / place
 * categories. Name → type by the LAST type noun in the name, after dropping " by name…" and " of <place>":
 * "Double ended ferries" → ferry, "Passenger ships of the United States" → passenger. Unlisted names say nothing.
 * Longest match first, so "container ships" wins over "ships" (which is not listed: it says nothing).
 */
export const COMMONS_TYPE_NOUNS = [
  ['cruise ships', r('passenger', 'cruise_ship')], ['ferries', r('passenger', 'ferry')], ['ferry ships', r('passenger', 'ferry')],
  ['ro-pax ships', r('passenger', 'ferry')], ['high-speed craft', r('passenger', 'high_speed_craft')],
  ['excursion ships', r('passenger', 'excursion')], ['excursion boats', r('passenger', 'excursion')],
  ['passenger ships', r('passenger')],
  ['container ships', r('cargo', 'container_ship')], ['bulk carriers', r('cargo', 'bulk_carrier')],
  ['general cargo ships', r('cargo', 'general_cargo')], ['reefer ships', r('cargo', 'reefer')], ['reefers', r('cargo', 'reefer')],
  ['ro-ro ships', r('cargo', 'roro_cargo')], ['vehicle carriers', r('cargo', 'vehicle_carrier')], ['car carriers', r('cargo', 'vehicle_carrier')],
  ['heavy lift ships', r('cargo', 'heavy_lift')], ['livestock carriers', r('cargo', 'livestock_carrier')], ['cargo ships', r('cargo')],
  ['oil tankers', r('tanker', 'oil_tanker')], ['crude oil tankers', r('tanker', 'oil_tanker')], ['product tankers', r('tanker', 'oil_tanker')],
  ['chemical tankers', r('tanker', 'chemical_tanker')], ['lng tankers', r('tanker', 'lng_carrier')], ['lng carriers', r('tanker', 'lng_carrier')],
  ['lpg tankers', r('tanker', 'lpg_carrier')], ['lpg carriers', r('tanker', 'lpg_carrier')], ['gas carriers', r('tanker', 'gas_carrier')],
  ['bunkering tankers', r('tanker', 'bunker_tanker')], ['tankers', r('tanker')],
  ['tugboats', r('tug_tow', 'tug')], ['tugs', r('tug_tow', 'tug')], ['pusher boats', r('tug_tow', 'towing')],
  ['pilot boats', r('port_service', 'pilot')], ['pilot vessels', r('port_service', 'pilot')], ['dredgers', r('port_service', 'dredger')],
  ['icebreakers', r('government', 'icebreaker')], ['buoy tenders', r('government', 'buoy_tender')],
  ['search and rescue vessels', r('government', 'search_rescue')], ['lifeboats (rescue)', r('government', 'search_rescue')],
  ['patrol vessels', r('government', 'patrol')], ['patrol boats', r('government', 'patrol')], ['training ships', r('government', 'training')],
  ['platform supply vessels', r('offshore', 'offshore_support')], ['offshore supply ships', r('offshore', 'offshore_support')],
  ['anchor handling tug supply vessels', r('offshore', 'offshore_support')], ['crew transfer vessels', r('offshore', 'offshore_support')],
  ['cable layers', r('offshore', 'offshore_construction')], ['crane vessels', r('offshore', 'offshore_construction')],
  ['pipe-laying ships', r('offshore', 'offshore_construction')], ['drillships', r('offshore', 'offshore_unit')], ['fpsos', r('offshore', 'offshore_unit')],
  ['research vessels', r('research', 'research_vessel')], ['survey ships', r('research', 'research_vessel')], ['seismic survey vessels', r('research', 'seismic_survey')],
  ['trawlers', r('fishing', 'trawler')], ['fish factory ships', r('fishing', 'fish_factory')], ['fishing vessels', r('fishing', 'fishing_vessel')],
  ['fishing boats', r('fishing', 'fishing_vessel')],
  ['motor yachts', r('recreational', 'yacht')], ['sailing yachts', r('recreational', 'yacht')], ['yachts', r('recreational', 'yacht')],
  ['tall ships', r('recreational', 'sailing_vessel')], ['museum ships', r('other', 'museum_ship')],
].sort((a, b) => b[0].length - a[0].length)
export function commonsTypeName(title) {
  return String(title || '').replace(/^Category:/i, '').toLowerCase()
    .replace(/\s+by name.*$/, '').replace(/\s+of\s+.*$/, '').replace(/\s+(in|from|built|registered|operated)\s+.*$/, '').trim()
}
export function fromCommonsCategory(title) {
  const n = commonsTypeName(title)
  for (const [noun, m] of COMMONS_TYPE_NOUNS) if (n === noun || n.endsWith(` ${noun}`)) return m
  return null
}

/**
 * USCG PSIX / MISLE "vessel service" types (docs/VESSEL_REGISTRIES.md §PSIX), keyed by
 * the normalized service name (claim value_norm 'PSIX_<name>'). The list is the one the
 * PSIX web service documents for getVesselSummary.
 */
export const PSIX_SERVICES = {
  COMMERCIALFISHINGVESSEL: r('fishing', 'fishing_vessel'),
  FISHPROCESSINGVESSEL: r('fishing', 'fish_factory'),
  FREIGHTBARGE: r('cargo', null, 'freight barge'),
  FREIGHTSHIP: r('cargo'),
  INDUSTRIALVESSEL: r('other', null, 'MISLE "industrial vessel": broad (construction, dredging, …); abstains like a bare other'),
  MOBILEOFFSHOREDRILLINGUNIT: r('offshore', 'offshore_unit'),
  OFFSHORESUPPLYVESSEL: r('offshore', 'offshore_support'),
  OILRECOVERY: r('government', 'pollution_response', 'oil recovery; often contracted private responders (same judgement as AIS 54)'),
  PASSENGERINSPECTED: r('passenger'),
  PASSENGERUNINSPECTED: r('passenger', null, 'uninspected passenger vessel (≤ 6 passengers for hire)'),
  PASSENGERBARGEINSPECTED: r('passenger', null, 'passenger barge'),
  PASSENGERBARGEUNINSPECTED: r('passenger', null, 'passenger barge'),
  // "Public" = government-owned; the type is still cargo / tanker (AIS and Wikidata agree on e.g. MSC ships).
  PUBLICFREIGHT: r('cargo', null, 'public (government-owned) freight vessel'),
  PUBLICTANKSHIPBARGE: r('tanker', null, 'public (government-owned) tank ship / barge'),
  PUBLICVESSELUNCLASSIFIED: r('government', null, 'public vessel, unclassified'),
  RECREATIONAL: r('recreational'),
  RESEARCHVESSEL: r('research', 'research_vessel'),
  SCHOOLSHIP: r('government', 'training'),
  TANKBARGE: r('tanker', null, 'tank barge'),
  TANKSHIP: r('tanker'),
  TOWINGVESSEL: r('tug_tow'),
  UNCLASSIFIED: r('unknown'),
  UNKNOWN: r('unknown'),
}
/**
 * PSIX service SUB-types (detail.service_subtype), which name the kind of ship inside the service
 * (Josh, 2026-09-27: HIGH LEADER's "Tank Ship · Oil & Chemical Tank Ship" read only as "Tanker").
 * Keyed "<SERVICE>|<subtype>" as stored; the list is every service/sub-type pair seen in PSIX.
 * Sub-types that don't settle a class ("Ro-Ro (More Than 12…)", "General Cargo/Container", towing service areas, and
 * "General" under any service but FREIGHTSHIP) are left out: the service alone decides then.
 * FREIGHTSHIP|General = general cargo ONLY AS A LAST RESORT (`fallbackClass`; Josh 2026-11-30). First mapped outright
 * (Josh 2026-10-07: POWER GLOBE at Terminal 86 read only as "Cargo", so a grain terminal counted it as "could be"), but the
 * Coast Guard files nearly every foreign freight ship under it: of 171 scrubber-fitted ships carrying it that EU MRV or
 * Climate TRACE also name, 154 are bulk carriers, 12 container ships, 4 vehicle carriers and 1 a general cargo ship
 * (production, read-only, 2026-11-30). So it votes "cargo" and supplies "general cargo" only when no other source names a kind
 * (combine rule 4c): ships nothing else describes keep counting at grain and bulk docks as before.
 */
export const PSIX_SUBTYPES = {
  'TANKSHIP|Oil & Chemical Tank Ship': r('tanker', 'oil_chemical_tanker'),
  'TANKSHIP|Crude & Products Tank Ship': r('tanker', 'oil_tanker'),
  'TANKSHIP|Crude Oil Tank Ship': r('tanker', 'oil_tanker'),
  'TANKSHIP|Oil Products Tank Ship': r('tanker', 'oil_tanker'),
  'TANKSHIP|Chemical Tank Ship': r('tanker', 'chemical_tanker'),
  'TANKSHIP|LNG': r('tanker', 'lng_carrier'),
  'TANKSHIP|LPG': r('tanker', 'lpg_carrier'),
  'TANKSHIP|Anhydrous Ammonia': r('tanker', 'gas_carrier', 'ammonia is carried as a liquefied gas'),
  'PASSENGERINSPECTED|Ro-Ro Ferry (More Than 6, Gross Tonnage < 100)': r('passenger', 'ferry'),
  'PASSENGERINSPECTED|Non Ro-Ro Ferry (More Than 6, Gross Tonnage < 100)': r('passenger', 'ferry'),
  'COMMERCIALFISHINGVESSEL|Trawler, Stern': r('fishing', 'trawler'),
  'COMMERCIALFISHINGVESSEL|Trawler, Side': r('fishing', 'trawler'),
  'COMMERCIALFISHINGVESSEL|Trawler, Other': r('fishing', 'trawler'),
  'COMMERCIALFISHINGVESSEL|Trawler/Processor': r('fishing', 'fish_factory'),
  'COMMERCIALFISHINGVESSEL|General Catcher/Processor': r('fishing', 'fish_factory'),
  'RECREATIONAL|Yacht, Luxury': r('recreational', 'yacht'),
  'RECREATIONAL|Yacht, Trawler Type': r('recreational', 'yacht'),
  'RECREATIONAL|Sloop': r('recreational', 'sailing_vessel'),
  'RECREATIONAL|Schooner': r('recreational', 'sailing_vessel'),
  'RECREATIONAL|Motor sailer': r('recreational', 'sailing_vessel'),
  'FREIGHTSHIP|Self-Discharging': r('cargo', 'bulk_carrier', 'self-discharging (self-unloading) bulk carrier'),
  'FREIGHTSHIP|General': { ...r('cargo', null, 'USCG freight ship, general: the Coast Guard\'s catch-all sub-type'), fallbackClass: 'general_cargo' },
}
export function fromPsixService(norm, detail = null) {
  const svc = String(norm || '').replace(/^PSIX_/, '')
  const sub = detail?.service_subtype
  if (sub && Object.prototype.hasOwnProperty.call(PSIX_SUBTYPES, `${svc}|${sub}`)) return PSIX_SUBTYPES[`${svc}|${sub}`]
  return PSIX_SERVICES[svc] ?? r('unknown')
}

/**
 * EU MRV "Ship type" (THETIS-MRV publication files; the categories of Regulation (EU) 2015/757, stated by the company and
 * checked by an accredited verifier: evidence 'verified_report', a ranked vote). Keyed by the type as published, upper-cased
 * letters and digits only (value_norm `MRV_<key>`, lib/ships/euMrv.js mrvTypeAssertions). Josh 2026-11-30.
 * "Passenger ship" alone names no kind; "Combination carrier", "Container/ro-ro cargo ship" and "Other ship types" name no one
 * class of ours, so the first two vote the group only and the last abstains.
 */
export const MRV_TYPES = {
  BULKCARRIER: r('cargo', 'bulk_carrier'), CONTAINERSHIP: r('cargo', 'container_ship'), GENERALCARGOSHIP: r('cargo', 'general_cargo'),
  REFRIGERATEDCARGOCARRIER: r('cargo', 'reefer'), ROROSHIP: r('cargo', 'roro_cargo'), VEHICLECARRIER: r('cargo', 'vehicle_carrier'),
  COMBINATIONCARRIER: r('cargo', null, 'combination carrier'), CONTAINERROROCARGOSHIP: r('cargo', null, 'container / ro-ro cargo ship'),
  OILTANKER: r('tanker', 'oil_tanker'), CHEMICALTANKER: r('tanker', 'chemical_tanker'), LNGCARRIER: r('tanker', 'lng_carrier'),
  GASCARRIER: r('tanker', 'gas_carrier'), PASSENGERSHIP: r('passenger'), PASSENGERSHIPCRUISEPASSENGERSHIP: r('passenger', 'cruise_ship'),
  ROPAXSHIP: r('passenger', 'ferry', 'ro-pax ship'), OTHERSHIPTYPES: null,
}
export const mrvTypeKey = (raw) => String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
export function fromMrvType(norm) {
  return MRV_TYPES[mrvTypeKey(String(norm || '').replace(/^MRV_/, ''))] ?? null
}

/**
 * Climate TRACE's ship type → EarthAtlas taxonomy { group, class } (pure). Climate TRACE says its "passenger" type comes from
 * its input sources and in the Salish Sea also covers small recreational and some fishing boats, so a GFW-tracked
 * "passenger" is NOT a stated kind (unknown), and an OceanMind "passenger" is only "passenger, type not known".
 */
const T = (group, cls = null) => ({ group, class: cls ?? `${group}_unspecified` })
export const CT_TYPES = {
  // OceanMind types
  bulk_carrier: T('cargo', 'bulk_carrier'), container: T('cargo', 'container_ship'), general_cargo: T('cargo', 'general_cargo'),
  refrigerated_cargo: T('cargo', 'reefer'), ro_ro: T('cargo', 'roro_cargo'), vehicle_carrier: T('cargo', 'vehicle_carrier'),
  oil_tanker: T('tanker', 'oil_tanker'), chemical_tanker: T('tanker', 'chemical_tanker'), LPG_carrier: T('tanker', 'lpg_carrier'),
  LNG_carrier: T('tanker', 'lng_carrier'), ro_pax: T('passenger', 'ferry'), cruise: T('passenger', 'cruise_ship'),
  // Global Fishing Watch types
  'cargo.bulk_carrier': T('cargo', 'bulk_carrier'), 'cargo.container': T('cargo', 'container_ship'), 'cargo.general': T('cargo', 'general_cargo'),
  'cargo.refrigerated': T('cargo', 'reefer'), 'cargo.ro_ro': T('cargo', 'roro_cargo'), 'tanker.oil': T('tanker', 'oil_tanker'),
  'tanker.chemical': T('tanker', 'chemical_tanker'), 'tanker.liquefied_gas': T('tanker', 'gas_carrier'), bunker: T('tanker', 'bunker_tanker'),
  tug: T('tug_tow', 'tug'), patrol_vessel: T('government', 'patrol'), research: T('research', 'research_vessel'),
  seismic_vessel: T('research', 'seismic_survey'), supply_vessel: T('offshore', 'offshore_support'), dredge_non_fishing: T('port_service', 'dredger'),
  trawlers: T('fishing', 'trawler'), trollers: T('fishing'), set_longlines: T('fishing'), drifting_longlines: T('fishing'),
  set_gillnets: T('fishing'), pots_and_traps: T('fishing'),
}
// Josh 2026-09-29: a Climate TRACE "chemical_tanker" counts at refinery docks and crude / fuel-product terminals. That is now
// part of the one kind-fit rule shared with the AIS visit counts (terminalCard.js SHIP_FIT, B3), not a stays-only widening.

export function fromCtType(type, assetId = '') {
  if (type === 'passenger') return String(assetId).startsWith('om-') ? T('passenger') : { group: 'unknown', class: null }
  return CT_TYPES[type] ?? { group: 'unknown', class: null }
}

/**
 * FCC ship licence classes (FCC Form 605 Schedule B; ITU List V abbreviations).
 * Declared by the applicant and demonstrably loose (a private pleasure boat filed as
 * "PL / PA passenger ship"), so every FCC vote is LOW-RANK (`lowRank: true`): it
 * decides only when nothing else votes, and otherwise shows as dissent — never a
 * conflict. (Proposed 2026-09-25; Josh to confirm, docs/SHIP_CLASSIFICATION.md §3d.)
 * The specific class is used when mapped, else the general class. Hull-form /
 * propulsion classes (MTB motorboat, ACV air cushion) and unclear ones (AUX) abstain.
 */
export const FCC_SPECIAL = {
  ACV: null, AUX: null, MTB: null,
  CHA: r('cargo', null, 'barge'), BLK: r('cargo', 'bulk_carrier'), CBL: r('offshore', 'offshore_construction', 'cable ship'),
  PMX: r('passenger', 'other_passenger', 'cargo and passenger'), CA: r('cargo'), CAB: r('cargo', 'general_cargo', 'coaster'),
  CON: r('cargo', 'container_ship'), BTA: r('fishing', 'fish_factory'), FBT: r('passenger', 'ferry'),
  PH: r('fishing', 'fishing_vessel'), VDT: r('passenger', 'high_speed_craft', 'hydrofoil'), OIL: r('tanker', 'oil_tanker'),
  TPO: r('cargo', 'bulk_carrier', 'ore carrier'), PA: r('passenger'), PLT: r('port_service', 'pilot'), FRG: r('cargo', 'reefer'),
  EXP: r('research', 'research_vessel'), VLR: r('recreational', 'sailing_vessel', 'sailing ship'), RAM: r('port_service', 'salvage'),
  SLO: r('recreational', 'sailing_vessel', 'sloop'), RAV: r('offshore', 'offshore_support', 'supply vessel'), CIT: r('tanker'),
  ECO: r('government', 'training'), TRA: r('cargo', null, 'tramp'), CHR: r('fishing', 'trawler'), TUG: r('tug_tow', 'tug'),
  BLN: r('fishing', null, 'whaler'), YAT: r('recreational', 'yacht'),
}
export const FCC_GENERAL = { FV: r('fishing'), GV: r('government'), PL: r('recreational'), SV: r('government', 'search_rescue'), MM: null }
export function fromFccClass(norm) {
  const [, g, s] = /^FCC_([^_]*)_(.*)$/.exec(String(norm || '')) || []
  const pick = s && s !== '-' && Object.prototype.hasOwnProperty.call(FCC_SPECIAL, s) ? FCC_SPECIAL[s]
    : g && g !== '-' ? FCC_GENERAL[g] ?? null : null
  return pick ? { ...pick, lowRank: true } : null
}

/** Transport Canada "Vessel Descriptor" (docs/VESSEL_REGISTRIES.md §Transport Canada). */
export const TC_DESCRIPTORS = {
  PLEASURECRAFT: r('recreational'), SAILING: r('recreational', 'sailing_vessel'), FISHING: r('fishing', 'fishing_vessel'),
  BARGE: r('cargo', null, 'barge'), TUG: r('tug_tow', 'tug'), PASSENGER: r('passenger'), FERRY: r('passenger', 'ferry'),
  WORKBOAT: r('port_service', null, 'workboat (judgement, like Wikidata "working vessel")'), CARGO: r('cargo'), TANKER: r('tanker'),
  FLOATINGSTRUCTURE: r('non_vessel', null, 'floating structure'), NONCOMMERCIAL: null, AIRCUSHIONVEHICLE: null,
  OFFSHORECONSTRUCTIONVESSEL: r('offshore', 'offshore_construction'), UNKNOWN: r('unknown'),
}
export function fromTcDescriptor(norm) {
  const k = String(norm || '').replace(/^TC_/, '')
  return Object.prototype.hasOwnProperty.call(TC_DESCRIPTORS, k) ? TC_DESCRIPTORS[k] : r('unknown')
}

/**
 * An operator's own words for what its boat is, or for its business when the boat's text doesn't say (Josh 2026-10-19:
 * "use the URL for the source to infer the type"). Stored by lib/ships/operatorSite.js with evidence 'operator_published'.
 * Keyword rules, first match wins (whale / orca → whale-watching boat before any other tour word); words that name no class we have abstain inside the passenger group (a water taxi or
 * charter transport is a passenger boat, but not a ferry). Every vote is LOW-RANK: it can name the class inside the
 * group the ranked sources settled (combine rule 4b), never change the group.
 */
const OPERATOR_TYPE_RULES = [
  [/whale|orca/i, r('passenger', 'whale_watching')],
  [/wildlife|safari|sightseeing|excursion|\btours?\b|eco[- ]?tour/i, r('passenger', 'excursion')],
  [/\bferry\b/i, r('passenger', 'ferry')],
  [/water[- ]?taxi|passenger|transportation|shuttle|charter/i, r('passenger')],
  [/fishing/i, r('fishing')],
]
export function fromOperatorType(raw) {
  for (const [re, m] of OPERATOR_TYPE_RULES) if (re.test(String(raw || ''))) return { ...m, lowRank: true }
  return null
}

/**
 * Map one vessel_type claim (as stored) to the taxonomy, by source. The result
 * carries the claim's evidence class and source, which `combine` ranks by.
 * Returns null when the claim says nothing about type.
 */
export function crosswalkClaim(a) {
  let m = null
  if (a.source_id === 'marinecadastre-ais') m = fromAisCode(a.detail?.code ?? String(a.value_norm).replace(/^AIS_/, ''))
  else if (a.source_id === 'gfw-vessel-identity') m = fromGfwType(a.value_norm)
  else if (a.source_id === 'gfw-4wings-ais') m = fromGfwType(a.value_norm)   // GFW's classification ('inferred': low rank)
  else if (a.source_id === 'wikidata') m = fromWikidataClass(String(a.value_norm).replace(/^WD_/, '')) ?? null
  else if (a.source_id === 'uscg-psix') m = fromPsixService(a.value_norm, a.detail)
  else if (a.source_id === 'emsa-thetis-mrv') m = fromMrvType(a.value_norm)
  // Climate TRACE's ship type (lib/ships/ctShipTypes.js): a modelled dataset, so it only ever fills in the kind (`refineOnly`).
  else if (a.source_id === 'climate-trace-voyages') {
    const k = fromCtType(String(a.value_norm).replace(/^CT_/, ''), a.detail?.asset_identifier)
    m = k.group === 'unknown' ? null : { group: k.group, class: String(k.class).endsWith('_unspecified') ? null : k.class, refineOnly: true }
  }
  else if (a.source_id === 'fcc-uls-ship') m = fromFccClass(a.value_norm)
  else if (a.source_id === 'tc-vessel-registry') m = fromTcDescriptor(a.value_norm)
  else if (a.source_id === 'wikimedia-commons') m = fromCommonsCategory(a.detail?.category ?? a.value_raw)
  // A kind picked from this list on the intake page (Josh 2026-10-19): a reviewed decision, not words to interpret.
  else if (String(a.source_id).startsWith('operator-site-') && a.detail?.stated === 'reviewer') {
    const k = CLASSES[a.detail.class] ? { group: CLASSES[a.detail.class][0], class: a.detail.class } : GROUPS[a.detail.group] ? { group: a.detail.group, class: null } : null
    m = k ? { ...k, reviewed: true } : null
  } else if (String(a.source_id).startsWith('operator-site-')) m = a.detail?.boat_words_decide ? null : fromOperatorType(a.value_raw)
  return m ? { ...m, evidence: a.evidence_class ?? null, source: a.source_id } : null
}

/**
 * Evidence classes that rank BELOW the rest for vessel type (Josh, 2026-09-25):
 * GFW's model classification ('inferred') only decides when nothing else votes.
 */
export const LOW_RANK_TYPE_EVIDENCE = new Set(['inferred'])

/**
 * Combination rule (docs/SHIP_CLASSIFICATION.md §4; decided by Josh 2026-09-25):
 * 1. 'unknown' and null mappings abstain; a bare 'other' (AIS 90, GFW OTHER)
 *    only counts when nothing more specific votes.
 * 2. Ranked sources (AIS, registry, Wikidata; anything not 'inferred' or lowRank) decide.
 *    Model ('inferred', GFW's classification) and lowRank votes (FCC licence classes)
 *    decide only when no ranked source votes.
 * 3. group: the one group the deciding votes agree on; disagreement among them →
 *    conflict (group null, class null: never picked).
 *    class: the one specific class inside that group; none → `<group>_unspecified`;
 *    two different classes → `<group>_unspecified` + conflict (never guessed).
 * 3b. Classes that are one kind at two levels of detail are not a disagreement (`sameKind`).
 * 4. Model votes that disagree with the result come back as `dissent`
 *    (shown, lower-ranked), never as a blocking conflict.
 * 4b. Registry refinement (Josh, 2026-09-26: "Registry almost always has a more accurate kind
 *    of ship"): when the deciders settle the group but name no class, a low-ranked REGISTRY
 *    vote (e.g. an FCC licence's "oil tanker") inside that same group supplies the class, if
 *    all such registry votes agree on one. It never changes the group and never overrides a
 *    class the deciders named; `refinedBy` records which source filled it.
 *    Then, when registries name no class, the boat's own operator (evidence 'operator_published',
 *    its website: "whale watching tours") supplies it the same way (Josh 2026-10-19).
 * 4b2. Climate TRACE (Josh 2026-11-30; `refineOnly`): its ship type never votes on the group while any other source does. When
 *    the group is settled and neither the deciders, a registry nor the operator names a class, Climate TRACE's class inside
 *    that group supplies it (if its votes agree on one). With no other vote at all, it decides alone (basis 'model_only').
 * 4c. Last resort (Josh 2026-11-30): a vote that carries `fallbackClass` (the Coast Guard's catch-all "Freight Ship · General")
 *    names its class only when, after 4b, still no source names one in that group and the registries did not disagree.
 *    `refinedBy` records the source and `fallback: true` marks it.
 * 5. No votes at all → group 'unknown', class 'unknown_unspecified'.
 * 0 (Josh 2026-10-19). A kind picked on review from this list (intake page, `reviewed`) decides outright when the reviewed
 *    votes agree: basis 'reviewed'. Every other source that says something different is kept as `dissent`, shown lower.
 * `hazardous_cargo`: the self-declared AIS categories among the inputs (A–D).
 */
export function combine(mappings) {
  const reviewed = mappings.filter((m) => m?.reviewed)
  const rk = [...new Set(reviewed.map((m) => `${m.group}|${m.class ?? ''}`))]
  if (rk.length === 1) {
    const { group, class: cls } = reviewed[0]
    const hazardous_cargo = [...new Set(mappings.filter((m) => m?.hazardous_cargo).map((m) => m.hazardous_cargo.category))].sort()
    const others = mappings.filter((m) => m && !m.reviewed && m.group !== 'unknown' && !(m.group === 'other' && !m.class))
    const dissent = dedupe(others.filter((m) => m.group !== group || (m.class && cls && m.class !== cls)).map(dis))
    return { group, class: cls || unspecified(group), conflict: false, groups: [group], classes: cls ? [cls] : [], basis: 'reviewed',
      reviewedBy: [...new Set(reviewed.map((m) => m.source))].sort(), dissent, hazardous_cargo }
  }
  const stated = mappings.filter((m) => m && m.group !== 'unknown')
  const refiners = stated.filter((m) => m.refineOnly)
  const main = stated.filter((m) => !m.refineOnly)
  const all = main.length ? main : refiners
  const bareOther = (m) => m.group === 'other' && !m.class
  const specificEnough = all.filter((m) => !bareOther(m))
  const votes = specificEnough.length ? specificEnough : all
  // Low rank: the GFW model ('inferred'), and self-declared registry classes flagged lowRank (FCC).
  const low = (m) => LOW_RANK_TYPE_EVIDENCE.has(m.evidence) || m.lowRank === true
  const ranked = votes.filter((m) => !low(m))
  const model = votes.filter(low)
  const deciders = ranked.length ? ranked : model
  const basis = ranked.length ? 'ranked' : model.length ? 'model_only' : 'none'
  const hazardous_cargo = [...new Set(mappings.filter((m) => m?.hazardous_cargo).map((m) => m.hazardous_cargo.category))].sort()
  const groups = [...new Set(deciders.map((m) => m.group))].sort()
  if (!groups.length) {
    return { group: 'unknown', class: unspecified('unknown'), conflict: false, groups, classes: [], basis, dissent: [], hazardous_cargo }
  }
  if (groups.length > 1) {
    return { group: null, class: null, conflict: true, groups, classes: [], basis, dissent: model.map(dis), hazardous_cargo }
  }
  const group = groups[0]
  const classes = sameKind([...new Set(deciders.filter((m) => m.class).map((m) => m.class))].sort())
  let cls = classes.length === 1 ? classes[0] : unspecified(group)
  let refinedBy = null, fallback = false
  if (!classes.length) {
    let disagree = false
    for (const ev of ranked.length ? ['registry', 'operator_published'] : []) {
      const reg = model.filter((m) => m.evidence === ev && m.group === group && m.class)
      const regClasses = [...new Set(reg.map((m) => m.class))]
      if (regClasses.length === 1) { cls = regClasses[0]; refinedBy = [...new Set(reg.map((m) => m.source))].sort(); break }
      if (regClasses.length > 1) { disagree = true; break } // registries disagree: never let a weaker source settle it
    }
    if (!refinedBy && !disagree && main.length) {   // 4b2: Climate TRACE's class inside the settled group
      const ct = refiners.filter((m) => m.group === group && m.class)
      const ctClasses = [...new Set(ct.map((m) => m.class))]
      if (ctClasses.length === 1) { cls = ctClasses[0]; refinedBy = [...new Set(ct.map((m) => m.source))].sort() }
      else if (ctClasses.length > 1) disagree = true
    }
    if (!refinedBy && !disagree && ranked.length) {   // 4c: the catch-all's class, only when nothing else names one
      const fb = votes.filter((m) => m.fallbackClass && m.group === group)
      const fbClasses = [...new Set(fb.map((m) => m.fallbackClass))]
      if (fbClasses.length === 1) { cls = fbClasses[0]; refinedBy = [...new Set(fb.map((m) => m.source))].sort(); fallback = true }
    }
  }
  const dissent = ranked.length
    ? dedupe(model.filter((m) => m.group !== group || (m.class && classes.length === 1 && m.class !== cls)).map(dis))
    : []
  return { group, class: cls, conflict: classes.length > 1, groups, classes, basis, dissent, hazardous_cargo, ...(refinedBy ? { refinedBy } : {}), ...(fallback ? { fallback: true } : {}) }
}
/**
 * Classes that are one kind said at two levels of detail, so they are not a disagreement (rule 3b, Josh 2026-11-30: the Coast
 * Guard's "Oil & Chemical Tank Ship" beside EU MRV's "Oil tanker" or "Chemical tanker"; EU MRV's "Gas carrier" beside an LPG or
 * LNG carrier). Oil / chemical / oil-chemical tankers together read as an oil / chemical tanker; a bare gas carrier gives way
 * to the one specific gas carrier named. Anything else is left as it is.
 */
const OIL_CHEM = ['oil_tanker', 'chemical_tanker', 'oil_chemical_tanker']
export function sameKind(classes) {
  let out = classes
  if (out.filter((c) => OIL_CHEM.includes(c)).length > 1) out = [...out.filter((c) => !OIL_CHEM.includes(c)), 'oil_chemical_tanker'].sort()
  if (out.includes('gas_carrier') && out.filter((c) => c === 'lpg_carrier' || c === 'lng_carrier').length === 1) out = out.filter((c) => c !== 'gas_carrier')
  return out
}
const dis = (m) => ({ group: m.group, class: m.class ?? null, source: m.source ?? null })
const dedupe = (xs) => [...new Map(xs.map((x) => [`${x.group}|${x.class}|${x.source}`, x])).values()]

const t = (v) => (v == null ? null : new Date(v).getTime())
/**
 * Classify a vessel from its vessel_type claims (rows with source_id,
 * evidence_class, value_norm, detail, period_kind, from, to) for a time window
 * [from, to] (ISO / Date / null = open). A claim counts when its period is
 * unknown or overlaps the window. For "now" pass { from: now, to: now,
 * keepObserved: true }: an AIS type last observed a month ago is still our best
 * knowledge, whereas a Wikidata type whose validity ended is not.
 */
export function classifyClaims(claims, { from = null, to = null, keepObserved = false } = {}) {
  const f = t(from), e = t(to)
  const use = claims.filter((a) => {
    if (a.attribute && a.attribute !== 'vessel_type') return false
    if (a.period_kind === 'unknown') return true
    if (keepObserved && a.period_kind === 'observed') return true
    const lo = t(a.from), hi = t(a.to)
    return (e == null || lo == null || lo <= e) && (f == null || hi == null || hi >= f)
  })
  // EU MRV states the type once per reporting year: the newest report's type is the vote (a ship re-filed under another
  // category in a later year is not two kinds at once). Older years stay as claims on the card.
  const mrvEnd = (a) => t(a.to) ?? t(a.from) ?? 0
  const newestMrv = Math.max(-Infinity, ...use.filter((a) => a.source_id === 'emsa-thetis-mrv').map(mrvEnd))
  const voting = use.filter((a) => a.source_id !== 'emsa-thetis-mrv' || new Date(mrvEnd(a)).getUTCFullYear() === new Date(newestMrv).getUTCFullYear())
  const c = combine(voting.map(crosswalkClaim))
  return { ...c, groupLabel: c.group ? labelOf(c.group) : null, classLabel: c.class ? labelOf(c.class) : null,
    dissent: c.dissent.map((d) => ({ ...d, groupLabel: labelOf(d.group), classLabel: d.class ? labelOf(d.class) : null })),
    hazardous_cargo: hazardsOf(use) }
}

/** Self-declared AIS hazardous-cargo claims (category + code + when + source) among vessel_type claims. */
export function hazardsOf(claims) {
  const out = []
  for (const a of claims) {
    if (a.attribute && a.attribute !== 'vessel_type') continue
    const m = crosswalkClaim(a)
    if (m?.hazardous_cargo) out.push({ ...m.hazardous_cargo, evidence: a.evidence_class, source: a.source_id, from: a.from ?? null, to: a.to ?? null })
  }
  return out
}
