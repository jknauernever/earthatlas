/**
 * Draws a full-window overlay canvas (the rain, temperature or smoke wash) from INSIDE the map's own layer stack.
 *
 * Zoomed in, scalarOverlay.js paints its wash on a canvas that lies over the whole map, so it covers every map layer. When a
 * map layer has to stay on top of the weather (Flooding, Josh 2026-12-28), this custom layer sits just under it and draws the
 * same canvas there, while the canvas itself is hidden. It follows the canvas's CSS transform, which is how the wash is kept in
 * place during a gesture. The canvas says when it has changed (a 'wash' event), so it is uploaded only then.
 */
const VS = 'attribute vec2 p; uniform vec2 size; uniform mat3 m; varying vec2 uv; void main() { uv = p; vec2 q = (m * vec3(p * size, 1.0)).xy / size; gl_Position = vec4(q.x * 2.0 - 1.0, 1.0 - q.y * 2.0, 0.0, 1.0); }'
const FS = 'precision mediump float; uniform sampler2D t; varying vec2 uv; void main() { gl_FragColor = texture2D(t, uv); }'

export function washLayer(id, canvas) {
  let map, prog, buf, tex, at, dirty = true, on = false
  const changed = () => { dirty = true; if (on) map?.triggerRepaint() }
  return {
    id, type: 'custom', renderingMode: '2d',
    /** Hand the canvas to the map (true) or put it back over the map (false). */
    use(next) {
      on = next
      canvas.style.visibility = next ? 'hidden' : ''
      canvas.dataset.inMap = next ? '1' : ''
      changed()
    },
    onAdd(m, gl) {
      map = m; dirty = true
      const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s }
      prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog)
      at = { p: gl.getAttribLocation(prog, 'p'), size: gl.getUniformLocation(prog, 'size'), m: gl.getUniformLocation(prog, 'm'), t: gl.getUniformLocation(prog, 't') }
      buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)
      tex = gl.createTexture()
      canvas.addEventListener('wash', changed)
    },
    onRemove(_m, gl) { canvas.removeEventListener('wash', changed); gl.deleteProgram(prog); gl.deleteBuffer(buf); gl.deleteTexture(tex); map = null },
    render(gl) {
      if (!on || !canvas.width || !canvas.height) return
      gl.useProgram(prog)
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex)
      if (dirty) {
        const flip = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL), pre = gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL)
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas)
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, pre)
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
        dirty = false
      }
      const d = canvas.style.transform ? new DOMMatrixReadOnly(canvas.style.transform) : null
      gl.uniformMatrix3fv(at.m, false, d ? [d.a, d.b, 0, d.c, d.d, 0, d.e, d.f, 1] : [1, 0, 0, 0, 1, 0, 0, 0, 1])
      gl.uniform2f(at.size, canvas.clientWidth || canvas.width, canvas.clientHeight || canvas.height); gl.uniform1i(at.t, 0)
      gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(at.p); gl.vertexAttribPointer(at.p, 2, gl.FLOAT, false, 0, 0)
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.STENCIL_TEST); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    },
  }
}
