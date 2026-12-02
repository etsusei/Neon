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
          <button :class="{ active: source === 'netease' }" @click="switchSource('netease')">{{ $t('common.netease') }}</button>
          <button :class="{ active: source === 'local' }" @click="switchSource('local')">{{ $t('common.local') }}</button>
        </div>

        <div class="create-new">
          <input 
            v-model="newPlaylistName" 
            :placeholder="$t('common.newPlaylist')"
            @keyup.enter="createAndAdd"
          />
          <button class="neon-btn neon-btn--primary" @click="createAndAdd" :disabled="!newPlaylistName.trim()" :aria-label="$t('add.createAndAdd')">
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
          <p>{{ $t('add.empty') }}</p>
        </div>
        </div>
      </div>
    </div>
  </transition>
  </teleport>
</template>

<script>
import { getMyPlaylists, createPlaylist, addSongToPlaylist } from '../api/userApi'
import { getNeteaseUserPlaylists, createNeteasePlaylist, addTracksToNeteasePlaylist } from '../api/neteaseUserApi'
import { isNeteaseLoggedIn, getNeteaseProfile } from '../utils/neteaseAuth'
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
      if (val) {
        this.hasNetease = isNeteaseLoggedIn()
        this.hasLocal = !!localStorage.getItem('auth_token')
        this.source = this.hasNetease ? 'netease' : 'local'
        this.loadPlaylists()
      }
    }
  },
  methods: {
    thumb,
    switchSource(source) {
      if (this.source === source) return
      this.source = source
      this.playlists = []
      this.loadPlaylists()
    },
    async loadPlaylists() {
      try {
        if (this.source === 'netease') {
          const profile = getNeteaseProfile()
          if (!profile || !profile.userId) return
          const res = await getNeteaseUserPlaylists(profile.userId)
          if (res.data.code === 200) {
            // 只能往自己创建的歌单里加歌，收藏的歌单不显示
            this.playlists = (res.data.playlist || [])
              .filter(p => p.creator && p.creator.userId === profile.userId)
              .map(p => ({ id: p.id, name: p.name, cover: p.coverImgUrl, song_count: p.trackCount }))
          }
          return
        }
        const res = await getMyPlaylists()
        if (res.data.code === 200) {
          this.playlists = res.data.data
        }
      } catch (err) {
        console.error('Load playlists error:', err)
      }
    },
    async createAndAdd() {
      if (!this.newPlaylistName.trim()) return

      try {
        if (this.source === 'netease') {
          const res = await createNeteasePlaylist(this.newPlaylistName.trim())
          const newId = res.data.playlist?.id || res.data.id
          if (res.data.code === 200 && newId) {
            await this.addToPlaylist({ id: newId, name: this.newPlaylistName.trim() })
            this.newPlaylistName = ''
          } else {
            ElMessage.error(res.data.msg || this.$t('add.createFailed'))
          }
          return
        }
        // 创建歌单，用歌曲封面作为默认封面
        const res = await createPlaylist(this.newPlaylistName.trim(), this.song.cover)
        if (res.data.code === 200) {
          const newPlaylist = res.data.data
          await this.addToPlaylist(newPlaylist)
          this.newPlaylistName = ''
        }
      } catch (err) {
        ElMessage.error(this.$t('add.createFailed'))
      }
    },
    async addToPlaylist(playlist) {
      if (!this.song || !this.song.id) {
        ElMessage.error(this.$t('add.incomplete'))
        return
      }

      try {
        if (this.source === 'netease') {
          const res = await addTracksToNeteasePlaylist(playlist.id, this.song.id)
          if (res.data.code === 200 || res.data.body?.code === 200) {
            ElMessage.success(this.$t('add.added', { name: playlist.name }))
            this.close()
          } else if (res.data.code === 502) {
            ElMessage.warning(this.$t('add.exists'))
          } else {
            ElMessage.error(res.data.msg || res.data.message || this.$t('add.failed'))
          }
          return
        }
        const res = await addSongToPlaylist(playlist.id, this.song)
        if (res.data.code === 200) {
          ElMessage.success(this.$t('add.added', { name: playlist.name }))
          this.close()
        }
      } catch (err) {
        ElMessage.error(this.$t('add.failed'))
      }
    },
    close() {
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
