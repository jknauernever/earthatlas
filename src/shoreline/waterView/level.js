/**
 * Leveling an EarthViews panorama (shared by the viewer and scripts/shoreline/earthviews-orient.mjs).
 * The sea horizon in a tilted panorama sits at el = a·cos(yaw) + b·sin(yaw) degrees (yaw 0 = the front face, + right).
 * levelMatrix(a, b) is the rotation that makes it level: row-major 3×3 in the panorama's [right, up, forward] frame.
 */
const R = Math.PI / 180
export function levelMatrix(aDeg, bDeg) {
  const n = [-Math.tan(bDeg * R), 1, -Math.tan(aDeg * R)], len = Math.hypot(...n), u = n.map((x) => x / len)   // the panorama's true "up"
  const ax = [-u[2], 0, u[0]], s = Math.hypot(...ax), c = u[1]   // axis = u × up
  if (s < 1e-9) return [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
  const [x, , z] = ax.map((v) => v / s), t = 1 - c
  return [[t * x * x + c, -s * z, t * x * z], [s * z, c, -s * x], [t * x * z, s * x, t * z * z + c]]
}
/** The same rotation as a CSS matrix3d() (CSS axes: x right, y down, z toward the viewer). */
export function levelCss(aDeg, bDeg) {
  const L = levelMatrix(aDeg, bDeg), sg = [1, -1, -1], m = (i, j) => (L[i][j] * sg[i] * sg[j]).toFixed(6)
  return `matrix3d(${m(0, 0)},${m(1, 0)},${m(2, 0)},0,${m(0, 1)},${m(1, 1)},${m(2, 1)},0,${m(0, 2)},${m(1, 2)},${m(2, 2)},0,0,0,0,1)`
}
