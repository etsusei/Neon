<template>
  <div class="volume-control" :class="{ 'volume-control--fixed': !volumeAdjustable }">
    <div class="volume-control_row">
      <div class="volume-control_speaker">
        <player-icon name="volume" />
      </div>
      <div class="volume-control_bar">
        <div
          class="bar"
          :class="{ 'is-dragging': isDragging }"
          ref="volumeBar"
          @mousedown="startVolumeDrag"
          @click="clickVolume"
        >
          <div class="current-volume" :style="{ width: volumeWidth }"></div>
        </div>
      </div>
      <button
        type="button"
        class="playlist-btn"
        :class="{ 'is-active': queueOpen }"
        :aria-label="$t('player.queue')"
        :aria-expanded="queueOpen ? 'true' : 'false'"
        @click="$emit('open-playlist', $event.currentTarget)"
      >
        <player-icon name="queue" />
      </button>
    </div>
  </div>
</template>

<script>
import PlayerIcon from './PlayerIcon.vue'

// 网页能不能调音量：iOS / iPadOS 的浏览器忽略 audio.volume（只能用实体音量键）。
// 按设备能力判断是否显示音量条，而不是按屏幕宽度（宽度判断会把小屏笔记本的音量条也藏掉）。
// - iPhone / iPod：UA 里能直接认出来
// - iPad：桌面版 Safari 的 UA 冒充 Mac，而且 volume 写进去能读回来（但实际无效），
//   只能靠"自称 Mac 却有多点触控"认出来（Mac 没有触屏）
// - 其他设备再用写入读回检测兜底（老版本 iOS 读回恒为 1）
const IS_APPLE_TOUCH = typeof navigator !== 'undefined' && (
  /iPhone|iPod|iPad/.test(navigator.userAgent) ||
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
)
const VOLUME_ADJUSTABLE = !IS_APPLE_TOUCH && (() => {
  try {
    const probe = new Audio()
    probe.volume = 0.5
    return Math.abs(probe.volume - 0.5) < 0.01
  } catch (e) {
    return true
  }
})()

export default {
  name: 'PlayerVolume',
  components: { PlayerIcon },
  props: {
    volumeWidth: {
      type: String,
      default: '0%'
    },
    queueOpen: {
      type: Boolean,
      default: false
    }
  },
  emits: ['set-volume-percentage', 'open-playlist'],
  data() {
    return {
      isDragging: false,
      volumeAdjustable: VOLUME_ADJUSTABLE
    };
  },
  beforeUnmount() {
    document.removeEventListener('mousemove', this.handleVolumeDrag);
    document.removeEventListener('mouseup', this.stopVolumeDrag);
  },
  methods: {
    getPercentage(event) {
      const rect = this.$refs.volumeBar.getBoundingClientRect();
      return Math.min(100, Math.max(0, ((event.clientX - rect.left) / rect.width) * 100));
    },
    clickVolume(event) {
      if (!this.isDragging) {
        this.$emit('set-volume-percentage', this.getPercentage(event));
      }
    },
    startVolumeDrag(event) {
      event.preventDefault();
      this.isDragging = true;
      this.$emit('set-volume-percentage', this.getPercentage(event));
      document.addEventListener('mousemove', this.handleVolumeDrag);
      document.addEventListener('mouseup', this.stopVolumeDrag);
    },
    handleVolumeDrag(event) {
      if (this.isDragging) {
        this.$emit('set-volume-percentage', this.getPercentage(event));
      }
    },
    stopVolumeDrag() {
      this.isDragging = false;
      document.removeEventListener('mousemove', this.handleVolumeDrag);
      document.removeEventListener('mouseup', this.stopVolumeDrag);
    }
  }
};
</script>

<style scoped>
.playlist-btn {
  appearance: none;
  -webkit-appearance: none;
  padding: 0;
  border: 0;
  background: transparent;
  font-family: inherit;
  cursor: pointer;
}
</style>
