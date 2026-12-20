import { shallowRef } from 'vue'

const TOKEN_KEY = 'auth_token'
const USER_KEY = 'user_info'

export const LOCAL_AUTH_CODES = Object.freeze({
  REQUIRED: 'AUTH_REQUIRED',
  EXPIRED: 'TOKEN_EXPIRED',
  INVALID: 'TOKEN_INVALID'
})

const decodeBase64Url = value => {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')
  const binary = window.atob(padded)
  const bytes = Uint8Array.from(binary, character => character.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

export const getLocalToken = () => localStorage.getItem(TOKEN_KEY) || ''

const readUser = () => {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) || 'null')
  } catch {
    return null
  }
}

export const localUser = shallowRef(readUser())
let revision = 0

export const captureSession = () => ({
  revision, token: getLocalToken(), cookie: localStorage.getItem('netease_cookie')
})

export function isCurrentSession(snapshot, allowRefresh = false) {
  if (!snapshot || snapshot.revision !== revision ||
      snapshot.cookie !== localStorage.getItem('netease_cookie')) return false
  const token = getLocalToken()
  if (snapshot.token === token) return true
  if (!allowRefresh || !token || !snapshot.token) return false
  // 续期只更新有效期，不应打断同一登录中的资料保存或分批导入。
  const previous = decodeLocalToken(snapshot.token)
  const current = decodeLocalToken(token)
  return !!previous && !!current && previous.id === current.id && previous.pwv === current.pwv
}

export const setLocalUser = user => {
  localUser.value = user
  if (user) localStorage.setItem(USER_KEY, JSON.stringify(user))
  else localStorage.removeItem(USER_KEY)
}

export const setLocalSession = (token, user) => {
  revision++
  localStorage.setItem(TOKEN_KEY, token)
  setLocalUser(user)
}

export function syncLocalUser() {
  localUser.value = readUser()
}

export const updateLocalToken = token => {
  localStorage.setItem(TOKEN_KEY, token)
}

export const clearLocalSession = () => {
  revision++
  localStorage.removeItem(TOKEN_KEY)
  setLocalUser(null)
}

export const decodeLocalToken = token => {
  try {
    const parts = String(token || '').split('.')
    if (parts.length !== 3) return null
    return JSON.parse(decodeBase64Url(parts[1]))
  } catch (e) {
    return null
  }
}

export const getLocalTokenState = () => {
  const token = getLocalToken()
  if (!token) return { status: 'absent', token: '', payload: null }

  const payload = decodeLocalToken(token)
  if (!payload || !Number.isFinite(payload.exp)) {
    return { status: 'invalid', token, payload: null }
  }

  if (payload.exp * 1000 <= Date.now()) {
    return { status: 'expired', token, payload }
  }

  return { status: 'valid', token, payload }
}

export const isLocalAuthCode = authCode => Object.values(LOCAL_AUTH_CODES).includes(authCode)
