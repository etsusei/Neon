<template>
  <!-- teleport 到 body：祖先的 transform/backdrop-filter 会劫持 fixed 定位 -->
  <teleport to="body">
  <transition name="pp-pop">
    <div
      v-if="show"
      class="playlist-popup-overlay"
      :class="{ 'is-anchored': !!anchorStyle }"
      :style="anchorStyle"
      @click.self="close"
    >
      <div class="playlist-popup" role="dialog" :aria-label="$t('player.nowPlaying')">
        <!-- 液态玻璃四层结构，与其他弹窗保持一致（L3 浮层） -->
        <div class="pp-glass-effect" v-liquid-glass></div>
        <div class="pp-glass-tint"></div>
        <div class="pp-glass-shine"></div>
        <div class="pp-glass-content">
        <div class="popup-header">
          <span class="popup-title">{{ $t('player.nowPlaying') }}</span>
          <span class="popup-count">{{ $t('common.songCount', { n: tracks.length }) }}</span>
          <button type="button" class="popup-close" :aria-label="$t('common.close')" @click="close">
            <player-icon name="close" />
          </button>
        </div>
        <div class="popup-content" ref="content" @scroll.passive="updateWindow">
          <div :style="{ height: start * rowHeight + 'px' }"></div>
          <div
            v-for="(track, offset) in visibleTracks"
            :key="start + offset"
            :class="['popup-item', { 'playing': currentIndex === start + offset }]"
            @click="playTrack(start + offset)"
          >
            <div class="item-index">
              <span
                v-if="currentIndex === start + offset"
                class="item-eq"
                :class="{ 'is-paused': !isPlaying }"
                :aria-label="$t('player.nowPlaying')"
              ><i></i><i></i><i></i></span>
              <span v-else>{{ start + offset + 1 }}</span>
            </div>
            <div
              class="item-cover"
              :style="{ backgroundImage: `url(${track.cover})` }"
            ></div>
            <div class="item-info">
              <div class="item-name" :title="track.name">{{ track.name }}</div>
              <div class="item-artist" :title="track.artist">{{ track.artist }}</div>
            </div>
          </div>
          <div :style="{ height: Math.max(0, tracks.length - start - visibleTracks.length) * rowHeight + 'px' }"></div>
        </div>
        </div>
      </div>
    </div>
  </transition>
  </teleport>
</template>

<script>
import { mapGetters, mapMutations, mapState } from "vuex";
import PlayerIcon from "./player/PlayerIcon.vue";
import { getSongsDetailBatch } from "../api/neteaseApi";
import { latestRequest } from "../utils/latestRequest";

// 桌面端从队列按钮弹出：窗口右边缘离按钮中心 26px，底边离播放条 12px
const ANCHOR_INSET = 26;
const ANCHOR_GAP = 12;
const MOBILE_MAX = 520;

export default {
  name: 'PlaylistPopup',
  components: { PlayerIcon },
  props: {
    show: {
      type: Boolean,
      default: false
    },
    // 触发打开的按钮；没有（手机端展开页）时退回居中弹窗
    anchor: {
      type: Object,
      default: null
    }
  },
  emits: ['close'],
  data() {
    return {
      anchorStyle: null,
      start: 0,
      rowHeight: 50,
      details: latestRequest(),
      detailTimer: null
    };
  },
  computed: {
    visibleTracks() {
      return this.tracks.slice(this.start, this.start + 40);
    },
    ...mapGetters({
      tracks: "tracks",
      currentIndex: "currentTrackIndex"
    }),
    ...mapState({
      isPlaying: state => state.playback.isPlaying
    })
  },
  watch: {
    show(visible) {
      if (visible) {
        this.updatePosition();
        window.addEventListener('resize', this.updatePosition);
        // 弹窗打开时滚动到当前播放歌曲
        this.$nextTick(() => {
          this.scrollToCurrentTrack();
        });
      } else {
        this.cancelDetails();
        window.removeEventListener('resize', this.updatePosition);
      }
    }
  },
  beforeUnmount() {
    this.cancelDetails();
    window.removeEventListener('resize', this.updatePosition);
  },
  methods: {
    ...mapMutations({
      toPlay: "RequestTrackPlayback"
    }),
    updatePosition() {
      const anchor = this.anchor;
      if (!anchor || !anchor.isConnected || window.innerWidth <= MOBILE_MAX) {
        this.anchorStyle = null;
        return;
      }
      const rect = anchor.getBoundingClientRect();
      const bar = anchor.closest('.player-liquid-glass');
      const barTop = bar ? bar.getBoundingClientRect().top : rect.top;
      const right = Math.max(12, window.innerWidth - (rect.left + rect.width / 2) - ANCHOR_INSET);
      this.anchorStyle = {
        '--pp-right': `${Math.round(right)}px`,
        '--pp-bottom': `${Math.round(window.innerHeight - barTop + ANCHOR_GAP)}px`
      };
    },
    playTrack(index) {
      this.toPlay(index);
      // 从播放列表播放，非单次模式
      this.$store.commit('SetSingleTrackPlayback', false);
    },
    close() {
      this.$emit('close');
    },
    scrollToCurrentTrack() {
      const container = this.$refs.content;
      if (!container) return;
      container.scrollTop = Math.max(0, ((this.currentIndex || 0) + 0.5) * this.rowHeight - container.clientHeight / 2);
      this.updateWindow();
    },
    cancelDetails() {
      clearTimeout(this.detailTimer);
      this.details.cancel();
    },
    updateWindow() {
      const container = this.$refs.content;
      if (!container) return;
      this.start = Math.max(0, Math.floor(container.scrollTop / this.rowHeight) - 10);
      this.cancelDetails();
      const ids = this.visibleTracks.filter(track => track.pending).map(track => track.id);
      if (!ids.length) return;
      this.detailTimer = setTimeout(async () => {
        const signal = this.details.begin();
        const songs = await getSongsDetailBatch(ids, signal);
        if (!signal.aborted) this.$store.commit('MergeQueueTracks', songs);
      }, 100);
    }
  }
};
</script>

<style lang="scss" scoped>
/*
 * 颜色全部来自 styles/liquid-glass.scss 的变量（L3 浮层 + 墨色），
 * 暗色由 body.dark-mode-active 上的变量切换，这里不再单独写暗色覆盖。
 */

/* 退回态（手机端 / 没有锚点）：居中偏右 + 轻遮罩 */
.playlist-popup-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.3);
  z-index: 100;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  padding-right: 20px;
  padding-bottom: 85px; // 留出播放器空间
}

/* 桌面端：从队列按钮弹出，不压暗页面，点空白处关闭 */
.playlist-popup-overlay.is-anchored {
  background: transparent;
  align-items: flex-end;
  justify-content: flex-end;
  padding: 0 var(--pp-right) var(--pp-bottom) 0;

  .playlist-popup {
    width: 340px;
    max-height: min(520px, calc(100vh - var(--pp-bottom) - 96px));
    transform-origin: calc(100% - 26px) 100%;
  }
}

.playlist-popup {
  position: relative;
  isolation: isolate;
  width: 320px;
  max-height: calc(100vh - 200px);
  border-radius: 22px;
  display: flex;
  overflow: hidden;
  box-shadow: var(--glass-l3-shadow);
  color: var(--ink-1);
  text-align: left;
}

.pp-glass-effect {
  position: absolute;
  z-index: 0;
  inset: 0;
  pointer-events: none;
  backdrop-filter: blur(24px);
  -webkit-backdrop-filter: blur(24px);
  backdrop-filter: url(#glass-distortion) blur(24px);
  -webkit-backdrop-filter: url(#glass-distortion) blur(24px);
}

.pp-glass-tint {
  position: absolute;
  z-index: 1;
  inset: 0;
  pointer-events: none;
  background-color: var(--glass-l3);
  transition: background-color 0.5s var(--ease);
}

.pp-glass-shine {
  position: absolute;
  z-index: 2;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
  border-radius: inherit;
  box-shadow: inset 0 1px 0 var(--glass-l3-shine), inset 0 0 0 1px var(--hair);
}

.pp-glass-content {
  position: relative;
  z-index: 3;
  display: flex;
  flex-direction: column;
  width: 100%;
  min-height: 0;
}

.popup-header {
  display: flex;
  align-items: baseline;
  padding: 16px 14px 8px 20px;

  .popup-title {
    font-size: 15px;
    font-weight: 600;
    letter-spacing: 0.01em;
  }

  .popup-count {
    font-size: 12px;
    color: var(--ink-3);
    margin-left: 8px;
    font-variant-numeric: tabular-nums;
  }

  .popup-close {
    appearance: none;
    border: 0;
    padding: 0;
    font: inherit;
    align-self: center;
    margin-left: auto;
    width: 28px;
    height: 28px;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    border-radius: 50%;
    font-size: 14px;
    color: var(--ink-2);
    background: var(--glass-l2);
    transition: background-color 150ms var(--ease), color 150ms var(--ease);

    &:hover {
      background: var(--glass-l2-hover);
      color: var(--ink-1);
    }

    &:focus-visible {
      outline: 2px solid var(--ink-1);
      outline-offset: 2px;
    }
  }
}

/* 列表上下边缘渐隐，滚动时不会被硬切 */
.popup-content {
  flex: 1;
  overflow-y: auto;
  padding: 4px 8px 12px;
  -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 10px, #000 calc(100% - 24px), transparent 100%);
  mask-image: linear-gradient(to bottom, transparent 0, #000 10px, #000 calc(100% - 24px), transparent 100%);

  &::-webkit-scrollbar {
    width: 4px;
  }

  &::-webkit-scrollbar-thumb {
    background: var(--hair);
    border-radius: 2px;
  }
}

.popup-item {
  box-sizing: border-box;
  height: 50px;
  display: flex;
  align-items: center;
  padding: 6px 8px;
  border-radius: 10px;
  cursor: pointer;
  transition: background-color 150ms var(--ease);

  &:hover {
    background: var(--glass-l2-hover);
  }

  &.playing {
    background: var(--glass-l2-strong);

    .item-name {
      font-weight: 600;
    }

    .item-index {
      color: var(--ink-1);
    }
  }
}

.item-index {
  width: 26px;
  display: flex;
  justify-content: center;
  font-size: 12px;
  color: var(--ink-3);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}

/* 正在播放：三根跳动的竖条，暂停时停住 */
.item-eq {
  display: inline-flex;
  align-items: flex-end;
  gap: 2px;
  height: 12px;

  i {
    width: 2.5px;
    height: 100%;
    border-radius: 1px;
    background: currentColor;
    transform-origin: bottom;
    animation: pp-eq 0.9s ease-in-out infinite alternate;
  }

  i:nth-child(1) { animation-delay: -0.3s; }
  i:nth-child(2) { animation-delay: -0.6s; }
  i:nth-child(3) { animation-delay: -0.1s; }

  &.is-paused i {
    animation-play-state: paused;
  }
}

@keyframes pp-eq {
  from { transform: scaleY(0.35); }
  to { transform: scaleY(1); }
}

@media (prefers-reduced-motion: reduce) {
  .item-eq i {
    animation: none;
  }

  .item-eq i:nth-child(1) { transform: scaleY(0.6); }
  .item-eq i:nth-child(3) { transform: scaleY(0.4); }
}

.item-cover {
  width: 38px;
  height: 38px;
  border-radius: 7px;
  background-size: cover;
  background-position: center;
  box-shadow: 0 0 0 0.5px var(--hair);
  flex-shrink: 0;
  margin: 0 12px 0 4px;
}

.item-info {
  flex: 1;
  overflow: hidden;
}

.item-name {
  font-size: 13px;
  font-weight: 500;
  color: var(--ink-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.item-artist {
  font-size: 11.5px;
  color: var(--ink-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-top: 2px;
}

/* 动画：遮罩层淡入，窗口从队列按钮方向放大 */
.pp-pop-enter-active,
.pp-pop-leave-active {
  transition: opacity 200ms var(--ease);

  .playlist-popup {
    transition: transform 240ms var(--ease);
  }
}

.pp-pop-enter-from,
.pp-pop-leave-to {
  opacity: 0;

  .playlist-popup {
    transform: translateY(8px) scale(0.96);
  }
}

@media (prefers-reduced-motion: reduce) {
  .pp-pop-enter-from .playlist-popup,
  .pp-pop-leave-to .playlist-popup {
    transform: none;
  }
}
</style>
