<template>
  <div class="list-search-container" ref="scrollContainer" @scroll="handleScroll">
    <template v-if="loading && result.length === 0">
      <div v-for="n in 8" :key="'sk-' + n" class="cover-warpper is-skeleton" aria-hidden="true">
        <div class="cover sk"></div>
        <div class="name"><span class="sk sk-line sk-name"></span></div>
      </div>
    </template>
    <div class="cover-warpper reveal" v-for="(track, $index) in result" :key="$index">
      <router-link :to="{name:'List',params:{listId:`${track.id}`}}">
        <div class="cover">
          <skeleton-image :src="track.coverImgUrl" alt="playlist cover" />
        </div>
      </router-link>
      <div class="name">{{ track.name }}</div>
    </div>
    <!-- 加载状态 -->
    <div class="load-more-section" v-if="loading || hasMore">
      <div v-if="loading" class="loading-spinner">
        <i class="fa fa-spinner fa-spin"></i>
        <span>{{ $t('common.loading') }}</span>
      </div>
      <div v-else-if="hasMore" class="load-more-hint">
        <span>{{ $t('common.scrollMore') }}</span>
      </div>
    </div>
    <div v-if="!hasMore && result && result.length > 0" class="no-more">
      <span>{{ $t('common.noMore') }}</span>
    </div>
  </div>
</template>

<script>
import SkeletonImage from './SkeletonImage.vue';

export default {
  components: {
    SkeletonImage
  },
  props: {
    result: {
      type: Array,
      default: () => []
    },
    loading: {
      type: Boolean,
      default: false
    },
    hasMore: {
      type: Boolean,
      default: true
    }
  },
  data() {
    return {};
  },
  methods: {
    handleScroll(e) {
      const container = e.target;
      const scrollTop = container.scrollTop;
      const scrollHeight = container.scrollHeight;
      const clientHeight = container.clientHeight;
      
      if (scrollHeight - scrollTop - clientHeight < 100) {
        if (!this.loading && this.hasMore) {
          this.$emit('load-more');
        }
      }
    }
  }
};
</script>

<style lang="scss" scoped>
.list-search-container {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  grid-auto-rows: min-content;
  align-content: start;
  gap: 20px;
  padding: 20px;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden auto;
  /* 底部渐隐，列表在卡片边缘淡出而不是被硬切 */
  -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 12px, #000 calc(100% - 40px), transparent 100%);
  mask-image: linear-gradient(to bottom, transparent 0, #000 12px, #000 calc(100% - 40px), transparent 100%);
}
.list-search-container::-webkit-scrollbar {
  width: 4px;
}
.list-search-container::-webkit-scrollbar-thumb {
  border-radius: 2px;
  background: var(--hair);
}
.list-search-container::-webkit-scrollbar-track {
  border-radius: 10px;
}
.cover-warpper {
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  align-items: center;
  height: auto;
  width: 100%;
}
.cover {
  width: 175px;
  height: 175px;
  border-radius: 20px;
  margin: auto;
  cursor: pointer;
  overflow: hidden;
  position: relative;
}
.cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: all 0.3s ease-in-out;
}
.cover:hover img {
  transform: scale(1.05);
}
.name {
  text-align: center;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  width: 100%;
  max-width: 175px;
  padding: 8px 0;
  font-size: 14px;
  color: var(--ink-1);
}
/* 加载状态样式 */
.load-more-section {
  display: flex;
  justify-content: center;
  align-items: center;
  width: 100%;
  min-height: 200px;
  padding: 20px;
  color: var(--ink-3);
  grid-column: 1 / -1;
}
.loading-spinner {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  i {
    font-size: 16px;
    color: var(--ink-3);
  }
}
.load-more-hint {
  font-size: 12px;
  color: var(--ink-3);
}
.no-more {
  display: flex;
  justify-content: center;
  width: 100%;
  padding: 15px;
  font-size: 12px;
  color: var(--ink-3);
  grid-column: 1 / -1;
}

/* Mobile Optimization: 封面网格转 iOS 风格列表 */
@media screen and (max-width: 520px) {
  .list-search-container {
    display: flex;
    flex-direction: column;
    gap: 0;
    padding: 0;
    overflow-x: hidden;
  }

  .cover-warpper {
    display: grid;
    grid-template-columns: 50px 1fr;
    grid-template-rows: auto;
    gap: 0 12px;
    padding: 8px 12px;
    width: 100%;
    height: auto;
    align-items: center;
    border-bottom: 0.5px solid var(--hair);
    margin: 0;
    background-color: transparent !important;
  }

  .cover-warpper:hover {
    background-color: transparent;
  }

  .cover-warpper > a {
    display: block;
    width: 50px;
    height: 50px;
    grid-column: 1;
  }

  .cover {
    width: 100% !important;
    height: 100% !important;
    aspect-ratio: 1;
    border-radius: 8px;
    margin: 0;
  }

  .cover:hover img {
    transform: none;
  }

  .name {
    grid-column: 2;
    text-align: left;
    font-size: 15px;
    font-weight: 500;
    color: var(--ink-1);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    padding: 0;
    margin: 0;
    width: 100%;
    max-width: 100%;
    line-height: normal;
  }
}
</style>