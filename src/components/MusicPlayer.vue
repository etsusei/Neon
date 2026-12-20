<template>
  <div class="playerwarper" :class="{ 'is-expanded': isPlayerExpanded }">
    <!-- 展开态顶部：下拉收起指示条 + 播放队列按钮（仅移动端展开时渲染） -->
    <button v-if="isPlayerExpanded" type="button" class="collapse-btn" :aria-label="$t('player.collapse')" @click.stop="collapsePlayer">
      <div class="collapse-indicator"></div>
    </button>
    <div v-if="isPlayerExpanded" class="expanded-player-title">{{ $t('player.nowPlaying') }}</div>
    <button v-if="isPlayerExpanded" type="button" class="expanded-queue-btn" :aria-label="$t('player.openQueue')" @click.stop="openPlaylist(null)">
      <player-icon name="queue" />
    </button>

    <div class="musicplayer" @click="togglePlayer">
      <liquid-card
        border-radius="32px 32px 0 0"
        open-edges="bottom"
        custom-class="player-liquid-glass"
        :overflow-visible="true"
        :no-distortion="isPlayerExpanded"
      >
        <div class="musicplayer-content">
          <div class="musicplayer-left">
            <player-track-info
              :track="currentTrack"
              :album-scale="albumScale"
              @toggle-immersive-mode="toggleImmersiveMode"
            />
          </div>
          <div class="musicplayer-middle" @click.stop>
            <player-controls
              :is-playing="wantsPlay"
              :play-mode="playMode"
              :play-mode-title="playModeTitle"
              :bar-width="barWidth"
              :current-time="currentTime"
              :duration="duration"
              @play="play"
              @prev-track="prevTrack"
              @next-track="nextTrack"
              @toggle-play-mode="togglePlayMode"
              @seek-percentage="seekToPercentage"
              @add-to-playlist="openAddToPlaylist"
            />
          </div>
          <div class="musicplayer-right" @click.stop>
            <player-volume
              :volume-width="volumeWidth"
              @set-volume-percentage="setVolumePercentage"
              @open-playlist="openPlaylist"
              :queue-open="showPlaylist"
            />
          </div>
        </div>
      </liquid-card>
    </div>
    <playlist-popup :show="showPlaylist" :anchor="playlistAnchor" @close="showPlaylist = false" />
    <!-- 爱心：把当前播放的歌加入歌单 -->
    <add-to-playlist-popup
      :show="showAddToPlaylist"
      :song="currentTrack"
      @close="showAddToPlaylist = false"
    />
  </div>
</template>
<script>
import { markRaw } from "vue";
import { mapGetters } from "vuex";
import { latestRequest } from "../utils/latestRequest";
import { isNeteaseLoggedIn } from "../utils/neteaseAuth";
import { getSongUrl, getSongsDetailBatch } from "../api/neteaseApi";
import { ElMessage } from "element-plus/es/components/message";
import PlaylistPopup from "./PlaylistPopup.vue";
import AddToPlaylistPopup from "./AddToPlaylistPopup.vue";
import LiquidCard from "./LiquidCard.vue";
import AudioIntensityAnalyzer from "../utils/audioIntensityAnalyzer";
import KickDetector from "../utils/kickDetector";
import { resetAudioPulse } from "../utils/audioPulse";
import PlayerTrackInfo from "./player/PlayerTrackInfo.vue";
import PlayerControls from "./player/PlayerControls.vue";
import PlayerVolume from "./player/PlayerVolume.vue";
import PlayerIcon from "./player/PlayerIcon.vue";
export default {
  components: {
    PlaylistPopup,
    AddToPlaylistPopup,
    LiquidCard,
    PlayerTrackInfo,
    PlayerControls,
    PlayerVolume,
    PlayerIcon
  },
  data() {
    return {
      audio: null,
      barWidth: '0%',
      duration: '00:00',
      currentTime: '00:00',
      volumeWidth: '100%',
      // 播放意图可在取链期间取消。Vuex 的 isPlaying 只由实际音频状态驱动。
      wantsPlay: false,
      loading: false,
      trackRequest: latestRequest(),
      trackSignal: null,
      sourceRequestId: null,
      playAttempt: 0,
      skipTimer: null,
      skipFailedCount: 0,
      autoAdvance: false,
      audioContext: null,
      audioSource: null,
      analyser: null,
      kickAnalyser: null,
      spectrum: null,
      albumScale: 1.0,
      visualizationFrameId: null,
      audioAnalyzer: markRaw(new AudioIntensityAnalyzer()),
      kickDetector: markRaw(new KickDetector()),
      showPlaylist: false,
      playlistAnchor: null,
      showAddToPlaylist: false,
      isIOS: false,
      prefetchedForId: null,
      mediaActions: []
    };
  },
  computed: {
    ...mapGetters(['tracks', 'currentTrackIndex']),
    playback() {
      return this.$store.state.playback;
    },
    requestId() {
      return this.playback.requestId;
    },
    currentTrack() {
      return this.tracks[this.currentTrackIndex] || {};
    },
    isPlayerExpanded() {
      return this.$store.state.isPlayerExpanded;
    },
    playMode() {
      return this.playback.mode;
    },
    isSingleTrackPlayback() {
      return this.playback.isSingleTrack;
    },
    shuffledIndices() {
      return this.playback.shuffledIndices;
    },
    playModeTitle() {
      return this.$t('player.mode.' + this.playMode);
    }
  },
  watch: {
    requestId() {
      this.loadSelected();
    },
    'playback.seekTime'(time) {
      if (time != null) {
        this.seekToTime(time);
        this.$store.commit('SetPlaybackSeekTime', null);
      }
    },
    'currentTrack.cover'() {
      if (this.playback.isPlaying && this.hasCurrentSource()) this.updateMetadata();
    },
    $route() {
      if (this.isPlayerExpanded) this.collapsePlayer();
    }
  },
  methods: {
    openPlaylist(anchor) {
      this.playlistAnchor = anchor ? markRaw(anchor) : null;
      this.showPlaylist = true;
    },
    openAddToPlaylist() {
      if (!this.currentTrack.id) {
        ElMessage.warning(this.$t('player.nothingPlaying'));
        return;
      }
      this.showAddToPlaylist = true;
    },
    hasCurrentSource() {
      return !!this.audio && this.sourceRequestId === this.requestId;
    },
    setActive(active) {
      this.$store.commit('SetPlaybackActive', active);
      if (active) this.startVisualization();
      else this.stopVisualization();
    },
    updateMetadata() {
      this.$store.commit('SetPlaybackCover', this.currentTrack.cover);
      this.updateMediaSessionMetadata();
    },
    play() {
      if (this.wantsPlay) this.pause();
      else this.resume();
    },
    pause() {
      this.wantsPlay = false;
      this.playAttempt++;
      clearTimeout(this.skipTimer);
      this.audio?.pause();
      this.setActive(false);
    },
    async resume() {
      if (!this.audio || !this.currentTrack.id) return;
      this.wantsPlay = true;
      if (this.loading) return;
      if (!this.hasCurrentSource()) return this.loadSelected();
      const attempt = ++this.playAttempt;
      try {
        if (this.audioContext?.state === 'suspended') this.audioContext.resume().catch(() => {});
        await this.audio.play();
      } catch (err) {
        if (attempt !== this.playAttempt || !this.hasCurrentSource() || !this.wantsPlay) return;
        // 被用户或浏览器中断时不要跳到下一首。
        if (err.name === 'NotAllowedError' || err.name === 'AbortError') {
          this.pause();
          if (err.name === 'NotAllowedError') ElMessage.warning(this.$t('player.tapToPlay'));
        } else this.failTrack(this.$t('player.playFailed'));
      }
    },
    async loadSelected() {
      const track = this.currentTrack;
      if (!this.audio || !track.id) return;
      const signal = this.trackRequest.begin();
      this.trackSignal = signal;
      const id = this.requestId;
      this.sourceRequestId = null;
      if (!this.autoAdvance) this.skipFailedCount = 0;
      this.autoAdvance = false;
      this.pause();
      this.audio.removeAttribute('src');
      this.audio.load();
      this.barWidth = '0%';
      this.currentTime = this.duration = '00:00';
      this.$store.commit('SetPlaybackTime', 0);
      this.showAddToPlaylist = false;
      this.wantsPlay = true;
      this.loading = true;
      this.prefetchedForId = null;
      if (this.playMode === 'shuffle' && this.shuffledIndices.length !== this.tracks.length) {
        this.generateShuffledIndices();
      }
      if (this.audioContext?.state === 'suspended') this.audioContext.resume().catch(() => {});
      if (track.pending) {
        // 只补当前位置附近的详情，不阻塞取链或等整张歌单加载。
        const missing = this.tracks.slice(this.currentTrackIndex, this.currentTrackIndex + 25)
          .filter(t => t.pending).map(t => t.id);
        getSongsDetailBatch(missing, signal).then(songs => {
          if (!signal.aborted && id === this.requestId) this.$store.commit('MergeQueueTracks', songs);
        });
      }
      try {
        const { data } = await getSongUrl(track.id, signal);
        if (signal.aborted || id !== this.requestId) return;
        this.loading = false;
        if (!data?.url) {
          if (this.wantsPlay) this.failTrack(data?.msg || this.$t('player.noUrl'), !data?.networkError);
          return;
        }
        this.sourceRequestId = id;
        this.audio.src = data.url;
        if (this.wantsPlay) {
          if (data.playInfo?.trial) ElMessage.warning(this.$t('player.trial'));
          await this.resume();
        }
      } catch {
        if (signal.aborted || id !== this.requestId) return;
        this.loading = false;
        if (this.wantsPlay) this.failTrack(this.$t('common.networkError'), false);
      }
    },
    failTrack(message, skip = true) {
      const id = this.requestId;
      const shouldSkip = skip && this.wantsPlay && !this.isSingleTrackPlayback;
      this.sourceRequestId = null;
      this.pause();
      ElMessage.error(message);
      if (!shouldSkip || ++this.skipFailedCount >= this.tracks.length) {
        if (shouldSkip && this.tracks.length > 1) ElMessage.error(this.$t('player.allFailed'));
        this.skipFailedCount = 0;
        return;
      }
      this.wantsPlay = true;
      this.skipTimer = setTimeout(() => {
        if (this.audio && this.wantsPlay && id === this.requestId) {
          this.autoAdvance = true;
          this.nextTrack();
        }
      }, 500);
    },
    onEnded() {
      if (!this.hasCurrentSource() || !this.audio.ended) return;
      this.setActive(false);
      if (this.isSingleTrackPlayback) {
        this.wantsPlay = false;
      } else if (this.playMode === 'repeat-one' || this.tracks.length === 1) {
        this.audio.currentTime = 0;
        this.resume();
      } else this.nextTrack();
    },
    prevTrack() {
      this.moveTrack(-1);
    },
    nextTrack() {
      this.moveTrack(1);
    },
    moveTrack(direction) {
      const length = this.tracks.length;
      if (!length) return;
      const current = this.currentTrackIndex ?? 0;
      let index = (current + direction + length) % length;
      if (this.playMode === 'shuffle') {
        if (this.shuffledIndices.length !== length || !this.shuffledIndices.includes(current)) {
          this.generateShuffledIndices();
        }
        const position = this.shuffledIndices.indexOf(current);
        if (direction > 0 && position === length - 1 && length > 1) {
          this.generateShuffledIndices();
          index = this.shuffledIndices[1];
        } else index = this.shuffledIndices[(position + direction + length) % length];
      }
      if (this.tracks[index]) this.$store.commit('RequestTrackPlayback', index);
    },
    togglePlayMode() {
      const modes = ['sequence', 'shuffle', 'repeat-one'];
      const mode = modes[(modes.indexOf(this.playMode) + 1) % modes.length];
      this.$store.commit('SetPlaybackMode', mode);
      if (mode === 'shuffle') this.generateShuffledIndices();
    },
    generateShuffledIndices() {
      // 以已选曲目为起点，让每一轮都覆盖队列里的其余歌曲。
      const current = this.currentTrackIndex ?? 0;
      const rest = this.tracks.map((_, i) => i).filter(i => i !== current);
      for (let i = rest.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [rest[i], rest[j]] = [rest[j], rest[i]];
      }
      this.$store.commit('SetShuffledPlaybackOrder', this.tracks.length ? [current, ...rest] : []);
    },
    generateTime() {
      if (!this.hasCurrentSource()) return;
      const { duration, currentTime } = this.audio;
      if (!Number.isFinite(duration) || duration <= 0) return;
      const format = seconds => [Math.floor(seconds / 60), Math.floor(seconds % 60)]
        .map(value => String(value).padStart(2, '0')).join(':');
      this.barWidth = (100 * currentTime / duration) + '%';
      this.duration = format(duration);
      this.currentTime = format(currentTime);
      this.$store.commit('SetPlaybackTime', currentTime);
      this.prefetchNextUrl();
    },
    // 快放完时预取下一首的播放 URL：请求会命中/预热后端 /api/music/url 缓存，
    // 切歌时 getSongUrl 立即返回，接近无缝。结果本身不保存（网易 URL 有时效）。
    prefetchNextUrl() {
      if (this.isSingleTrackPlayback || this.playMode === 'repeat-one') return;
      if (!this.audio || !this.audio.duration || !this.tracks || this.tracks.length < 2) return;
      const remaining = this.audio.duration - this.audio.currentTime;
      if (!(remaining > 0) || remaining > 30) return;
      const curId = this.currentTrack && this.currentTrack.id;
      if (!curId || this.prefetchedForId === curId) return;
      // 个人账号的播放地址不进共享缓存，不发无效的预热请求。
      if (isNeteaseLoggedIn()) return;
      let nextIndex;
      if (this.playMode === 'shuffle') {
        if (this.shuffledIndices.length !== this.tracks.length) return;
        const pos = this.shuffledIndices.indexOf(this.currentTrackIndex);
        // 洗牌序列播到最后一首时会重新洗牌，下一首不可预知，放弃预取
        if (pos === -1 || pos >= this.shuffledIndices.length - 1) return;
        nextIndex = this.shuffledIndices[pos + 1];
      } else {
        nextIndex = this.currentTrackIndex < this.tracks.length - 1 ? this.currentTrackIndex + 1 : 0;
      }
      const next = this.tracks[nextIndex];
      if (!next || !next.id) return;
      this.prefetchedForId = curId;
      getSongUrl(next.id, this.trackSignal).catch(() => {});
    },
    seekToPercentage(percentage) {
      if (!this.hasCurrentSource() || !Number.isFinite(this.audio.duration) || !Number.isFinite(percentage)) return;
      this.audio.currentTime = this.audio.duration * Math.min(100, Math.max(0, percentage)) / 100;
      this.generateTime();
    },
    seekToTime(time) {
      if (!this.hasCurrentSource() || !Number.isFinite(time)) return;
      this.audio.currentTime = Math.max(0, time);
      if (!this.wantsPlay) this.resume();
    },
    setVolumePercentage(value) {
      if (!Number.isFinite(value)) return;
      const percentage = Math.min(100, Math.max(0, value));
      this.volumeWidth = percentage + '%';
      this.audio.volume = Math.pow(percentage / 100, 2);
      localStorage.setItem('neon_volume', String(percentage));
    },
    initialPlayer() {
      const audio = this.audio = markRaw(new Audio());
      audio.crossOrigin = 'anonymous';
      audio.ontimeupdate = audio.onloadedmetadata = this.generateTime;
      audio.onended = this.onEnded;
      audio.onplaying = () => {
        if (!this.hasCurrentSource() || !this.wantsPlay || audio.paused) return;
        this.skipFailedCount = 0;
        this.setActive(true);
        this.updateMetadata();
      };
      audio.onpause = () => {
        if (!this.hasCurrentSource() || !audio.paused || audio.ended || audio.error) return;
        this.wantsPlay = false;
        this.setActive(false);
      };
      audio.onerror = () => {
        if (this.hasCurrentSource() && audio.error) this.failTrack(this.$t('player.playFailed'));
      };
      const volume = parseFloat(localStorage.getItem('neon_volume'));
      if (Number.isFinite(volume)) this.setVolumePercentage(volume);
      // Detect iOS/iPadOS. iPadOS 13+ Safari can report itself as Mac,
      // so touch capability is included in the check.
      const isIPhone = /iPhone|iPod/.test(navigator.userAgent);
      const isIPad = /iPad/.test(navigator.userAgent) ||
                     (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      this.isIOS = isIPhone || isIPad;

      // Avoid AudioContext on iOS so background playback is not interrupted.
      // createMediaElementSource binds the audio element to the context, which
      // can be suspended when Safari moves to the background.
      if (!this.isIOS && (window.AudioContext || window.webkitAudioContext)) {
        try {
          this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
        } catch {
          // 音频上下文不可用时，仍可通过原生音频播放。
          this.setupMediaSession();
          return;
        }
        this.analyser = this.audioContext.createAnalyser();
        this.analyser.fftSize = 1024;
        this.spectrum = new Uint8Array(this.analyser.frequencyBinCount);
        this.audioSource = this.audioContext.createMediaElementSource(this.audio);
        this.audioSource.connect(this.analyser);
        this.analyser.connect(this.audioContext.destination);
        // 底鼓检测专用：并联在同一音源上、不做平滑、频率分辨率更高（约 23Hz/格），不接输出
        this.kickAnalyser = this.audioContext.createAnalyser();
        this.kickAnalyser.fftSize = 2048;
        this.kickAnalyser.smoothingTimeConstant = 0;
        this.audioSource.connect(this.kickAnalyser);
      }
      this.setupMediaSession();
    },
    // Audio Visualization Methods
    analyzeAudio() {
      if (!this.analyser) return;

      this.analyser.getByteFrequencyData(this.spectrum);
      const outputIntensity = this.audioAnalyzer.analyzeFrequencyData(this.spectrum);
      this.kickDetector.update(this.kickAnalyser, this.audioContext.sampleRate);

      // Update album scale
      const minScale = 1.0;
      const maxScale = 1.2;
      this.albumScale = minScale + outputIntensity * (maxScale - minScale);

      // Update audio intensity in Vuex
      if (this.$store.state.audioIntensity !== outputIntensity) {
        this.$store.commit('SetAudioIntensity', outputIntensity);
      }

      // Continue animation loop
      this.visualizationFrameId = requestAnimationFrame(this.analyzeAudio);
    },

    startVisualization() {
      if (!this.visualizationFrameId && this.analyser) {
        this.analyzeAudio();
      }
    },

    stopVisualization() {
      if (this.visualizationFrameId) {
        cancelAnimationFrame(this.visualizationFrameId);
        this.visualizationFrameId = null;
        // Reset scale to default
        this.albumScale = 1.0;
        // Reset audio intensity
        this.$store.commit('SetAudioIntensity', 0.0);
        this.audioAnalyzer.reset();
        this.kickDetector.reset();
        resetAudioPulse();
      }
    },

    toggleImmersiveMode() {
      // 移动端点击封面交给 togglePlayer 冒泡处理（展开/收起全屏播放器）
      if (window.innerWidth <= 520) return;
      this.$store.commit('ToggleImmersiveMode');
    },
    togglePlayer() {
      // 仅移动端：迷你条负责展开；展开态只允许通过顶部收起按钮关闭，避免误触封面。
      if (window.innerWidth <= 520 && !this.isPlayerExpanded) {
        this.$store.commit('SetIsPlayerExpanded', true);
      }
    },
    collapsePlayer() {
      this.$store.commit('SetIsPlayerExpanded', false);
    },

    setupMediaSession() {
      const media = navigator.mediaSession;
      if (!media) return;
      const actions = {
        play: this.resume, pause: this.pause, previoustrack: this.prevTrack, nexttrack: this.nextTrack
      };
      if (!this.isIOS) {
        actions.seekbackward = ({ seekOffset = 10 }) => this.seekToTime(this.audio.currentTime - seekOffset);
        actions.seekforward = ({ seekOffset = 10 }) => this.seekToTime(Math.min(this.audio.currentTime + seekOffset, this.audio.duration || 0));
      }
      for (const [action, handler] of Object.entries(actions)) {
        try {
          media.setActionHandler(action, handler);
          this.mediaActions.push(action);
        } catch { /* 部分浏览器只支持部分系统控制键 */ }
      }
    },
    updateMediaSessionMetadata() {
      if (navigator.mediaSession && window.MediaMetadata && this.currentTrack.id) {
        navigator.mediaSession.metadata = new window.MediaMetadata({
          title: this.currentTrack.name || 'Unknown',
          artist: this.currentTrack.artist || 'Unknown Artist',
          album: this.currentTrack.album || 'Unknown Album',
          artwork: this.currentTrack.cover ? [
            { src: this.currentTrack.cover, sizes: '96x96', type: 'image/jpeg' },
            { src: this.currentTrack.cover, sizes: '128x128', type: 'image/jpeg' },
            { src: this.currentTrack.cover, sizes: '256x256', type: 'image/jpeg' },
            { src: this.currentTrack.cover, sizes: '512x512', type: 'image/jpeg' }
          ] : []
        });
      }
    }
  },
  created() {
    this.initialPlayer();
    if (this.currentTrack.id) this.loadSelected();
  },
  beforeUnmount() {
    this.trackRequest.cancel();
    this.sourceRequestId = null;
    this.pause();
    const audio = this.audio;
    if (audio) {
      audio.ontimeupdate = audio.onloadedmetadata = audio.onended = null;
      audio.onplaying = audio.onpause = audio.onerror = null;
      audio.removeAttribute('src');
      audio.load();
      this.audio = null;
    }
    for (const node of [this.audioSource, this.analyser, this.kickAnalyser]) node?.disconnect();
    this.audioContext?.close().catch(() => {});
    if (navigator.mediaSession) {
      for (const action of this.mediaActions) navigator.mediaSession.setActionHandler(action, null);
      navigator.mediaSession.metadata = null;
    }
    this.$store.commit('ResetPlayback');
  }
};
</script>

<style lang="scss">
.playerwarper {
  overflow: hidden;
  padding: 65px 0px 0 0px;
  bottom: 0px;
  position: fixed;
  display: flex;
  z-index: 10; /* Increased to ensure it's top-most */
  zoom: 1;
  bottom: 0;
  left: 0;
  right: 0;
  height: 105px;
  width: 100%;
}

.musicplayer {
  display: flex;
  flex-direction: row;
  justify-content: center;
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  height: 0;
  width: 100%;
  height: 65px;
  width: 100%;
  height: 65px;
  /* background-color: rgba(255, 255, 255, 0.6); Removed for liquid effect */
  border-top-left-radius: 32px;
  border-top-right-radius: 32px;
  min-width: 0; // Allow responsive shrinking.
}
.musicplayer-content {
  display: flex;
  justify-content: center; /* Restore centering */
  width: 100%;
  height: 100%;
  position: relative;
  z-index: 5;
}
.musicplayer-left {
  display: flex;
  position: absolute;
  height: 100%;
  left: 0px;
}

.album-info {
  display: flex;
  flex-direction: row;
  justify-content: center;
  padding: 0 0 0 85px;
  height: 100%;
  border-top-left-radius: 32px;
}

.player-cover__item {
  background-repeat: no-repeat;
  background-position: center;
  background-size: cover;
  width: 80px;
  height: 80px;
  border-radius: 15px;
  margin-top: -30px;
  position: relative;
  cursor: pointer;
  transition: all 0.3s ease;

  &:hover {
    transform: scale(1.05) !important;
  }

  &:before {
    content: "";
    background: inherit;
    width: 80px;
    height: 80px;
    box-shadow: 0px 10px 40px 0px rgba(76, 70, 124, 0.5);
    display: block;
    z-index: 1;
    position: absolute;
    top: 30px;
    transform: scale(0.9);
    filter: blur(10px);
    opacity: 0.9;
    border-radius: 15px;
  }

  &:after {
    content: "";
    background: inherit;
    width: 80px;
    height: 80px;
    box-shadow: 0px 20px 20px 0px rgba(26, 26, 26, 0.66);
    display: block;
    z-index: 2;
    position: absolute;
    border-radius: 15px;
  }
}

/* Album cover overlay */
.cover-overlay {
  position: absolute;
  top: 0;
  left: 0;
  width: 80px;
  height: 80px;
  border-radius: 15px;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0;
  transition: opacity 0.3s ease;
  z-index: 3;

  i {
    font-size: 32px;
    color: white;
    opacity: 0.9;
  }
}

.player-cover__item:hover .cover-overlay {
  opacity: 1;
}


.album-right {
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 0 10px 0 16px;
  /* 歌名/歌手两行限定同一固定宽度，超长交给跑马灯滚动，不再溢出盖住进度条 */
  width: 280px;
  min-width: 0;
  overflow: hidden;
}

.musicplayer-middle {
  display: flex;
  flex-direction: row;
}

.musicplayer-right {
  display: flex;
  flex-direction: row;
  position: absolute;
  height: 100%;
  right: 0px;
}

.player-controls {
  display: flex;
  flex-direction: column;
  margin-top: -30px;
}

.progress {
  display: flex;
  flex-direction: column;
  padding: 10px 0 0 0;
}

.progress_bar {
  height: 6px;
  width: 100%;
  cursor: pointer;
  background-color: rgba(175, 175, 175, 0.6);
  display: inline-block;
  border-radius: 10px;
}

.progress_current {
  height: inherit;
  width: 0%;
  background-color: rgba(153, 153, 153, 0.6);
  border-radius: 10px;
}

.progress_time,
.progress_duration {
  font-size: 10px;
}

.time {
  display: flex;
  flex-direction: row;
  justify-content: space-between;
  padding: 2px 0 0 0;
}

.volume-control {
  display: flex;
  flex-direction: row;
  justify-content: flex-start;
  padding: 0 180px 0 0;
  border-top-right-radius: 32px;
  height: 100%;
}

.volume-control_row {
  display: flex;
  flex-direction: row;
  justify-content: center;
  margin: auto;
}

.bar {
  height: 6px;
  width: 100px;
  cursor: pointer;
  background-color: rgba(175, 175, 175, 0.6);
  display: inline-block;
  border-radius: 10px;
  margin: auto;
}
.current-volume {
  height: inherit;
  width: 0%;
  background-color: rgba(153, 153, 153, 0.6);
  border-radius: 10px;
}

.volume-control_speaker {
  margin: auto;
  font-size: 18px;
  padding: 0 10px 0 0;
}

.playlist-btn {
  margin: auto;
  font-size: 20px;
  padding: 0 0 0 15px;
  cursor: pointer;
  color: rgba(80, 80, 80, 0.9);
  transition: all 0.2s ease;
  
  &:hover {
    color: rgba(0, 0, 0, 0.9);
  }
}

.track-control {
  display: flex;
  flex-direction: row;
  justify-content: center;
  border-radius: 24px;
  background-color: #ffffff;
  height: 64px;
  width: 280px;
  z-index: 3;
}

.track-control_row {
  display: flex;
  flex-direction: row;
  justify-content: space-between;
  margin-top: auto;
  margin-bottom: auto;
  width: 75%;
  height: 100%;
}

.track-control_icon {
  margin: auto;
  font-size: 24px;
  color: rgba(153, 153, 153, 0.6);
  cursor: pointer;
  transition: all 0.3s ease-in-out;
}
.track-control_icon:hover {
  margin: auto;
  font-size: 24px;
  color: rgba(0, 0, 0, 0.6);
}

.track-control_iconPlay {
  margin: auto;
  font-size: 50px;
  color: rgba(153, 153, 153, 0.6);
  cursor: pointer;
  transition: all 0.3s ease-in-out;
}
.track-control_iconPlay:hover {
  margin: auto;
  font-size: 50px;
  color: rgba(0, 0, 0, 0.6);
}

/*
 * 桌面播放条（方案 A）：控制区收进同一块玻璃里，不再是凸出来的实色块。
 * 层级只靠墨色深浅：播放键是最实的一块（--solid），其余图标次要墨色，悬停变正文墨色。
 * 手机断点（≤520px）有自己的迷你条/展开态样式，这里一律不碰。
 */
@media screen and (min-width: 521px) {
  .playerwarper .musicplayer .player-controls {
    margin-top: 0;
    height: 100%;
    width: clamp(300px, 34vw, 460px);
    justify-content: center;
    gap: 6px;
  }

  .playerwarper .musicplayer .track-control {
    background: transparent;
    width: auto;
    height: 40px;
    justify-content: center;
  }

  .playerwarper .musicplayer .track-control_row {
    width: auto;
    align-items: center;
    gap: 20px;
    margin: 0;
  }

  /*
   * 不用实心圆底：播放 / 上一首 / 下一首直接用大号墨色图标，
   * 收藏和播放模式是次要操作，小一号、浅一档，往两边让开。
   * 悬停统一垫一层玻璃圆。
   */
  .playerwarper .musicplayer .track-control_icon,
  .playerwarper .musicplayer .track-control_icon:hover,
  .playerwarper .musicplayer .track-control_iconPlay,
  .playerwarper .musicplayer .track-control_iconPlay:hover {
    margin: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 50%;
    background: transparent;
    color: var(--ink-1);
    transition: color 150ms var(--ease), background-color 150ms var(--ease), transform 150ms var(--ease);
  }

  .playerwarper .musicplayer .track-control_iconPlay,
  .playerwarper .musicplayer .track-control_iconPlay:hover {
    width: 44px;
    height: 44px;
    font-size: 28px;
  }

  .playerwarper .musicplayer .btn-prev,
  .playerwarper .musicplayer .btn-prev:hover,
  .playerwarper .musicplayer .btn-next,
  .playerwarper .musicplayer .btn-next:hover {
    width: 36px;
    height: 36px;
    font-size: 24px;
  }

  .playerwarper .musicplayer .btn-heart,
  .playerwarper .musicplayer .btn-heart:hover,
  .playerwarper .musicplayer .btn-mode,
  .playerwarper .musicplayer .btn-mode:hover {
    width: 30px;
    height: 30px;
    font-size: 17px;
  }

  .playerwarper .musicplayer .btn-heart,
  .playerwarper .musicplayer .btn-mode {
    color: var(--ink-3);
  }

  /* 带上 :hover 一起写，避免上面 margin: 0 的悬停规则把间距清掉导致整排跳动 */
  .playerwarper .musicplayer .track-control_row .btn-heart,
  .playerwarper .musicplayer .track-control_row .btn-heart:hover {
    margin: 0 14px 0 0;
  }

  .playerwarper .musicplayer .track-control_row .btn-mode,
  .playerwarper .musicplayer .track-control_row .btn-mode:hover {
    margin: 0 0 0 14px;
  }

  .playerwarper .musicplayer .btn-heart:hover,
  .playerwarper .musicplayer .btn-mode:hover,
  .playerwarper .musicplayer .btn-mode.is-active {
    color: var(--ink-1);
  }

  .playerwarper .musicplayer .track-control_icon:hover,
  .playerwarper .musicplayer .track-control_iconPlay:hover {
    background-color: var(--glass-l2);
  }

  .playerwarper .musicplayer .track-control_icon:active,
  .playerwarper .musicplayer .track-control_iconPlay:active {
    transform: scale(0.92);
  }

  .playerwarper .musicplayer .track-control_icon:focus-visible,
  .playerwarper .musicplayer .track-control_iconPlay:focus-visible,
  .playerwarper .musicplayer .progress_bar:focus-visible {
    outline: 2px solid var(--ink-1);
    outline-offset: 2px;
  }

  /* 进度：时间 | 进度条 | 总长 排成一行（结构不变，用 grid 重新排位） */
  .playerwarper .musicplayer .progress {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    column-gap: 10px;
    padding: 0;
  }

  .playerwarper .musicplayer .time {
    display: contents;
  }

  .playerwarper .musicplayer .progress_time,
  .playerwarper .musicplayer .progress_duration {
    grid-row: 1;
    font-size: 10px;
    line-height: 1;
    min-width: 30px;
    color: var(--ink-3);
    font-variant-numeric: tabular-nums;
  }

  .playerwarper .musicplayer .progress_time {
    grid-column: 1;
    text-align: right;
  }

  .playerwarper .musicplayer .progress_duration {
    grid-column: 3;
    text-align: left;
  }

  /*
   * 拖动条（学 Apple Music）：元素本身是一条 18px 高的透明热区，
   * 看得见的轨道是 ::before 画的细线；鼠标进入整块区域（进度那一行 /
   * 音量那一组）时轨道从 4px 变成 8px，拖动中保持粗的状态。
   */
  .playerwarper .musicplayer .progress_bar,
  .playerwarper .musicplayer .bar {
    --track-h: 4px;
    position: relative;
    height: 18px;
    background: transparent;
    box-shadow: none;
    border-radius: 0;
    touch-action: none;
  }

  /* 热区比轨道高，但上下用负边距收回，不把整行撑高 */
  .playerwarper .musicplayer .progress_bar {
    grid-row: 1;
    grid-column: 2;
    margin: -5px 0;
  }

  .playerwarper .musicplayer .progress_bar::before,
  .playerwarper .musicplayer .bar::before {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    top: 50%;
    height: var(--track-h);
    transform: translateY(-50%);
    background-color: var(--hair);
    box-shadow: inset 0 0 0 1px var(--hair);
    border-radius: 999px;
    transition: height 160ms var(--ease);
  }

  .playerwarper .musicplayer .progress_current,
  .playerwarper .musicplayer .current-volume {
    position: absolute;
    left: 0;
    top: 50%;
    max-width: 100%;
    height: var(--track-h);
    transform: translateY(-50%);
    background-color: var(--ink-2);
    border-radius: 999px;
    transition: height 160ms var(--ease), background-color 160ms var(--ease);
  }

  .playerwarper .musicplayer .progress:hover .progress_bar,
  .playerwarper .musicplayer .progress_bar.is-dragging,
  .playerwarper .musicplayer .progress_bar:focus-visible,
  .playerwarper .musicplayer .volume-control_row:hover .bar,
  .playerwarper .musicplayer .bar.is-dragging {
    --track-h: 8px;
  }

  .playerwarper .musicplayer .progress:hover .progress_current,
  .playerwarper .musicplayer .progress_bar.is-dragging .progress_current,
  .playerwarper .musicplayer .volume-control_row:hover .current-volume,
  .playerwarper .musicplayer .bar.is-dragging .current-volume {
    background-color: var(--ink-1);
  }

  .playerwarper .musicplayer .progress:hover .progress_time,
  .playerwarper .musicplayer .progress:hover .progress_duration {
    color: var(--ink-2);
  }

  /* 右侧音量和播放队列按钮用同一套墨色 */
  .playerwarper .musicplayer .volume-control_speaker,
  .playerwarper .musicplayer .playlist-btn {
    color: var(--ink-2);
    font-size: 20px;
    transition: color 150ms var(--ease);
  }

  /* .bar 是 inline-block，会被行高顶得偏上 3px，这里让它垂直居中 */
  .playerwarper .musicplayer .volume-control_bar {
    align-self: center;
    line-height: 0;
  }

  /* 不在这里设 display：1366px 以下音量要靠下面那条规则隐藏 */
  .playerwarper .musicplayer .playlist-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 34px;
    height: 34px;
    margin: auto 0 auto 8px;
    padding: 0;
    border-radius: 50%;
    transition: color 150ms var(--ease), background-color 150ms var(--ease);
  }

  /* 悬停和队列打开时垫一层玻璃，表示弹窗是从这里出来的 */
  .playerwarper .musicplayer .playlist-btn:hover,
  .playerwarper .musicplayer .playlist-btn.is-active {
    color: var(--ink-1);
    background-color: var(--glass-l2);
  }

  .playerwarper .musicplayer .playlist-btn:focus-visible {
    outline: 2px solid var(--ink-1);
    outline-offset: 2px;
  }
}

// 不能调音量的设备（iPhone / iPad，见 PlayerVolume 的 VOLUME_ADJUSTABLE）隐藏音量条，只留播放队列按钮
.volume-control--fixed {
  .volume-control_speaker,
  .volume-control_bar {
    display: none;
  }
}

.volume-control.volume-control--fixed {
  padding: 0 20px 0 0;
}

@media screen and (max-width: 1366px) {
  .musicplayer {
    min-width: 0;
  }
}
</style>
