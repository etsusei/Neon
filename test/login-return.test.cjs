const test = require('node:test')
const assert = require('node:assert/strict')
const { harness, mount } = require('./harness.cjs')

test('回跳只接受站内路径，拒绝外部地址和登录循环', () => {
  const { normalizeLoginReturn } = harness().load('utils/loginReturn')
  assert.equal(normalizeLoginReturn('/settings?tab=language#top'), '/settings?tab=language#top')
  assert.equal(normalizeLoginReturn('#/settings'), '/settings')
  assert.equal(normalizeLoginReturn('/#/settings'), '/settings')
  for (const invalid of ['https://example.com', '//example.com', '/%2fhost', '/a/../login',
    '/login?redirect=/admin', '/login/anything', '/settings%00', '/%5chost', null, ['/settings']]) {
    assert.equal(normalizeLoginReturn(invalid), null)
  }
})

test('登录地址没有参数，回跳仅属于当前历史条目，刷新仍可恢复', () => {
  const history = { state: {} }
  const { load } = harness({}, { window: { history } })
  const { loginLocation, readLoginReturn } = load('utils/loginReturn')
  const target = loginLocation('/admin/users')
  assert.equal(target.name, 'Login')
  assert.equal(target.query, undefined)
  assert.equal(target.replace, true)
  history.state = target.state
  assert.deepEqual(readLoginReturn(), { path: '/admin/users', forceAccount: true })
  const refreshed = harness({}, { window: { history } }).load('utils/loginReturn')
  assert.deepEqual(refreshed.readLoginReturn(), readLoginReturn())
  history.state = {}
  assert.equal(readLoginReturn(), null)
})

test('登录后消费回跳，保留目标页自身参数，主动登录走默认页', () => {
  const history = { state: { neonLogin: { path: '/settings?tab=a#top', forceAccount: true } } }
  const { load } = harness({}, { window: { atob, history } })
  let replaced
  const router = {
    resolve(target) {
      const url = new URL(target, 'https://neon.invalid')
      return { path: url.pathname, query: Object.fromEntries(url.searchParams), hash: url.hash }
    },
    replace(location) { replaced = location; history.state = location.state }
  }
  const { vm, unmount } = mount(load('views/Login.vue').default, { lifecycle: false, globals: { $router: router } })
  vm.finishLogin('/')
  assert.deepEqual(replaced, { path: '/settings', query: { tab: 'a' }, hash: '#top', state: { neonLogin: null } })
  vm.finishLogin('/admin')
  assert.equal(replaced.path, '/admin')
  unmount()
})

test('复用登录页面时按新的历史状态切回账号登录并打开管理员弹窗', () => {
  const history = { state: {} }
  const { load } = harness({}, { window: { atob, history } })
  const login = load('views/Login.vue').default
  const { vm, unmount } = mount(login, { lifecycle: false })
  vm.loginMode = 'netease'
  history.state = load('utils/loginReturn').loginLocation('/admin/users').state
  login.watch.$route.call(vm, { name: 'Login' })
  assert.equal(vm.loginMode, 'account')
  assert.equal(vm.showAdminDialog, true)
  unmount()
})
