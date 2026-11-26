const pptxgen = require('pptxgenjs');
const path = require('path');
const IMG = '/Users/jknauer/Projects/earthatlas/docs/impact/deck/pptx/img/';
const OUT = '/Users/jknauer/Projects/earthatlas/docs/impact/deck/pptx/Decatur-forest-story.pptx';

const C = { forest: '1F3D2E', ink: '1D2622', muted: '5B6660', green: '1F5E46', warn: 'B4532A', water: '1B6F8F', tint: 'EEF3EF', rule: 'D9D4C7', white: 'FFFFFF', gold: 'C9A227' };
const H = 'Cambria', B = 'Calibri';

const pres = new pptxgen();
pres.layout = 'LAYOUT_16x9'; // 10 x 5.625
pres.title = 'Decatur Forest Story';

function badge(s) { s.addImage({ path: IMG + 'friends-badge.png', x: 9.18, y: 4.83, w: 0.62, h: 0.62, altText: 'Friends of the San Juans' }); }
function src(s, t, color) { s.addText(t, { isTextBox: true, x: 0.5, y: 5.02, w: 8.5, h: 0.48, fontFace: B, fontSize: 7.5, color: color || C.muted, valign: 'top', margin: 0 }); }
function kicker(s, t, color) { s.addText(t.toUpperCase(), { isTextBox: true, x: 0.5, y: 0.35, w: 8, h: 0.3, fontFace: B, fontSize: 10, bold: true, charSpacing: 2, color: color || C.green, margin: 0 }); }
function title(s, t, o = {}) { s.addText(t, Object.assign({ isTextBox: true, x: 0.5, y: 0.65, w: 9, h: 0.9, fontFace: H, fontSize: 26, bold: true, color: C.ink, margin: 0, valign: 'top' }, o)); }
function bullets(s, items, o) {
  const runs = [];
  items.forEach((it, i) => {
    const parts = Array.isArray(it) ? it : [{ text: it }];
    parts.forEach((p, j) => {
      const opt = Object.assign({}, p.options || {});
      if (j === 0) { opt.bullet = { indent: 14 }; opt.paraSpaceAfter = 8; }
      if (j === parts.length - 1 && i < items.length - 1) opt.breakLine = true;
      runs.push({ text: p.text, options: opt });
    });
  });
  s.addText(runs, Object.assign({ isTextBox: true, fontFace: B, fontSize: 13, color: C.ink, valign: 'top', margin: 0 }, o));
}
function rich(parts) { return parts.map(p => typeof p === 'string' ? { text: p } : p); }

// 1 HERO
{
  const s = pres.addSlide();
  s.background = { color: '0D1410' };
  s.addImage({ path: IMG + 'photo_forest_1.jpg', x: 0, y: 0, w: 10, h: 5.625, sizing: { type: 'cover', w: 10, h: 5.625 }, altText: 'Forest to be cleared (OPALCO permit application photo)' });
  s.addShape(pres.shapes.RECTANGLE, { x: 0, y: 2.0, w: 10, h: 3.625, fill: { color: '000000', transparency: 30 }, line: { type: 'none' } });
  s.addText('DECATUR ISLAND · SAN JUAN COUNTY', { isTextBox: true, x: 0.5, y: 2.25, w: 8, h: 0.3, fontFace: B, fontSize: 10, bold: true, charSpacing: 2, color: 'CDE8D8', margin: 0 });
  s.addText('OPALCO plans to clear-cut and grade 8 acres of Decatur forest for solar panels.', { isTextBox: true, x: 0.5, y: 2.6, w: 8.6, h: 1.4, fontFace: H, fontSize: 32, bold: true, color: C.white, margin: 0, valign: 'top' });
  s.addText("Community solar is the right goal. This forest is the wrong place. Here's what would be lost.", { isTextBox: true, x: 0.5, y: 4.05, w: 7.6, h: 0.5, fontFace: B, fontSize: 15, color: C.white, margin: 0 });
  s.addText('Photo: the forest "that would be cleared and graded", from OPALCO\'s own permit application (San Juan County LANDUSE-25-0091, 2025).', { isTextBox: true, x: 0.5, y: 4.95, w: 8.4, h: 0.35, fontFace: B, fontSize: 8, color: 'D8DDD9', margin: 0 });
  badge(s);
  s.addNotes('Opening. Photo is OPALCO\'s own, from the CUP application. Key frame: community solar is good; this site is the problem.');
}

// 2 THE PLAN
{
  const s = pres.addSlide(); s.background = { color: C.white };
  kicker(s, 'The plan');
  s.addShape(pres.shapes.RECTANGLE, { x: 0.45, y: 0.95, w: 5.5, h: 3.35, fill: { color: C.white }, line: { color: C.rule, width: 0.75 } });
  s.addImage({ path: IMG + 'plan_areaA_C103.jpg', x: 0.5, y: 1.0, w: 5.4, h: 3.2, sizing: { type: 'contain', w: 5.4, h: 3.2 }, altText: 'OPALCO site plan C1.03: panel rows, detention pond along Armitage Road, wetland buffer arc' });
  title(s, 'Cut the trees, scrape the soil, fence in 4,470 panels', { x: 6.2, y: 0.95, w: 3.4, h: 1.2, fontSize: 21 });
  bullets(s, [
    rich([{ text: '8 acres', options: { bold: true } }, ' cleared in two areas. No forest replanting.']),
    rich(['Soil cut ', { text: 'up to 3–4 feet deep', options: { bold: true } }, ' to make it flat; ~2,160 cubic yards moved.']),
    rich(['A ', { text: '7-foot fence', options: { bold: true } }, ' topped with barbed wire, and a detention pond along Armitage Road.'])
  ].map(r => r), { x: 6.2, y: 2.2, w: 3.4, h: 2.4, fontSize: 12.5 });
  src(s, 'OPALCO site plan sheet C1.03 (Cushing Terrell, Oct 2025), Area A shown; SEPA checklist (Dec 2025); WA DNR Forest Practices Application 2820092 ("Reforestation: not required … converting to non-forestland").');
  badge(s);
}

// 3 WHERE (region + island)
{
  const s = pres.addSlide(); s.background = { color: C.white };
  kicker(s, 'Where');
  title(s, 'Decatur Island, in the San Juans between Seattle and Vancouver', { fontSize: 22, h: 0.5 });
  s.addImage({ path: IMG + 'map_region.jpg', x: 0.5, y: 1.3, w: 5.08, h: 3.55, altText: 'Satellite map of the Salish Sea from Vancouver to Seattle, with Decatur Island boxed in the eastern San Juan Islands' });
  s.addImage({ path: IMG + 'map_decatur_island.jpg', x: 5.72, y: 1.3, w: 3.64, h: 3.55, altText: 'Satellite map of Decatur Island with the proposed clearing boxed east of the island centre' });
  src(s, 'Maps: Salish Sea Explorer (salishsea.knauernever.com), Google hybrid basemap. Imagery and map data ©2026 Google. Clearing outlines as on the next slide; approximate.');
  badge(s);
}

// 4 THE SITE
{
  const s = pres.addSlide(); s.background = { color: C.white };
  kicker(s, 'The site');
  s.addImage({ path: IMG + 'map_site.jpg', x: 0.5, y: 0.95, w: 5.6, h: 3.5, altText: 'Satellite map: OPALCO project area (orange) and two clearing areas (red) next to the existing solar array' });
  title(s, "In the middle of Decatur's forest, next to the existing array", { x: 6.35, y: 0.95, w: 3.25, h: 1.3, fontSize: 20 });
  bullets(s, [
    'OPALCO already runs a solar array and substation here, on land cleared years ago.',
    rich(['The expansion would take ', { text: '~6 acres', options: { bold: true } }, ' (Area A) and ', { text: '~2 acres', options: { bold: true } }, ' (Area B) of standing forest.'])
  ], { x: 6.35, y: 2.3, w: 3.25, h: 1.6, fontSize: 12.5 });
  s.addShape(pres.shapes.RECTANGLE, { x: 6.35, y: 4.0, w: 0.25, h: 0.08, fill: { color: 'FF3C3C' }, line: { type: 'none' } });
  s.addText('array areas to be cleared', { isTextBox: true, x: 6.68, y: 3.9, w: 2.8, h: 0.25, fontFace: B, fontSize: 10, color: C.muted, margin: 0 });
  s.addShape(pres.shapes.RECTANGLE, { x: 6.35, y: 4.3, w: 0.25, h: 0.08, fill: { color: 'FF9600' }, line: { type: 'none' } });
  s.addText('OPALCO project area (18 ac)', { isTextBox: true, x: 6.68, y: 4.2, w: 2.8, h: 0.25, fontFace: B, fontSize: 10, color: C.muted, margin: 0 });
  src(s, 'Outlines: OPALCO site plan sheet C030 (Dec 2025) scaled onto San Juan County parcel lines and the 2025 boundary-adjustment survey (LANDUSE-25-0054); approximate. Imagery © Mapbox © Maxar.');
  badge(s);
}

// 4 STANDING
{
  const s = pres.addSlide(); s.background = { color: C.white };
  kicker(s, "What's there now");
  title(s, 'A living forest with nine wetlands, not an empty lot', { fontSize: 24, h: 0.7 });
  s.addImage({ path: IMG + 'photo_forest_1.jpg', x: 0.5, y: 1.55, w: 2.65, h: 1.99, altText: 'Forest interior (OPALCO application photo)' });
  s.addImage({ path: IMG + 'photo_forest_2.jpg', x: 3.3, y: 1.55, w: 2.65, h: 1.97, altText: 'Forest interior with sword fern (OPALCO application photo)' });
  const facts = [
    ['89–99.7%', 'tree cover across both areas', 'ESA WorldCover 10 m'],
    ['9 wetlands', '1.2 acres; one rated Category II', 'ESA delineation, Feb 2025'],
    ['Large snags', 'standing dead trees bats and woodpeckers use', 'OPALCO SEPA checklist'],
  ];
  facts.forEach((f, i) => {
    const y = 1.55 + i * 0.68;
    s.addText(f[0], { isTextBox: true, x: 6.25, y, w: 3.3, h: 0.32, fontFace: H, fontSize: 17, bold: true, color: C.green, margin: 0 });
    s.addText([{ text: f[1] + '  ' }, { text: f[2], options: { color: C.muted, fontSize: 8.5 } }], { isTextBox: true, x: 6.25, y: y + 0.3, w: 3.3, h: 0.34, fontFace: B, fontSize: 11, color: C.ink, margin: 0, valign: 'top' });
  });
  s.addText('Douglas-fir, grand fir, western hemlock, western redcedar and red alder over salal and sword fern.', { isTextBox: true, x: 0.5, y: 3.7, w: 5.45, h: 0.5, fontFace: B, fontSize: 11, italic: true, color: C.ink, margin: 0 });
  src(s, 'Photos and species list: OPALCO permit application and SEPA checklist (LANDUSE-25-0091, 2025). Wetlands: ESA delineation in SEPA checklist.');
  badge(s);
}

// 5 WATER
{
  const s = pres.addSlide(); s.background = { color: C.white };
  kicker(s, 'Water', C.water);
  title(s, 'Today this forest soaks up every storm. Cleared, it sheds the water.', { fontSize: 24, h: 0.8 });
  s.addText([{ text: 'In 30 years of simulated island weather, the forested slope produced ' }, { text: 'no runoff at all', options: { bold: true } }, { text: '. Cleared and graded, it runs off in about one year in three. In a typical big winter storm, runoff from the 8 acres:' }],
    { isTextBox: true, x: 0.5, y: 1.5, w: 9, h: 0.7, fontFace: B, fontSize: 14, color: C.ink, margin: 0, valign: 'top' });
  const rows = [['Forest today', 24000, '~24,000 gallons', '', '1F5E46'], ['Reseeded after construction', 49000, '~49,000 gallons', '2×', '6B9E86'], ['Bare and graded during construction', 131000, '~131,000 gallons', '5×', 'B4532A']];
  const x0 = 3.3, wmax = 4.4, max = 131000;
  rows.forEach((r, i) => {
    const y = 2.45 + i * 0.75;
    s.addText(r[0], { isTextBox: true, x: 0.5, y, w: 2.7, h: 0.5, fontFace: B, fontSize: 13, bold: true, color: C.ink, margin: 0, valign: 'middle' });
    const w = Math.max(0.15, wmax * r[1] / max);
    s.addShape(pres.shapes.RECTANGLE, { x: x0, y: y + 0.08, w, h: 0.34, fill: { color: r[4] }, line: { type: 'none' } });
    s.addText([{ text: r[2], options: { bold: true } }].concat(r[3] ? [{ text: '  ' + r[3], options: { color: r[4], bold: true } }] : []),
      { isTextBox: true, x: x0 + w + 0.12, y, w: 2.4, h: 0.5, fontFace: B, fontSize: 13, color: C.ink, margin: 0, valign: 'middle' });
  });
  src(s, '2-year, 24-hour storm (1.43 in, NOAA Atlas 2 nearest cell). USDA NRCS TR-55 curve numbers on SSURGO soils (Whidbey–Hoypus; a dense layer ~3 ft down perches water). Runoff frequency: USFS Disturbed WEPP 2.0, 30-yr climate. Modelled projections, not measurements.');
  badge(s);
}

// 6 SHORELINE
{
  const s = pres.addSlide(); s.background = { color: C.white };
  kicker(s, 'From forest to shoreline', C.water);
  s.addImage({ path: IMG + 'map_drain.jpg', x: 0.5, y: 0.95, w: 5.6, h: 3.5, altText: 'Flow paths from the clearing west and south about 2 km to Friends-mapped spawning shoreline' });
  title(s, 'That water heads for beaches where the fish that feed salmon spawn', { x: 6.35, y: 0.95, w: 3.25, h: 1.45, fontSize: 18 });
  bullets(s, [
    rich(["OPALCO's plans send stormwater into the ", { text: 'roadside ditches', options: { bold: true } }, '.']),
    rich(['Downhill, ~2 km, Friends has mapped ', { text: 'forage-fish spawning shoreline', options: { bold: true } }, ' and a lagoon, beside ', { text: 'eelgrass', options: { bold: true } }, '.']),
    'Forage fish feed salmon. Salmon feed Southern Resident orcas.'
  ], { x: 6.35, y: 2.45, w: 3.25, h: 2.1, fontSize: 11.5 });
  src(s, 'Drainage design: OPALCO site plan and narrative (Cushing Terrell, 2025); county staff report (Feb 2026). Flow paths: 2019 WA DNR/NOAA lidar, WhiteboxTools; ditch-to-shore link not yet checked on the ground. Shoreline: Friends of the San Juans with WDFW, DNR, UW.');
  badge(s);
}

// 7 CONTRADICTIONS
{
  const s = pres.addSlide(); s.background = { color: C.white };
  kicker(s, 'In their own words', C.warn);
  title(s, "OPALCO's paperwork contradicts itself", { fontSize: 26, h: 0.6 });
  const rows = [
    ['"There would be no increase in runoff."', "The county's own staff found OPALCO's flow-control exemption \"not applicable\", and the pond must be modelled at nearly five times the area."],
    ['Wetlands "would not be affected."', 'The plans route Area B\'s stormwater "into wetland area".'],
    ['"No off-site discharges to ground or surface water would occur."', 'The detention pond outflows into a county roadside ditch.'],
    ['"Zero acres would be converted to … nonforest use."', 'The state forestry filing is a conversion to non-forest use, with no replanting.'],
  ];
  const hdr = { fontFace: B, fontSize: 9, bold: true, color: C.muted };
  const tbl = [[{ text: 'WHAT THE APPLICATION SAYS', options: hdr }, { text: 'WHAT THE RECORD SHOWS', options: hdr }]]
    .concat(rows.map(r => [{ text: r[0], options: { fontFace: H, fontSize: 12, italic: true, color: C.ink } }, { text: r[1], options: { fontFace: B, fontSize: 11, color: C.warn } }]));
  s.addTable(tbl, { x: 0.5, y: 1.3, w: 9, colW: [4.0, 5.0], border: { type: 'solid', pt: 0.75, color: C.rule }, valign: 'middle', margin: [5, 8, 5, 0], rowH: [0.28, 0.66, 0.46, 0.52, 0.52] });
  src(s, 'OPALCO SEPA checklist (June & Dec 2025) pp. 10–13; OPALCO CUP application (2025) PDF p. 38; OPALCO site narrative (Dec 2025) p. 2; San Juan County CUP staff report (12 Feb 2026) p. 51; WA DNR FPA 2820092 Q2, Q20.');
  badge(s);
}

// 8 CARBON + SOIL
{
  const s = pres.addSlide(); s.background = { color: C.white };
  kicker(s, 'Carbon and soil');
  title(s, 'Clearing it puts ~1,000 tonnes of stored carbon at risk, and scrapes away the living soil', { fontSize: 22, h: 0.85 });
  const stats = [
    ['~1,000 t', 'CO₂ in the trees and roots (range ≈ 440–1,620 t), about a year of exhaust from ~220 cars'],
    ['~1,900 t', 'more CO₂-equivalent in the top foot of soil, which grading 3–4 feet deep disturbs'],
    ['17 m', 'of fungal threads in every teaspoon of that soil, linking the forest\'s roots (modelled)'],
  ];
  stats.forEach((st, i) => {
    const x = 0.5 + i * 3.05;
    s.addShape(pres.shapes.RECTANGLE, { x, y: 1.75, w: 2.85, h: 2.65, fill: { color: C.tint }, line: { type: 'none' } });
    s.addText(st[0], { isTextBox: true, x: x + 0.2, y: 1.95, w: 2.5, h: 0.8, fontFace: H, fontSize: 36, bold: true, color: C.green, margin: 0 });
    s.addText(st[1], { isTextBox: true, x: x + 0.2, y: 2.85, w: 2.5, h: 1.4, fontFace: B, fontSize: 12, color: C.ink, margin: 0, valign: 'top' });
  });
  src(s, 'EarthAtlas /carbon on Google Earth Engine (ESA CCI Biomass v6; IPCC 0.47 C fraction, 0.24 root-to-shoot; OpenLandMap SOC 0–30 cm) over the 8.55-ac array areas, scaled to 8.09 ac cleared. Cars: US EPA, 4.6 t CO₂/vehicle/yr. Fungi: SPUN hyphal density, 1 km (CC BY 4.0).');
  badge(s);
}

// 9 WILDLIFE
{
  const s = pres.addSlide(); s.background = { color: C.white };
  kicker(s, 'Who lives here');
  title(s, 'The county itself says this forest is bat habitat', { fontSize: 26, h: 0.6 });
  const cards = [
    ["Townsend's big-eared bat", 'The permit bars removing large dead trees without a bat survey (Condition 8). As of September, the county had declined to authorize tree removal pending that review.'],
    ['Pileated woodpecker', 'A big-tree and snag specialist, recorded within 1 km, among 43 species on iNaturalist nearby.'],
    ['Nine wetlands', 'Inside and beside the clearing, one rated Category II with a 300-ft buffer.'],
  ];
  cards.forEach((c, i) => {
    const x = 0.5 + i * 3.05;
    s.addShape(pres.shapes.RECTANGLE, { x, y: 1.45, w: 2.85, h: 3.0, fill: { color: C.tint }, line: { type: 'none' } });
    s.addText(c[0], { isTextBox: true, x: x + 0.2, y: 1.6, w: 2.5, h: 0.7, fontFace: H, fontSize: 17, bold: true, color: C.green, margin: 0, valign: 'top' });
    s.addText(c[1], { isTextBox: true, x: x + 0.2, y: 2.35, w: 2.5, h: 1.95, fontFace: B, fontSize: 12, color: C.ink, margin: 0, valign: 'top' });
  });
  src(s, 'San Juan County Hearing Examiner decision, 8 May 2026 (Condition 8); OPALCO letter to San Juan County, 15 Sept 2026; iNaturalist research-grade observations within 1 km; OPALCO SEPA checklist (wetlands).');
  badge(s);
}

// 10 RIGHT GOAL WRONG PLACE
{
  const s = pres.addSlide(); s.background = { color: C.forest };
  s.addText('THE REAL QUESTION', { isTextBox: true, x: 0.5, y: 1.2, w: 8, h: 0.3, fontFace: B, fontSize: 10, bold: true, charSpacing: 2, color: 'CDE8D8', margin: 0 });
  s.addText('Right goal. Wrong place.', { isTextBox: true, x: 0.5, y: 1.55, w: 9, h: 0.9, fontFace: H, fontSize: 40, bold: true, color: C.white, margin: 0 });
  s.addText("Islanders need more local, clean power, and many OPALCO members back community solar. But it shouldn't come at the cost of standing forest, wetlands, and the soil and shoreline downhill. Already-cleared and built land should come first.",
    { isTextBox: true, x: 0.5, y: 2.6, w: 7.8, h: 1.5, fontFace: B, fontSize: 16, color: C.white, margin: 0, valign: 'top' });
  src(s, "OPALCO's Site Alternatives Report (Oct 2025) is in the county record. The Hearing Examiner found a fuller alternatives review was not required at this stage (Decision ¶82–85).", 'B9C9BF');
  badge(s);
}

// 11 STATUS
{
  const s = pres.addSlide(); s.background = { color: C.white };
  kicker(s, 'Where it stands · October 2026');
  title(s, 'Approved, but key decisions are still open', { fontSize: 26, h: 0.6 });
  s.addText([{ text: 'Approved ', options: { bold: true } }, { text: 'by the county Hearing Examiner on 8 May 2026, with 11 conditions.' }],
    { isTextBox: true, x: 0.5, y: 1.45, w: 3.6, h: 1.0, fontFace: B, fontSize: 14, color: C.ink, margin: 0, valign: 'top' });
  s.addText('Follow the record: San Juan County permit portal, parcel 152232005000.', { isTextBox: true, x: 0.5, y: 2.6, w: 3.6, h: 0.8, fontFace: B, fontSize: 12, color: C.muted, margin: 0, valign: 'top' });
  const open = ['Revised stormwater plan and clearing permit', "Changes to the land's recorded open-space and native-growth protections", 'State Forest Practices permit', 'Bat study review', 'Fire plan'];
  s.addText('STILL TO BE DECIDED', { isTextBox: true, x: 4.6, y: 1.45, w: 4.9, h: 0.3, fontFace: B, fontSize: 10, bold: true, charSpacing: 2, color: C.warn, margin: 0 });
  open.forEach((t, i) => {
    const y = 1.85 + i * 0.58;
    s.addShape(pres.shapes.OVAL, { x: 4.6, y: y + 0.04, w: 0.36, h: 0.36, fill: { color: C.warn }, line: { type: 'none' } });
    s.addText(String(i + 1), { isTextBox: true, x: 4.6, y: y + 0.04, w: 0.36, h: 0.36, fontFace: B, fontSize: 12, bold: true, color: C.white, align: 'center', valign: 'middle', margin: 0 });
    s.addText(t, { isTextBox: true, x: 5.1, y, w: 4.4, h: 0.45, fontFace: B, fontSize: 13, color: C.ink, margin: 0, valign: 'middle' });
  });
  src(s, 'San Juan County SmartGov records LANDUSE-25-0091 and LANDUSE-26-0123; Hearing Examiner decision 8 May 2026; WA DNR FPA 2820092.');
  badge(s);
}

// 12 SOURCES
{
  const s = pres.addSlide(); s.background = { color: C.white };
  kicker(s, 'Sources & methods');
  title(s, 'Every number, and where it came from', { fontSize: 24, h: 0.6 });
  const lines = [
    'Project facts, plans and photos: San Juan County SmartGov public records (LANDUSE-25-0091, -25-0054, -26-0123; Hearing Examiner decision 8 May 2026; staff report 12 Feb 2026); WA DNR FPA 2820092.',
    'Outlines: OPALCO site plan sheet C030 scaled onto county parcel lines and the boundary-adjustment survey calls; Area A 6.2 ac (6.36 filed), Area B 2.3 ac (2.19 filed).',
    'Carbon: EarthAtlas /carbon on Google Earth Engine (ESA CCI Biomass v6; OpenLandMap SOC; ESA WorldCover). Car equivalence: US EPA.',
    'Fungi: SPUN hyphal density (CC BY 4.0).',
    'Runoff: USDA NRCS TR-55; NRCS SSURGO WA055; NOAA Atlas 2 Vol 9; USFS Disturbed WEPP 2.0 (Anacortes climate, 25.5 in/yr).',
    'Drainage: NOAA Digital Coast 2019 San Juan lidar; WhiteboxTools. Shoreline: Friends of the San Juans shoreline habitat map. Wildlife: iNaturalist.',
    'Imagery © Mapbox © Maxar. Analysis: EarthAtlas.org.'
  ];
  bullets(s, lines, { x: 0.5, y: 1.4, w: 8.4, h: 3.5, fontSize: 11, color: C.ink });
  badge(s);
}

pres.writeFile({ fileName: OUT }).then(f => console.log('wrote', f));
