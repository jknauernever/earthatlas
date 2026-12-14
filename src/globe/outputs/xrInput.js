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
