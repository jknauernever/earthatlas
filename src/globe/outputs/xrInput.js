/**
 * What a WebXR input is, for the headset and dome-preview outputs. See docs/briefs/vr-hand-input-build-brief.md
 * and docs/briefs/vr-hand-input-survey.md.
 *
 *   'controller'   a held controller with sticks and buttons (Quest Touch and the like)
 *   'hand'         a tracked bare hand that is there all the time and pinches to select (Meta Quest)
 *   'pinch'        an input that exists only while a pinch is held (Apple Vision Pro's transient pointer)
 *
 * Nothing here looks at hand joints, and nothing depends on left versus right.
 */
export function inputKind(source) {
  if (!source) return null
  if (source.targetRayMode === 'transient-pointer') return 'pinch'
  if (source.hand) return 'hand'
  const profiles = source.profiles
  if (profiles) for (let i = 0; i < profiles.length; i++) if (profiles[i].indexOf('hand') >= 0) return 'hand'
  if (source.targetRayMode === 'tracked-pointer' && source.gamepad) return 'controller'
  return 'pinch'                                         // gaze and screen taps: select only, like a pinch
}

/**
 * The optional features to ask for with an immersive session.
 *
 * 'hand-tracking' is asked for everywhere except Safari. On Apple Vision Pro it would add a second permission
 * prompt and is not needed for pinching. Elsewhere (Meta Quest Browser, the Chrome emulator) hands may not be
 * offered at all without it. `?hands=1` or `?hands=0` in the address forces it on or off, to compare on a headset.
 */
export function sessionFeatures() {
  const features = ['local-floor', 'bounded-floor', 'layers']
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent
  const forced = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('hands')
  const safari = /Safari/.test(ua) && !/Chrome|Chromium|OculusBrowser|Android/.test(ua)
  if (forced === '1' || (forced !== '0' && !safari)) features.push('hand-tracking')
  return features
}

export const PINCH_ANGLE = 0.026        // radians, about 1.5 degrees: how far off a marker a pinch may land and still select it
export const PINCH_DEAD = 0.02          // metres a pinching hand may wander and still count as a select; further, and it is a drag

// ─── What the headset reports ───────────────────────────────────────────────
// A headset has no console to look in, so each session notes the inputs it was given: the test hub (/quakes/lab)
// shows them afterwards, and with `?fps=1` the headset panel shows them live. Written only when inputs change.
const REPORT_KEY = 'ea.vr.inputs'
/** On the dev server, send a short note to the Wi-Fi relay, which prints it on the Mac (scripts/dev-vr-wifi.mjs). */
export function tell(text) {
  if (!import.meta.env?.DEV) return
  try { navigator.sendBeacon('/__vr-log', String(text).slice(0, 2000)) } catch { /* no relay: nothing to tell */ }
}
const brief = (i) => `${i.kind} ${i.handedness} (${i.mode}${i.joints ? ', joints' : ''}${i.grip ? '' : ', no grip'}${i.profiles[0] ? `, ${i.profiles[0]}` : ''})`
const describe = (src) => ({
  kind: inputKind(src), mode: src.targetRayMode, handedness: src.handedness, profiles: Array.from(src.profiles || []),
  joints: !!src.hand, grip: !!src.gripSpace, buttons: src.gamepad ? src.gamepad.buttons.length : 0, sticks: src.gamepad ? src.gamepad.axes.length >= 4 : false,
})
export function watchInputs(session) {
  const seen = new Map()
  let features = null
  try { features = session.enabledFeatures ? Array.from(session.enabledFeatures) : null } catch { /* not offered */ }
  const watch = { text: 'no inputs yet', selects: 0 }
  const save = () => {
    const inputs = Array.from(seen.values())
    watch.text = inputs.length ? `inputs: ${inputs.map((i) => `${i.kind} ${i.handedness}`).join(', ')}` : 'no inputs yet'
    tell(`${window.location.pathname}${window.location.search} · ${inputs.length ? inputs.map(brief).join('; ') : 'no inputs'} · ${watch.selects ? 'select received' : 'no select yet'}${features ? ` · hand tracking ${features.includes('hand-tracking') ? 'granted' : 'not granted'}` : ''}`)
    try { localStorage.setItem(REPORT_KEY, JSON.stringify({ at: Date.now(), page: window.location.pathname, features, inputs, selects: watch.selects })) } catch { /* private mode */ }
  }
  const note = (src) => {
    const d = describe(src), key = `${d.kind}|${d.mode}|${d.handedness}|${d.profiles[0] || ''}`
    if (seen.has(key)) return false
    seen.set(key, d)
    return true
  }
  session.addEventListener('inputsourceschange', (ev) => {
    let changed = false
    for (const src of ev.added) if (note(src)) changed = true
    if (changed) save()
  })
  session.addEventListener('select', () => { watch.selects++; if (watch.selects === 1) save() })
  // a script error during the session would otherwise be invisible in a headset
  const onError = (ev) => tell(`error: ${ev.message || ev.reason?.message || ev.reason || 'unknown'}${ev.filename ? ` (${ev.filename.split('/').pop()}:${ev.lineno})` : ''}`)
  window.addEventListener('error', onError); window.addEventListener('unhandledrejection', onError)
  session.addEventListener('end', () => { save(); tell('session ended'); window.removeEventListener('error', onError); window.removeEventListener('unhandledrejection', onError) })
  for (const src of session.inputSources) note(src)
  save()
  return watch
}
/** The last session's report, or null. */
export function readInputReport() {
  try { return JSON.parse(localStorage.getItem(REPORT_KEY) || 'null') } catch { return null }
}
