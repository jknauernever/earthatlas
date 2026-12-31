// Response-time milestones drawn on the /spillrisk time bar. Every entry is sourced (docs/SPILLRISK_RESPONSE_TIMES.md).
// h = hours after the spill is REPORTED (rules and incident records count from notification). The page treats hour 0
// as the report, the best case: real spills are often found later.
// kind: 'rule' = a required planning standard (a maximum, not a promise); 'record' = what happened in a real spill.
const WAC = 'https://app.leg.wa.gov/wac/default.aspx?cite=173-182&full=true'
const CFR = 'https://www.ecfr.gov/current/title-33/chapter-I/subchapter-O/part-155/subpart-D/section-155.1050'
const BUTLER = 'https://waves-vagues.dfo-mpo.gc.ca/library-bibliotheque/4109461x.pdf'
const ALEUTIAN = 'https://ecology.wa.gov/spills-cleanup/spills/spill-preparedness-response/responding-to-spill-incidents/spill-incidents/aleutian-isle-sinking'

export const RESPONSE_MARKS = [
  { id: 'wa-2h', h: 2, kind: 'rule', label: 'The first floating barrier must be here (San Juan County)',
    detail: 'A floating barrier, called a boom, helps keep oil from spreading. In San Juan County, state rules say ship owners must plan to bring a work boat and 1,000 feet of boom within 2 hours of the report.',
    src: 'WAC 173-182-370', url: WAC },
  { id: 'marathassa-3h', h: 3, kind: 'record', label: 'Marathassa spill, 2015: a spill response company was called in',
    detail: 'This ship spilled oil in English Bay, Vancouver. The Canadian Coast Guard called in the spill response company 3 hours and 9 minutes after someone reported oil on the water.',
    src: 'Butler review, 2015', url: BUTLER },
  { id: 'marathassa-5h', h: 5, kind: 'record', label: 'Marathassa spill, 2015: the first crew began collecting oil from the water',
    detail: 'About 4 hours and 37 minutes after the report. The weather was almost perfect.',
    src: 'Butler review, 2015', url: BUTLER },
  { id: 'wa-6h', h: 6, kind: 'rule', label: 'Almost 2 more miles of floating barrier, the first oil-collecting gear, and an aircraft must be here',
    detail: 'State rules for San Juan County say that within 6 hours, plans must bring 10,000 more feet of floating barrier. They must also bring gear that can collect 3% of the worst possible spill, or about 525,000 gallons a day. An aircraft must be watching from above.',
    src: 'WAC 173-182-370 and -321', url: WAC },
  { id: 'us-12h', h: 12, kind: 'rule', label: 'Gear for a smaller spill, and the first gear for a huge one, must be here (U.S. rules)',
    detail: 'In busy port areas like the Strait of Juan de Fuca and Puget Sound, a tanker’s plan must bring enough gear for a smaller spill within 12 hours. The first of three loads of gear for the worst possible spill is due then too.',
    src: '33 CFR 155.1050', url: CFR },
  { id: 'marathassa-13h', h: 13, kind: 'record', label: 'Marathassa spill, 2015: a floating barrier finally circled the spill coming from the Marathassa',
    detail: 'Crews began placing the barrier at 4:36 the next morning and finished at 5:53. That was about 13 hours after the report.',
    src: 'Butler review, 2015', url: BUTLER },
  { id: 'aleutian-22h', h: 22, kind: 'record', label: 'Aleutian Isle oil spill, 2022: first word of a floating barrier in place (San Juan Island)',
    detail: 'The fishing boat Aleutian Isle sank off the west side of San Juan Island. The state was told at 5 p.m. Its first update saying that barriers to soak up oil were in place came at 3:30 p.m. the next day.',
    src: 'Washington Ecology', url: ALEUTIAN },
  { id: 'wa-24h', h: 24, kind: 'rule', label: '100 trained workers must be here to work on oiled shores',
    detail: 'State rules say plans must bring 100 trained workers for oiled shores within 24 hours of the report.',
    src: 'WAC 173-182-522', url: WAC },
  { id: 'us-36h', h: 36, kind: 'rule', label: 'The second load of gear for a huge spill must be here (U.S. rules)',
    detail: 'In busy port areas, gear for the worst possible spill must come in three loads: within 12 hours, 36 hours and 2 days 12 hours.',
    src: '33 CFR 155.1050(g)', url: CFR },
  { id: 'wa-48h', h: 48, kind: 'rule', label: 'All the oil-collecting gear that the state requires must be here',
    detail: 'State rules say that within 2 days, plans must bring gear that can collect 25% of the worst possible spill, or about 2.5 million gallons a day.',
    src: 'WAC 173-182-370', url: WAC },
  { id: 'us-60h', h: 60, kind: 'rule', label: 'The last load of gear for a huge spill must be here (U.S. rules)',
    detail: 'This is the last of the three loads of gear for busy port areas.',
    src: '33 CFR 155.1050(g)', url: CFR },
]

// What responders usually get back, for context next to the marks (sourced)
export const RECOVERY_NOTE = {
  text: 'Even with the right gear, crews at sea usually collect only 10–15% of the oil. Floating barriers also stop holding oil when the water pushes against them faster than about 0.8 miles an hour.',
  src: 'ITOPF', url: 'https://www.itopf.org/knowledge-resources/documents-guides/response-techniques/containment-recovery/',
}
