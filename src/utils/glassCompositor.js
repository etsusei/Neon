import { getGlassOptics } from './liquidGlass'
import { getGlassPanels } from './glassPanels'

/*
 * 背景合成器：把玻璃面板的折射、磨砂、饱和度直接画进背景的 WebGL 画布，
 * 面板上就不需要 backdrop-filter（那是每帧按 2 倍像素整块重算的大头）。
 *
 * 用法（背景组件里）：
 *   const comp = new GlassCompositor(gl)
 *   每帧：comp.beginScene(w, h) → 画背景场景 → comp.composite(canvasEl)
 *
 * 与 liquidGlass.js 的滤镜保持同一套公式：
 *   - 折射：圆角矩形 SDF + 斯涅尔定律查找表，偏移方向沿外法线，量级 = 查找表 × offsetScale
 *   - 磨砂：折射后的画面做 σ = frost 的高斯模糊；模糊只在边缘一圈做（中间位移为 0、背景平滑，
 *     与滤镜的环带模式一致），采样落到面板外时视为透明、由未折射的原图补上
 *   - 饱和度：与 feColorMatrix type="saturate" 相同的矩阵
 *   - 面板外的采样按 backdrop-filter 的边缘规则镜像回面板内
 */

const MAX_PANELS = 8

const VERT = `attribute vec2 aPos; varying vec2 vUv;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`

const COMPOSITE_FRAG = `precision highp float;
#define MAXP ${MAX_PANELS}
uniform sampler2D uScene;
uniform sampler2D uLut;
uniform vec4 uCanvas;          // 画布在视口里的 x, y, w, h（CSS 像素）
uniform int uCount;
uniform vec4 uBox[MAXP];       // 面板盒子 x0, y0, x1, y1（裁切与镜像边界）
uniform vec4 uShape[MAXP];     // 折射形状 x0, y0, x1, y1（开放边已向外延伸）
uniform float uRad[MAXP];
uniform float uAlpha[MAXP];    // 面板实际不透明度（含上层容器的淡入淡出）
uniform float uBezel;
uniform float uOffset;
uniform float uFrost;
uniform float uSat;
uniform float uGrain;          // 静止颗粒强度（磨砂纸感），只加在面板外的背景上
varying vec2 vUv;

vec3 scene(vec2 css) {
  vec2 uv = (css - uCanvas.xy) / uCanvas.zw;
  return texture2D(uScene, vec2(uv.x, 1.0 - uv.y)).rgb;
}

// 圆角矩形 SDF 及其梯度（外法线方向）
vec3 sdgBox(vec2 p, vec4 s, float r) {
  vec2 c = (s.xy + s.zw) * 0.5;
  vec2 hw = (s.zw - s.xy) * 0.5;
  float rr = min(r, min(hw.x, hw.y));
  vec2 d = p - c;
  vec2 w = abs(d) - (hw - rr);
  vec2 sg = vec2(d.x < 0.0 ? -1.0 : 1.0, d.y < 0.0 ? -1.0 : 1.0);
  float g = max(w.x, w.y);
  vec2 q = max(w, 0.0);
  float l = length(q);
  vec2 grad = g > 0.0 ? q / max(l, 1e-5) : (w.x > w.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0));
  return vec3((g > 0.0 ? l : g) - rr, sg * grad);
}

float sdBox(vec2 p, vec4 s, float r) { return sdgBox(p, s, r).x; }

vec2 mirrorInto(vec2 p, vec4 b) {
  p = mix(p, 2.0 * b.xy - p, step(p, b.xy));
  p = mix(p, 2.0 * b.zw - p, step(b.zw, p));
  return clamp(p, b.xy, b.zw);
}

vec2 displacement(vec2 p, vec4 shape, float r) {
  vec3 sg = sdgBox(p, shape, r);
  float d = -sg.x;
  if (d < 0.0 || d > uBezel) return vec2(0.0);
  float t = d / uBezel;
  float mag = texture2D(uLut, vec2((t * 126.0 + 0.5) / 127.0, 0.5)).r;
  return sg.yz * mag * uOffset;
}

// 静止颗粒：按画布像素位置取哈希（不随时间变），两个均匀分布相加近似高斯，范围 [-1, 1]
float hash(vec2 p) {
  p = fract(p * vec2(443.897, 441.423));
  p += dot(p, p.yx + 19.19);
  return fract((p.x + p.y) * p.x);
}
float grainAt(vec2 frag) {
  vec2 c = floor(frag);
  return hash(c) + hash(c + 17.31) - 1.0;
}

vec3 saturateColor(vec3 c) {
  float s = uSat;
  mat3 m = mat3(
    0.213 + 0.787 * s, 0.213 - 0.213 * s, 0.213 - 0.213 * s,
    0.715 - 0.715 * s, 0.715 + 0.285 * s, 0.715 - 0.715 * s,
    0.072 - 0.072 * s, 0.072 - 0.072 * s, 0.072 + 0.928 * s
  );
  return clamp(m * c, 0.0, 1.0);
}

void main() {
  vec2 p = uCanvas.xy + vec2(vUv.x, 1.0 - vUv.y) * uCanvas.zw;
  vec3 base = scene(p);
  // 颗粒只加在背景上：完全被玻璃盖住的地方没有，面板边缘 / 淡入淡出时按覆盖率过渡
  vec3 grained = clamp(base + grainAt(gl_FragCoord.xy) * uGrain, 0.0, 1.0);

  // 找到这个像素所在的面板（面板互不重叠）
  int hit = -1;
  vec4 box = vec4(0.0);
  vec4 shape = vec4(0.0);
  float rad = 0.0;
  float alpha = 1.0;
  for (int i = 0; i < MAXP; i++) {
    if (i >= uCount) break;
    if (p.x >= uShape[i].x && p.x <= uShape[i].z && p.y >= uShape[i].y && p.y <= uShape[i].w
        && p.x >= uBox[i].x - 1.0 && p.x <= uBox[i].z + 1.0 && p.y >= uBox[i].y - 1.0 && p.y <= uBox[i].w + 1.0) {
      hit = i; box = uBox[i]; shape = uShape[i]; rad = uRad[i]; alpha = uAlpha[i];
    }
  }
  if (hit < 0) { gl_FragColor = vec4(grained, 1.0); return; }

  // 面板圆角裁切（抗锯齿覆盖率）
  float clipD = sdBox(p, shape, rad);
  float cover = clamp(0.5 - clipD, 0.0, 1.0) * alpha;
  if (cover <= 0.0) { gl_FragColor = vec4(grained, 1.0); return; }

  vec3 glass;
  float depth = -clipD;
  if (depth > uBezel + 3.0 * uFrost) {
    // 面板中间：没有折射，背景平滑，只做饱和度
    glass = saturateColor(base);
  } else {
    // 边缘一圈：折射后的画面做高斯模糊（13 个采样点）
    vec3 acc = vec3(0.0);
    float wIn = 0.0;
    float wAll = 0.0;
    for (int k = 0; k < 13; k++) {
      vec2 o;
      if (k == 0) o = vec2(0.0);
      else if (k < 5) { float a = float(k - 1) * 1.5707963; o = vec2(cos(a), sin(a)) * 0.95; }
      else if (k < 9) { float a = float(k - 5) * 1.5707963 + 0.7853982; o = vec2(cos(a), sin(a)) * 1.35; }
      else { float a = float(k - 9) * 1.5707963; o = vec2(cos(a), sin(a)) * 2.1; }
      vec2 q = p + o * uFrost;
      float w = exp(-0.5 * dot(o, o));
      wAll += w;
      // 落到面板外的采样：滤镜里是透明，最后由未折射的原图补上
      if (q.x < box.x || q.x > box.z || q.y < box.y || q.y > box.w) continue;
      vec2 src = mirrorInto(q + displacement(q, shape, rad), box);
      acc += scene(src) * w;
      wIn += w;
    }
    vec3 blurred = acc / wAll;
    glass = saturateColor(blurred + base * (1.0 - wIn / wAll));
  }
  gl_FragColor = vec4(mix(grained, glass, cover), 1.0);
}`

function compile(gl, type, src) {
  const s = gl.createShader(type)
  gl.shaderSource(s, src)
  gl.compileShader(s)
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s)
    gl.deleteShader(s)
    throw new Error('[GlassCompositor] shader: ' + log)
  }
  return s
}

function program(gl, frag, uniforms) {
  const p = gl.createProgram()
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, VERT))
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, frag))
  gl.bindAttribLocation(p, 0, 'aPos')
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('[GlassCompositor] link: ' + gl.getProgramInfoLog(p))
  const u = {}
  uniforms.forEach(n => { u[n] = gl.getUniformLocation(p, n) })
  return { p, u }
}

function makeTarget(gl, w, h) {
  const tex = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
  const fbo = gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  return { tex, fbo, w, h }
}

export default class GlassCompositor {
  constructor(gl, opticsOverrides = { chromaticAberration: 0 }) {
    this.gl = gl
    const optics = getGlassOptics(opticsOverrides)
    this.optics = optics

    this.quad = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)

    this.comp = program(gl, COMPOSITE_FRAG, ['uScene', 'uLut', 'uCanvas', 'uCount', 'uBox', 'uShape', 'uRad', 'uAlpha', 'uBezel', 'uOffset', 'uFrost', 'uSat', 'uGrain'])

    // 折射查找表：127×1，R 通道 = 归一化位移量
    this.lut = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, this.lut)
    const bytes = new Uint8Array(optics.lutNorm.length * 4)
    optics.lutNorm.forEach((v, i) => { bytes[i * 4] = Math.round(Math.min(1, Math.max(0, v)) * 255); bytes[i * 4 + 3] = 255 })
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, optics.lutNorm.length, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes)

    this.scene = null
  }

  // 开始画背景场景：之后的绘制落到离屏纹理上
  beginScene(w, h) {
    const gl = this.gl
    w = Math.max(1, Math.round(w))
    h = Math.max(1, Math.round(h))
    if (!this.scene || this.scene.w !== w || this.scene.h !== h) {
      this.disposeTargets()
      this.scene = makeTarget(gl, w, h)
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene.fbo)
    gl.viewport(0, 0, w, h)
  }

  drawQuad() {
    const gl = this.gl
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  // 合成到画布：背景 + 面板区域的玻璃效果。canvasEl 用来换算视口坐标
  composite(canvasEl, grain = 0) {
    const gl = this.gl
    const rect = canvasEl.getBoundingClientRect()
    const { opts, offsetScale, openExtent } = this.optics
    const panels = getGlassPanels().slice(0, MAX_PANELS)
    const box = new Float32Array(MAX_PANELS * 4)
    const shape = new Float32Array(MAX_PANELS * 4)
    const rad = new Float32Array(MAX_PANELS)
    const alpha = new Float32Array(MAX_PANELS)
    panels.forEach((pn, i) => {
      const x0 = pn.x, y0 = pn.y, x1 = pn.x + pn.w, y1 = pn.y + pn.h
      const ext = openExtent(pn.radius)
      const [top, right, bottom, left] = pn.open
      box.set([x0, y0, x1, y1], i * 4)
      shape.set([left ? x0 - ext : x0, top ? y0 - ext : y0, right ? x1 + ext : x1, bottom ? y1 + ext : y1], i * 4)
      rad[i] = pn.radius
      alpha[i] = pn.alpha
    })

    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, canvasEl.width, canvasEl.height)
    gl.useProgram(this.comp.p)
    const u = this.comp.u
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.scene.tex)
    gl.uniform1i(u.uScene, 0)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.lut)
    gl.uniform1i(u.uLut, 1)
    gl.uniform4f(u.uCanvas, rect.left, rect.top, rect.width, rect.height)
    gl.uniform1i(u.uCount, panels.length)
    gl.uniform4fv(u.uBox, box)
    gl.uniform4fv(u.uShape, shape)
    gl.uniform1fv(u.uRad, rad)
    gl.uniform1fv(u.uAlpha, alpha)
    gl.uniform1f(u.uBezel, opts.bezelWidth)
    gl.uniform1f(u.uOffset, offsetScale)
    gl.uniform1f(u.uFrost, opts.frost)
    gl.uniform1f(u.uSat, opts.saturation)
    gl.uniform1f(u.uGrain, grain)
    this.drawQuad()
    gl.activeTexture(gl.TEXTURE0)
  }

  disposeTargets() {
    const gl = this.gl
    if (this.scene) { gl.deleteTexture(this.scene.tex); gl.deleteFramebuffer(this.scene.fbo) }
    this.scene = null
  }

  dispose() {
    const gl = this.gl
    this.disposeTargets()
    gl.deleteTexture(this.lut)
    gl.deleteBuffer(this.quad)
    gl.deleteProgram(this.comp.p)
  }
}
