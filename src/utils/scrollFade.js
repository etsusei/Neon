/*
 * v-scroll-fade：竖向滚动容器的上下边缘渐隐。
 * 滚出去的内容淡出，而不是被容器边缘硬切；只在那一侧确实有内容被裁掉时才出现
 * （顶部未滚动时不淡掉标题，滚到底时底部不淡）。
 *
 * 指令只负责切换 fade-top / fade-bottom 类，遮罩样式见 styles/layout.scss 的 .scroll-fade。
 * 渐隐深度可以在容器上用 CSS 变量覆盖：--fade-top-size / --fade-bottom-size。
 */
const STATE = Symbol('scrollFade')

function update(el) {
  const top = el.scrollTop > 2
  const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 2
  el.classList.toggle('fade-top', top)
  el.classList.toggle('fade-bottom', bottom)
}

export const scrollFadeDirective = {
  mounted(el) {
    el.classList.add('scroll-fade')
    const onChange = () => update(el)
    // 内容高度会随路由切换、懒加载追加条目、图片加载变化：
    // 容器自身尺寸变化用 ResizeObserver，子元素增删用 MutationObserver（新子元素也纳入尺寸观察）
    const ro = new ResizeObserver(onChange)
    ro.observe(el)
    for (const child of el.children) ro.observe(child)
    const mo = new MutationObserver(records => {
      for (const r of records) for (const n of r.addedNodes) if (n.nodeType === 1) ro.observe(n)
      onChange()
    })
    mo.observe(el, { childList: true })
    el.addEventListener('scroll', onChange, { passive: true })
    el[STATE] = { ro, mo, onChange }
    onChange()
  },
  updated(el) {
    update(el)
  },
  unmounted(el) {
    const s = el[STATE]
    if (!s) return
    s.ro.disconnect()
    s.mo.disconnect()
    el.removeEventListener('scroll', s.onChange)
    delete el[STATE]
  }
}
