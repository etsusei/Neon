import axios from "axios"
import {
  captureSession,
  isCurrentSession,
  getLocalTokenState,
  isLocalAuthCode,
  updateLocalToken
} from '../utils/localAuth'

const normalizeBaseUrl = (url) => url.endsWith('/') ? url : `${url}/`

export const baseUrl = normalizeBaseUrl(process.env.VUE_APP_API_BASE_URL || 'https://api.ne0n.me/')

export const apiClient = axios.create({
  baseURL: baseUrl,
  timeout: 15000
})

export const externalClient = axios.create({
  timeout: 15000
})

const REFRESH_THROTTLE_MS = 30 * 60 * 1000
let pendingRefresh = null
let lastRefresh = null
let localAuthFailureHandler = null

export const setLocalAuthFailureHandler = handler => {
  localAuthFailureHandler = handler
}

const notifyLocalAuthFailure = authCode => {
  if (localAuthFailureHandler) localAuthFailureHandler(authCode)
}

export function sessionHeaders({ token, cookie }) {
  const headers = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (cookie) headers['X-Netease-Cookie'] = encodeURIComponent(cookie)
  return headers
}

apiClient.interceptors.request.use(config => {
  config.session = captureSession()
  const headers = sessionHeaders(config.session)
  // 登录校验显式传入的是待验证的网易云凭证。
  if (config.headers['X-Netease-Cookie']) delete headers['X-Netease-Cookie']
  Object.assign(config.headers, headers)
  return config
}, undefined, { synchronous: true })

apiClient.interceptors.response.use(
  response => {
    if (response.config?.session && !isCurrentSession(response.config.session, true)) {
      throw new axios.CanceledError('Session changed')
    }
    return response
  },
  error => {
    const authCode = error.response?.data?.auth_code
    if (
      isLocalAuthCode(authCode) && isCurrentSession(error.config?.session) &&
      !error.config?.skipLocalAuthFailureHandling
    ) {
      notifyLocalAuthFailure(authCode)
    }
    return Promise.reject(error)
  }
)

// 应用启动/回到前台时静默续期。同一时刻只会发出一个续期请求，
// 且在一次活跃时段内限流，避免每次路由切换都续签。
export const refreshLocalSession = ({
  force = false,
  skipLocalAuthFailureHandling = false
} = {}) => {
  const state = getLocalTokenState()
  if (state.status !== 'valid') {
    if (
      !skipLocalAuthFailureHandling &&
      (state.status === 'expired' || state.status === 'invalid')
    ) {
      notifyLocalAuthFailure(
        state.status === 'expired' ? 'TOKEN_EXPIRED' : 'TOKEN_INVALID'
      )
    }
    return Promise.resolve(state)
  }

  // 管理员保持登录时签发的固定 7 天有效期。
  if (state.payload.is_admin) {
    return Promise.resolve({ ...state, status: 'admin' })
  }

  if (pendingRefresh && isCurrentSession(pendingRefresh.session)) return pendingRefresh.promise
  if (!force && lastRefresh && isCurrentSession(lastRefresh.session) &&
      Date.now() - lastRefresh.at < lastRefresh.ttl) {
    return Promise.resolve({ ...state, status: 'throttled' })
  }

  const session = captureSession()
  const promise = apiClient.post('api/auth/refresh', null, {
    skipLocalAuthFailureHandling
  }).then(response => {
    if (!isCurrentSession(session)) return { status: 'stale' }
    const token = response.data?.data?.token
    if (!token) throw new Error('Refresh response did not include a token')
    updateLocalToken(token)
    lastRefresh = { session: captureSession(), at: Date.now(), ttl: REFRESH_THROTTLE_MS }
    return { status: 'refreshed', token }
  }).catch(error => {
    if (!isCurrentSession(session)) return { status: 'stale' }
    // 断网时留一个短冷却期，避免每次路由切换都再次等待请求超时。
    if (!isLocalAuthCode(error.response?.data?.auth_code)) lastRefresh = { session, at: Date.now(), ttl: 30000 }
    throw error
  }).finally(() => {
    if (pendingRefresh?.promise === promise) pendingRefresh = null
  })
  pendingRefresh = { session, promise }
  return promise
}

const delay = (ms, signal) => new Promise((resolve, reject) => {
  const cancel = () => {
    clearTimeout(timer)
    reject(new axios.CanceledError())
  }
  const timer = setTimeout(() => {
    signal?.removeEventListener('abort', cancel)
    resolve()
  }, ms)
  if (signal?.aborted) cancel()
  else signal?.addEventListener('abort', cancel, { once: true })
})

export const getWithRetry = async (url, { retries = 2, retryDelay = 800, signal } = {}) => {
  const session = captureSession()
  for (let attempt = 0; ; attempt++) {
    if (signal?.aborted || !isCurrentSession(session, true)) throw new axios.CanceledError()
    try {
      return await apiClient.get(url, { signal })
    } catch (error) {
      const status = error.response?.status
      if (attempt >= retries || axios.isCancel(error) || (status && status < 500)) throw error
      await delay(retryDelay * Math.pow(2, attempt), signal)
    }
  }
}
