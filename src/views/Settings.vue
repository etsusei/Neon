<template>
  <div class="settings-page">
    <!-- 用户卡片 -->
    <div class="user-card-wrapper">
      <div class="settings-card glass-l2">
        <div class="user-card-content">
          <div class="avatar-wrapper">
            <div
              class="avatar"
              :style="neteaseProfile && neteaseProfile.avatarUrl
                ? { backgroundImage: `url(${neteaseProfile.avatarUrl})`, backgroundSize: 'cover', backgroundPosition: 'center' }
                : {}"
            >
              <i v-if="!neteaseProfile || !neteaseProfile.avatarUrl" class="fa fa-user"></i>
            </div>
          </div>
          <div class="user-text">
            <h2 class="user-name">{{ neteaseProfile ? neteaseProfile.nickname : userInfo.username }}</h2>
            <p class="user-id" v-if="neteaseProfile">{{ $t('settings.neteaseUid', { uid: neteaseProfile.userId }) }}</p>
            <p class="user-id" v-else>ID {{ userInfo.id }}</p>
          </div>
        </div>
      </div>
    </div>

    <!-- 设置卡片（自建账号才有用户名/密码可改） -->
    <div class="settings-card-wrapper" v-if="hasLocal">
      <div class="settings-card glass-l2">
        <div class="settings-form-content">
          <form @submit.prevent="handleUpdate">
            <div class="form-row">
              <label>{{ $t('settings.newUsername') }}</label>
              <input v-model="newUsername" type="text" :placeholder="$t('settings.keepEmpty')" />
            </div>
            
            <div class="form-row">
              <label>{{ $t('settings.currentPassword') }} <span class="required">*</span></label>
              <input v-model="currentPassword" type="password" :placeholder="$t('settings.verify')" required />
            </div>
            
            <div class="form-row">
              <label>{{ $t('settings.newPassword') }}</label>
              <input v-model="newPassword" type="password" :placeholder="$t('settings.keepEmpty')" />
            </div>
            
            <p v-if="error" class="msg error">{{ error }}</p>
            <p v-if="success" class="msg success">{{ success }}</p>
            
            <button type="submit" class="btn-save neon-btn neon-btn--primary" :disabled="loading">
              {{ loading ? $t('settings.saving') : $t('settings.save') }}
            </button>
          </form>
        </div>
      </div>
    </div>

    <!-- 外观：深色模式（移动端顶栏开关被隐藏，这里是手机上的唯一入口）+ 播放背景样式 -->
    <div class="settings-card-wrapper">
      <div class="settings-card glass-l2">
        <div class="settings-form-content">
          <div class="form-row toggle-row">
            <label>{{ $t('settings.darkMode') }}</label>
            <button
              type="button"
              class="btn-toggle-dark neon-btn neon-btn--secondary"
              :class="{ active: isDarkMode }"
              @click="toggleDarkMode"
            >
              <i class="fa" :class="isDarkMode ? 'fa-sun-o' : 'fa-moon-o'"></i>
              {{ isDarkMode ? $t('settings.on') : $t('settings.off') }}
            </button>
          </div>

          <div class="form-row toggle-row bg-style-row">
            <div class="row-text">
              <label id="bg-style-label">{{ $t('settings.bg') }}</label>
              <p class="row-hint">{{ $t('settings.bgHint.' + bgStyle) }}</p>
            </div>
            <div class="neon-seg" role="radiogroup" aria-labelledby="bg-style-label">
              <button
                v-for="opt in bgStyleOptions"
                :key="opt.value"
                type="button"
                role="radio"
                :aria-checked="bgStyle === opt.value ? 'true' : 'false'"
                :class="{ active: bgStyle === opt.value }"
                @click="setBgStyle(opt.value)"
              >{{ $t(opt.label) }}</button>
            </div>
          </div>

          <div class="form-row toggle-row bg-style-row">
            <div class="row-text">
              <label id="language-label">{{ $t('settings.language') }}</label>
              <p class="row-hint">{{ $t('settings.languageHint') }}</p>
            </div>
            <div class="neon-seg" role="radiogroup" aria-labelledby="language-label">
              <button
                v-for="opt in localeOptions"
                :key="opt.value"
                type="button"
                role="radio"
                :aria-checked="$i18n.locale === opt.value ? 'true' : 'false'"
                :class="{ active: $i18n.locale === opt.value }"
                @click="setLocale(opt.value)"
              >{{ opt.label }}</button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 退出登录 -->
    <button class="btn-logout neon-btn neon-btn--secondary" @click="handleLogout">
      <i class="fa fa-sign-out"></i> {{ $t('settings.logout') }}
    </button>
  </div>
</template>

<script>
import { getCurrentUser, updateProfile } from '../api/userApi'
import { latestRequest } from '../utils/latestRequest'
import { captureSession, isCurrentSession, setLocalSession, setLocalUser, localUser, clearLocalSession } from '../utils/localAuth'
import { getNeteaseProfile, clearNeteaseLogin } from '../utils/neteaseAuth'
import { ElMessage } from 'element-plus/es/components/message'
import { LOCALES, setLocale } from '../i18n'

export default {
  name: 'Settings',
  data() {
    return {
      userInfo: {},
      profileRequest: latestRequest(),
      newUsername: '',
      currentPassword: '',
      newPassword: '',
      loading: false,
      error: '',
      success: '',
      neteaseProfile: null,
      hasLocal: false,
      bgStyleOptions: [
        { value: 'flow', label: 'settings.bg.flow' },
        { value: 'classic', label: 'settings.bg.classic' }
      ],
      // 语言名称各用自己的语言写，切换前后都认得出
      localeOptions: LOCALES
    }
  },
  computed: {
    isDarkMode() {
      return this.$store.state.isDarkMode
    },
    bgStyle() {
      return this.$store.state.bgStyle
    }
  },
  methods: {
    toggleDarkMode() {
      // 与 App.vue 顶栏开关保持同一套持久化逻辑
      this.$store.commit('ToggleDarkMode')
      localStorage.setItem('neon_dark_mode', this.isDarkMode ? '1' : '0')
      document.body.classList.toggle('dark-mode-active', this.isDarkMode)
    },
    setLocale,
    setBgStyle(style) {
      this.$store.commit('SetBgStyle', style)
    },
    async handleUpdate() {
      this.error = ''
      this.success = ''
      
      if (!this.currentPassword) {
        this.error = this.$t('settings.needPassword')
        return
      }
      
      if (this.loading) return
      const session = captureSession()
      this.profileRequest.cancel()
      this.loading = true
      
      try {
        const data = {
          password: this.currentPassword
        }
        
        if (this.newUsername.trim()) {
          data.username = this.newUsername.trim()
        }
        
        if (this.newPassword) {
          data.newPassword = this.newPassword
        }
        
        const res = await updateProfile(data)
        if (!isCurrentSession(session, true)) return
        if (res.data.code === 200) {
          const { token, user } = res.data.data || {}
          this.userInfo = user || { ...this.userInfo, username: data.username || this.userInfo.username }
          if (token) setLocalSession(token, this.userInfo)
          else setLocalUser(this.userInfo)
          this.success = this.$t('settings.updated')
          this.currentPassword = ''
          this.newPassword = ''
          this.newUsername = ''
        } else {
          this.error = res.data.msg || this.$t('settings.updateFailed')
        }
      } catch (err) {
        this.error = err.response?.data?.msg || this.$t('common.networkError')
      } finally {
        this.loading = false
      }
    },
    handleLogout() {
      clearLocalSession()
      clearNeteaseLogin()
      this.$router.push('/login')
      ElMessage.success(this.$t('settings.loggedOut'))
    }
  },
  beforeUnmount() {
    this.profileRequest.cancel()
  },
  async mounted() {
    this.neteaseProfile = getNeteaseProfile()
    const session = captureSession()
    this.hasLocal = !!session.token
    this.userInfo = localUser.value || {}
    if (!this.hasLocal) return
    const signal = this.profileRequest.begin()
    try {
      const res = await getCurrentUser(signal)
      if (!signal.aborted && isCurrentSession(session, true) && res.data.code === 200) {
        this.userInfo = res.data.data
        setLocalUser(this.userInfo)
      }
    } catch (err) {
      if (!signal.aborted) console.warn('获取用户信息失败', err.response?.status)
    }
  }
}
</script>

<style lang="scss" scoped>
/* 页面在 L1 面板里：各张卡片都是 L2 平涂，不再套 LiquidCard */
.settings-page {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  padding: 24px 20px;
  max-width: 500px;
  margin: 0 auto;
  gap: 16px;
  color: var(--ink-1);
  text-align: left;
}

.user-card-wrapper, .settings-card-wrapper {
  width: 100%;
}

.settings-card {
  border-radius: 16px;
}

.user-card-content {
  padding: 20px;
  display: flex;
  align-items: center;
  gap: 16px;
}

.avatar-wrapper {
  flex: none;
}

.avatar {
  width: 64px;
  height: 64px;
  border-radius: 50%;
  background: var(--glass-l2-strong);
  box-shadow: inset 0 0 0 1px var(--hair);
  display: flex;
  align-items: center;
  justify-content: center;

  i {
    font-size: 28px;
    color: var(--ink-2);
  }
}

.user-text {
  min-width: 0;
}

.user-name {
  margin: 0;
  font-size: 18px;
  line-height: 24px;
  font-weight: 500;
  color: var(--ink-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.user-id {
  margin: 2px 0 0;
  font-size: 12px;
  line-height: 16px;
  color: var(--ink-3);
  font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
}

.settings-form-content {
  padding: 20px;
}

.form-row {
  margin-bottom: 16px;

  label {
    display: block;
    margin-bottom: 8px;
    font-size: 13px;
    color: var(--ink-2);

    .required {
      color: var(--ink-3);
      margin-left: 2px;
    }
  }

  input {
    width: 100%;
    height: 40px;
    padding: 0 12px;
    border: 0;
    border-radius: 8px;
    font: inherit;
    font-size: 14px;
    box-sizing: border-box;
    background: var(--glass-l2);
    box-shadow: inset 0 0 0 1px var(--hair);
    color: var(--ink-1);
    transition: background-color 150ms var(--ease), box-shadow 150ms var(--ease);

    &:focus {
      outline: none;
      background: var(--glass-l2-hover);
      box-shadow: inset 0 0 0 1px var(--ink-2);
    }

    &::placeholder {
      color: var(--ink-3);
    }
  }
}

/* 成功/失败是语义色，只用在文字上 */
.msg {
  margin: 0 0 16px;
  font-size: 13px;

  &.error {
    color: var(--negative);
  }

  &.success {
    color: var(--positive);
  }
}

.btn-save {
  width: 100%;
  height: 44px;
  border-radius: 10px;
  font-size: 14px;
}

.btn-logout {
  width: 100%;
  height: 44px;
  border-radius: 10px;
  font-size: 14px;
  gap: 8px;
}

/* 深色模式开关行 */
.toggle-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 0;

  label {
    margin-bottom: 0;
    font-size: 14px;
    color: var(--ink-1);
  }
}

/* 播放背景：与深色模式同一张卡片，上方加一条分隔 */
.bg-style-row {
  gap: 16px;
  margin-top: 16px;
  padding-top: 16px;
  border-top: 1px solid var(--hair);

  .row-text {
    min-width: 0;
  }

  .row-hint {
    margin: 4px 0 0;
    font-size: 12px;
    color: var(--ink-3);
  }

  .neon-seg {
    flex-shrink: 0;
  }
}

.btn-toggle-dark {
  gap: 8px;

  &.active {
    background: var(--glass-l2-strong);
  }
}

/* 移动端：为底部导航和迷你播放条留出空间 */
@media screen and (max-width: 520px) {
  .settings-page {
    padding: 16px 4px 24px;
  }
}
</style>
