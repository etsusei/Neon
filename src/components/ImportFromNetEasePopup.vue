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
              v-model="userId" :disabled="importing"
              :placeholder="$t('import.uidPlaceholder')"
              @keyup.enter="searchPlaylists"
            />
            <button class="neon-btn neon-btn--primary" @click="searchPlaylists" :disabled="!userId.trim() || searching || importing">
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
                <input type="checkbox" :disabled="importing" :checked="isAllSelected" @change="toggleSelectAll" />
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
                  type="checkbox" :disabled="importing"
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

          <div v-if="report && !importing" class="hint import-result" role="status">
            {{ $t('import.summary', report) }}
            <div v-if="report.missing">{{ $t('import.partial') }}</div>
            <div v-for="item in failures" :key="item.id">
              {{ item.name }} · {{ item.missing ? $t('import.missing', { n: item.missing }) : $t('import.failed') }}
            </div>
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
              @click="importSelected()"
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
import { latestRequest } from '../utils/latestRequest'
import { captureSession, isCurrentSession } from '../utils/localAuth'
import { getNeteaseUserPlaylists } from '../api/neteaseUserApi'
import { getPlayListInfo, getAllSongsBatched } from '../api/neteaseApi'
import { restoreBackup } from '../api/library'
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
      request: latestRequest(),
      failures: [],
      report: null,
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
  beforeUnmount() {
    this.request.cancel()
  },
  methods: {
    thumb,
    async searchPlaylists() {
      const uid = this.userId.trim()
      if (!uid || this.importing) return
      const signal = this.request.begin()
      this.searching = true
      this.searched = false
      this.playlists = []
      this.selectedIds = []
      this.failures = []
      this.report = null
      try {
        const data = await getNeteaseUserPlaylists(uid, signal)
        if (!signal.aborted) this.playlists = data.filter(p => String(p.creator?.userId) === uid)
      } catch {
        if (!signal.aborted) ElMessage.error(this.$t('import.searchFailed'))
      } finally {
        if (!signal.aborted) {
          this.searching = false
          this.searched = true
        }
      }
    },
    toggleSelect(id) {
      if (this.importing) return
      const index = this.selectedIds.indexOf(id)
      if (index > -1) {
        this.selectedIds.splice(index, 1)
      } else {
        this.selectedIds.push(id)
      }
    },
    toggleSelectAll() {
      if (this.importing) return
      if (this.isAllSelected) {
        this.selectedIds = []
      } else {
        this.selectedIds = this.playlists.map(p => p.id)
      }
    },
    async importSelected() {
      if (!this.selectedIds.length || this.importing) return
      const signal = this.request.begin()
      const session = captureSession()
      const selected = new Set(this.selectedIds)
      const playlists = this.playlists.filter(p => selected.has(p.id))
      const retryIds = new Set(this.failures.map(p => p.id))
      const report = { n: 0, skipped: 0, failed: 0, missing: 0 }
      const failures = []
      this.importing = true
      this.importProgress = 0
      try {
        for (const playlist of playlists) {
          if (signal.aborted || !isCurrentSession(session, true)) return
          this.currentPlaylistName = playlist.name
          this.songProgress = this.songTotal = 0
          let missing = 0
          try {
            const { data } = await getPlayListInfo(playlist.id, signal)
            if (signal.aborted) return
            const ids = data.playlist?.trackIds
            if (data.code !== 200 || !Array.isArray(ids)) throw new Error('Missing playlist')
            this.songTotal = ids.length
            const { songs, missingIds } = await getAllSongsBatched(ids, (batch, start, length) => {
              if (!signal.aborted) this.songProgress += length
            }, { batchSize: 100, signal })
            if (signal.aborted || !isCurrentSession(session, true)) return
            missing = missingIds.length + Math.max(0, (data.playlist.trackCount || 0) - ids.length)
            if (missing) throw new Error('Incomplete playlist')
            const entry = {
              name: playlist.name, cover: thumb(playlist.coverImgUrl, 300),
              songs: songs.map(track => ({
                song_id: String(track.id), song_name: track.name,
                artist: track.ar?.[0]?.name || '', album: track.al?.name || '', cover: track.al?.picUrl || ''
              }))
            }
            const result = await restoreBackup({ version: '2.0', playlists: [entry] },
              { retry: retryIds.has(playlist.id), signal })
            report.n += result.imported
            report.skipped += result.skipped
          } catch {
            if (signal.aborted) return
            report.failed++
            report.missing += missing
            failures.push({ id: playlist.id, name: playlist.name, missing })
          }
          this.importProgress++
        }
        if (signal.aborted) return
        this.report = report
        this.failures = failures
        this.selectedIds = failures.map(p => p.id)
        if (report.n || report.skipped) this.$emit('imported')
        if (!failures.length) {
          ElMessage.success(this.$t('import.summary', report))
          this.importing = false
          this.close()
        }
      } finally {
        if (!signal.aborted) this.importing = false
      }
    },
    close() {
      this.request.cancel()
      if (this.importing) this.$emit('imported')
      this.importing = this.searching = false
      this.report = null
      this.failures = []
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

.import-result {
  max-height: 100px;
  overflow: auto;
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
