<template>
  <!-- teleport 到 body：祖先的 transform/backdrop-filter 会劫持 fixed 定位，
       弹窗会随 hover 状态在"内容区居中"和"视口居中"之间跳动 -->
  <teleport to="body">
  <transition name="fade">
    <div v-if="show" class="add-to-playlist-overlay" @click.self="close">
      <div class="atp-popup">
        <!-- 液态玻璃四层结构，与 DownloadQualityPopup/LiquidCard 保持一致 -->
        <div class="atp-glass-effect" v-liquid-glass></div>
        <div class="atp-glass-tint"></div>
        <div class="atp-glass-shine"></div>
        <div class="atp-glass-content">
        <div class="popup-header">
          <span class="popup-title">{{ $t('add.title') }}</span>
          <div class="popup-close" @click="close">
            <i class="fa fa-times"></i>
          </div>
        </div>

        <div class="popup-source-switch neon-seg" v-if="hasNetease && hasLocal">
          <button :disabled="saving" :class="{ active: source === 'netease' }" @click="switchSource('netease')">{{ $t('common.netease') }}</button>
          <button :disabled="saving" :class="{ active: source === 'local' }" @click="switchSource('local')">{{ $t('common.local') }}</button>
        </div>

        <div class="create-new">
          <input 
            v-model="newPlaylistName" 
            :placeholder="$t('common.newPlaylist')"
            @keyup.enter="createAndAdd"
          />
          <button class="neon-btn neon-btn--primary" @click="createAndAdd" :disabled="saving || !newPlaylistName.trim()" :aria-label="$t('add.createAndAdd')">
            <i class="fa fa-plus"></i>
          </button>
        </div>
        
        <div class="playlists-list" v-if="playlists.length > 0">
          <div 
            v-for="playlist in playlists" 
            :key="playlist.id" 
            class="playlist-option"
            @click="addToPlaylist(playlist)"
          >
            <div class="playlist-cover" :style="{ backgroundImage: `url(${thumb(playlist.cover || defaultCover, 100)})` }"></div>
            <div class="playlist-name">{{ playlist.name }}</div>
            <div class="playlist-count">{{ $t('common.songCount', { n: playlist.song_count }) }}</div>
          </div>
        </div>
        
        <div class="empty-state" v-else>
          <button v-if="loadError" class="neon-btn neon-btn--secondary" @click="loadPlaylists">{{ $t('common.retry') }}</button>
          <p v-else>{{ $t(loading ? 'common.loading' : 'add.empty') }}</p>
        </div>
        </div>
      </div>
    </div>
  </transition>
  </teleport>
</template>

<script>
import { latestRequest } from '../utils/latestRequest'
import { loadUserPlaylists } from '../api/library'
import { createPlaylist, addSongToPlaylist } from '../api/userApi'
import { createNeteasePlaylist, addTracksToNeteasePlaylist } from '../api/neteaseUserApi'
import { isNeteaseLoggedIn } from '../utils/neteaseAuth'
import { ElMessage } from 'element-plus/es/components/message'
import { thumb } from '../utils/imgThumb'

export default {
  name: 'AddToPlaylistPopup',
  props: {
    show: {
      type: Boolean,
      default: false
    },
    song: {
      type: Object,
      default: () => ({})
    }
  },
  data() {
    return {
      playlists: [],
      request: latestRequest(),
      action: latestRequest(),
      loading: false,
      saving: false,
      loadError: false,
      newPlaylistName: '',
      defaultCover: 'https://p2.music.126.net/6y-UleORITEDbvrOLV0Q8A==/5639395138885805.jpg',
      // 目标歌单来源：netease=网易云账号歌单，local=自建账号歌单
      source: 'local',
      hasNetease: false,
      hasLocal: false
    }
  },
  watch: {
    show(val) {
      this.cancel()
      if (val) {
        this.playlists = []
        this.hasNetease = isNeteaseLoggedIn()
        this.hasLocal = !!localStorage.getItem('auth_token')
        this.source = this.hasNetease ? 'netease' : 'local'
        this.loadPlaylists()
      }
    }
  },
  beforeUnmount() {
    this.cancel()
  },
  methods: {
    thumb,
    cancel() {
      this.request.cancel()
      this.action.cancel()
      this.saving = this.loading = false
    },
    switchSource(source) {
      if (this.saving || this.source === source) return
      this.source = source
      this.playlists = []
      this.loadPlaylists()
    },
    async loadPlaylists() {
      const source = this.source
      const signal = this.request.begin()
      this.loading = true
      this.loadError = false
      try {
        const playlists = await loadUserPlaylists(source, signal)
        if (!signal.aborted) this.playlists = playlists.filter(p => source !== 'netease' || p.isOwn)
      } catch {
        if (!signal.aborted) this.loadError = true
      } finally {
        if (!signal.aborted) this.loading = false
      }
    },
    createAndAdd() {
      if (!this.newPlaylistName.trim()) return
      return this.addToPlaylist(null)
    },
    async addToPlaylist(playlist) {
      if (this.saving || (playlist && !this.playlists.includes(playlist))) return
      if (!this.song?.id) {
        ElMessage.error(this.$t('add.incomplete'))
        return
      }
      const signal = this.action.begin()
      const song = { ...this.song }
      const netease = this.source === 'netease'
      let target = playlist
      this.saving = true
      try {
        if (!target) {
          const name = this.newPlaylistName.trim()
          const response = netease ? await createNeteasePlaylist(name) : await createPlaylist(name, song.cover)
          if (signal.aborted) return
          const id = netease ? response.data.playlist?.id || response.data.id : response.data.data?.id
          if (response.data.code !== 200 || !id) throw new Error('Create failed')
          target = { name, id }
          this.newPlaylistName = ''
          this.loadPlaylists()
        }
        const res = netease ? await addTracksToNeteasePlaylist(target.id, song.id)
          : await addSongToPlaylist(target.id, song)
        if (signal.aborted) return
        if ((netease && res.data.code === 502) || (!netease && res.data.data?.added === false)) {
          ElMessage.warning(this.$t('add.exists'))
        } else if (res.data.code === 200 || res.data.body?.code === 200) {
          ElMessage.success(this.$t('add.added', { name: target.name }))
          this.close()
        } else {
          ElMessage.error(res.data.msg || res.data.message || this.$t('add.failed'))
        }
      } catch {
        if (!signal.aborted) ElMessage.error(this.$t(target ? 'add.failed' : 'add.createFailed'))
      } finally {
        if (!signal.aborted) this.saving = false
      }
    },
    close() {
      this.cancel()
      this.$emit('close')
    }
  }
}
</script>

<style lang="scss" scoped>
.add-to-playlist-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.4);
  z-index: 200;
  display: flex;
  align-items: center;
  justify-content: center;
}

/* L3 浮层：结构与 DownloadQualityPopup/LiquidCard 一致(effect/tint/shine/content 四层)，
   颜色全部来自 styles/liquid-glass.scss 的玻璃变量，暗色由 body.dark-mode-active 上的变量切换 */
.atp-popup {
  position: relative;
  isolation: isolate;
  width: 320px;
  max-height: 60vh;
  border-radius: 20px;
  overflow: hidden;
  box-shadow: var(--glass-l3-shadow);
  color: var(--ink-1);
  display: flex;
}

.atp-glass-effect {
  position: absolute;
  z-index: 0;
  inset: 0;
  pointer-events: none;
  backdrop-filter: blur(24px);
  -webkit-backdrop-filter: blur(24px);
  backdrop-filter: url(#glass-distortion) blur(24px);
  -webkit-backdrop-filter: url(#glass-distortion) blur(24px);
}

.atp-glass-tint {
  position: absolute;
  z-index: 1;
  inset: 0;
  pointer-events: none;
  background-color: var(--glass-l3);
  transition: background-color 0.5s var(--ease);
}

.atp-glass-shine {
  position: absolute;
  z-index: 2;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
  border-radius: inherit;
  box-shadow: inset 0 1px 0 var(--glass-l3-shine), inset 0 0 0 1px var(--hair);
}

.atp-glass-content {
  position: relative;
  z-index: 3;
  display: flex;
  flex-direction: column;
  width: 100%;
  min-height: 0;
}

.popup-header {
  display: flex;
  align-items: center;
  height: 56px;
  padding: 0 12px 0 20px;

  .popup-title {
    font-size: 15px;
    font-weight: 500;
  }

  .popup-close {
    margin-left: auto;
    width: 32px;
    height: 32px;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    border-radius: 8px;
    color: var(--ink-2);
    transition: background-color 150ms var(--ease), color 150ms var(--ease);

    &:hover {
      background: var(--glass-l2-hover);
      color: var(--ink-1);
    }
  }
}

.popup-source-switch {
  display: flex;
  margin: 0 16px 12px;

  button {
    flex: 1;
  }
}

.create-new {
  display: flex;
  gap: 8px;
  padding: 0 16px 12px;
  border-bottom: 1px solid var(--hair);

  input {
    flex: 1;
    min-width: 0;
    height: 36px;
    padding: 0 12px;
    border: 0;
    border-radius: 8px;
    font: inherit;
    font-size: 14px;
    background: var(--glass-l2);
    box-shadow: inset 0 0 0 1px var(--hair);
    color: inherit;
    transition: background-color 150ms var(--ease), box-shadow 150ms var(--ease);

    &::placeholder {
      color: var(--ink-3);
    }

    &:focus {
      outline: none;
      background: var(--glass-l2-hover);
      box-shadow: inset 0 0 0 1px var(--ink-2);
    }
  }

  .neon-btn {
    width: 36px;
    height: 36px;
    padding: 0;
  }
}

.playlists-list {
  flex: 1;
  overflow-y: auto;
  padding: 8px;
  min-height: 0;
}

.playlist-option {
  display: flex;
  align-items: center;
  gap: 12px;
  height: 48px;
  padding: 0 8px;
  border-radius: 10px;
  cursor: pointer;
  transition: background-color 150ms var(--ease);

  &:hover {
    background: var(--glass-l2-hover);
  }
}

.playlist-cover {
  width: 36px;
  height: 36px;
  border-radius: 6px;
  background-size: cover;
  background-position: center;
  flex-shrink: 0;
}

.playlist-name {
  flex: 1;
  min-width: 0;
  font-size: 14px;
  text-align: left;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.playlist-count {
  font-size: 12px;
  color: var(--ink-3);
  font-variant-numeric: tabular-nums;
}

.empty-state {
  padding: 32px;
  text-align: center;
  color: var(--ink-3);
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s var(--ease);
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
