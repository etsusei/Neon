<template>
  <div>
    <template v-if="isStandalonePage">
      <router-view />
    </template>

    <template v-else>
      <app-background-layer
        :is-playing="isPlaying"
        :is-player-expanded="isPlayerExpanded"
        :is-dark-mode="isDarkMode"
        :cover-image="playbackCoverImage"
      />

      <transition name="lyric-fade">
        <div v-if="isImmersiveMode" class="immersive-lyric">
          <lyric-display :immersive="true" />
        </div>
      </transition>

      <app-main-layout
        :is-immersive-mode="isImmersiveMode"
        :is-dark-mode="isDarkMode"
        :date-today="dateToday"
        :display-username="displayUsername"
        @toggle-dark-mode="toggleDarkMode"
      />
    </template>
  </div>
</template>

<script>
import dayjs from "dayjs";
import { mapState } from 'vuex';
import AppBackgroundLayer from "./components/AppBackgroundLayer.vue";
import AppMainLayout from "./components/AppMainLayout.vue";
import LyricDisplay from "./components/LyricDisplay.vue";
import { refreshLocalSession } from './api/http';
import { getLocalTokenState, localUser, syncLocalUser, decodeLocalToken } from './utils/localAuth';

const AUTH_REFRESH_INTERVAL_MS = 12 * 60 * 60 * 1000;

export default {
  components: {
    AppBackgroundLayer,
    AppMainLayout,
    LyricDisplay
  },
  data() {
    return {
      authRefreshTimer: null
    };
  },
  computed: {
    ...mapState(["isImmersiveMode", "isDarkMode", "isPlayerExpanded"]),
    // 面板右上角日期，格式随界面语言（中文 2026年12月2日 / English 2026,Dec,02）
    dateToday() {
      return dayjs().format(this.$t('date.format'));
    },
    isPlaying() {
      return this.$store.state.playback.isPlaying;
    },
    playbackCoverImage() {
      return this.$store.state.playback.coverImage;
    },
    isStandalonePage() {
      // 首次导航还没完成时 $route 是空的初始路由（path 为 /、没有 name），
      // 直接判断会先渲染一下播放器主布局，再被守卫跳去登录页。
      // 这段时间按地址栏和本地登录态预判，守卫完成后再以真实路由为准。
      if (!this.$route.matched.length) {
        const path = window.location.pathname;
        if (path.startsWith('/login') || path.startsWith('/admin')) return true;
        const hasSession = getLocalTokenState().status === 'valid' || !!localStorage.getItem('netease_cookie');
        return !hasSession;
      }
      // 登录页和管理后台不使用播放器主布局
      return this.$route.name === 'Login' || this.$route.path.startsWith('/admin');
    },
    displayUsername() {
      return localUser.value?.username || 'User';
    }
  },
  mounted() {
    this.applySavedDarkMode();
    this.kickStandaloneViewport();
    this.startLocalSessionRefresh();
    window.addEventListener('storage', this.onSessionChange);
  },
  beforeUnmount() {
    window.removeEventListener('storage', this.onSessionChange);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    if (this.authRefreshTimer) clearInterval(this.authRefreshTimer);
  },
  methods: {
    onSessionChange(event) {
      if (event.key === 'user_info') syncLocalUser();
      if (event.key === 'auth_token') {
        const before = decodeLocalToken(event.oldValue);
        const after = decodeLocalToken(event.newValue);
        if (before && after && before.id === after.id && before.is_admin === after.is_admin) return;
      } else if (event.key !== null && event.key !== 'netease_cookie') return;
      // 其他标签页登出或切换身份，销毁原账号的全部页面和在途操作。
      window.location.reload();
    },
    startLocalSessionRefresh() {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
      this.authRefreshTimer = setInterval(() => {
        if (document.visibilityState === 'visible') this.silentlyRefreshLocalSession();
      }, AUTH_REFRESH_INTERVAL_MS);
    },
    handleVisibilityChange() {
      if (document.visibilityState === 'visible') this.silentlyRefreshLocalSession();
    },
    silentlyRefreshLocalSession() {
      refreshLocalSession().catch(error => {
        // 明确的认证失效由响应拦截器处理；断网/5xx 仅记录，不退出。
        if (!error.response?.data?.auth_code) {
          console.warn('Silent session refresh failed', error.response?.status || error.code)
        }
      });
    },
    kickStandaloneViewport() {
      // iOS PWA 冷启动首帧视口偏小/偏移（页面上划一下才自愈），
      // 启动后做一次 1px 微滚动促使 WKWebView 立即重算视口
      if (!window.navigator.standalone) return;
      setTimeout(() => {
        window.scrollTo(0, 1);
        window.scrollTo(0, 0);
      }, 80);
    },
    applySavedDarkMode() {
      const savedDarkMode = localStorage.getItem('neon_dark_mode');
      if (savedDarkMode === '1' && !this.isDarkMode) {
        this.$store.commit('ToggleDarkMode');
      }
      document.body.classList.toggle('dark-mode-active', this.isDarkMode);
    },
    toggleDarkMode() {
      this.$store.commit('ToggleDarkMode');
      localStorage.setItem('neon_dark_mode', this.isDarkMode ? '1' : '0');
      document.body.classList.toggle('dark-mode-active', this.isDarkMode);
    }
  }
};
</script>

<style lang="scss">
@use "./styles/app.scss";
</style>
