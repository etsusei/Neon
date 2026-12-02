<template>
  <div class="app-container" :class="{ 'immersive-mode': isImmersiveMode, 'dark-mode': isDarkMode }">
    <div
      class="app-header"
      :style="{
        opacity: (isImmersiveMode || isPlayerExpanded) ? 0 : 1,
        transition: 'opacity 0.5s ease',
        pointerEvents: (isImmersiveMode || isPlayerExpanded) ? 'none' : 'auto'
      }"
    >
      <div class="app-header-left">
        <i class="fa fa-music" style="font-size: 24px"></i>
        <p class="app-name">Neon</p>
        <div class="search-wrapper">
          <liquid-card border-radius="20px">
            <div class="search-inner">
              <input
                class="search-input"
                v-model="search"
                type="text"
                placeholder="Search"
                @keyup.enter="searchClick"
              />
              <svg
                @click="searchClick"
                xmlns="http://www.w3.org/2000/svg"
                width="20"
                height="20"
                fill="none"
                stroke="currentColor"
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                class="feather feather-search"
                viewBox="0 0 24 24"
              >
                <defs></defs>
                <circle cx="11" cy="11" r="8"></circle>
                <path d="M21 21l-4.35-4.35"></path>
              </svg>
            </div>
          </liquid-card>
        </div>
      </div>

      <div class="app-header-right">
        <button class="dark-mode-toggle" @click="$emit('toggle-dark-mode')" title="Toggle dark mode">
          <i class="fa" :class="isDarkMode ? 'fa-sun-o' : 'fa-moon-o'"></i>
        </button>
        <router-link :to="{ name: 'Settings' }" class="profile-btn">
          <img
            src="https://img0.baidu.com/it/u=3522288622,363838562&fm=253&fmt=auto&app=138&f=JPEG?w=537&h=269"
            loading="lazy"
            decoding="async"
            referrerpolicy="no-referrer"
            alt="Profile"
          />
          <span>{{ displayUsername }}</span>
        </router-link>
      </div>
    </div>

    <div
      class="app-content"
      :style="{
        opacity: (isImmersiveMode || isPlayerExpanded) ? 0 : 1,
        transition: 'opacity 0.5s ease',
        pointerEvents: (isImmersiveMode || isPlayerExpanded) ? 'none' : 'auto'
      }"
    >
      <!-- 侧栏：主页 / 搜索 / 收藏，中间是返回键，底部是深色模式和头像（设置）。
           有侧栏的宽度下顶栏整条隐藏（见 layout.scss），这些入口都在这里 -->
      <div class="app-sidebar">
        <router-link :to="{ name: 'Home' }" class="app-sidebar-link" title="主页">
          <i class="fa fa-home" style="font-size: 24px"></i>
        </router-link>
        <router-link
          :to="{ name: 'Search', params: { keyword: ' ' } }"
          class="app-sidebar-link"
          :class="{ 'is-active': $route.name === 'Search' }"
          title="搜索"
        >
          <i class="fa fa-search" style="font-size: 22px"></i>
        </router-link>
        <router-link :to="{ name: 'MyPlaylists' }" class="app-sidebar-link" title="我的歌单">
          <i class="fa fa-heart" style="font-size: 24px"></i>
        </router-link>
        <div class="back-warpper">
          <liquid-card class="liquid-back" @click="safeGoBack" :hover-effect="true">
            <div class="liquid-back-content">
              <i class="fa fa-angle-left"></i>
            </div>
          </liquid-card>
        </div>
        <button type="button" class="app-sidebar-link sidebar-btn" @click="$emit('toggle-dark-mode')" :title="isDarkMode ? '切换到浅色模式' : '切换到深色模式'">
          <i class="fa" :class="isDarkMode ? 'fa-sun-o' : 'fa-moon-o'" style="font-size: 21px"></i>
        </button>
        <router-link :to="{ name: 'Settings' }" class="app-sidebar-link sidebar-avatar" title="设置">
          <img
            src="https://img0.baidu.com/it/u=3522288622,363838562&fm=253&fmt=auto&app=138&f=JPEG?w=537&h=269"
            loading="lazy"
            decoding="async"
            referrerpolicy="no-referrer"
            alt="设置"
          />
        </router-link>
      </div>

      <div class="projects-section">
        <liquid-card border-radius="32px">
          <div
            ref="pageScroller"
            class="projects-section-content"
            :class="{ 'fade-top': fadeTop, 'fade-bottom': fadeBottom }"
            @scroll.passive="updateScrollFade"
          >
            <div class="projects-section-header">
              <p>{{ $route.name }}</p>
              <p class="time">{{ dateToday }}</p>
            </div>
            <div class="projects-section-pages">
              <transition name="fade">
                <router-view></router-view>
              </transition>
            </div>
          </div>
        </liquid-card>
      </div>

      <div class="messages-section">
        <liquid-card border-radius="30px">
          <div class="messages-section-content">
            <div class="projects-section-header">
              <p>Lyrics</p>
            </div>
            <div class="messages">
              <lyric-display />
            </div>
          </div>
        </liquid-card>
      </div>
    </div>

    <music-player />
    <!-- 移动端底部导航（桌面端由 CSS 隐藏） -->
    <bottom-nav
      class="mobile-bottom-nav"
      :style="{
        opacity: isPlayerExpanded ? 0 : 1,
        transition: 'opacity 0.35s ease',
        pointerEvents: isPlayerExpanded ? 'none' : 'auto'
      }"
    />
  </div>
</template>

<script>
import MusicPlayer from './MusicPlayer.vue';
import LyricDisplay from './LyricDisplay.vue';
import LiquidCard from './LiquidCard.vue';
import BottomNav from './BottomNav.vue';
import { isLiquidGlassSupported } from '../utils/liquidGlass';

export default {
  name: 'AppMainLayout',
  components: {
    MusicPlayer,
    LyricDisplay,
    LiquidCard,
    BottomNav
  },
  props: {
    isImmersiveMode: {
      type: Boolean,
      default: false
    },
    isDarkMode: {
      type: Boolean,
      default: false
    },
    dateToday: {
      type: String,
      default: ''
    },
    displayUsername: {
      type: String,
      default: 'User'
    }
  },
  emits: ['toggle-dark-mode'],
  data() {
    return {
      search: '',
      // 内容区上下边缘的渐隐：只在那一侧还有被裁掉的内容时出现（顶部未滚动时标题不被淡掉）
      fadeTop: false,
      fadeBottom: false
    };
  },
  computed: {
    isPlayerExpanded() {
      return this.$store.state.isPlayerExpanded;
    }
  },
  // 主界面是固定的应用壳：根元素不允许滚动、也不要弹性回弹（Mac 触控板往下拉时整页内容会被拉动，
  // 而背景层是固定定位不动，画在背景里的面板玻璃就会和面板错位露馅）。滚动只发生在面板内部
  mounted() {
    // 只在合成器可能开启的浏览器（Chromium）上关整页回弹：那里玻璃画在固定的背景画布里，回弹会错位。
    // iOS/Safari 走 backdrop-filter，回弹不会错位；而且 iOS PWA 冷启动视口算小时要靠划一下（回弹）恢复，
    // 关掉回弹会让底部黑边一直留着
    if (isLiquidGlassSupported()) document.documentElement.classList.add('app-shell');
    // 内容高度会随路由切换、懒加载、图片加载变化，观察内部尺寸变化重新判断渐隐
    const scroller = this.$refs.pageScroller;
    this.fadeObserver = new ResizeObserver(this.updateScrollFade);
    this.fadeObserver.observe(scroller);
    if (scroller.firstElementChild) {
      for (const child of scroller.children) this.fadeObserver.observe(child);
    }
    this.updateScrollFade();
  },
  beforeUnmount() {
    document.documentElement.classList.remove('app-shell');
    this.fadeObserver?.disconnect();
  },
  methods: {
    searchClick() {
      if (!this.search) return;
      this.$router.push({ name: 'Search', params: { keyword: this.search } });
    },
    updateScrollFade() {
      const el = this.$refs.pageScroller;
      if (!el) return;
      this.fadeTop = el.scrollTop > 2;
      this.fadeBottom = el.scrollTop + el.clientHeight < el.scrollHeight - 2;
    },
    safeGoBack() {
      if (this.$route.name === 'Home') return;
      if (window.history.length <= 1) {
        this.$router.push({ name: 'Home' });
      } else {
        this.$router.back();
      }
    }
  }
};
</script>
