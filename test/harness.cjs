// 运行现有 Vue SFC 的真实脚本。只替换网络、浏览器资源及子组件，避免测试访问线上服务。
const fs = require('node:fs')
const path = require('node:path')
const babel = require('@babel/core')
const { parse } = require('@vue/compiler-sfc')
const vue = require('vue')

const noop = () => {}
const flush = () => new Promise(resolve => setImmediate(resolve))
const deferred = () => {
  let resolve, reject
  const promise = new Promise((r, j) => { resolve = r; reject = j })
  return { resolve, reject, promise }
}

const compiled = new Map()
function harness(mocks = {}, globals = {}) {
  const items = new Map()
  const storage = {
    getItem: key => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, String(value)),
    removeItem: key => items.delete(key)
  }
  const env = { localStorage: storage, window: { atob }, navigator: { userAgent: 'iPhone' }, ...globals }
  const cache = new Map()
  function load(file, dir = path.resolve(__dirname, '../src')) {
    const full = require.resolve(path.resolve(dir, file))
    if (cache.has(full)) return cache.get(full)
    if (!compiled.has(full)) {
      const source = fs.readFileSync(full, 'utf8')
      const script = full.endsWith('.vue') ? parse(source).descriptor.script.content : source
      compiled.set(full, babel.transformSync(script, {
        babelrc: false, configFile: false, plugins: ['@babel/plugin-transform-modules-commonjs']
      }).code)
    }
    const dependency = name => {
      if (name in mocks) return mocks[name]
      if (name.endsWith('.vue') || name.startsWith('primevue/')) return {}
      if (name.startsWith('element-plus/')) return { ElMessage: { error: noop, warning: noop, success: noop } }
      return name.startsWith('.') ? load(name, path.dirname(full)) : require(name)
    }
    const exports = {}
    cache.set(full, exports)
    new Function('exports', 'require', ...Object.keys(env), compiled.get(full))(exports, dependency, ...Object.values(env))
    return exports
  }
  return { load, storage }
}

const renderer = vue.createRenderer({
  createElement: () => ({}), createComment: () => ({}), setElementText: noop,
  insert: noop, remove: noop, parentNode: noop, nextSibling: noop, patchProp: noop
})

function mount(component, { store, props = {}, globals = {}, lifecycle = true } = {}) {
  const options = { ...component, render: () => vue.h('div') }
  if (!lifecycle) {
    delete options.mounted
    delete options.created
    delete options.beforeUnmount
  }
  const app = renderer.createApp(options, props)
  Object.assign(app.config.globalProperties, { $t: key => key, ...globals })
  if (store) app.use(store)
  const vm = app.mount({})
  return { vm, unmount: () => app.unmount() }
}

module.exports = { harness, mount, deferred, flush, noop, renderer }
