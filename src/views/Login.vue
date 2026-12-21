<template>
  <div class="login-container" :class="{ 'keyboard-open': isKeyboardOpen }">
    <!-- 与登录后待机时相同的流动背景（光谱单色系） -->
    <cover-flow-background :track-luminance="false" />
    
    <!-- SVG Filter for Liquid Glass -->
    <svg style="display: none;">
      <defs>
        <filter id="glass-distortion" x="-50%" y="-50%" width="200%" height="200%">
          <feTurbulence type="fractalNoise" baseFrequency="0.01 0.01" numOctaves="1" seed="5" result="turbulence" />
          <feComponentTransfer in="turbulence" result="mapped">
            <feFuncR type="gamma" amplitude="1" exponent="10" offset="0.5" />
            <feFuncG type="gamma" amplitude="0" exponent="1" offset="0" />
            <feFuncB type="gamma" amplitude="0" exponent="1" offset="0.5" />
          </feComponentTransfer>
          <feGaussianBlur in="turbulence" stdDeviation="3" result="softMap" />
          <feSpecularLighting in="softMap" surfaceScale="5" specularConstant="1" specularExponent="100"
            lighting-color="white" result="specLight">
            <fePointLight x="-200" y="-200" z="300" />
          </feSpecularLighting>
          <feComposite in="specLight" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="litImage" />
          <feDisplacementMap in="SourceGraphic" in2="softMap" scale="100" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>
    </svg>
    
    <!-- 与登录后页面共用 LiquidCard + liquidGlass.js 的物理折射实现 -->
    <liquid-card
      custom-class="login-liquid-card"
      border-radius="32px"
      :tint-opacity="0.32"
    >
      <div class="liquid-glass-content">
        <h1 class="login-title">Neon</h1>
        <p class="login-subtitle">{{ $t('login.subtitle') }}</p>

        <div class="login-mode-switch">
          <button
            type="button"
            :class="{ active: loginMode === 'account' }"
            @click="switchMode('account')"
          >{{ $t('login.account') }}</button>
          <button
            type="button"
            :class="{ active: loginMode === 'netease' }"
            @click="switchMode('netease')"
          >{{ $t('login.netease') }}</button>
        </div>

        <form v-if="loginMode === 'account'" @submit.prevent="handleLogin" class="login-form">
          <div class="input-group">
            <label for="login-username">{{ $t('login.username') }}</label>
            <i class="fa fa-user"></i>
            <input 
              id="login-username"
              v-model="username" 
              type="text" 
              :placeholder="$t('login.username')"
              autocomplete="username"
              required
            />
          </div>
          
          <div class="input-group">
            <label for="login-password">{{ $t('login.password') }}</label>
            <i class="fa fa-lock"></i>
            <input 
              id="login-password"
              v-model="password" 
              type="password" 
              :placeholder="$t('login.password')"
              autocomplete="current-password"
              required
            />
          </div>
          
          <p v-if="error" class="error-msg">{{ error }}</p>
          
          <button type="submit" class="login-btn" :disabled="loading">
            <span v-if="loading">{{ $t('login.loggingIn') }}</span>
            <span v-else>{{ $t('login.login') }}</span>
          </button>
        </form>

        <!-- 网易云扫码登录 -->
        <div v-else class="netease-login">
          <template v-if="!showManualCookie">
            <div class="qr-box">
              <img v-if="qrImg" :src="qrImg" :alt="$t('login.qrAlt')" />
              <div v-else class="qr-loading"><i class="fa fa-spinner fa-spin"></i></div>
              <div v-if="qrStatus === 'expired'" class="qr-mask" @click="startNeteaseLogin">
                <i class="fa fa-refresh"></i>
                <span v-html="$t('login.qrExpiredTap')"></span>
              </div>
              <div v-else-if="qrStatus === 'scanned'" class="qr-mask scanned">
                <i class="fa fa-check-circle"></i>
                <span v-html="$t('login.scannedConfirm')"></span>
              </div>
            </div>
            <p class="qr-hint">{{ qrHint }}</p>
            <p v-if="neteaseError" class="error-msg">{{ neteaseError }}</p>
            <a class="manual-toggle" @click="openManualCookie">{{ $t('login.manualToggle') }}</a>
          </template>
          <template v-else>
            <textarea
              v-model="manualCookie"
              class="cookie-input"
              :placeholder="$t('login.cookiePlaceholder')"
              rows="4"
            ></textarea>
            <p v-if="neteaseError" class="error-msg">{{ neteaseError }}</p>
            <button type="button" class="login-btn" :disabled="neteaseLoading" @click="handleManualCookieLogin">
              {{ neteaseLoading ? $t('login.verifying') : $t('login.cookieLogin') }}
            </button>
            <a class="manual-toggle" @click="backToNeteaseLogin">{{ $t('login.backToQr') }}</a>
          </template>
        </div>

        <div class="admin-entry">
          <a @click="openAdminDialog">
            <i class="fa fa-shield"></i> {{ $t('login.adminEntry') }}
          </a>
        </div>
      </div>
    </liquid-card>

    <!-- 管理员登录弹窗 -->
    <Dialog
      v-model:visible="showAdminDialog"
      modal
      :header="$t('login.adminTitle')"
      :style="{ width: '360px' }"
      :draggable="false"
      @hide="resetAdminForm"
    >
      <form @submit.prevent="handleAdminLogin" class="admin-login-form">
        <div class="admin-field">
          <label for="admin-username">{{ $t('login.username') }}</label>
          <InputText
            id="admin-username"
            v-model="adminUsername"
            autocomplete="username"
            fluid
          />
        </div>
        <div class="admin-field">
          <label for="admin-password">{{ $t('login.password') }}</label>
          <Password
            inputId="admin-password"
            v-model="adminPassword"
            :feedback="false"
            toggle-mask
            autocomplete="current-password"
            fluid
          />
        </div>

        <Message v-if="adminError" severity="error" :closable="false">{{ adminError }}</Message>

        <Button
          type="submit"
          :label="$t('login.enterAdmin')"
          icon="pi pi-sign-in"
          :loading="adminLoading"
          fluid
        />
      </form>
    </Dialog>
  </div>
</template>

<script>
import { latestRequest } from '../utils/latestRequest'
import { login } from '../api/userApi'
import { getQrKey, checkQrStatus, getNeteaseLoginStatus } from '../api/neteaseUserApi'
import { setNeteaseLogin, isNeteaseLoggedIn } from '../utils/neteaseAuth'
import {
  clearLocalSession,
  getLocalTokenState,
  setLocalSession
} from '../utils/localAuth'
import { readLoginReturn } from '../utils/loginReturn'
import QRCode from 'qrcode'
import CoverFlowBackground from '../components/CoverFlowBackground.vue'
import LiquidCard from '../components/LiquidCard.vue'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Password from 'primevue/password'
import Button from 'primevue/button'
import Message from 'primevue/message'

export default {
  name: 'Login',
  components: {
    CoverFlowBackground,
    LiquidCard,
    Dialog,
    InputText,
    Password,
    Button,
    Message
  },
  data() {
    return {
      username: '',
      password: '',
      loading: false,
      error: '',
      // 管理员登录弹窗
      showAdminDialog: false,
      adminUsername: '',
      adminPassword: '',
      adminLoading: false,
      adminError: '',
      // 网易云扫码登录
      loginMode: 'account',
      qrImg: '',
      qrStatus: 'loading', // loading | waiting | scanned | expired | success
      qrKey: '',
      loginRequest: latestRequest(),
      pollTimer: null,
      pollInFlight: false,
      neteaseError: '',
      neteaseLoading: false,
      showManualCookie: false,
      manualCookie: '',
      isKeyboardOpen: false,
      viewportFrame: null,
      viewportSettleTimer: null
    }
  },
  computed: {
    qrHint() {
      switch (this.qrStatus) {
        case 'loading': return this.$t('login.qr.loading')
        case 'scanned': return this.$t('login.qr.scanned')
        case 'expired': return this.$t('login.qr.expired')
        case 'success': return this.$t('login.qr.success')
        default: return this.$t('login.qr.waiting')
      }
    }
  },
  watch: {
    // 在 Hash 路由中，受保护的地址可能跳回同一个登录组件，mounted 不会再触发。
    $route(to) {
      if (to.name === 'Login') this.applyLoginContext()
    }
  },
  methods: {
    applyLoginContext() {
      const pending = readLoginReturn()
      if (pending?.forceAccount) {
        this.switchMode('account')
        this.showAdminDialog = /^\/admin(?:[/?#]|$)/i.test(pending.path)
      }
      return pending?.forceAccount
    },
    scheduleViewportSync() {
      if (this.viewportFrame) cancelAnimationFrame(this.viewportFrame)
      this.viewportFrame = requestAnimationFrame(() => {
        this.viewportFrame = null
        this.syncViewport()
      })
    },
    syncViewport() {
      const viewport = window.visualViewport
      const viewportHeight = Math.round(viewport?.height || window.innerHeight)
      const viewportTop = Math.round(viewport?.offsetTop || 0)
      const activeElement = document.activeElement
      const isFormField = activeElement && ['INPUT', 'TEXTAREA'].includes(activeElement.tagName)

      document.documentElement.style.setProperty('--login-viewport-height', `${viewportHeight}px`)
      document.documentElement.style.setProperty('--login-viewport-top', `${viewportTop}px`)
      this.isKeyboardOpen = Boolean(isFormField && viewportHeight < window.innerHeight - 120)
    },
    handleLogin() {
      return this.submitAccount(false)
    },
    handleAdminLogin() {
      return this.submitAccount(true)
    },
    async submitAccount(admin) {
      const username = admin ? this.adminUsername : this.username
      const password = admin ? this.adminPassword : this.password
      const error = admin ? 'adminError' : 'error'
      const busy = admin ? 'adminLoading' : 'loading'
      if (this[busy]) return
      if (!username || !password) {
        this[error] = this.$t('login.needCredentials')
        return
      }
      this.stopPolling()
      const signal = this.loginRequest.begin()
      this[error] = ''
      this[busy] = true
      try {
        const res = await login(username, password, signal)
        if (signal.aborted) return
        if (res.data.code !== 200) {
          this[error] = res.data.msg || this.$t('login.failed')
          return
        }
        const { token, user } = res.data.data
        if (admin && !user.is_admin) {
          this.adminError = this.$t('login.notAdmin')
          return
        }
        setLocalSession(token, user)
        this.finishLogin(admin ? '/admin' : '/')
      } catch (err) {
        if (!signal.aborted) this[error] = err.response?.data?.msg || this.$t('common.networkError')
      } finally {
        if (!signal.aborted) this[busy] = false
      }
    },
    openAdminDialog() {
      this.stopPolling()
      this.showAdminDialog = true
    },
    resetAdminForm() {
      this.stopPolling()
      this.adminUsername = ''
      this.adminPassword = ''
      this.adminError = ''
      if (this.loginMode === 'netease' && !this.showManualCookie) this.startNeteaseLogin()
    },
    finishLogin(fallback) {
      const target = readLoginReturn()?.path || fallback
      const { path, query, hash } = this.$router.resolve(target)
      this.$router.replace({ path, query, hash, state: { neonLogin: null } })
    },
    // ========== 网易云扫码登录 ==========
    switchMode(mode) {
      if (this.loginMode === mode) return
      this.loginMode = mode
      this.neteaseError = ''
      if (mode === 'netease') {
        this.showManualCookie = false
        this.startNeteaseLogin()
      } else {
        this.stopPolling()
      }
    },
    async startNeteaseLogin() {
      this.stopPolling()
      const signal = this.loginRequest.begin()
      this.qrImg = ''
      this.qrStatus = 'loading'
      this.neteaseError = ''
      try {
        const res = await getQrKey(signal)
        if (signal.aborted) return
        const unikey = res.data?.data?.unikey
        if (!unikey) throw new Error('no unikey')
        this.qrKey = unikey
        const qrImg = await QRCode.toDataURL(`https://music.163.com/login?codekey=${unikey}`, {
          width: 200,
          margin: 1
        })
        if (signal.aborted) return
        this.qrImg = qrImg
        this.qrStatus = 'waiting'
        this.pollTimer = setInterval(() => this.pollQrStatus(signal), 2000)
      } catch (err) {
        if (signal.aborted) return
        this.qrStatus = 'expired'
        this.neteaseError = this.$t('login.qrFailed')
      }
    },
    stopPolling() {
      this.loginRequest.cancel()
      this.loading = this.adminLoading = this.neteaseLoading = false
      this.clearPollingTimer()
    },
    clearPollingTimer() {
      if (this.pollTimer) {
        clearInterval(this.pollTimer)
        this.pollTimer = null
      }
      this.pollInFlight = false
    },
    async pollQrStatus(signal) {
      if (signal.aborted || this.pollInFlight || !this.qrKey) return
      this.pollInFlight = true
      try {
        const res = await checkQrStatus(this.qrKey, signal)
        if (signal.aborted) return
        const code = res.data?.code
        if (code === 800) {
          this.qrStatus = 'expired'
          this.stopPolling()
        } else if (code === 802) {
          this.qrStatus = 'scanned'
        } else if (code === 803) {
          this.clearPollingTimer()
          this.qrStatus = 'success'
          await this.finishNeteaseLogin(res.data.cookie, signal)
        } else if (code !== undefined && code !== 801) {
          // 其他状态码（如 8821 风控）：终止轮询，展示网易返回的真实原因
          this.stopPolling()
          this.qrStatus = 'expired'
          this.neteaseError = this.$t('login.failedWithCode', { msg: res.data.message || this.$t('login.failed'), code })
        }
        // 801 等待扫码：保持现状继续轮询
      } catch (err) {
        if (signal.aborted) return
        // HTTP 错误时响应体里往往有真实状态码，能识别就按上面的逻辑处理
        const body = err.response?.data
        if (body && body.code !== undefined && ![800, 801, 802, 803].includes(body.code)) {
          this.stopPolling()
          this.qrStatus = 'expired'
          this.neteaseError = this.$t('login.failedWithCode', { msg: body.message || this.$t('login.failed'), code: body.code })
        } else {
          // 单次轮询失败不终止流程，下一轮继续
          console.warn('QR poll error', err.response?.status)
        }
      } finally {
        if (!signal.aborted) this.pollInFlight = false
      }
    },
    // 从 Set-Cookie 拼出的串里剔除 Max-Age/Expires/Path 等属性，只留真正的键值对
    cleanCookieString(raw) {
      return String(raw || '')
        .split(';')
        .map(s => s.trim())
        .filter(p => p && p.includes('=') && !/^(Max-Age|Expires|Path|Domain|HTTPOnly|Secure|SameSite)=/i.test(p))
        .join('; ')
    },
    async finishNeteaseLogin(rawCookie, signal) {
      const cookie = this.cleanCookieString(rawCookie)
      if (!/(?:^|;\s*)MUSIC_U=[^;\s]+/.test(cookie)) {
        this.qrStatus = 'expired'
        this.neteaseError = this.$t('login.noCredential')
        return
      }
      this.neteaseLoading = true
      try {
        const res = await getNeteaseLoginStatus(cookie, signal)
        if (signal.aborted) return
        const profile = res.data?.data?.profile
        if (!profile) {
          this.qrStatus = 'expired'
          this.neteaseError = this.$t('login.invalidSession')
          return
        }
        setNeteaseLogin(cookie, {
          userId: profile.userId,
          nickname: profile.nickname,
          avatarUrl: profile.avatarUrl
        })
        this.finishLogin('/')
      } catch (err) {
        if (signal.aborted) return
        this.qrStatus = 'expired'
        this.neteaseError = this.$t('login.verifyFailed')
      } finally {
        if (!signal.aborted) this.neteaseLoading = false
      }
    },
    openManualCookie() {
      this.stopPolling()
      this.showManualCookie = true
      this.neteaseError = ''
    },
    backToNeteaseLogin() {
      this.showManualCookie = false
      this.neteaseError = ''
      this.startNeteaseLogin()
    },
    async handleManualCookieLogin() {
      const cookie = this.cleanCookieString(this.manualCookie)
      if (!/(?:^|;\s*)MUSIC_U=[^;\s]+/.test(cookie)) {
        this.neteaseError = this.$t('login.needMusicU')
        return
      }
      if (this.neteaseLoading) return
      await this.finishNeteaseLogin(cookie, this.loginRequest.begin())
    }
  },
  mounted() {
    const forceAccountLogin = this.applyLoginContext()
    const tokenState = getLocalTokenState()
    if (tokenState.status === 'expired' || tokenState.status === 'invalid') {
      clearLocalSession()
    }

    // 强制重新登录时，即使网易云登录态仍在，也不自动弹回首页。
    if (!forceAccountLogin && (tokenState.status === 'valid' || isNeteaseLoggedIn())) {
      this.$router.push('/')
      return
    }

    window.addEventListener('resize', this.scheduleViewportSync, { passive: true })
    window.addEventListener('orientationchange', this.scheduleViewportSync, { passive: true })
    window.addEventListener('focusin', this.scheduleViewportSync, { passive: true })
    window.addEventListener('focusout', this.scheduleViewportSync, { passive: true })
    window.visualViewport?.addEventListener('resize', this.scheduleViewportSync, { passive: true })
    window.visualViewport?.addEventListener('scroll', this.scheduleViewportSync, { passive: true })
    this.syncViewport()

    // iOS standalone 冷启动时 visualViewport 可能在首帧后才校准，再补一次最终尺寸。
    this.viewportSettleTimer = setTimeout(this.scheduleViewportSync, 350)

  },
  beforeUnmount() {
    this.stopPolling()
    window.removeEventListener('resize', this.scheduleViewportSync)
    window.removeEventListener('orientationchange', this.scheduleViewportSync)
    window.removeEventListener('focusin', this.scheduleViewportSync)
    window.removeEventListener('focusout', this.scheduleViewportSync)
    window.visualViewport?.removeEventListener('resize', this.scheduleViewportSync)
    window.visualViewport?.removeEventListener('scroll', this.scheduleViewportSync)
    if (this.viewportFrame) cancelAnimationFrame(this.viewportFrame)
    if (this.viewportSettleTimer) clearTimeout(this.viewportSettleTimer)
    document.documentElement.style.removeProperty('--login-viewport-height')
    document.documentElement.style.removeProperty('--login-viewport-top')
  }
}
</script>

<style lang="scss" scoped>
.login-container {
  /* 内容严格跟随 visualViewport；PWA 键盘与状态栏变化时由组件同步这两个变量。 */
  position: fixed;
  top: var(--login-viewport-top, 0px);
  bottom: auto;
  left: 0;
  right: 0;
  width: 100%;
  height: var(--login-viewport-height, 100dvh);
  min-height: 0;
  padding:
    max(16px, env(safe-area-inset-top))
    16px
    max(16px, env(safe-area-inset-bottom));
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  background: transparent;
  z-index: 0;
}

/* 登录后页面同款 LiquidCard；折射与边缘高光由 liquidGlass.js 生成。 */
.login-liquid-card {
  position: relative;
  width: min(460px, calc(100vw - 32px));
  height: auto;
  transition: all 0.4s cubic-bezier(0.175, 0.885, 0.32, 2.2);
  z-index: 10;
  --login-ink: rgba(24, 31, 45, 0.92);
  --login-ink-soft: rgba(43, 53, 71, 0.72);
}

.liquid-glass-content {
  padding: 48px 40px;
  width: 100%;
}

/* 登录表单样式 */
.login-title {
  text-align: center;
  font-size: 42px;
  margin: 0 0 8px;
  color: var(--login-ink);
  text-shadow: 0 1px 0 rgba(255, 255, 255, 0.78);
  font-weight: 700;
}

.login-subtitle {
  text-align: center;
  color: var(--login-ink-soft);
  margin: 0 0 32px;
  font-size: 16px;
}

.login-form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.input-group {
  position: relative;

  label {
    display: block;
    margin: 0 0 7px 2px;
    color: rgba(30, 38, 54, 0.82);
    font-size: 13px;
    font-weight: 650;
    letter-spacing: 0.02em;
  }
  
  i {
    position: absolute;
    left: 16px;
    top: 42px;
    transform: translateY(-50%);
    color: rgba(43, 55, 76, 0.62);
  }
  
  input {
    width: 100%;
    padding: 14px 14px 14px 44px;
    border: 1px solid rgba(255, 255, 255, 0.68);
    border-radius: 12px;
    font-size: 15px;
    transition: all 0.2s;
    box-sizing: border-box;
    background: rgba(255, 255, 255, 0.48);
    color: var(--login-ink);
    font-weight: 500;
    backdrop-filter: blur(14px) saturate(115%);
    -webkit-backdrop-filter: blur(14px) saturate(115%);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.46);
    
    &::placeholder {
      color: rgba(43, 55, 76, 0.48);
    }
    
    &:focus {
      outline: none;
      border-color: rgba(116, 153, 205, 0.62);
      background: rgba(255, 255, 255, 0.72);
      box-shadow: 0 0 0 3px rgba(145, 183, 232, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.76);
    }
  }
}

.error-msg {
  color: #8a3040;
  font-size: 14px;
  margin: 0;
  text-align: center;
  padding: 9px 12px;
  border: 1px solid rgba(177, 80, 98, 0.22);
  border-radius: 10px;
  background: rgba(255, 225, 231, 0.58);
}

/* 登录方式切换 */
.login-mode-switch {
  display: flex;
  background: rgba(255, 255, 255, 0.24);
  border: 1px solid rgba(255, 255, 255, 0.48);
  border-radius: 12px;
  padding: 4px;
  margin-bottom: 24px;

  button {
    flex: 1;
    padding: 10px;
    border: none;
    border-radius: 9px;
    background: transparent;
    color: rgba(43, 53, 71, 0.62);
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    transition: all 0.2s;

    &.active {
      background: rgba(255, 255, 255, 0.66);
      color: var(--login-ink);
      box-shadow: 0 3px 10px rgba(65, 79, 107, 0.10), inset 0 1px 0 rgba(255, 255, 255, 0.86);
    }
  }
}

/* 网易云扫码登录 */
.netease-login {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
}

.qr-box {
  position: relative;
  width: 200px;
  height: 200px;
  border-radius: 16px;
  overflow: hidden;
  background: white;
  border: 1px solid rgba(255, 255, 255, 0.76);
  box-shadow: 0 10px 28px rgba(53, 67, 95, 0.16);

  img {
    display: block;
    width: 100%;
    height: 100%;
  }

  .qr-loading {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
    color: #999;
    font-size: 28px;
  }

  .qr-mask {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    background: rgba(0, 0, 0, 0.75);
    color: white;
    text-align: center;
    font-size: 14px;
    cursor: pointer;

    i {
      font-size: 30px;
    }

    &.scanned {
      cursor: default;

      i {
        color: #52c41a;
      }
    }
  }
}

.qr-hint {
  margin: 0;
  color: var(--login-ink-soft);
  font-size: 14px;
  text-align: center;
}

.manual-toggle {
  color: rgba(38, 50, 70, 0.64);
  font-size: 13px;
  cursor: pointer;
  transition: color 0.2s;

  &:hover {
    color: rgba(24, 31, 45, 0.92);
  }
}

.cookie-input {
  width: 100%;
  padding: 12px 14px;
  border: 1px solid rgba(255, 255, 255, 0.68);
  border-radius: 12px;
  font-size: 13px;
  box-sizing: border-box;
  background: rgba(255, 255, 255, 0.48);
  color: var(--login-ink);
  backdrop-filter: blur(14px) saturate(115%);
  -webkit-backdrop-filter: blur(14px) saturate(115%);
  resize: vertical;

  &::placeholder {
    color: rgba(43, 55, 76, 0.48);
  }

  &:focus {
    outline: none;
    border-color: rgba(116, 153, 205, 0.62);
    background: rgba(255, 255, 255, 0.72);
    box-shadow: 0 0 0 3px rgba(145, 183, 232, 0.24);
  }
}

.admin-entry {
  margin-top: 20px;
  text-align: center;

  a {
    color: rgba(38, 50, 70, 0.64);
    font-size: 13px;
    cursor: pointer;
    transition: color 0.2s;

    &:hover {
      color: rgba(24, 31, 45, 0.92);
    }
  }
}

.admin-login-form {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding-top: 4px;

  .admin-field {
    display: flex;
    flex-direction: column;
    gap: 6px;

    label {
      font-size: 13px;
      font-weight: 600;
    }
  }
}

.login-btn {
  padding: 14px;
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.86), rgba(218, 234, 255, 0.76));
  color: rgba(25, 37, 57, 0.90);
  border: 1px solid rgba(255, 255, 255, 0.82);
  border-radius: 12px;
  font-size: 16px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s;
  margin-top: 10px;
  backdrop-filter: blur(16px) saturate(120%);
  -webkit-backdrop-filter: blur(16px) saturate(120%);
  box-shadow: 0 10px 24px rgba(72, 91, 123, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.92);
  
  &:hover:not(:disabled) {
    background: linear-gradient(135deg, rgba(255, 255, 255, 0.96), rgba(228, 241, 255, 0.90));
    transform: translateY(-2px);
    box-shadow: 0 14px 30px rgba(72, 91, 123, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.98);
  }
  
  &:disabled {
    opacity: 0.7;
    cursor: not-allowed;
  }
}

@media (max-width: 520px) {
  .login-container {
    justify-content: center;
    padding:
      max(16px, env(safe-area-inset-top))
      12px
      max(16px, env(safe-area-inset-bottom));
    overflow-x: hidden;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    overscroll-behavior-y: contain;
    scroll-padding-block:
      max(16px, env(safe-area-inset-top))
      max(16px, env(safe-area-inset-bottom));
  }

  /*
   * 移动端降级为登录后迷你播放器使用的雾面卡片：
   * 不运行位移折射层，只保留系统模糊、浅色底、细边框与高光。
   */
  .login-liquid-card {
    flex: 0 0 auto;
    width: 100%;
    max-width: 460px;
    background-color: rgba(255, 255, 255, 0.4) !important;
    backdrop-filter: blur(40px) saturate(180%) !important;
    -webkit-backdrop-filter: blur(40px) saturate(180%) !important;
    border: 0.5px solid rgba(255, 255, 255, 0.1);
    box-shadow: 0 2px 15px rgba(0, 0, 0, 0.05);
    transform: translateZ(0);
    -webkit-transform: translateZ(0);
  }

  :deep(.login-liquid-card .liquid-card-effect) {
    display: none !important;
    background-image: none !important;
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
  }

  :deep(.login-liquid-card .liquid-card-tint) {
    --glass-opacity: 0.25 !important;
  }

  .liquid-glass-content {
    padding: 36px 24px;
  }
}

/* 极矮屏幕允许卡片从安全区顶部开始滚动，避免表单被裁切。 */
@media (max-width: 520px) and (max-height: 700px) {
  .login-container {
    justify-content: flex-start;
  }
}

/* iOS 的布局视口在键盘出现后可能仍保持原高度，用运行时状态补足媒体查询。 */
@media (max-width: 520px) {
  .login-container.keyboard-open {
    justify-content: flex-start;
  }
}

/* 老旧 WebView 不支持背景模糊时，使用更实的浅色雾面兜底。 */
@media (max-width: 520px) {
  @supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
    .login-liquid-card {
      background-color: rgba(245, 249, 255, 0.82) !important;
    }
  }
}
</style>
