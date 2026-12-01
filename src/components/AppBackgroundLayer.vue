<template>
  <div class="app-background-layer">
    <div class="app-background-layer__idle">
      <!-- 待机背景：与播放背景同一个流动组件，颜色换成光谱单色系（随时间沿光谱游走） -->
      <cover-flow-background
        ref="idleBackground"
        mode="spectral"
        :visible="!showMusicBackground"
        :glass-compositor="glassCompositorOn"
        @glass-failed="glassFailed = true"
        @luminance="idleLuminance = $event"
        v-show="!isDarkMode"
        :style="{
          opacity: showMusicBackground ? 0 : 1,
          transition: 'opacity 0.8s ease-in-out'
        }"
      />
    </div>

    <!-- 播放背景：默认流动封面，设置里可切回经典色块；换样式时 key 变化，旧的整个卸载释放 WebGL -->
    <component
      :is="musicBackgroundComponent"
      :key="bgStyle"
      ref="musicBackground"
      v-show="!isDarkMode || isPlayerExpanded"
      :visible="showMusicBackground"
      :cover-image="coverImage"
      :glass-compositor="glassCompositorOn"
      @glass-failed="glassFailed = true"
      @ready="applyBackgroundState"
      @palette-ready="musicPaletteReady = true"
      :style="{
        opacity: showMusicBackground ? 1 : 0,
        transition: 'opacity 0.8s ease-in-out'
      }"
    />
  </div>
</template>

<script>
import { defineAsyncComponent } from 'vue';
import CoverFlowBackground from './CoverFlowBackground.vue';
import { isLiquidGlassSupported } from '../utils/liquidGlass';
import { glassMode } from '../utils/glassPanels';


export default {
  name: 'AppBackgroundLayer',
  components: {
    // 流动背景（原生 WebGL，很小）同步引入：待机背景也用它，开屏就要出图
    CoverFlowBackground,
    // 经典色块（NewBgAlternative）依赖 three.js(~600KB)，异步加载，只有在设置里选了它才会加载。
    // 命名分包 bg-classic，并在 vue.config.js 里排除出 prefetch：默认样式下连下载都不会发生
    NewBgAlternative: defineAsyncComponent(() => import(/* webpackChunkName: "bg-classic" */ './NewBgAlternative.vue'))
  },
  props: {
    isPlaying: {
      type: Boolean,
      default: false
    },
    isPlayerExpanded: {
      type: Boolean,
      default: false
    },
    isDarkMode: {
      type: Boolean,
      default: false
    },
    coverImage: {
      type: String,
      default: ''
    }
  },
  data() {
    return {
      renderSwitchTimer: null,
      // 播放背景第一次拿到封面色板之前不切过去，否则会先闪一下默认色
      musicPaletteReady: false,
      // 背景是否算「暗」：带回差，避免亮度在阈值附近时界面字色来回跳
      musicBgIsDark: false,
      // 待机背景的亮度（光谱单色系整体偏暗），同样带回差
      idleLuminance: null,
      idleBgIsDark: false,
      // 合成器初始化失败（WebGL 异常）时退回 backdrop-filter
      glassFailed: false
    };
  },
  computed: {
    // 合成器模式：面板玻璃画进背景画布。只用于默认的流动封面（经典色块是 three.js，仍走 backdrop-filter，
    // 此时空闲背景也不能画面板，否则同一块面板会被折射两次）
    glassCompositorOn() {
      return !this.glassFailed && isLiquidGlassSupported() && this.bgStyle !== 'classic';
    },
    musicBgLuminance() {
      return this.$store.state.musicBgLuminance;
    },
    // 浅色模式下播放背景正在显示、而且画面偏暗：界面换浅色字（body.ui-on-dark-bg，见 liquid-glass.scss）
    uiOnDarkBg() {
      if (this.isDarkMode) return false;
      return this.showMusicBackground ? this.musicBgIsDark : this.idleBgIsDark;
    },
    bgStyle() {
      return this.$store.state.bgStyle;
    },
    musicBackgroundComponent() {
      return this.bgStyle === 'classic' ? 'NewBgAlternative' : 'CoverFlowBackground';
    },
    showMusicBackground() {
      return Boolean(this.coverImage) && this.musicPaletteReady && (this.isPlaying || this.isPlayerExpanded);
    }
  },
  watch: {
    isPlaying() {
      this.scheduleBackgroundSwitch();
    },
    isPlayerExpanded() {
      this.scheduleBackgroundSwitch();
    },
    musicPaletteReady() {
      this.scheduleBackgroundSwitch();
    },
    bgStyle() {
      // 新组件要重新取色，拿到之前先显示空闲背景
      this.musicPaletteReady = false;
    },
    musicBgLuminance: {
      handler(lum) {
        if (lum === null || lum === undefined) return;
        if (this.musicBgIsDark && lum > 0.5) this.musicBgIsDark = false;
        else if (!this.musicBgIsDark && lum < 0.42) this.musicBgIsDark = true;
      },
      immediate: true
    },
    idleLuminance: {
      handler(lum) {
        if (lum === null || lum === undefined) return;
        if (this.idleBgIsDark && lum > 0.5) this.idleBgIsDark = false;
        else if (!this.idleBgIsDark && lum < 0.42) this.idleBgIsDark = true;
      },
      immediate: true
    },
    glassCompositorOn: {
      handler(on) {
        glassMode.compositor = on;
      },
      immediate: true
    },
    uiOnDarkBg: {
      handler(on) {
        document.body.classList.toggle('ui-on-dark-bg', on);
      },
      immediate: true
    },
    isDarkMode() {
      this.applyBackgroundState();
    }
  },
  mounted() {
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.applyBackgroundState();
  },
  beforeUnmount() {
    glassMode.compositor = false;
    document.body.classList.remove('ui-on-dark-bg');
    if (this.renderSwitchTimer) {
      clearTimeout(this.renderSwitchTimer);
    }
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
  },
  methods: {
    scheduleBackgroundSwitch() {
      if (this.isDarkMode && !this.isPlayerExpanded) return;
      if (this.renderSwitchTimer) {
        clearTimeout(this.renderSwitchTimer);
      }
      this.renderSwitchTimer = setTimeout(() => {
        this.applyBackgroundState();
      }, 1000);
    },
    applyBackgroundState() {
      if (document.hidden || (this.isDarkMode && !this.isPlayerExpanded)) {
        this.pauseAll();
        return;
      }

      if (this.showMusicBackground) {
        this.$refs.idleBackground?.pauseRendering();
        this.$refs.musicBackground?.resumeRendering();
      } else {
        this.$refs.musicBackground?.pauseRendering();
        this.$refs.idleBackground?.resumeRendering();
      }
    },
    pauseAll() {
      this.$refs.idleBackground?.pauseRendering();
      this.$refs.musicBackground?.pauseRendering();
    },
    handleVisibilityChange() {
      this.applyBackgroundState();
    }
  }
};
</script>

<style scoped>
.app-background-layer {
  position: fixed;
  /* 向四周出血：iOS PWA 冷启动首帧布局视口会算小/偏移（划一下才恢复），
     背景多铺出安全区+余量，黑边期间露出的也是背景色而不是 body 的黑底 */
  top: calc(-1 * env(safe-area-inset-top, 0px) - 80px);
  bottom: calc(-1 * env(safe-area-inset-bottom, 0px) - 120px);
  left: -20px;
  right: -20px;
  overflow: hidden;
  z-index: -2;
}

.app-background-layer__idle {
  /* absolute 跟随出血后的父级（fixed 会重新相对视口定位，失去出血效果） */
  position: absolute;
  inset: 0;
  overflow: hidden;
  z-index: -2;
}
</style>
