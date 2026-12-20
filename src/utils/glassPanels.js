import { reactive } from 'vue'
import { readRadius } from './liquidGlass'

/*
 * 背景合成器模式下的玻璃面板登记表。
 * 合成器模式：面板的折射/磨砂不再用 backdrop-filter，而是由背景画布（utils/glassCompositor.js）
 * 在自己的 WebGL 合成步骤里画出来；DOM 上的面板只保留色调、描边和边缘高光贴图。
 *
 * glassMode.compositor 由 AppBackgroundLayer 决定（支持液态玻璃、默认流动背景、WebGL 正常时开启），
 * LiquidCard 据此在两种模式之间切换。
 */
export const glassMode = reactive({ compositor: false })

const EDGES = ['top', 'right', 'bottom', 'left']
const panels = new Set()

export function registerGlassPanel(el, { open = '' } = {}) {
  const list = String(open || '').split(/[\s,]+/)
  const entry = { el, open: EDGES.map(e => list.includes(e)), radius: readRadius(el) }
  const ro = new ResizeObserver(() => { entry.radius = readRadius(el) })
  ro.observe(el)
  panels.add(entry)
  return () => {
    ro.disconnect()
    panels.delete(entry)
  }
}

// 面板的实际不透明度 = 自身和所有上层元素 opacity 的乘积。
// 沉浸歌词、手机端展开播放器时，界面是靠外层容器 opacity 渐变到 0 隐藏的（面板尺寸不变），
// 合成器要按这个值画玻璃，否则 DOM 淡出了、背景里的折射还留着；过渡中也能同步渐隐
function effectiveOpacity(el, opacity) {
  let a = 1
  for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
    // 共享父元素只读一次。缓存仅存活一帧，淡入和悬停仍逐帧同步。
    if (!opacity.has(n)) {
      const cs = getComputedStyle(n)
      opacity.set(n, cs.visibility === 'hidden' ? 0 : parseFloat(cs.opacity))
    }
    a *= opacity.get(n)
    if (a < 0.01) return 0
  }
  return a
}

// 玻璃比面板内容先消失：界面淡出是 0.5s ease，内容透明度降到约 0.31（≈0.2s 时）玻璃就已经没了，
// 即比内容早约 0.3s 消失；淡入时反过来，内容先出现、玻璃随后跟上，最后同时到位
const GLASS_FADE_LEAD = 0.31
const glassAlpha = a => Math.min(1, Math.max(0, (a - GLASS_FADE_LEAD) / (1 - GLASS_FADE_LEAD)))

// 当前可见面板在视口里的几何（CSS 像素）。每个渲染帧读一次：面板会随窗口、路由、悬停缩放、淡入淡出变化
export function getGlassPanels(limit = Infinity) {
  const opacity = new Map()
  const out = []
  for (const p of panels) {
    if (!p.el.isConnected) continue
    const r = p.el.getBoundingClientRect()
    if (r.width < 1 || r.height < 1) continue
    const alpha = glassAlpha(effectiveOpacity(p.el, opacity))
    if (alpha <= 0) continue
    out.push({ x: r.left, y: r.top, w: r.width, h: r.height, radius: Math.min(p.radius, r.width / 2, r.height / 2), open: p.open, alpha })
    if (out.length === limit) break
  }
  return out
}
