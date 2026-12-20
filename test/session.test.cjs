const test = require('node:test')
const assert = require('node:assert/strict')
const { harness, mount, deferred, flush } = require('./harness.cjs')

const token = (id, pwv = 'original') => 'x.' + Buffer.from(JSON.stringify({ id, pwv, exp: 4102444800 })).toString('base64url') + '.y'
function setup() {
  const { load, storage } = harness()
  const local = load('utils/localAuth')
  const http = load('api/http')
  const requests = []
  http.apiClient.defaults.adapter = config => {
    const req = deferred()
    requests.push({
      config,
      ok: token => req.resolve({ config, status: 200, data: { data: { token } } }),
      expired: () => req.reject({ config, response: { status: 401, data: { auth_code: 'TOKEN_EXPIRED' } } })
    })
    return req.promise
  }
  local.setLocalSession(token(1), { id: 1 })
  http.setLocalAuthFailureHandler(() => local.clearLocalSession())
  return { ...local, ...http, requests, storage }
}

test('续期复用同一请求，退出后迟到的成功响应不会恢复会话', async () => {
  const auth = setup()
  const refresh = auth.refreshLocalSession()
  assert.equal(auth.refreshLocalSession(), refresh)
  assert.equal(auth.requests.length, 1)
  auth.clearLocalSession()
  auth.requests[0].ok(token(1))
  assert.equal((await refresh).status, 'stale')
  assert.equal(auth.getLocalToken(), '')
})

test('换号时新请求不被旧节流阻塞，旧 401 不清除新会话', async () => {
  const auth = setup()
  const first = auth.refreshLocalSession()
  auth.setLocalSession(token(2), { id: 2 })
  const second = auth.refreshLocalSession()
  auth.requests[0].expired()
  await first
  assert.equal(auth.refreshLocalSession(), second)
  auth.requests[1].ok(token(2))
  await second
  assert.equal(auth.getLocalToken(), token(2))
  assert.equal((await auth.refreshLocalSession()).status, 'throttled')
})

test('旧资料响应不能覆盖改密后的凭证或另一标签页的登录', async () => {
  const auth = setup()
  const profile = auth.apiClient.get('api/auth/me')
  auth.setLocalSession(token(1, 'new'), { id: 1 })
  auth.requests[0].ok(token(1))
  await assert.rejects(profile, { code: 'ERR_CANCELED' })
  const refresh = auth.refreshLocalSession()
  auth.storage.setItem('auth_token', token(2))
  auth.requests[1].ok(token(1))
  await refresh
  assert.equal(auth.getLocalToken(), token(2))
})

test('切回账号登录时旧二维码不能重启轮询，迟到的扫码确认不能写入账号', async () => {
  const key = deferred(), status = deferred()
  const timers = new Set()
  const { load, storage } = harness({
    '../api/neteaseUserApi': {
      getQrKey: () => key.promise,
      checkQrStatus: () => status.promise,
      getNeteaseLoginStatus: async () => ({ data: { data: { profile: { userId: 9 } } } })
    },
    qrcode: { toDataURL: async () => 'qr' }
  }, {
    setInterval(fn) { timers.add(fn); return fn },
    clearInterval: fn => timers.delete(fn)
  })
  const { vm, unmount } = mount(load('views/Login.vue').default, { lifecycle: false })
  vm.switchMode('netease')
  vm.switchMode('account')
  key.resolve({ data: { data: { unikey: 'sample' } } })
  await flush()
  assert.equal(timers.size, 0)
  vm.switchMode('netease')
  await flush()
  const poll = [...timers][0]()
  vm.openManualCookie()
  status.resolve({ data: { code: 803, cookie: 'MUSIC_U=example' } })
  await poll
  assert.equal(timers.size, 0)
  assert.equal(storage.getItem('netease_cookie'), null)
  unmount()
})

test('4xx 不重试，网络失败有上限，取消等待后不补发', async () => {
  const { getWithRetry, apiClient } = setup()
  let count = 0, status = 429
  apiClient.defaults.adapter = async config => {
    count++
    throw { config, response: { status } }
  }
  await assert.rejects(getWithRetry('/test', { retryDelay: 1 }))
  assert.equal(count, 1)
  status = 503
  await assert.rejects(getWithRetry('/test', { retryDelay: 1 }))
  assert.equal(count, 4)
  const controller = new AbortController()
  const next = getWithRetry('/test', { signal: controller.signal })
  await flush()
  controller.abort()
  await assert.rejects(next, { code: 'ERR_CANCELED' })
  assert.equal(count, 5)
})
