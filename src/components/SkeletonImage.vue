<template>
  <div class="skeleton-image" :class="{ 'loaded': isLoaded, 'circle': circle }">
    <div v-if="!isLoaded && !missing" class="skeleton-placeholder"></div>
    <!-- 没有封面地址或加载失败：不渲染 img（否则会露出浏览器的破图标和 alt 文字），显示占位图标 -->
    <img
      v-if="!missing"
      :class="{ visible: isLoaded }"
      :src="displaySrc"
      :alt="alt"
      loading="eager"
      decoding="async"
      @load="handleLoad"
      @error="handleError"
      referrerpolicy="no-referrer"
    />
    <div v-if="missing" class="skeleton-error">
      <i class="fa fa-music"></i>
    </div>
  </div>
</template>

<script>
import { thumb } from '../utils/imgThumb';

export default {
  name: 'SkeletonImage',
  props: {
    src: {
      type: String,
      default: ''
    },
    alt: {
      type: String,
      default: ''
    },
    circle: {
      type: Boolean,
      default: false
    },
    // 网易云图床缩略图尺寸(px)；传 0 表示加载原图
    thumbSize: {
      type: Number,
      default: 300
    }
  },
  computed: {
    // 有些数据本身没有封面（如个别网易云榜单 coverImgUrl 为 null），或图片加载失败
    missing() {
      return !this.displaySrc || this.hasError;
    },
    displaySrc() {
      return this.thumbSize > 0 ? thumb(this.src, this.thumbSize) : this.src;
    }
  },
  data() {
    return {
      isLoaded: false,
      hasError: false
    };
  },
  watch: {
    src() {
      // 当 src 变化时重置状态
      this.isLoaded = false;
      this.hasError = false;
    }
  },
  methods: {
    handleLoad() {
      this.isLoaded = true;
      this.hasError = false;
    },
    handleError() {
      this.hasError = true;
      this.isLoaded = true;
    }
  }
};
</script>

<style lang="scss" scoped>
.skeleton-image {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  border-radius: inherit;
  
  &.circle {
    border-radius: 50%;
    
    .skeleton-placeholder {
      border-radius: 50%;
    }
  }
  
  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0;
    transition: opacity 0.3s ease;

    &.visible {
      opacity: 1;
    }
  }
}

.skeleton-placeholder {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background: var(--glass-l2-strong);
  animation: sk-pulse 1.4s ease-in-out infinite;
  overflow: hidden;
  border-radius: inherit;
}

.skeleton-shimmer {
  position: absolute;
  top: 0;
  left: -100%;
  width: 100%;
  height: 100%;
  background: linear-gradient(
    90deg, 
    transparent, 
    rgba(255, 255, 255, 0.4), 
    transparent
  );
  animation: shimmer 1.5s infinite;
}

@keyframes shimmer {
  0% {
    left: -100%;
  }
  100% {
    left: 100%;
  }
}

.skeleton-error {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--glass-l2);
  color: var(--ink-3);
  
  i {
    font-size: 24px;
  }
}

.loaded {
  .skeleton-placeholder {
    opacity: 0;
    transition: opacity 0.3s ease;
  }
}
</style>
