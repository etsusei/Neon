import { reactive } from 'vue'
import zh from './zh'
import en from './en'

/*
 * 界面语言（中文 / English）。不引入 vue-i18n，自己维护一个很小的实现：
 * - 模板里用 $t('key')，脚本里用 this.$t 或 import { t }
 * - 词条支持 {name} 占位：t('playlist.added', { name })
 * - locale 是响应式的，切换后所有用到 $t 的地方自动重渲染；选择记在 localStorage
 */
const STORAGE_KEY = 'neon_locale'
const messages = { zh, en }
export const LOCALES = [
  { value: 'zh', label: '中文' },
  { value: 'en', label: 'English' }
]

function initialLocale() {
  const saved = localStorage.getItem(STORAGE_KEY)
  return messages[saved] ? saved : 'zh'
}

export const i18n = reactive({ locale: initialLocale() })

function syncHtmlLang() {
  document.documentElement.lang = i18n.locale === 'zh' ? 'zh-CN' : 'en'
}

export function setLocale(locale) {
  if (!messages[locale]) return
  i18n.locale = locale
  localStorage.setItem(STORAGE_KEY, locale)
  syncHtmlLang()
}

export function t(key, params) {
  const dict = messages[i18n.locale]
  let text = dict[key]
  // 英文词典缺词时退回中文，再不行显示 key，方便发现漏翻
  if (text === undefined) text = zh[key]
  if (text === undefined) return key
  if (params) text = text.replace(/\{(\w+)\}/g, (m, k) => (params[k] !== undefined ? params[k] : m))
  return text
}

export const i18nPlugin = {
  install(app) {
    syncHtmlLang()
    app.config.globalProperties.$t = t
    app.config.globalProperties.$i18n = i18n
  }
}
