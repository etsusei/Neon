/*
 * 记住上次加载到的条目数，下次骨架就画这么多行，加载完不会因为"骨架比实际多"而闪一下收缩。
 * 没记录过时用 fallback；数量上限 max（骨架只需要填满首屏）。
 */
const STORAGE_KEY = 'neon:skeleton-counts'

function readAll() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}
  } catch (e) {
    return {}
  }
}

export function getSkeletonCount(key, fallback, max) {
  const n = readAll()[key]
  return Number.isInteger(n) ? Math.min(n, max) : fallback
}

export function setSkeletonCount(key, n) {
  if (!Number.isInteger(n) || n < 0) return
  const all = readAll()
  if (all[key] === n) return
  all[key] = n
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all))
  } catch (e) {
    // 存储满或被禁用：骨架退回默认数量即可
  }
}
