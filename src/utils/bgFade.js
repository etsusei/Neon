/*
 * v-bg-fade="url"：背景图封面加载完再淡入，而不是图片到了"啪"地一下出现。
 *
 * 图片画在元素的 ::after 上（见 styles/base.scss 的 .bg-fade），元素自身的底色继续当占位；
 * 先用 Image 预加载，加载完把地址写进 --bg-fade-img 并加 bg-ready，::after 透明度过渡到 1。
 * 已经在缓存里的图片（回到看过的页面）直接显示，不再重复淡入。
 */
const KEY = Symbol('bgFade')

function apply(el, url) {
  const state = el[KEY]
  if (state.url === url) return
  state.url = url
  el.classList.remove('bg-ready', 'bg-instant')
  if (!url) {
    el.style.removeProperty('--bg-fade-img')
    return
  }
  const show = () => {
    // 加载期间地址又变了（列表行被复用）：丢弃旧图
    if (state.url !== url) return
    el.style.setProperty('--bg-fade-img', `url("${url}")`)
    el.classList.add('bg-ready')
  }
  const img = new Image()
  img.decoding = 'async'
  img.src = url
  if (img.complete && img.naturalWidth) {
    el.classList.add('bg-instant')
    show()
    return
  }
  // 失败也写上地址，交给浏览器按原样处理（通常是不显示），占位底色保留
  img.onload = img.onerror = show
}

export const bgFadeDirective = {
  mounted(el, { value }) {
    el[KEY] = { url: null }
    el.classList.add('bg-fade')
    apply(el, value || '')
  },
  updated(el, { value }) {
    apply(el, value || '')
  },
  unmounted(el) {
    if (el[KEY]) el[KEY].url = null
  }
}
