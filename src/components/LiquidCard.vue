<template>
  <div class="liquid-card" :class="[customClass, { 'liquid-card--open-bottom': openBottom }]" :style="containerStyle" @click="$emit('click', $event)">
    <!-- 玻璃层：由 attachGlass() 挂载。合成器模式下折射画在背景画布里，这里只挂边缘高光；
         否则挂 backdrop-filter。面板背后只有平滑的背景，色差几乎看不出来却要把位移算三遍，面板一律关掉（弹窗保留） -->
    <div class="liquid-card-effect" ref="effect" :style="effectStyle"></div>
    <div class="liquid-card-tint" :class="{ 'liquid-card-tint--custom': tintOpacity !== undefined }" :style="tintStyle"></div>
    <div class="liquid-card-shine" :style="shineStyle"></div>
    <div class="liquid-card-content">
      <slot></slot>
    </div>
  </div>
</template>

<script>
import { attachLiquidGlass, isLiquidGlassSupported } from '../utils/liquidGlass';
import { glassMode, registerGlassPanel } from '../utils/glassPanels';

export default {
  name: 'LiquidCard',
  // 必须声明：否则父组件的 @click 既会透传成根元素的原生监听、又会收到这里 $emit 的 click，点一次触发两次
  // （返回键会连退两页）
  emits: ['click'],
  props: {
    // Custom class for external styling overrides
    customClass: {
      type: String,
      default: ''
    },
    // Border radius (default 32px)
    borderRadius: {
      type: String,
      default: '32px'
    },
    // 自定义白色 tint 透明度；不传时用 L1 面板的 --glass-l1（亮/暗自动切换）
    tintOpacity: {
      type: Number,
      default: undefined
    },
    // Enable hover scaling effect
    hoverEffect: {
      type: Boolean,
      default: false
    },
    // Disable distortion effect
    noDistortion: {
      type: Boolean,
      default: false
    },
    // Allow content to overflow (e.g. for popping out images)
    overflowVisible: {
      type: Boolean,
      default: false
    },
    // 贴着屏幕边的边（如 'bottom'）：折射/缘光不在这条边上生成，高光描边也去掉
    openEdges: {
      type: String,
      default: ''
    }
  },
  computed: {
    compositorMode() {
      return glassMode.compositor;
    },
    openBottom() {
      return this.openEdges.split(/[\s,]+/).includes('bottom');
    },
    containerStyle() {
      return {
        borderRadius: this.borderRadius,
        overflow: this.overflowVisible ? 'visible' : 'hidden'
      };
    },
    effectStyle() {
      // 物理折射引擎(v-liquid-glass 指令)可用时由它设置 backdrop-filter；
      // 这里只在引擎不可用(非 Chromium)时输出旧的噪声滤镜作降级
      if (this.noDistortion || isLiquidGlassSupported()) {
        return {
          borderRadius: this.borderRadius
        };
      }
      return {
        borderRadius: this.borderRadius,
        backdropFilter: 'url(#glass-distortion)',
        WebkitBackdropFilter: 'url(#glass-distortion)'
      };
    },
    tintStyle() {
      return {
        borderRadius: this.borderRadius,
        /* If prop is provided, override global variable locally */
        '--glass-opacity': this.tintOpacity !== undefined ? this.tintOpacity : undefined
      };
    },
    shineStyle() {
      return {
        borderRadius: this.borderRadius
      };
    }
  },
  watch: {
    compositorMode() {
      this.attachGlass();
    },
    noDistortion() {
      this.attachGlass();
    }
  },
  mounted() {
    this.attachGlass();
  },
  beforeUnmount() {
    this.detachGlass();
  },
  methods: {
    attachGlass() {
      this.detachGlass();
      if (this.noDistortion) return;
      const el = this.$refs.effect;
      const compositor = this.compositorMode;
      this.detachFx = attachLiquidGlass(el, { open: this.openEdges, chromaticAberration: 0, specularOnly: compositor });
      if (compositor) this.unregisterPanel = registerGlassPanel(el, { open: this.openEdges });
    },
    detachGlass() {
      if (this.detachFx) this.detachFx();
      if (this.unregisterPanel) this.unregisterPanel();
      this.detachFx = null;
      this.unregisterPanel = null;
    }
  }
};
</script>

<style scoped>
.liquid-card {
  position: relative;
  /* Ensure stacking context is handled correctly */
  isolation: isolate; 
  /* Clipping for correct border radius relative to backdrop, unless overridden */
  /* overflow: hidden; - Moved to inline style via prop */
  width: 100%;
  height: 100%;
  /* No default background opacity to avoid stacking issues */
}

/* Effect Layer (The Distortion) */
.liquid-card-effect {
  position: absolute;
  z-index: 0;
  inset: 0;
  /* backdrop-filter: url(#glass-distortion); Moved to inline style via prop */
  /* -webkit-backdrop-filter: url(#glass-distortion); Moved to inline style via prop */
  pointer-events: none;
}

/* Tint Layer：默认是 L1 面板层，见 styles/liquid-glass.scss */
.liquid-card-tint {
  z-index: 1;
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-color: var(--glass-l1);
  transition: background-color 0.5s var(--ease);
}

.liquid-card-tint--custom {
  background-color: rgba(255, 255, 255, var(--glass-opacity));
}

/* Shine Layer (Highlight Borders) */
.liquid-card-shine {
  position: absolute;
  inset: 0;
  z-index: 2;
  overflow: hidden;
  pointer-events: none;
  box-shadow:
    inset 2px 2px 1px 0 var(--glass-l1-shine),
    inset -1px -1px 1px 1px var(--glass-l1-shine);
}

/* 底边贴屏幕：只保留左上和右侧的高光，不画底边那条线 */
.liquid-card--open-bottom > .liquid-card-shine {
  box-shadow:
    inset 2px 2px 1px 0 var(--glass-l1-shine),
    inset -1px 0 1px 0 var(--glass-l1-shine);
}

/* Content Layer (The actual content) */
.liquid-card-content {
  position: relative; /* Relative to maintain flow if needed, or absolute if filling */
  z-index: 3;
  width: 100%;
  height: 100%;
  /* Ensure content doesn't get distorted */
}
</style>
