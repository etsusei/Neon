/**
 * 物理折射液态玻璃引擎（由 liquid_glass/liquid3 实验固化）
 *
 * 原理：按斯涅尔定律在圆角矩形边缘(bezel)计算光的折射偏移，
 * 烘焙成位移贴图(R=X, G=Y, 128=中性)喂给 feDisplacementMap；
 * R/G/B 三通道用不同 scale 产生边缘色散；高光贴图按法线·光源方向生成。
 *
 * 仅 Chromium 支持 backdrop-filter: url(#svg滤镜)——不支持时本引擎不做任何事，
 * 各组件保留原有的 url(#glass-distortion)/blur CSS 作为降级。
 *
 * 用法：
 *   1. 指令（推荐）：<div class="glass-effect-layer" v-liquid-glass></div>
 *   2. 手动：const detach = attachLiquidGlass(el, { radius: 20 })
 *   贴着屏幕边的面板（如底部播放器）传 open: 'bottom'：那条边视为延伸到屏幕外，
 *   不生成折射带、圆角和缘光，看起来是从边上长出来的，而不是悬浮的圆角块。
 *
 * 默认光学参数来自 liquid3 试验台的人工调参结果（厚度后来在 2026-12 的对照页里加到 120）。
 */

// ============ 默认参数（liquid3 调参结果） ============
const DEFAULTS = {
  profile: 'convex-squircle',
  bezelWidth: 60,          // 折射边缘带宽度(px)
  refractiveIndex: 2.4,    // 折射率
  thickness: 120,          // 玻璃厚度(px)；2026-12 对照页里从 60 调厚，边缘弯曲更明显
  strength: 2.4,           // 位移强度倍率
  invert: false,
  chromaticAberration: 12.5, // 色差(px)
  frost: 4.5,              // 折射后的模糊(px)
  saturation: 1.15,
  specStrength: 2.0,       // 边缘高光强度
  specWidth: 0.05,         // 高光带占 bezel 比例
  lightAngle: -45,         // 光源方向(度)
  dualRim: true,           // 对侧次级缘光
}

export const isLiquidGlassSupported = () => typeof window !== 'undefined' && !!window.chrome

// ============ 边缘高度剖面 ============
const PROFILES = {
  'convex-squircle': t => Math.pow(1 - Math.pow(1 - t, 4), 0.25),
  'convex-circle': t => Math.sqrt(1 - (1 - t) * (1 - t)),
  'concave': t => 1 - Math.sqrt(1 - (1 - t) * (1 - t)),
}

const LUT_SIZE = 127

// 按剖面 + 斯涅尔定律预计算 bezel 内每处的横向偏移(px)
function buildMagnitudeLUT(opts) {
  const fn = PROFILES[opts.profile] || PROFILES['convex-squircle']
  const { bezelWidth, thickness, refractiveIndex: n } = opts
  const lut = new Float32Array(LUT_SIZE)
  const dt = 1 / (LUT_SIZE - 1)

  for (let i = 0; i < LUT_SIZE; i++) {
    const t = i * dt
    const h0 = fn(Math.max(0, t - dt))
    const h1 = fn(Math.min(1, t + dt))
    const slope = ((h1 - h0) * thickness) / (2 * dt * bezelWidth)
    const theta1 = Math.atan(Math.abs(slope))
    const theta2 = Math.asin(Math.sin(theta1) / n)
    const depth = fn(t) * thickness
    lut[i] = Math.tan(theta1 - theta2) * depth * Math.sign(slope)
  }
  return lut
}

// 开放边：把形状朝该方向延伸到可见区域之外，那条边和它两端的圆角就不会出现在贴图里
const EDGES = ['top', 'right', 'bottom', 'left']
function parseOpen(open) {
  const list = Array.isArray(open) ? open : String(open || '').split(/[\s,]+/)
  return EDGES.filter(e => list.includes(e))
}

// 圆角矩形 SDF；open 里的边向外延伸 ext(px)
function makeSDF(w, h, r, open = [], ext = 0) {
  const x0 = open.includes('left') ? -ext : 0
  const x1 = w + (open.includes('right') ? ext : 0)
  const y0 = open.includes('top') ? -ext : 0
  const y1 = h + (open.includes('bottom') ? ext : 0)
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
  const hw = (x1 - x0) / 2, hh = (y1 - y0) / 2
  const rr = Math.min(r, hw, hh)
  return (px, py) => {
    const qx = Math.abs(px - cx) - (hw - rr)
    const qy = Math.abs(py - cy) - (hh - rr)
    const ax = Math.max(qx, 0), ay = Math.max(qy, 0)
    return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - rr
  }
}

// 位移贴图。
// 性能：内部按降采样分辨率生成(位移场是平滑渐变，feImage 拉伸无损观感)，
// 大面板的生成成本从 ~70 万像素降到 ~20 万以内
const MAP_MAX_DIM = 480

// 延伸量要盖过 bezel 和圆角，开放边附近才完全没有边缘效果
const openExtent = (r, opts) => opts.bezelWidth + r + 2

function renderDisplacementMap(w, h, r, opts, open) {
  const q = Math.min(1, MAP_MAX_DIM / Math.max(w, h))
  const mw = Math.max(2, Math.round(w * q))
  const mh = Math.max(2, Math.round(h * q))

  const lut = buildMagnitudeLUT(opts)
  let maxMag = 0
  for (let i = 0; i < LUT_SIZE; i++) maxMag = Math.max(maxMag, Math.abs(lut[i]))
  maxMag = maxMag || 1
  const sdf = makeSDF(mw, mh, r * q, open, openExtent(r, opts) * q)
  const sign = opts.invert ? -1 : 1
  const bezel = opts.bezelWidth * q

  const canvas = document.createElement('canvas')
  canvas.width = mw
  canvas.height = mh
  const ctx = canvas.getContext('2d')
  const img = ctx.createImageData(mw, mh)
  const data = img.data

  for (let y = 0; y < mh; y++) {
    for (let x = 0; x < mw; x++) {
      const i = (y * mw + x) * 4
      const d = -sdf(x + 0.5, y + 0.5)
      let rx = 0, ry = 0

      if (d >= 0 && d <= bezel) {
        const t = d / bezel
        const mag = (lut[Math.min(LUT_SIZE - 1, Math.round(t * (LUT_SIZE - 1)))] / maxMag) * sign
        const gx = sdf(x + 1.5, y + 0.5) - sdf(x - 0.5, y + 0.5)
        const gy = sdf(x + 0.5, y + 1.5) - sdf(x + 0.5, y - 0.5)
        const gl = Math.hypot(gx, gy) || 1
        rx = (gx / gl) * mag
        ry = (gy / gl) * mag
      }

      data[i] = Math.round(128 + rx * 127)
      data[i + 1] = Math.round(128 + ry * 127)
      data[i + 2] = 128
      data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  return { url: canvas.toDataURL(), maxMag }
}

// 透明白与原贴图中 alpha 为 0 的像素完全相同，按运行平台的字节序填充。
const clearRim = new Uint32Array(new Uint8Array([255, 255, 255, 0]).buffer)[0]

// 高光贴图（边缘 rim light）
function renderSpecularMap(w, h, r, opts, open) {
  const sdf = makeSDF(w, h, r, open, openExtent(r, opts))
  const { bezelWidth: bezel, specWidth, specStrength, lightAngle, dualRim } = opts
  const la = (lightAngle * Math.PI) / 180
  const lx = Math.cos(la), ly = Math.sin(la)

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  const img = ctx.createImageData(w, h)
  const data = img.data
  new Uint32Array(data.buffer, data.byteOffset, w * h).fill(clearRim)

  // 原式只有 d < bezel * specWidth 的像素可能发光。保留完整分辨率及圆角范围，
  // 在中间行跳过必然透明的列。开放边只会将实际边界推得更远。
  const rim = Math.max(1, Math.ceil(bezel * specWidth) + 1)
  const corner = Math.max(rim, Math.ceil(r))
  for (let y = 0; y < h; y++) {
    const fromEdge = Math.min(y, h - y - 1)
    const left = fromEdge < rim ? w : (fromEdge < corner ? corner : rim)
    const right = w - left
    for (let x = 0; x < w; x++) {
      if (x === left && right > left) x = right
      const i = (y * w + x) * 4
      const d = -sdf(x + 0.5, y + 0.5)
      let a = 0

      if (d >= 0 && d <= bezel) {
        const t = d / bezel
        const band = Math.pow(Math.max(0, 1 - t / specWidth), 2)
        if (band > 0) {
          const gx = sdf(x + 1.5, y + 0.5) - sdf(x - 0.5, y + 0.5)
          const gy = sdf(x + 0.5, y + 1.5) - sdf(x + 0.5, y - 0.5)
          const gl = Math.hypot(gx, gy) || 1
          const facing = (gx / gl) * lx + (gy / gl) * ly
          const main = Math.pow(Math.max(0, facing), 1.5)
          const rim = dualRim ? Math.pow(Math.max(0, -facing), 2) * 0.45 : 0
          a = Math.min(1, (main + rim) * band * specStrength)
        }
      }

      data[i] = 255
      data[i + 1] = 255
      data[i + 2] = 255
      data[i + 3] = Math.round(a * 255)
    }
  }
  ctx.putImageData(img, 0, 0)
  return canvas.toDataURL()
}

// ============ SVG 滤镜管理（按尺寸缓存 + 引用计数） ============
const SVG_NS = 'http://www.w3.org/2000/svg'
let defsEl = null
let uidCounter = 0
const filterCache = new Map() // key -> { id, refs, el }

function ensureDefs() {
  if (defsEl) return defsEl
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('aria-hidden', 'true')
  svg.style.cssText = 'position:fixed;width:0;height:0;pointer-events:none;'
  defsEl = document.createElementNS(SVG_NS, 'defs')
  svg.appendChild(defsEl)
  document.body.appendChild(svg)
  return defsEl
}

function fe(name, attrs) {
  const el = document.createElementNS(SVG_NS, name)
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
  return el
}

const CHANNEL_MATRIX = {
  R: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0',
  G: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0',
  B: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0',
}

// 大面积元素自动关闭色差：滤镜链从 3 次位移采样降到 1 次（滚动性能的大头），
// 大面板上色差本来就几乎不可见，小弹窗/按钮保留完整效果
const CA_AREA_LIMIT = 200000 // px²

// 只在边缘一圈做折射和磨砂（"环带模式"）：
// 折射只发生在 bezel 里，面板中间位移为 0；中间的磨砂作用在平滑背景上也几乎看不出来。
// 于是沿各条非开放边划出窄条，位移 + 磨砂只在窄条的子区域里算，中间只做饱和度，
// 大面板上最贵的两步工作量降到约三分之一。窄条内侧多留 3σ，模糊在位移为 0 处自然过渡回原图。
// 与整块计算逐像素对比：最大差异 13/255，差异 > 8 的像素约 0.01%。

function ringStrips(w, h, r, opts, open) {
  // 圆角处的弯曲带离直边最远约 r - (r - bezel)/√2
  const bend = Math.max(opts.bezelWidth, r - (r - opts.bezelWidth) / Math.SQRT2)
  const rw = Math.ceil(bend + 3 * opts.frost + 2)
  // 窄条已经盖住大半个元素时不划算，整块算
  if (rw * 2 > Math.min(w, h) * 0.6) return null
  // 左右窄条贯穿整个高度、和上下窄条完整重叠：交界处若只是拼接，两边的模糊在各自边界会变半透明，
  // 折射带里就会透出未折射的原图，形成小接缝。四个角多算一遍，面积很小
  const strips = []
  if (!open.includes('top')) strips.push([0, 0, w, rw])
  if (!open.includes('bottom')) strips.push([0, h - rw, w, rw])
  if (!open.includes('left')) strips.push([0, 0, rw, h])
  if (!open.includes('right')) strips.push([w - rw, 0, rw, h])
  return strips
}

function buildFilter(id, w, h, r, opts, open) {
  const { url: mapUrl, maxMag } = renderDisplacementMap(w, h, r, opts, open)
  const scalePx = maxMag * opts.strength
  const ca = w * h > CA_AREA_LIMIT ? 0 : opts.chromaticAberration

  const filter = fe('filter', {
    id, x: 0, y: 0, width: w, height: h,
    filterUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB',
  })
  filter.appendChild(fe('feImage', { href: mapUrl, x: 0, y: 0, width: w, height: h, result: 'map' }))

  if (ca > 0.01) {
    const scales = { R: scalePx + ca, G: scalePx, B: scalePx - ca }
    for (const ch of ['R', 'G', 'B']) {
      filter.appendChild(fe('feDisplacementMap', {
        in: 'SourceGraphic', in2: 'map', scale: scales[ch],
        xChannelSelector: 'R', yChannelSelector: 'G', result: `disp${ch}`,
      }))
      filter.appendChild(fe('feColorMatrix', {
        in: `disp${ch}`, type: 'matrix', values: CHANNEL_MATRIX[ch], result: `ch${ch}`,
      }))
    }
    filter.appendChild(fe('feBlend', { in: 'chR', in2: 'chG', mode: 'screen', result: 'rg' }))
    filter.appendChild(fe('feBlend', { in: 'rg', in2: 'chB', mode: 'screen', result: 'refracted' }))
  } else {
    const strips = ringStrips(w, h, r, opts, open)
    if (strips) {
      // 中间：原图；四边窄条：位移 + 磨砂，叠在原图上面，最后整体做一次饱和度
      const merge = fe('feMerge', { result: 'frosted' })
      merge.appendChild(fe('feMergeNode', { in: 'SourceGraphic' }))
      strips.forEach(([x, y, sw, sh], i) => {
        const region = { x, y, width: sw, height: sh }
        filter.appendChild(fe('feDisplacementMap', {
          ...region, in: 'SourceGraphic', in2: 'map', scale: scalePx,
          xChannelSelector: 'R', yChannelSelector: 'G', result: `ring${i}`,
        }))
        filter.appendChild(fe('feGaussianBlur', { ...region, in: `ring${i}`, stdDeviation: opts.frost, result: `ringBlur${i}` }))
        merge.appendChild(fe('feMergeNode', { in: `ringBlur${i}` }))
      })
      filter.appendChild(merge)
      filter.appendChild(fe('feColorMatrix', { in: 'frosted', type: 'saturate', values: opts.saturation }))
      return filter
    }
    filter.appendChild(fe('feDisplacementMap', {
      in: 'SourceGraphic', in2: 'map', scale: scalePx,
      xChannelSelector: 'R', yChannelSelector: 'G', result: 'refracted',
    }))
  }

  filter.appendChild(fe('feGaussianBlur', { in: 'refracted', stdDeviation: opts.frost, result: 'frosted' }))
  filter.appendChild(fe('feColorMatrix', { in: 'frosted', type: 'saturate', values: opts.saturation }))
  // 高光不进滤镜链：作为 effect 层的 CSS 背景图一次合成，滚动时零开销
  return filter
}

// 全部实例共用 DEFAULTS 时缓存键只含几何量；传了自定义光学参数就并进键里
function cacheKey(w, h, r, opts, open) {
  const custom = opts === DEFAULTS ? '' : JSON.stringify(opts)
  return `${w}|${h}|${r}|${open.join(',')}|${custom}`
}

function acquireFilter(w, h, r, opts, open) {
  ensureDefs()
  const key = cacheKey(w, h, r, opts, open)
  let entry = filterCache.get(key)
  if (!entry) {
    const id = `lqg-${++uidCounter}`
    entry = {
      id,
      refs: 0,
      el: buildFilter(id, w, h, r, opts, open),
      specUrl: acquireSpecular(w, h, r, opts, open),
      key,
    }
    defsEl.appendChild(entry.el)
    filterCache.set(key, entry)
  }
  entry.refs++
  return entry
}

function releaseFilter(key) {
  const entry = filterCache.get(key)
  if (!entry) return
  entry.refs--
  if (entry.refs <= 0) {
    entry.el.remove()
    filterCache.delete(key)
  }
}

// 只要高光贴图（合成器模式：折射画在背景画布里，DOM 上不挂 backdrop-filter）
const specCache = new Map()
function acquireSpecular(w, h, r, opts, open) {
  const key = cacheKey(w, h, r, opts, open)
  if (!specCache.has(key)) {
    if (specCache.size >= 32) specCache.delete(specCache.keys().next().value)
    specCache.set(key, renderSpecularMap(w, h, r, opts, open))
  }
  return specCache.get(key)
}

/**
 * 给背景合成器（utils/glassCompositor.js）用的光学参数：与滤镜同一套公式。
 * SVG 位移：偏移 = scale * (通道值 - 0.5)，通道值 = (128 + 归一化位移 * 127) / 255，
 * 所以 CSS 像素偏移 = 归一化位移 * maxMag * strength * 127/255。
 */
export function getGlassOptics(overrides = {}) {
  const opts = { ...DEFAULTS, ...overrides }
  const lut = buildMagnitudeLUT(opts)
  let maxMag = 0
  for (let i = 0; i < LUT_SIZE; i++) maxMag = Math.max(maxMag, Math.abs(lut[i]))
  maxMag = maxMag || 1
  const lutNorm = new Float32Array(LUT_SIZE)
  for (let i = 0; i < LUT_SIZE; i++) lutNorm[i] = lut[i] / maxMag
  return { opts, lutNorm, offsetScale: maxMag * opts.strength * (127 / 255), openExtent: r => openExtent(r, opts) }
}

// 解析元素圆角：自身没有就取父元素（effect 层通常 inset:0 贴在圆角容器里）
export function readRadius(el) {
  for (const target of [el, el.parentElement]) {
    if (!target) continue
    const raw = getComputedStyle(target).borderTopLeftRadius
    const v = parseFloat(raw)
    if (!v) continue
    if (raw.endsWith('%')) return (v / 100) * target.clientWidth
    return v
  }
  return 0
}

// ============ 对外 API ============
export function attachLiquidGlass(el, options = {}) {
  if (!isLiquidGlassSupported()) return () => {}
  // radius / disabled / open 是几何与开关，不属于光学参数
  const { radius, open: openOption, specularOnly, ...rest } = options
  const optical = Object.keys(rest).filter(k => k !== 'disabled')
  const opts = optical.length ? { ...DEFAULTS, ...Object.fromEntries(optical.map(k => [k, rest[k]])) } : DEFAULTS
  const open = parseOpen(openOption)

  let currentKey = null
  let timer = null

  const apply = () => {
    const w = Math.round(el.clientWidth)
    const h = Math.round(el.clientHeight)
    if (!w || !h) return
    const r = Math.round(radius != null ? radius : readRadius(el))
    const key = cacheKey(w, h, r, opts, open)
    if (key === currentKey) return
    if (specularOnly) {
      currentKey = key
      el.style.backdropFilter = ''
      el.style.webkitBackdropFilter = ''
      el.style.backgroundImage = `url(${acquireSpecular(w, h, r, opts, open)})`
      el.style.backgroundSize = '100% 100%'
      return
    }
    const entry = acquireFilter(w, h, r, opts, open)
    if (currentKey) releaseFilter(currentKey)
    currentKey = key
    el.style.backdropFilter = `url(#${entry.id})`
    el.style.webkitBackdropFilter = `url(#${entry.id})`
    // 高光作为本层背景图（画在滤镜结果之上），不占滤镜链的每帧开销
    el.style.backgroundImage = `url(${entry.specUrl})`
    el.style.backgroundSize = '100% 100%'
  }

  // 尺寸变化防抖重建：拖动窗口过程中不反复生成贴图
  const ro = new ResizeObserver(() => {
    clearTimeout(timer)
    timer = setTimeout(apply, 150)
  })
  ro.observe(el)
  apply()

  return () => {
    ro.disconnect()
    clearTimeout(timer)
    if (currentKey && !specularOnly) releaseFilter(currentKey)
    currentKey = null
    el.style.backdropFilter = ''
    el.style.webkitBackdropFilter = ''
    el.style.backgroundImage = ''
  }
}

// Vue 指令：v-liquid-glass / v-liquid-glass="{ radius: 20, disabled: false, open: 'bottom' }"
export const liquidGlassDirective = {
  mounted(el, binding) {
    const opts = binding.value || {}
    if (opts.disabled) return
    el.__lgDetach = attachLiquidGlass(el, opts)
  },
  unmounted(el) {
    if (el.__lgDetach) {
      el.__lgDetach()
      el.__lgDetach = null
    }
  },
}
