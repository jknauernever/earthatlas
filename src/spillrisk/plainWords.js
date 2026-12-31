// Plain words for /spillrisk (Josh 2026-12-26: everything but citations must be self-evident at a sixth-grade level).
// The baked files keep their technical names; plainIndex() swaps in these when scenarios.json loads.
// House words: "best estimate" = the middle of the ten model runs; "could be X to Y" = the lowest to the highest run; "test" = a run.
// Ecosystem areas are the exception: they keep Friends' own names, as on /shoreline (Josh 2026-12-26), and WHAT says what each
// one means, in Friends' shoreline guide's words made simple. Layers not here keep their agency's name from the baked file.
const NAMES = {
  kelp: 'Bull kelp', eelgrass: 'Deepwater eelgrass', herring: 'Herring spawning grounds',
  'forage-doc': 'Smelt & sand lance: documented beaches', 'forage-pot': 'Smelt & sand lance: potential habitat',
  'fish-ck': 'Juvenile Chinook Salmon Shoreline Habitat', 'fish-chum': 'Juvenile Chum Salmon Shoreline Habitat', 'fish-pk': 'Juvenile Pink Salmon Shoreline Habitat', 'fish-herr': 'Pacific herring',
  'fish-smelt': 'Surf smelt', 'fish-lance': 'Pacific sand lance', 'fish-hex': 'Greenlings and Cods',
  'form-feeder': 'Feeder bluff', 'form-transport': 'Transport zone', 'form-barrier': 'Barrier / accretion beach', 'form-pocket': 'Pocket beach',
  'form-embayment': 'Embayment (estuary, lagoon)', 'form-rocky': 'Rocky shoreline', 'form-artificial': 'Artificial', forage: 'Smelt & sand lance: documented beaches',
  orca: 'Southern Resident orca critical habitat', 'protected-shore': 'Protected shoreline', 'protected-water': 'Marine protected areas',
}
const best = (fish) => `The shores rated highest priority for ${fish}.`
const WHAT = {
  kelp: 'Tall seaweed that floats at the surface.', eelgrass: 'An underwater plant. This is the deep edge of its beds.', herring: 'Where Pacific herring lay their eggs.',
  'forage-doc': 'Beaches where people found surf smelt or sand lance eggs.', 'forage-pot': 'Beaches where these fish could lay eggs.', forage: 'Beaches where people found surf smelt or sand lance eggs.',
  'fish-ck': best('young Chinook salmon'), 'fish-chum': best('young chum salmon'), 'fish-pk': best('young pink salmon'), 'fish-herr': best('herring'),
  'fish-smelt': best('surf smelt'), 'fish-lance': best('sand lance'), 'fish-hex': best('greenlings and cods'),
  'form-feeder': 'A bluff that drops sand and gravel that build beaches.', 'form-transport': 'Shore that sand and gravel move along.', 'form-barrier': 'A beach where sand and gravel pile up.',
  'form-pocket': 'A small beach between rocky points.', 'form-embayment': 'A quiet bay, river mouth or lagoon.', 'form-artificial': 'Shore changed by people.',
  orca: 'Water that these endangered orcas need to survive, set by law.', 'protected-shore': 'Shore along parks, refuges, preserves and other land managed for nature.', 'protected-water': 'Water set aside by law to protect sea life or history.',
}

// Washington State mixes Friends' county surveys with the state's
const WA_NAMES = { kelp: 'Kelp', eelgrass: 'Eelgrass' }
const WA_WHAT = { eelgrass: 'An underwater plant that grows along the shore.' }

const POINTS = {
  'port-angeles': 'Port Angeles (where ships anchor and pick up pilots)', 'south-lopez': 'South of Lopez Island (on the way to Rosario Strait)',
  lummi: 'Off Lummi Island (closest tanker route to Bellingham)', burrard: 'Burrard Inlet entrance (route to the Westridge oil dock)',
  admiralty: 'Admiralty Inlet (the way into Puget Sound)', 'jdf-west': 'Strait of Juan de Fuca (west end)',
  'pl-roberts': 'Roberts Bank (planned tanker dock)',
  'pl-georgia': 'Strait of Georgia (where the main ferry route crosses)',
}
const WINDOWS = {
  'winter-storm': { label: 'Winter storm: Dec 17–20, 2025', why: 'The windiest 3 days of a real winter near here. Wind averaged about 19 miles an hour.' },
  summer: { label: 'Normal summer: Aug 3–6, 2025', why: 'Three days with normal summer wind near here. Wind averaged about 11 miles an hour.' },
  'winter-15d': { label: 'Winter storm: 15 days from Dec 17, 2025', why: 'Starts with the windiest 3 days of a real winter near here and goes on for 15 days.' },
  'may-15d': { label: 'Strong west wind: 15 days from May 29, 2026', why: 'Real days we picked because their wind can carry oil into Admiralty Inlet. It shows what can happen, not what is likely.' },
  'summer-15d': { label: 'Normal summer: 15 days from Aug 3, 2025', why: 'Starts with 3 days of normal summer wind near here and goes on for 15 days.' },
}
// barrels × 42 (2,500, 257,000, 271,600 and 2.2 million barrels)
const GALS = { federal: '105,000 gallons', valdez: '10.8 million gallons', response: '11.4 million gallons', vlcc: '92.4 million gallons' }
// what follows "105,000 gallons of <oil>" on the page
const VOLUMES = {
  federal: 'a smaller spill that U.S. rules say big tankers must plan for', valdez: 'about as much as the Exxon Valdez spilled in Alaska in 1989',
  response: 'the largest spill at sea that Alberta’s plan assumes spill response crews could handle', vlcc: 'all the oil on one of the biggest kinds of tankers',
}
const OILS = { AD00020: { name: 'Alaska North Slope crude', what: ', oil from Alaska' }, AD02070: { name: 'Alberta diluted bitumen (dilbit)', what: ' is produced in Alberta, Canada by mixing thick, heavy bitumen with lighter petroleum products, called diluents, so it can flow through pipelines and be loaded onto oil tankers' } }

/** Lovel's wording, final: do not edit (Josh 2026-12-26; last clause added by Lovel 2026-12-30) */
export const RIGHTS = 'Impacts to the inherent, Aboriginal, Treaty, and reserved rights of First Nations and Tribes, which includes the lands, waters, cultural places, habitats, species, and other resources necessary for the meaningful exercise of those rights, the value of which is beyond economic measure.'

export function plainIndex(j) {
  const oil = (o) => o && { ...o, ...OILS[o.id] }
  return {
    ...j,
    points: j.points.map((x) => ({ ...x, name: POINTS[x.id] || x.name })),
    windows: j.windows.map((w) => ({ ...w, ...WINDOWS[w.id] })),
    shoreline: j.shoreline.map((l) => { const k = l.id.replace(/^wa-|^bc-(?=orca|protected)/, ''); return { ...l, unit: k === 'orca' || k === 'protected-water' ? 'sqmi' : l.unit, name: (l.region === 'wa' && WA_NAMES[k]) || NAMES[k] || l.name, what: (l.region === 'wa' && WA_WHAT[k]) || WHAT[k] } }),
    volumes: Object.fromEntries(Object.entries(j.volumes).map(([k, v]) => [k, { ...v, barrels: v.short, short: GALS[k], what: VOLUMES[k] }])),
    oil: oil(j.oil), oils: Object.fromEntries(Object.entries(j.oils || {}).map(([k, o]) => [k, oil(o)])),
  }
}
