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
