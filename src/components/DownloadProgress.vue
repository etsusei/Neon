<template>
  <!-- 直链下载进度：fetch 流式读取时浏览器下载栏不显示进度，自己画一个，弹窗关闭后仍常驻右下角 -->
  <teleport to="body">
    <div class="dl-progress-stack" v-if="activeDownloads.length">
      <div v-for="d in activeDownloads" :key="d.key" class="dl-progress-item">
        <div class="dl-progress-name" :title="d.filename">
          <i class="fa" :class="d.done ? 'fa-check-circle' : 'fa-download'"></i>
          <span>{{ d.filename }}</span>
        </div>
        <div class="dl-progress-bar">
          <div
            class="dl-progress-fill"
            :class="{ indeterminate: d.percent == null && !d.done }"
            :style="{ width: (d.done ? 100 : (d.percent == null ? 100 : d.percent)) + '%' }"
          ></div>
        </div>
        <div class="dl-progress-meta">{{ d.metaText }}</div>
      </div>
    </div>
  </teleport>
</template>

<script>
import { activeDownloads, cancelDownloads } from '../api/downloads'

export default {
  name: 'DownloadProgress',
  setup() { return { activeDownloads } },
  beforeUnmount() { cancelDownloads() }
}
</script>

<!-- 下载进度卡 teleport 到 body，不能用 scoped；L3 浮层 -->
<style lang="scss">
.dl-progress-stack {
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: 300;
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 280px;
  max-width: calc(100vw - 32px);
}

.dl-progress-item {
  padding: 12px;
  border-radius: 12px;
  background: var(--glass-l3);
  backdrop-filter: blur(24px) saturate(1.1);
  -webkit-backdrop-filter: blur(24px) saturate(1.1);
  box-shadow: var(--glass-l3-shadow), inset 0 1px 0 var(--glass-l3-shine), inset 0 0 0 1px var(--hair);
  font-size: 12px;
  color: var(--ink-1);
}

.dl-progress-name {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 8px;
  font-size: 13px;

  i {
    color: var(--ink-3);
    flex-shrink: 0;
  }

  span {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
}

.dl-progress-bar {
  height: 4px;
  border-radius: 2px;
  background: var(--hair);
  overflow: hidden;
}

.dl-progress-fill {
  height: 100%;
  border-radius: 2px;
  background: var(--ink-1);
  transition: width 0.25s var(--ease);

  // 拿不到 content-length 时的不确定态：滚动光带
  &.indeterminate {
    background: linear-gradient(90deg, var(--hair), var(--ink-2), var(--hair));
    background-size: 200% 100%;
    animation: dl-indeterminate 1.2s linear infinite;
  }
}

@keyframes dl-indeterminate {
  from { background-position: 200% 0; }
  to { background-position: -200% 0; }
}

.dl-progress-meta {
  margin-top: 6px;
  color: var(--ink-3);
  font-variant-numeric: tabular-nums;
}
</style>
