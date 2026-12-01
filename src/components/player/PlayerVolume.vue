<template>
  <div class="volume-control">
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
        aria-label="播放队列"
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
      isDragging: false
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
