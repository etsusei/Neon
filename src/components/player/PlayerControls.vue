<template>
  <div class="player-controls">
    <div class="track-control">
      <div class="track-control_row">
        <button type="button" class="track-control_icon btn-heart" @click="$emit('add-to-playlist')" :aria-label="$t('player.addToPlaylist')" :title="$t('player.addToPlaylist')">
          <player-icon name="heart" />
        </button>
        <button type="button" class="track-control_icon btn-prev" @click="$emit('prev-track')" :aria-label="$t('player.prev')">
          <player-icon name="prev" />
        </button>
        <button type="button" class="track-control_iconPlay" @click="$emit('play')" :aria-label="isPlaying ? $t('player.pause') : $t('player.play')">
          <player-icon class="play-glyph" :name="isPlaying ? 'pause' : 'play'" />
        </button>
        <button type="button" class="track-control_icon btn-next" @click="$emit('next-track')" :aria-label="$t('player.next')">
          <player-icon name="next" />
        </button>
        <button type="button" class="track-control_icon btn-mode" :class="{ 'is-active': playMode !== 'sequence' }" @click="$emit('toggle-play-mode')" :aria-label="$t('player.mode', { mode: playModeTitle })" :title="playModeTitle">
          <!-- 单曲循环用带“1”的循环图标区分，不再用红色 -->
          <player-icon :name="playMode === 'shuffle' ? 'shuffle' : playMode === 'sequence' ? 'repeat' : 'repeat-one'" />
        </button>
      </div>
    </div>
    <div class="progress">
      <div
        class="progress_bar"
        :class="{ 'is-dragging': isDragging }"
        role="slider"
        tabindex="0"
        :aria-label="$t('player.progress')"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="Math.round(displayPercentage)"
        @pointerdown="startProgressDrag"
        @pointermove="moveProgressDrag"
        @pointerup="finishProgressDrag"
        @pointercancel="cancelProgressDrag"
        @lostpointercapture="finishProgressDrag"
        @keydown="keySeek"
      >
        <div class="progress_current" :style="{ width: displayBarWidth }"></div>
      </div>
      <div class="time">
        <div class="progress_time">{{ displayCurrentTime }}</div>
        <div class="progress_duration">{{ duration }}</div>
      </div>
    </div>
  </div>
</template>

<script>
import PlayerIcon from './PlayerIcon.vue'

export default {
  name: 'PlayerControls',
  components: { PlayerIcon },
  props: {
    isPlaying: {
      type: Boolean,
      default: false
    },
    playMode: {
      type: String,
      default: 'sequence'
    },
    playModeTitle: {
      type: String,
      default: ''
    },
    barWidth: {
      type: String,
      default: '0%'
    },
    currentTime: {
      type: String,
      default: '00:00'
    },
    duration: {
      type: String,
      default: '00:00'
    }
  },
  emits: ['play', 'prev-track', 'next-track', 'toggle-play-mode', 'seek-percentage', 'add-to-playlist'],
  data() {
    return {
      isDragging: false,
      dragPercentage: null
    };
  },
  computed: {
    displayPercentage() {
      if (this.dragPercentage !== null) return this.dragPercentage;
      const parsed = parseFloat(this.barWidth);
      return Number.isFinite(parsed) ? Math.min(100, Math.max(0, parsed)) : 0;
    },
    displayBarWidth() {
      return `${this.displayPercentage}%`;
    },
    displayCurrentTime() {
      if (!this.isDragging) return this.currentTime;
      const durationSeconds = this.parseTime(this.duration);
      if (!durationSeconds) return this.currentTime;
      return this.formatTime(durationSeconds * this.displayPercentage / 100);
    }
  },
  methods: {
    percentageFromEvent(event) {
      const rect = event.currentTarget.getBoundingClientRect();
      if (!rect.width) return 0;
      return Math.min(100, Math.max(0, ((event.clientX - rect.left) / rect.width) * 100));
    },
    startProgressDrag(event) {
      if (event.button !== undefined && event.button !== 0) return;
      event.preventDefault();
      this.isDragging = true;
      this.dragPercentage = this.percentageFromEvent(event);
      if (event.currentTarget.setPointerCapture) {
        event.currentTarget.setPointerCapture(event.pointerId);
      }
    },
    moveProgressDrag(event) {
      if (!this.isDragging) return;
      event.preventDefault();
      this.dragPercentage = this.percentageFromEvent(event);
    },
    finishProgressDrag(event) {
      if (!this.isDragging) return;
      event.preventDefault();
      this.dragPercentage = this.percentageFromEvent(event);
      const percentage = this.dragPercentage;
      this.isDragging = false;
      this.$emit('seek-percentage', percentage);
      this.$nextTick(() => {
        this.dragPercentage = null;
      });
    },
    cancelProgressDrag() {
      this.isDragging = false;
      this.dragPercentage = null;
    },
    keySeek(event) {
      let percentage = this.displayPercentage;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') percentage -= 5;
      else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') percentage += 5;
      else if (event.key === 'Home') percentage = 0;
      else if (event.key === 'End') percentage = 100;
      else return;
      event.preventDefault();
      this.$emit('seek-percentage', Math.min(100, Math.max(0, percentage)));
    },
    parseTime(value) {
      const parts = String(value || '').split(':').map(Number);
      if (parts.some(part => !Number.isFinite(part))) return 0;
      return parts.reduce((total, part) => total * 60 + part, 0);
    },
    formatTime(seconds) {
      const whole = Math.max(0, Math.floor(seconds));
      const minutes = Math.floor(whole / 60);
      const remainder = whole % 60;
      return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
    }
  }
};
</script>

<style scoped>
.track-control_icon,
.track-control_iconPlay {
  appearance: none;
  -webkit-appearance: none;
  padding: 0;
  border: 0;
  background: transparent;
  font-family: inherit;
}
</style>
