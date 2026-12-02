<template>
  <teleport to="body">
    <transition name="fade">
      <div v-if="show" class="import-overlay" @click.self="close">
        <div class="import-popup">
          <div class="popup-header">
            <span class="popup-title">{{ $t('import.title') }}</span>
            <div class="popup-close" @click="close">
              <i class="fa fa-times"></i>
            </div>
          </div>
          
          <!-- 搜索区域 -->
          <div class="search-section">
            <input 
              v-model="userId" 
              :placeholder="$t('import.uidPlaceholder')"
              @keyup.enter="searchPlaylists"
            />
            <button class="neon-btn neon-btn--primary" @click="searchPlaylists" :disabled="!userId.trim() || searching">
              <i class="fa" :class="searching ? 'fa-spinner fa-spin' : 'fa-search'"></i>
              {{ searching ? $t('import.searching') : $t('import.search') }}
            </button>
          </div>
          
          <div class="hint">
            {{ $t('import.hint') }}
          </div>
          
          <!-- 歌单列表 -->
          <div class="playlists-section" v-if="playlists.length > 0">
            <div class="select-bar">
              <label class="checkbox-label">
                <input type="checkbox" :checked="isAllSelected" @change="toggleSelectAll" />
                {{ $t('import.selectAll', { n: selectedIds.length, total: playlists.length }) }}
              </label>
            </div>
            
            <div class="playlists-list">
              <div 
                v-for="playlist in playlists" 
                :key="playlist.id" 
                class="playlist-item"
                :class="{ selected: selectedIds.includes(playlist.id) }"
                @click="toggleSelect(playlist.id)"
              >
                <input 
                  type="checkbox" 
                  :checked="selectedIds.includes(playlist.id)"
                  @click.stop
                  @change="toggleSelect(playlist.id)"
                />
                <div class="playlist-cover" :style="{ backgroundImage: `url(${thumb(playlist.coverImgUrl, 100)})` }"></div>
                <div class="playlist-info">
                  <div class="playlist-name">{{ playlist.name }}</div>
                  <div class="playlist-meta">{{ $t('common.songCount', { n: playlist.trackCount }) }}</div>
                </div>
              </div>
            </div>
          </div>
          
          <div class="empty-state" v-else-if="searched && !searching">
            <p>{{ $t('import.empty') }}</p>
          </div>
          
          <!-- 导入按钮 -->
          <div class="action-bar" v-if="playlists.length > 0">
            <div class="progress-info" v-if="importing">
              <div class="progress-text">
                {{ $t('import.importing', { name: currentPlaylistName }) }}
              </div>
              <div class="progress-detail">
                {{ $t('import.progress', { i: importProgress + 1, n: selectedIds.length, s: songProgress, total: songTotal }) }}
              </div>
            </div>
            <button 
              class="import-btn neon-btn neon-btn--primary"
              @click="importSelected" 
              :disabled="selectedIds.length === 0 || importing"
            >
              <i class="fa" :class="importing ? 'fa-spinner fa-spin' : 'fa-download'"></i>
              {{ importing ? $t('import.importingBtn') : $t('import.importSelected', { n: selectedIds.length }) }}
            </button>
          </div>
        </div>
      </div>
    </transition>
  </teleport>
</template>

<script>
import { createPlaylist, addSongToPlaylist } from '../api/userApi'
import { apiClient } from '../api/http'
import { ElMessage } from 'element-plus/es/components/message'
import { thumb } from '../utils/imgThumb'

export default {
  name: 'ImportFromNetEasePopup',
  props: {
    show: {
      type: Boolean,
      default: false
    }
  },
  data() {
    return {
      userId: '',
      playlists: [],
      selectedIds: [],
      searching: false,
      searched: false,
      importing: false,
      importProgress: 0,
      currentPlaylistName: '',
      songProgress: 0,
      songTotal: 0
    }
  },
  computed: {
    isAllSelected() {
      return this.playlists.length > 0 && this.selectedIds.length === this.playlists.length
    }
  },
  methods: {
    thumb,
    async searchPlaylists() {
      if (!this.userId.trim()) return
      
      this.searching = true
      this.searched = false
      this.playlists = []
      this.selectedIds = []
      
      try {
        const res = await apiClient.get(`user/playlist?uid=${encodeURIComponent(this.userId.trim())}`)
        if (res.data.code === 200 && res.data.playlist) {
          // 过滤掉"喜欢的音乐"等系统歌单，只保留用户创建的
          this.playlists = res.data.playlist.filter(p => p.creator.userId == this.userId)
        }
      } catch (err) {
        console.error('Search error:', err)
        ElMessage.error(this.$t('import.searchFailed'))
      } finally {
        this.searching = false
        this.searched = true
      }
    },
    toggleSelect(id) {
      const index = this.selectedIds.indexOf(id)
      if (index > -1) {
        this.selectedIds.splice(index, 1)
      } else {
        this.selectedIds.push(id)
      }
    },
    toggleSelectAll() {
      if (this.isAllSelected) {
        this.selectedIds = []
      } else {
        this.selectedIds = this.playlists.map(p => p.id)
      }
    },
    async importSelected() {
      if (this.selectedIds.length === 0) return
      
      this.importing = true
      this.importProgress = 0
      
      try {
        for (const playlistId of this.selectedIds) {
          const playlist = this.playlists.find(p => p.id === playlistId)
          if (!playlist) continue
          
          // 获取歌单详情（包含 trackIds）
          const detailRes = await apiClient.get(`playlist/detail?id=${playlistId}`)
          if (detailRes.data.code !== 200) continue
          
          const detail = detailRes.data.playlist
          const trackIds = detail.trackIds || []
          
          if (trackIds.length === 0) {
            this.importProgress++
            continue
          }
          
          // 批量获取歌曲详情（每次最多500首）
          const ids = trackIds.map(t => t.id).join(',')
          const songRes = await apiClient.get(`song/detail?ids=${ids}`)
          if (songRes.data.code !== 200) continue
          
          // 按 trackIds 的原始顺序排列歌曲
          const songsMap = new Map()
          for (const song of (songRes.data.songs || [])) {
            songsMap.set(song.id, song)
          }
          const tracks = trackIds.map(t => songsMap.get(t.id)).filter(Boolean)
          
          // 创建本地歌单
          const createRes = await createPlaylist(playlist.name, thumb(playlist.coverImgUrl, 300))
          if (createRes.data.code !== 200) continue
          
          const newPlaylistId = createRes.data.data.id
          
          // 更新进度显示
          this.currentPlaylistName = playlist.name
          this.songProgress = 0
          this.songTotal = tracks.length
          
          // 反向添加歌曲（因为后端按 added_at DESC 排序，所以最后添加的会显示在最前）
          // 这样导入后显示顺序就和原歌单一致
          for (let i = tracks.length - 1; i >= 0; i--) {
            const track = tracks[i]
            const song = {
              id: track.id,
              name: track.name,
              artist: track.ar && track.ar[0] ? track.ar[0].name : '',
              album: track.al ? track.al.name : '',
              cover: track.al ? track.al.picUrl : ''
            }
            await addSongToPlaylist(newPlaylistId, song)
            this.songProgress = tracks.length - i
            
            // 每首歌之间等待 50ms
            if (i > 0) {
              await new Promise(r => setTimeout(r, 50))
            }
          }
          
          this.importProgress++
        }
        
        ElMessage.success(this.$t('import.done', { n: this.importProgress }))
        this.$emit('imported')
        this.close()
      } catch (err) {
        console.error('Import error:', err)
        ElMessage.error(this.$t('import.failed'))
      } finally {
        this.importing = false
      }
    },
    close() {
      this.userId = ''
      this.playlists = []
      this.selectedIds = []
      this.searched = false
      this.$emit('close')
    }
  }
}
</script>

<style lang="scss" scoped>
/* L3 浮层，颜色来自 styles/liquid-glass.scss 的玻璃变量（暗色随 body.dark-mode-active 切换） */
.import-overlay {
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

.import-popup {
  width: 420px;
  max-width: calc(100vw - 24px);
  max-height: 70vh;
  background: var(--glass-l3);
  backdrop-filter: blur(24px) saturate(1.1);
  -webkit-backdrop-filter: blur(24px) saturate(1.1);
  border-radius: 20px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  color: var(--ink-1);
  box-shadow: var(--glass-l3-shadow), inset 0 1px 0 var(--glass-l3-shine), inset 0 0 0 1px var(--hair);
}

.popup-header {
  display: flex;
  align-items: center;
  height: 56px;
  padding: 0 12px 0 20px;
  flex: none;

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

.search-section {
  display: flex;
  gap: 8px;
  padding: 0 16px 8px;

  input {
    flex: 1;
    min-width: 0;
    height: 36px;
    padding: 0 12px;
    border: 0;
    border-radius: 8px;
    font: inherit;
    font-size: 14px;
    color: var(--ink-1);
    background: var(--glass-l2);
    box-shadow: inset 0 0 0 1px var(--hair);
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
    height: 36px;
    padding: 0 16px;
    font-size: 14px;
  }
}

.hint {
  padding: 0 20px 12px;
  font-size: 12px;
  line-height: 16px;
  color: var(--ink-3);
}

.playlists-section {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--hair);
}

.select-bar {
  padding: 8px 20px;

  .checkbox-label {
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    font-size: 13px;
    color: var(--ink-2);
    font-variant-numeric: tabular-nums;
  }

  input[type="checkbox"] {
    accent-color: var(--solid);
  }
}

.playlists-list {
  flex: 1;
  overflow-y: auto;
  padding: 0 8px 8px;
}

.playlist-item {
  display: flex;
  align-items: center;
  gap: 12px;
  height: 56px;
  padding: 0 12px;
  border-radius: 10px;
  cursor: pointer;
  transition: background-color 150ms var(--ease);

  &:hover {
    background: var(--glass-l2-hover);
  }

  &.selected {
    background: var(--glass-l2-strong);
    box-shadow: inset 0 1px 0 var(--glass-l2-hi);
  }

  input[type="checkbox"] {
    width: 16px;
    height: 16px;
    margin: 0;
    cursor: pointer;
    accent-color: var(--solid);
  }
}

.playlist-cover {
  width: 40px;
  height: 40px;
  border-radius: 8px;
  background-size: cover;
  background-position: center;
  flex-shrink: 0;
}

.playlist-info {
  flex: 1;
  min-width: 0;
  text-align: left;
}

.playlist-name {
  font-size: 14px;
  line-height: 20px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.playlist-meta {
  font-size: 12px;
  line-height: 16px;
  color: var(--ink-3);
  font-variant-numeric: tabular-nums;
}

.empty-state {
  padding: 40px 20px;
  text-align: center;
  color: var(--ink-3);
}

.action-bar {
  padding: 16px;
  border-top: 1px solid var(--hair);
}

.progress-info {
  margin-bottom: 12px;
  text-align: center;
  font-variant-numeric: tabular-nums;

  .progress-text {
    font-size: 13px;
    color: var(--ink-1);
    margin-bottom: 4px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .progress-detail {
    font-size: 12px;
    color: var(--ink-3);
  }
}

.import-btn {
  width: 100%;
  height: 44px;
  border-radius: 10px;
  font-size: 14px;
  gap: 8px;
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
