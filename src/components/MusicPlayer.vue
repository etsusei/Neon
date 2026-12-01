<template>
  <div class="playerwarper" :class="{ 'is-expanded': isPlayerExpanded }">
    <!-- 展开态顶部：下拉收起指示条 + 播放队列按钮（仅移动端展开时渲染） -->
    <button v-if="isPlayerExpanded" type="button" class="collapse-btn" aria-label="收起播放器" @click.stop="collapsePlayer">
      <div class="collapse-indicator"></div>
    </button>
    <div v-if="isPlayerExpanded" class="expanded-player-title">正在播放</div>
    <button v-if="isPlayerExpanded" type="button" class="expanded-queue-btn" aria-label="打开播放队列" @click.stop="openPlaylist(null)">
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
              :is-playing="isTimerPlaying"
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
import { mapMutations } from "vuex";
import { getSongUrl } from "../api/neteaseApi";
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
      barWidth: "0%",
      duration: "00:00",
      currentTime: "00:00",
      isTimerPlaying: false,
      currentTrack: {},
      currentTrackIndex: 0,
      transitionName: null,
      volumeWidth: "0%",
      skipFailedCount: 0,
      audioContext: null,
      audioSource: null,
      analyser: null,
      kickAnalyser: null,
      // Audio visualization
      albumScale: 1.0,
      visualizationFrameId: null,
      audioAnalyzer: new AudioIntensityAnalyzer(),
      // markRaw：检测器每帧都在改内部数组，不需要响应式
      kickDetector: markRaw(new KickDetector()),
      showPlaylist: false,
      // 打开队列的按钮，供弹窗定位；markRaw 避免把 DOM 元素变成响应式代理
      playlistAnchor: null,
      showAddToPlaylist: false,
      // iOS background playback support
      isIOS: false,
      // 已为哪首歌预取过下一首的 URL（防止 timeupdate 里重复请求）
      prefetchedForId: null
    };
  },
  computed: {
    ...mapGetters(["tracks", "trackChangeRequest"]),
    isPlayerExpanded() {
      return this.$store.state.isPlayerExpanded;
    },
    requestedTrackIndex() {
      return this.trackChangeRequest;
    },
    seekTime() {
      return this.$store.state.playback.seekTime;
    },
    playMode() {
      return this.$store.state.playback.mode;
    },
    isSingleTrackPlayback() {
      return this.$store.state.playback.isSingleTrack;
    },
    shuffledIndices() {
      return this.$store.state.playback.shuffledIndices;
    },
    playModeTitle() {
      const titles = {
        'sequence': 'Sequence',
        'shuffle': 'Shuffle',
        'repeat-one': 'Repeat One'
      };
      return titles[this.playMode] || 'Sequence';
    }
  },
  watch: {
    tracks: {
      handler: function (newtrack, oldtrack) {
        // Reload the active song when the playlist content changes.
        // JSON comparison keeps this tied to actual content changes.
        if (oldtrack && newtrack && JSON.stringify(newtrack) !== JSON.stringify(oldtrack)) {
          // Wait for the store index update before jumping.
          this.$nextTick(() => {
            this.jumpToClick();
          });
        }
      },
      deep: true,
      immediate: false
    },
    requestedTrackIndex: {
      handler: function (newindex) {
        if (newindex !== undefined && newindex !== null) {
          if (this.isTimerPlaying == true) {
            this.audio.pause();
            this.isTimerPlaying = false;
          }
          this.jumpToClick();
        }
      },
      deep: true,
      immediate: true,
    },
    seekTime(time) {
      if (time !== null && time !== undefined) {
        this.seekToTime(time);
        // Reset seekTime after consuming it.
        this.$store.commit('SetPlaybackSeekTime', null);
      }
    },
    // 路由跳转时收起移动端全屏播放器，避免遮挡新页面
    $route() {
      if (this.isPlayerExpanded) {
        this.$store.commit('SetIsPlayerExpanded', false);
      }
    }
  },
  methods: {
    ...mapMutations({ setCurrentTrackIndex: "SetCurrentTrackIndex" }),
    openPlaylist(anchor) {
      this.playlistAnchor = anchor ? markRaw(anchor) : null;
      this.showPlaylist = true;
    },
    play() {
      if (this.audio.paused) {
        this.audio.play();
        this.isTimerPlaying = true;
        this.$store.commit('SetPlaybackActive', true);
        this.startVisualization();
        if (this.audioContext && this.audioContext.state === "suspended") {
          this.audioContext.resume();
        }
      } else {
        this.audio.pause();
        this.isTimerPlaying = false;
        this.$store.commit('SetPlaybackActive', false);
        this.stopVisualization();
      }
    },
    generateTime() {
      let width = (100 / this.audio.duration) * this.audio.currentTime;
      this.barWidth = width + "%";
      let durmin = Math.floor(this.audio.duration / 60);
      let dursec = Math.floor(this.audio.duration - durmin * 60);
      let curmin = Math.floor(this.audio.currentTime / 60);
      let cursec = Math.floor(this.audio.currentTime - curmin * 60);
      if (durmin < 10) {
        durmin = "0" + durmin;
      }
      if (dursec < 10) {
        dursec = "0" + dursec;
      }
      if (curmin < 10) {
        curmin = "0" + curmin;
      }
      if (cursec < 10) {
        cursec = "0" + cursec;
      }
      this.duration = durmin + ":" + dursec;
      this.currentTime = curmin + ":" + cursec;
      // Sync current time to the store for lyrics.
      this.$store.commit('SetPlaybackTime', this.audio.currentTime);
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
      let nextIndex;
      if (this.playMode === 'shuffle' && this.shuffledIndices && this.shuffledIndices.length === this.tracks.length) {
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
      getSongUrl(next.id).catch(() => {});
    },
    seekToPercentage(percentage) {
      if (!this.audio || !Number.isFinite(this.audio.duration) || this.audio.duration <= 0) return;
      const wasPlaying = this.isTimerPlaying && !this.audio.paused;
      let maxduration = this.audio.duration;
      if (percentage > 100) {
        percentage = 100;
      }
      if (percentage < 0) {
        percentage = 0;
      }
      this.barWidth = percentage + "%";
      this.audio.currentTime = (maxduration * percentage) / 100;
      this.generateTime();
      if (wasPlaying) {
        this.audio.play().catch(() => {
          this.isTimerPlaying = false;
          this.$store.commit('SetPlaybackActive', false);
        });
      }
    },
    generateVolume() {
      // Convert audio volume back to slider percentage (inverse of logarithmic curve)
      // audio.volume = (percentage/100)^2, so percentage = sqrt(audio.volume) * 100
      let width = Math.sqrt(this.audio.volume) * 100;
      this.volumeWidth = width + "%";
    },
    setVolumePercentage(percentage) {
      if (percentage > 100) {
        percentage = 100;
      }
      if (percentage < 0) {
        percentage = 0;
      }
      this.volumeWidth = percentage + "%";
      // Logarithmic curve for natural audio perception
      // Squaring the percentage gives a more natural feel
      this.audio.volume = Math.pow(percentage / 100, 2);
      // Persist to localStorage
      localStorage.setItem('neon_volume', percentage.toString());
    },
    jumpToClick() {
      this.currentTrackIndex = this.requestedTrackIndex;
      this.currentTrack = this.tracks[this.currentTrackIndex];
      this.setCurrentTrackIndex(this.currentTrackIndex);
      this.isTimerPlaying = true;
      this.refreshPlayer();
    },
    prevTrack() {
      this.transitionName = "scale-in";
      this.isShowCover = false;
      
      if (this.playMode === 'shuffle' && this.shuffledIndices.length > 0) {
        // Shuffle mode: move to the previous item in the shuffled order.
        const shufflePos = this.shuffledIndices.indexOf(this.currentTrackIndex);
        if (shufflePos > 0) {
          this.currentTrackIndex = this.shuffledIndices[shufflePos - 1];
        } else {
          this.currentTrackIndex = this.shuffledIndices[this.shuffledIndices.length - 1];
        }
      } else {
        // Sequence or repeat-one mode: move to the previous track normally.
        if (this.currentTrackIndex > 0) {
          this.currentTrackIndex--;
        } else {
          this.currentTrackIndex = this.tracks.length - 1;
        }
      }
      
      this.currentTrack = this.tracks[this.currentTrackIndex];
      this.setCurrentTrackIndex(this.currentTrackIndex);
    },
    nextTrack() {
      this.transitionName = "sacle-out";
      this.isShowCover = false;
      
      if (this.playMode === 'shuffle') {
        // Shuffle mode.
        // Regenerate the order if it is missing or stale.
        if (!this.shuffledIndices || this.shuffledIndices.length === 0 || 
            this.shuffledIndices.length !== this.tracks.length) {
          this.generateShuffledIndices();
        }
        
        const shufflePos = this.shuffledIndices.indexOf(this.currentTrackIndex);
        
        if (shufflePos === -1) {
          // Current index is not in the shuffled list; start from the top.
          this.currentTrackIndex = this.shuffledIndices[0];
        } else if (shufflePos < this.shuffledIndices.length - 1) {
          // Continue through the shuffled list.
          this.currentTrackIndex = this.shuffledIndices[shufflePos + 1];
        } else {
          // Re-shuffle after reaching the end.
          this.generateShuffledIndices();
          this.currentTrackIndex = this.shuffledIndices[0];
        }
      } else {
        // Sequence or repeat-one mode: move to the next track normally.
        if (this.currentTrackIndex < this.tracks.length - 1) {
          this.currentTrackIndex++;
        } else {
          this.currentTrackIndex = 0;
        }
      }
      
      this.currentTrack = this.tracks[this.currentTrackIndex];
      this.setCurrentTrackIndex(this.currentTrackIndex);
    },

    handlePlayerLogic() {
      this.barWidth = "0%";
      this.audio.currentTime = 0;
      this.audio.pause();
      
      if (!this.currentTrack.id || this.currentTrack.id === 0) return;

      getSongUrl(this.currentTrack.id).then((res) => {
        if (res.data && res.data.url) {
          // 网易云登录的非会员播 VIP 歌时拿到的是试听片段，如实提示
          if (res.data.playInfo && res.data.playInfo.trial) {
            ElMessage.warning("当前账号非会员，播放 30 秒试听片段");
          }
          this.audio.src = res.data.url;
          this.skipFailedCount = 0;
          
          // Add event listener to set isPlaying and update cover when audio actually starts
          this.audio.addEventListener('playing', () => {
            this.$store.commit('SetPlaybackActive', true);
            // Update cover only when audio actually starts playing
            this.$store.commit('SetPlaybackCover', this.currentTrack.cover);
            // Start visualization
            this.startVisualization();
            // Update lock screen metadata.
            this.updateMediaSessionMetadata();
          }, { once: true });
          
          setTimeout(() => {
            if (this.isTimerPlaying) {
              if (this.audioContext && this.audioContext.state === "suspended") {
                this.audioContext.resume();
              }
              
              this.audio.play().catch(e => {
                console.error("Playback failed:", e);
                this.isTimerPlaying = false;
              });
            } else {
              this.audio.pause();
            }
          }, 300);
        } else {
           console.error("Invalid API response structure:", res.data);
           ElMessage.error(res.data.msg || "Failed to play song");
           this.isTimerPlaying = false;
           this.autoSkipFailed();
        }
      }).catch(err => {
         console.error(err);
         ElMessage.error("Network error");
         this.isTimerPlaying = false;
         this.autoSkipFailed();
      });
    },
    autoSkipFailed() {
      this.skipFailedCount++;
      if (this.skipFailedCount < this.tracks.length) {
        this.isTimerPlaying = true;
        setTimeout(() => {
          this.nextTrack();
        }, 500);
      } else {
        console.error("All tracks failed to load");
        ElMessage.error("All tracks failed to play");
        this.skipFailedCount = 0;
      }
    },
    // Playback mode switching.
    togglePlayMode() {
      const modes = ['sequence', 'shuffle', 'repeat-one'];
      const currentIndex = modes.indexOf(this.playMode);
      const nextMode = modes[(currentIndex + 1) % modes.length];
      this.$store.commit('SetPlaybackMode', nextMode);
      
      // Generate a fresh shuffled order when entering shuffle mode.
      if (nextMode === 'shuffle') {
        this.generateShuffledIndices();
      }
      
      // Show a short feedback message.
      const modeNames = {
        'sequence': 'Sequence',
        'shuffle': 'Shuffle',
        'repeat-one': 'Repeat One'
      };
      ElMessage.success(`Switched to ${modeNames[nextMode]}`);
    },
    // Generate shuffled playback order.
    generateShuffledIndices() {
      const indices = Array.from({ length: this.tracks.length }, (_, i) => i);
      // Fisher-Yates shuffle.
      for (let i = indices.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [indices[i], indices[j]] = [indices[j], indices[i]];
      }
      this.$store.commit('SetShuffledPlaybackOrder', indices);
    },
    openAddToPlaylist() {
      if (!this.currentTrack || !this.currentTrack.id) {
        ElMessage.warning("当前没有正在播放的歌曲");
        return;
      }
      this.showAddToPlaylist = true;
    },
    refreshPlayer() {
      this.handlePlayerLogic();
    },
    resetPlayer() {
      this.handlePlayerLogic();
    },
    initialPlayer() {
      let vm = this;
      this.currentTrack = this.tracks[0];
      this.audio = new Audio();
      this.audio.crossOrigin = "anonymous";
      
      if (this.currentTrack.id && this.currentTrack.id !== 0) {
        getSongUrl(this.currentTrack.id).then((res) => {
          if (res.data && res.data.url) {
            this.audio.src = res.data.url;
            this.audio.load();
          } else {
            console.error("Invalid API response structure:", res.data);
            ElMessage.error(res.data.msg || "Failed to play song");
          }
        }).catch(err => {
          console.error("API Error:", err);
          ElMessage.error("Network error");
        });
      }

      this.audio.ontimeupdate = function () {
        vm.generateTime();
      };
      this.audio.onloadedmetadata = function () {
        vm.generateTime();
      };
      this.audio.onended = function () {
        // Single-play mode for search results stops at the end.
        if (vm.isSingleTrackPlayback) {
          vm.isTimerPlaying = false;
          vm.$store.commit('SetPlaybackActive', false);
          vm.stopVisualization();
          return;
        }
        
        // Repeat-one mode: replay the current track.
        if (vm.playMode === 'repeat-one') {
          vm.audio.currentTime = 0;
          vm.audio.play().then(() => {
            vm.isTimerPlaying = true;
            vm.$store.commit('SetPlaybackActive', true);
          }).catch(err => {
            console.error('[MusicPlayer] Single repeat play failed:', err);
          });
          return;
        }
        
        // With one track, loop it regardless of sequence or shuffle mode.
        if (vm.tracks.length === 1) {
          vm.audio.currentTime = 0;
          vm.audio.play().then(() => {
            vm.isTimerPlaying = true;
            vm.$store.commit('SetPlaybackActive', true);
          }).catch(err => {
            console.error('[MusicPlayer] Single track loop play failed:', err);
          });
          return;
        }
        
        // Sequence or shuffle mode: advance to the next track.
        vm.nextTrack();
        vm.isTimerPlaying = true;
      };
      
      // Add event listener to set isPlaying and update cover when audio starts playing
      this.audio.addEventListener('playing', () => {
        this.$store.commit('SetPlaybackActive', true);
        // Update cover when initial audio starts playing
        this.$store.commit('SetPlaybackCover', this.currentTrack.cover);
        // Start visualization
        this.startVisualization();
      });
      
      this.audio.load();
      
      // Load saved volume from localStorage
      const savedVolume = localStorage.getItem('neon_volume');
      if (savedVolume !== null) {
        const percentage = parseFloat(savedVolume);
        this.volumeWidth = percentage + "%";
        this.audio.volume = Math.pow(percentage / 100, 2);
      }

      // Detect iOS/iPadOS. iPadOS 13+ Safari can report itself as Mac,
      // so touch capability is included in the check.
      const isIPhone = /iPhone|iPod/.test(navigator.userAgent);
      const isIPad = /iPad/.test(navigator.userAgent) || 
                     (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      this.isIOS = isIPhone || isIPad;
      
      // Avoid AudioContext on iOS so background playback is not interrupted.
      // createMediaElementSource binds the audio element to the context, which
      // can be suspended when Safari moves to the background.
      if (!this.audioContext && !this.isIOS) {
        this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
        this.analyser = this.audioContext.createAnalyser();
        this.analyser.fftSize = 1024; // Set FFT size for frequency analysis (higher resolution for precise 120-250Hz range)
        this.audioSource = this.audioContext.createMediaElementSource(this.audio);
        this.audioSource.connect(this.analyser);
        this.analyser.connect(this.audioContext.destination);
        // 底鼓检测专用：并联在同一音源上、不做平滑、频率分辨率更高（约 23Hz/格），不接输出
        this.kickAnalyser = this.audioContext.createAnalyser();
        this.kickAnalyser.fftSize = 2048;
        this.kickAnalyser.smoothingTimeConstant = 0;
        this.audioSource.connect(this.kickAnalyser);
      }
      
      // Initialize Media Session API.
      this.setupMediaSession();
      this.updateMediaSessionMetadata();
    },
    
    // Audio Visualization Methods
    analyzeAudio() {
      if (!this.analyser) return;
      
      const bufferLength = this.analyser.frequencyBinCount;
      const dataArray = new Uint8Array(bufferLength);
      this.analyser.getByteFrequencyData(dataArray);
      
      const outputIntensity = this.audioAnalyzer.analyzeFrequencyData(dataArray);
      this.kickDetector.update(this.kickAnalyser, this.audioContext.sampleRate);
      
      // Update album scale
      const minScale = 1.0;
      const maxScale = 1.2;
      this.albumScale = minScale + outputIntensity * (maxScale - minScale);
      
      // Update audio intensity in Vuex
      this.$store.commit('SetAudioIntensity', outputIntensity);
      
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
    
    // Media Session API for lock-screen controls and metadata.
    setupMediaSession() {
      if ('mediaSession' in navigator) {
        // Register transport controls.
        navigator.mediaSession.setActionHandler('play', () => {
          this.audio.play();
          this.isTimerPlaying = true;
          this.$store.commit('SetPlaybackActive', true);
          this.startVisualization();
        });
        
        navigator.mediaSession.setActionHandler('pause', () => {
          this.audio.pause();
          this.isTimerPlaying = false;
          this.$store.commit('SetPlaybackActive', false);
          this.stopVisualization();
        });
        
        navigator.mediaSession.setActionHandler('previoustrack', () => {
          this.prevTrack();
        });
        
        navigator.mediaSession.setActionHandler('nexttrack', () => {
          this.nextTrack();
        });
        
        // On iOS/iPadOS Safari, seek actions can replace previous/next track
        // buttons in system UI, so only register seek actions elsewhere.
        if (!this.isIOS) {
          navigator.mediaSession.setActionHandler('seekbackward', (details) => {
            const skipTime = details.seekOffset || 10;
            this.audio.currentTime = Math.max(this.audio.currentTime - skipTime, 0);
          });
          
          navigator.mediaSession.setActionHandler('seekforward', (details) => {
            const skipTime = details.seekOffset || 10;
            this.audio.currentTime = Math.min(this.audio.currentTime + skipTime, this.audio.duration || 0);
          });
        }
        
      }
    },
    
    updateMediaSessionMetadata() {
      if ('mediaSession' in navigator && this.currentTrack) {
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
    },
    seekToTime(time) {
      if (this.audio && !isNaN(time)) {
        this.audio.currentTime = time;
        if (!this.isTimerPlaying) {
          this.audio.play();
          this.isTimerPlaying = true;
          this.$store.commit('SetPlaybackActive', true);
          this.startVisualization();
        }
      }
    }
  },
  created() {
    this.initialPlayer();
  },
  beforeUnmount() {
    // Clean up visualization
    this.stopVisualization();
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

// Hide the volume bar on mobile and tablet widths.
@media screen and (max-width: 1366px) {
  .volume-control_speaker,
  .volume-control_bar {
    display: none;
  }
  
  .volume-control {
    padding: 0 20px 0 0;
  }
  
  .musicplayer {
    min-width: 0;
  }
}
</style>
