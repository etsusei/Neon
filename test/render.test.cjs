const test = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { harness, noop } = require('./harness.cjs')

test('WebGL 不可用时主动关闭合成器，不报告成功、不调度动画', () => {
  const events = []
  let scheduled = 0
  const { load } = harness({}, {
    window: { addEventListener: noop, removeEventListener: noop },
    requestAnimationFrame: () => ++scheduled
  })
  const bg = load('components/CoverFlowBackground.vue').default
  const vm = {
    ...bg.methods, $refs: { canvas: { addEventListener: noop, removeEventListener: noop, getContext: () => null } },
    $emit: name => events.push(name)
  }
  bg.created.call(vm)
  bg.mounted.call(vm)
  vm.pauseRendering()
  vm.resumeRendering()
  assert(events.includes('glass-failed'))
  assert(!events.includes('ready'))
  assert.equal(scheduled, 0)
  bg.beforeUnmount.call(vm)
})

test('编译与链接失败都释放资源', () => {
  const { createProgram } = harness().load('utils/glProgram')
  for (const failCompile of [true, false]) {
    const deleted = []
    const gl = {
      createProgram: () => 'program', createShader: () => 'shader',
      attachShader: noop, shaderSource: noop, compileShader: noop, linkProgram: noop,
      getShaderParameter: () => !failCompile, getProgramParameter: () => false,
      getShaderInfoLog: () => 'compile error', getProgramInfoLog: () => 'link error',
      deleteProgram: item => deleted.push(item), deleteShader: item => deleted.push(item)
    }
    assert.throws(() => createProgram(gl, 'vertex', 'fragment'), failCompile ? /compile/ : /link/)
    assert.deepEqual(deleted, failCompile ? ['shader', 'program'] : ['shader', 'shader', 'program'])
  }
})

test('旧图回调不能覆盖新图，加载或取色失败回到光谱色，空封面作废旧回调', () => {
  const requests = []
  const { load } = harness({}, { Image: class { constructor() { requests.push(this) } } })
  const bg = load('components/CoverFlowBackground.vue').default
  const vm = { ...bg.methods, coverActive: true }
  bg.created.call(vm)
  vm.gl = {}
  vm.coverLoaded = true
  vm.loadCover('old')
  const obsolete = requests[0].onerror
  vm.loadCover('new')
  obsolete()
  assert.equal(vm.coverTarget(), 1)
  requests[1].onerror()
  assert.equal(vm.coverTarget(), 0)
  vm.coverLoaded = true
  vm.makeCoverTexture = () => { throw new Error('blocked image') }
  vm.loadCover('blocked')
  requests[2].onload()
  assert.equal(vm.coverTarget(), 0)
  vm.loadCover('pending')
  const stale = requests[3].onload
  vm.loadCover('')
  stale()
  assert.equal(vm.coverTarget(), 0)
})

test('亮度采样复用同尺寸缓冲，保持原来每 7 像素的亮度算法', () => {
  const { load } = harness()
  const bg = load('components/CoverFlowBackground.vue').default
  const values = []
  const vm = { ...bg.methods, $emit: (key, value) => values.push(value) }
  bg.created.call(vm)
  vm.gl = { readPixels(x, y, w, h, format, type, pixels) {
    pixels.fill(0)
    pixels[0] = 255
    pixels[4 * 7 + 1] = 255
  } }
  vm.sampleLuminance(7, 2)
  const original = vm.lumPixels
  vm.sampleLuminance(7, 2)
  assert.equal(vm.lumPixels, original)
  assert.equal(values.length, 1)
  assert(Math.abs(values[0] - (0.299 + 0.587) / 2) < 1e-6)
  vm.sampleLuminance(7, 3)
  assert.notEqual(vm.lumPixels, original)
})

// 这些 RGBA 快照来自优化前的完整逐像素计算，包含圆角、开放边、窄面板与常用大面板。
test('高光优化保持原始 RGBA 字节', () => {
  let pixels
  const { load } = harness({}, {
    window: { chrome: {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    document: { createElement: () => ({
      getContext: () => ({
        createImageData(w, h) { return { data: new Uint8ClampedArray(w * h * 4) } },
        putImageData(image) { pixels = image.data }
      }),
      toDataURL: () => 'data:'
    }) }
  })
  const { attachLiquidGlass } = load('utils/liquidGlass')
  for (const [clientWidth, clientHeight, radius, open, expected] of [
    [301, 46, 32, '', '57bc767bcb0dc2d3a10978000d408e4d9fe86cfbb3b256b9c6d51af30dc4b6ef'],
    [431, 221, 32, 'bottom', '3da5fcfc900d484ffbdeaf56f39e0d1cead99881b8cf3096f03727968e5e71c2'],
    [870, 649, 20, '', '35419ef098e6eec467978b0f46c9521f996ea67f840ba8b014e7d4769a0b12ff'],
    [99, 99, 48, 'top left', '37a77c4fd7dc40119422f2ae59cb49347ac51657400e5850cba9f562bc709216']
  ]) {
    const remove = attachLiquidGlass({ clientWidth, clientHeight, style: {} }, { radius, open, specularOnly: true })
    assert.equal(createHash('sha256').update(pixels).digest('hex'), expected)
    remove()
  }
})

test('折射缓存为 64 KiB，七种采样深度与逐点折射的偏差小于 0.035 CSS 像素', () => {
  const { load } = harness()
  const optics = load('utils/liquidGlass').getGlassOptics()
  const { buildEdgeMap } = load('utils/glassKernel')
  const { pixels, width, first, scale, bias, range } = buildEdgeMap(optics)
  assert.equal(pixels.byteLength, 65536)
  const { bezelWidth, frost } = optics.opts
  const lut = Array.from(optics.lutNorm, value => Math.round(value * 255))
  function reference(distance) {
    const pos = Math.min(1, distance / bezelWidth) * (lut.length - 1)
    const a = Math.floor(pos), b = Math.ceil(pos)
    const magnitude = lut[a] + (pos - a) * (lut[b] - lut[a])
    return Math.abs(distance - magnitude * optics.offsetScale / 255)
  }
  function read(column, k) {
    const i = (Math.floor(k / 4) * 2 * width + column) * 4 + k % 4
    return (pixels[i] * 256 + pixels[i + 4 * width]) * range / 65535
  }
  const offsets = [0, 0.95, -0.95, 1.35 / Math.SQRT2, -1.35 / Math.SQRT2, 2.1, -2.1]
  let maxError = 0
  for (let i = 0; i <= 10000; i++) {
    const depth = first + (bezelWidth + 3 * frost - first) * i / 10000
    const x = Math.min(width - 1, Math.max(0, (depth - first) * scale * width + bias * width - 0.5))
    const a = Math.floor(x), b = Math.ceil(x)
    offsets.forEach((offset, k) => {
      const cached = read(a, k) + (x - a) * (read(b, k) - read(a, k))
      maxError = Math.max(maxError, Math.abs(cached - reference(depth + offset * frost)))
    })
  }
  assert(maxError < 0.035, '最大坐标偏差 ' + maxError)
})

test('只裁剪屏幕外出血，非整数缩放和非对称偏移下也覆盖整个视口', () => {
  const { visibleBounds } = harness().load('utils/glassCompositor')
  assert.deepEqual(visibleBounds({ left: -240, top: -135, width: 2400, height: 1350 },
    2400, 1350, 1920, 1080), [216, 111, 1968, 1128])
  assert.equal(visibleBounds({ left: 0, top: 0, width: 300, height: 200 }, 600, 400, 300, 200), null)
  const rect = { left: -48.75, top: -146.5, width: 487.5, height: 1055 }
  const [x, y, w, h] = visibleBounds(rect, 488, 1055, 390, 844)
  assert(x >= 0 && x + w <= 488 && y >= 0 && y + h <= 1055)
  assert(x * rect.width / 488 + rect.left <= 0)
  assert((x + w) * rect.width / 488 + rect.left >= 390)
  assert(1055 - y - h + rect.top <= 0)
  assert(1055 - y + rect.top >= 844)
})

test('经典背景只分配一次离屏目标，缩放时复用，失败后恢复原生绘制', () => {
  const created = [], rendered = [], events = []
  let released = 0
  class Compositor {
    constructor() { created.push(this); this.scene = { fbo: 'local' } }
    beginScene(w, h) { this.size = [w, h] }
    composite() { rendered.push('glass') }
    dispose() { released++ }
  }
  const viewport = { innerWidth: 1920, innerHeight: 1080 }
  const { load } = harness({
    '../utils/glassCompositor': Compositor,
    three: { WebGLRenderTarget: class {
      setSize(w, h) { this.size = [w, h] }
      dispose() { released++ }
    } }
  }, { window: viewport })
  const bg = load('components/NewBgAlternative.vue').default
  const canvas = { getBoundingClientRect: () => ({ width: 2400, height: 1350 }) }
  const vm = {
    ...bg.methods, glassCompositor: true, downscale: 4, $emit: name => events.push(name),
    renderer: {
      domElement: canvas, getContext: () => ({ bindVertexArray: noop }),
      setSize(width, height) { Object.assign(canvas, { width, height }) },
      setRenderTargetFramebuffer(target, fbo) { assert.equal(fbo, 'local') },
      setRenderTarget: noop, resetState: noop, render: () => rendered.push('scene')
    }
  }
  vm.drawScene()
  assert.deepEqual(vm.compositor.size, [480, 270])
  viewport.innerWidth = 1280
  vm.drawScene()
  assert.deepEqual(vm.sceneTarget.size, [320, 270])
  assert.equal(created.length, 1)
  assert.deepEqual(rendered, ['scene', 'glass', 'scene', 'glass'])
  vm.compositor.beginScene = () => { throw new Error('no framebuffer') }
  vm.drawScene()
  assert.deepEqual(events, ['glass-failed'])
  assert.equal(vm.compositor, null)
  assert.equal(released, 2)
  assert.equal(canvas.width, 320)
  assert.equal(rendered.at(-1), 'scene')
})
