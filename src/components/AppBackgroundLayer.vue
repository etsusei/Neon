<template>
  <div class="app-background-layer">
    <!-- 流动背景：待机（光谱色）和播放（封面色）是同一块画布、同一套流动，颜色在两者之间平滑过渡 -->
    <cover-flow-background
      ref="flowBackground"
      v-show="!isDarkMode || isPlayerExpanded"
      :cover-image="coverImage"
      :cover-active="flowCoverActive"
      :glass-compositor="glassCompositorOn"
      @glass-failed="glassFailed = true"
      @restored="glassFailed = false"
      @luminance="flowLuminance = $event"
    />

    <!-- 经典色块（设置里可选，three.js）：播放时盖在流动背景上面淡入淡出 -->
    <new-bg-alternative
      v-if="useClassic"
      ref="classicBackground"
      v-show="!isDarkMode || isPlayerExpanded"
      :visible="classicVisible"
      :glass-compositor="glassCompositorOn"
      @glass-failed="glassFailed = true"
      :cover-image="coverImage"
      @ready="applyBackgroundState"
      @palette-ready="classicReady = true"
      @suspended="classicReady = false"
      @render-failed="classicFailed = true"
      :style="{
        opacity: classicVisible ? 1 : 0,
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

// 亮度回差：低于 DARK_BELOW 算暗、高于 LIGHT_ABOVE 才算亮，避免在阈值附近时界面字色来回跳
const DARK_BELOW = 0.42;
const LIGHT_ABOVE = 0.5;
const hysteresis = (wasDark, lum) => (wasDark ? lum <= LIGHT_ABOVE : lum < DARK_BELOW);

export default {
  name: 'AppBackgroundLayer',
  components: {
    // 流动背景（原生 WebGL，很小）同步引入：开屏就要出图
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
      pauseTimer: null,
      // 经典色块第一次拿到封面色板之前不显示，否则会先闪一下默认色
      classicReady: false,
      classicFailed: false,
      flowLuminance: null,
      flowBgIsDark: false,
      classicBgIsDark: false,
      // 合成器初始化失败（WebGL 异常）时退回 backdrop-filter
      glassFailed: false
    };
  },
  computed: {
    bgStyle() {
      return this.$store.state.bgStyle;
    },
    useClassic() {
      return this.bgStyle === 'classic' && !this.classicFailed;
    },
    // 两个背景各自合成同一组玻璃面板，再通过原有的透明度动画切换。失败时一起退回 CSS。
    glassCompositorOn() {
      return !this.glassFailed && isLiquidGlassSupported();
    },
    // 播放中或展开播放器、而且有封面：要显示封面颜色
    wantCover() {
      return Boolean(this.coverImage) && (this.isPlaying || this.isPlayerExpanded);
    },
    flowCoverActive() {
      return !this.useClassic && this.wantCover;
    },
    classicVisible() {
      return this.useClassic && this.wantCover && this.classicReady;
    },
    // 经典色块的亮度由它自己写进 store
    classicLuminance() {
      return this.$store.state.musicBgLuminance;
    },
    // 浅色模式下看得见的背景偏暗：界面换浅色字（body.ui-on-dark-bg，见 liquid-glass.scss）
    uiOnDarkBg() {
      if (this.isDarkMode) return false;
      return this.classicVisible ? this.classicBgIsDark : this.flowBgIsDark;
    }
  },
  watch: {
    isPlaying() {
      this.applyBackgroundState();
    },
    isPlayerExpanded() {
      this.applyBackgroundState();
    },
    isDarkMode() {
      this.applyBackgroundState();
    },
    classicVisible() {
      this.applyBackgroundState();
    },
    bgStyle() {
      // 新挂载的经典色块要重新取色，拿到之前先显示流动背景
      this.classicReady = false;
      this.classicFailed = false;
      this.$nextTick(this.applyBackgroundState);
    },
    flowLuminance(lum) {
      if (lum === null || lum === undefined) return;
      this.flowBgIsDark = hysteresis(this.flowBgIsDark, lum);
      // 沉浸歌词按背景实际亮度选深浅字；经典色块显示时由它自己设置
      if (!this.classicVisible) this.$store.commit('SetLyricDarkMode', lum < 0.58);
    },
    classicLuminance: {
      handler(lum) {
        if (lum === null || lum === undefined) return;
        this.classicBgIsDark = hysteresis(this.classicBgIsDark, lum);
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
    }
  },
  mounted() {
    document.addEventListener('visibilitychange', this.applyBackgroundState);
    this.applyBackgroundState();
  },
  beforeUnmount() {
    glassMode.compositor = false;
    document.body.classList.remove('ui-on-dark-bg');
    clearTimeout(this.pauseTimer);
    document.removeEventListener('visibilitychange', this.applyBackgroundState);
  },
  methods: {
    // 需要显示的背景立刻恢复渲染（恢复时会按当前状态立刻画一帧，不会露出旧帧）；
    // 不再需要的那块等淡出结束（1 秒）再暂停，页面切到后台时立刻暂停
    applyBackgroundState() {
      clearTimeout(this.pauseTimer);
      const hidden = document.hidden;
      const flowNeeded = !hidden && (!this.isDarkMode || this.isPlayerExpanded) && !this.classicVisible;
      const classicNeeded = !hidden && (!this.isDarkMode || this.isPlayerExpanded) && this.classicVisible;
      const flow = this.$refs.flowBackground;
      const classic = this.$refs.classicBackground;
      if (flowNeeded) flow?.resumeRendering();
      if (classicNeeded) classic?.resumeRendering();
      const pauseRest = () => {
        if (!flowNeeded) flow?.pauseRendering();
        if (!classicNeeded) classic?.pauseRendering();
      };
      if (hidden || (this.isDarkMode && !this.isPlayerExpanded)) pauseRest();
      else this.pauseTimer = setTimeout(pauseRest, 1000);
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
</style>
