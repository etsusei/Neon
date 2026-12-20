import { createApp } from 'vue'
import App from './App.vue'
// 前台只用消息和确认弹层，旧菜单组件不进入首屏。
import 'element-plus/theme-chalk/base.css'
import 'element-plus/theme-chalk/el-icon.css'
// ElMessage / ElMessageBox 弹层相关样式（含其内部用到的 button/input/overlay/popper）
import 'element-plus/theme-chalk/el-message.css'
import 'element-plus/theme-chalk/el-message-box.css'
import 'element-plus/theme-chalk/el-button.css'
import 'element-plus/theme-chalk/el-input.css'
import 'element-plus/theme-chalk/el-overlay.css'
import 'element-plus/theme-chalk/el-popper.css'
import 'element-plus/theme-chalk/el-tooltip.css'
import 'element-plus/theme-chalk/el-scrollbar.css'
import router from './router'
import 'font-awesome/css/font-awesome.css'
import './css/mobile-player.css'
import store from './store'
import { liquidGlassDirective } from './utils/liquidGlass'
import { scrollFadeDirective } from './utils/scrollFade'
import { bgFadeDirective } from './utils/bgFade'
import { i18nPlugin } from './i18n'

const app = createApp(App)
// 登录与后台按需安装 PrimeVue，普通用户冷启动不加载后台主题和服务。
let primeReady
router.beforeResolve(async to => {
  if (to.name !== 'Login' && !to.meta.requiresAdmin) return
  if (!primeReady) {
    primeReady = import(/* webpackChunkName: "prime-ui" */ './theme/primePlugin')
      .then(module => module.default(app))
      .catch(error => {
        primeReady = null
        throw error
      })
  }
  await primeReady
})

app.use(i18nPlugin)
  .use(store)
  .use(router)
  .directive('liquid-glass', liquidGlassDirective)
  .directive('scroll-fade', scrollFadeDirective)
  .directive('bg-fade', bgFadeDirective)
  .mount('#app')
