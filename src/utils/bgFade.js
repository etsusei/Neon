/*
 * v-bg-fade="url"：背景图封面加载完再淡入，而不是图片到了"啪"地一下出现。
 *
 * 图片画在元素的 ::after 上（见 styles/base.scss 的 .bg-fade），元素自身的底色继续当占位；
 * 先用 Image 预加载，加载完把地址写进 --bg-fade-img 并加 bg-ready，::after 透明度过渡到 1。
 * 已经在缓存里的图片（回到看过的页面）直接显示，不再重复淡入。
 *
 * 注意：元素上如果还有 :class 绑定，Vue 更新时会整体重写 className，把这里加的类冲掉，
 * 所以每次更新后都按记录的状态把类补回去（sync）。
 */
const KEY = Symbol('bgFade')

function sync(el) {
  const s = el[KEY]
  el.classList.add('bg-fade')
  el.classList.toggle('bg-ready', s.ready)
  el.classList.toggle('bg-instant', s.instant)
}

function apply(el, url) {
  const s = el[KEY]
  if (s.url !== url) {
    s.url = url
    s.ready = false
    s.instant = false
    if (!url) {
      el.style.removeProperty('--bg-fade-img')
    } else {
      const show = () => {
        // 加载期间地址又变了（列表行被复用）或元素已卸载：丢弃旧图
        if (el[KEY] !== s || s.url !== url) return
        el.style.setProperty('--bg-fade-img', `url("${url}")`)
        s.ready = true
        sync(el)
      }
      const img = new Image()
      img.decoding = 'async'
      img.src = url
      if (img.complete && img.naturalWidth) {
        s.instant = true
        el.style.setProperty('--bg-fade-img', `url("${url}")`)
        s.ready = true
      } else {
        // 失败也写上地址，交给浏览器按原样处理（通常是不显示），占位底色保留
        img.onload = img.onerror = show
      }
    }
  }
  sync(el)
}

export const bgFadeDirective = {
  mounted(el, { value }) {
    el[KEY] = { url: null, ready: false, instant: false }
    apply(el, value || '')
  },
  updated(el, { value }) {
    apply(el, value || '')
  },
  unmounted(el) {
    delete el[KEY]
  }
}
