// 回跳只属于当前登录页的浏览器历史记录。刷新可以恢复，复制 /login 则不会带走它。
export function normalizeLoginReturn(value) {
  if (typeof value !== 'string') return null
  const path = value.replace(/^\/?#(?=\/)/, '')
  if (!path.startsWith('/') || path.startsWith('//')) return null
  try {
    const decoded = decodeURIComponent(path)
    if (decoded.startsWith('//') || decoded.includes('\\') ||
        [...decoded].some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) return null
    const url = new URL(decoded, 'https://neon.invalid/')
    if (url.origin !== 'https://neon.invalid' || /^\/login(?:\/|$)/i.test(url.pathname)) return null
    return path
  } catch {
    return null
  }
}

export function loginLocation(redirect, forceAccount = true) {
  const path = normalizeLoginReturn(redirect) || '/'
  return { name: 'Login', replace: true, state: { neonLogin: { path, forceAccount } } }
}

export function readLoginReturn() {
  const entry = window.history.state?.neonLogin
  const path = normalizeLoginReturn(entry?.path)
  return path ? { path, forceAccount: entry.forceAccount === true } : null
}
