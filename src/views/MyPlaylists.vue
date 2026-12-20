<template>
  <div class="my-playlists-container">
    <!-- 页面标题已由面板头部显示（MyPlaylists），这里只放来源切换和操作按钮 -->
    <div class="header" v-if="(hasNetease && hasLocal) || source === 'local'">
      <div class="source-switch neon-seg" v-if="hasNetease && hasLocal">
        <button :disabled="busy" :class="{ active: source === 'netease' }" @click="switchSource('netease')">{{ $t('common.netease') }}</button>
        <button :disabled="busy" :class="{ active: source === 'local' }" @click="switchSource('local')">{{ $t('common.local') }}</button>
      </div>
      <div class="header-actions" v-if="source === 'local'">
        <template v-if="selectMode">
          <span class="select-hint">{{ $t('my.selected', { n: selectedIds.length }) }}</span>
          <button class="neon-btn neon-btn--secondary" :disabled="busy" @click="cancelSelect">{{ $t('common.cancel') }}</button>
          <button class="neon-btn neon-btn--primary" @click="confirmExport" :disabled="busy || selectedIds.length === 0">
            <i class="fa fa-download"></i> {{ $t('my.exportSelected') }}
          </button>
        </template>
        <template v-else>
          <button class="neon-btn neon-btn--secondary" :disabled="busy" @click="enterSelectMode">
            <i class="fa fa-download"></i> {{ $t('my.export') }}
          </button>
          <div class="import-dropdown" :class="{ open: showImportMenu }">
            <button class="neon-btn neon-btn--secondary" :disabled="busy" @click="showImportMenu = !showImportMenu">
              <i class="fa fa-upload"></i> {{ $t('my.import') }} <i class="fa fa-caret-down"></i>
            </button>
            <div class="dropdown-menu" v-if="showImportMenu" @click.stop>
              <div class="dropdown-item" @click="openNetEaseImport">
                <i class="fa fa-cloud-download"></i> {{ $t('my.importNetease') }}
              </div>
              <div class="dropdown-item" @click="triggerJsonImport">
                <i class="fa fa-file-code-o"></i> {{ $t('my.importJson') }}
              </div>
            </div>
          </div>
        </template>
        <input
          ref="importInput"
          type="file"
          accept=".json"
          style="display: none"
          @change="handleImport"
        />
      </div>
    </div>

    <!-- 从网易云导入弹窗 -->
    <ImportFromNetEasePopup
      :show="showNetEaseImport"
      @close="showNetEaseImport = false"
      @imported="loadPlaylists"
    />

    <div class="create-playlist" v-if="!selectMode">
      <input
        v-model="newPlaylistName"
        :placeholder="$t('common.newPlaylist')"
        @keyup.enter="createNewPlaylist"
      />
      <button class="neon-btn neon-btn--primary" @click="createNewPlaylist" :disabled="busy || !newPlaylistName.trim()" :aria-label="$t('common.newPlaylist')">
        <i class="fa fa-plus"></i>
      </button>
    </div>

    <!-- 选择模式下的全选 -->
    <div class="select-all-bar" v-if="selectMode && playlists.length > 0">
      <label class="checkbox-label">
        <input type="checkbox" :checked="isAllSelected" @change="toggleSelectAll" />
        {{ $t('common.selectAll') }}
      </label>
    </div>

    <!-- 加载中：和真实列表同尺寸的骨架，避免先闪"还没有歌单"、再一下子铺开 -->
    <div class="playlists-list" v-if="loading && playlists.length === 0" aria-busy="true">
      <div v-for="n in skeletonCount" :key="'sk-' + n" class="playlist-item is-skeleton" aria-hidden="true">
        <div class="playlist-content-wrapper">
          <div class="playlist-cover sk"></div>
          <div class="playlist-info">
            <div class="sk sk-line" :style="{ width: skeletonWidths[n % skeletonWidths.length] }"></div>
            <div class="sk sk-line sk-line--sub"></div>
          </div>
        </div>
      </div>
    </div>

    <div class="playlists-list" v-else-if="playlists.length > 0">
      <div
        v-for="playlist in playlists"
        :key="playlist.id"
        class="playlist-item reveal"
        :class="{ 'selected': selectedIds.includes(playlist.id) }"
        @click="selectMode ? toggleSelect(playlist.id) : goToPlaylist(playlist.id)"
      >
        <div class="playlist-content-wrapper">
          <!-- 选择模式下显示勾选框 -->
          <div class="checkbox-wrapper" v-if="selectMode" @click.stop>
            <input
              type="checkbox"
              :checked="selectedIds.includes(playlist.id)"
              @change="toggleSelect(playlist.id)"
            />
          </div>
          <div class="playlist-cover" v-bg-fade="thumb(playlist.cover || defaultCover, 300)"></div>
          <div class="playlist-info">
            <div class="playlist-name">{{ playlist.name }}</div>
            <div class="playlist-count">
              {{ $t('common.songCount', { n: playlist.song_count }) }}<template v-if="source === 'netease' && !playlist.isOwn"> · {{ $t('my.subscribed') }}</template>
            </div>
          </div>
          <div class="playlist-actions" @click.stop v-if="!selectMode">
            <i class="fa fa-trash" @click="confirmDelete(playlist)"></i>
          </div>
        </div>
      </div>
    </div>

    <button v-else-if="loadError" class="neon-btn neon-btn--secondary" @click="loadPlaylists">{{ $t('common.retry') }}</button>
    <div class="empty-state" v-else>
      <i class="fa fa-music"></i>
      <p>{{ $t('my.empty') }}</p>
    </div>
  </div>
</template>

<script>
import { latestRequest } from '../utils/latestRequest'
import { loadUserPlaylists, restoreBackup } from '../api/library'
import { createPlaylist, deletePlaylist, exportPlaylists } from '../api/userApi'
import { createNeteasePlaylist, deleteNeteasePlaylist, unsubscribeNeteasePlaylist } from '../api/neteaseUserApi'
import { isNeteaseLoggedIn } from '../utils/neteaseAuth'
import { ElMessage } from 'element-plus/es/components/message'
import { ElMessageBox } from 'element-plus/es/components/message-box'
import { thumb } from '../utils/imgThumb'
import ImportFromNetEasePopup from '../components/ImportFromNetEasePopup.vue'
import { getSkeletonCount, setSkeletonCount } from '../utils/skeletonCount'

export default {
  name: 'MyPlaylists',
  components: {
    ImportFromNetEasePopup
  },
  data() {
    return {
      playlists: [],
      request: latestRequest(),
      task: latestRequest(),
      busy: false,
      loadError: false,
      retryFile: '',
      newPlaylistName: '',
      defaultCover: 'https://p2.music.126.net/6y-UleORITEDbvrOLV0Q8A==/5639395138885805.jpg',
      selectMode: false,
      selectedIds: [],
      showImportMenu: false,
      showNetEaseImport: false,
      // 歌单来源：netease=网易云账号歌单，local=自建账号歌单
      source: 'local',
      hasNetease: false,
      hasLocal: false,
      // 首次加载 / 切换来源时显示骨架；新建、删除后的刷新保留现有列表，不闪骨架
      loading: true,
      skeletonCount: 4,
      skeletonWidths: ['46%', '62%', '38%', '54%', '70%', '42%']
    }
  },
  computed: {
    isAllSelected() {
      return this.playlists.length > 0 && this.selectedIds.length === this.playlists.length
    }
  },
  methods: {
    thumb,
    switchSource(source) {
      if (this.source === source || this.busy) return
      this.showImportMenu = false
      this.source = source
      this.playlists = []
      this.cancelSelect()
      this.loadPlaylists()
    },
    async loadPlaylists() {
      const source = this.source
      const signal = this.request.begin()
      this.skeletonCount = getSkeletonCount(`playlists:${source}`, 4, 8)
      this.loading = true
      this.loadError = false
      try {
        const playlists = await loadUserPlaylists(source, signal)
        if (signal.aborted) return
        this.playlists = playlists
        setSkeletonCount(`playlists:${source}`, playlists.length)
        playlists.forEach(p => setSkeletonCount(`playlist:${source}:${p.id}`, Number(p.song_count) || 0))
      } catch {
        if (!signal.aborted) this.loadError = true
      } finally {
        if (!signal.aborted) this.loading = false
      }
    },
    async createNewPlaylist() {
      if (!this.newPlaylistName.trim() || this.busy) return
      this.busy = true
      const signal = this.task.begin()
      try {
        const res = this.source === 'netease'
          ? await createNeteasePlaylist(this.newPlaylistName.trim())
          : await createPlaylist(this.newPlaylistName.trim())
        if (signal.aborted) return
        if (res.data.code === 200) {
          this.newPlaylistName = ''
          this.loadPlaylists()
          ElMessage.success(this.$t('my.created'))
        } else {
          ElMessage.error(res.data.msg || this.$t('my.createFailed'))
        }
      } catch (err) {
        if (!signal.aborted) ElMessage.error(this.$t('my.createFailed'))
      } finally {
        this.busy = false
      }
    },
    async confirmDelete(playlist) {
      if (this.busy || !this.playlists.includes(playlist)) return
      const signal = this.task.begin()
      this.busy = true
      const isNetease = this.source === 'netease'
      const isUnsubscribe = isNetease && !playlist.isOwn
      try {
        await ElMessageBox.confirm(
          this.$t(isUnsubscribe ? 'my.unsubscribeConfirm' : 'my.deleteConfirm', { name: playlist.name }),
          this.$t(isUnsubscribe ? 'my.unsubscribeTitle' : 'my.deleteTitle'),
          {
            confirmButtonText: this.$t(isUnsubscribe ? 'my.unsubscribeOk' : 'my.deleteOk'),
            cancelButtonText: this.$t('common.cancel'),
            type: 'warning',
            // 不锁滚动，避免滚动条消失导致布局跳动
            lockScroll: false
          }
        )

        if (signal.aborted || !this.playlists.includes(playlist)) return
        let res
        if (isUnsubscribe) {
          res = await unsubscribeNeteasePlaylist(playlist.id)
        } else if (isNetease) {
          res = await deleteNeteasePlaylist(playlist.id)
        } else {
          res = await deletePlaylist(playlist.id)
        }
        if (signal.aborted) return
        if (res.data.code === 200) {
          this.loadPlaylists()
          ElMessage.success(this.$t(isUnsubscribe ? 'my.unsubscribed' : 'my.deleted'))
        } else {
          ElMessage.error(res.data.msg || this.$t('my.actionFailed'))
        }
      } catch (err) {
        if (!signal.aborted && err !== 'cancel' && err !== 'close') ElMessage.error(this.$t('my.actionFailed'))
      } finally {
        this.busy = false
      }
    },
    goToPlaylist(id) {
      // 网易云歌单复用现有的歌单详情页（走网易接口渲染）
      if (this.source === 'netease') {
        this.$router.push(`/listpage/${id}`)
      } else {
        this.$router.push(`/my-playlists/${id}`)
      }
    },
    // 选择模式相关方法
    enterSelectMode() {
      this.selectMode = true
      this.selectedIds = []
    },
    cancelSelect() {
      this.selectMode = false
      this.selectedIds = []
    },
    toggleSelect(id) {
      if (this.busy) return
      const index = this.selectedIds.indexOf(id)
      if (index > -1) {
        this.selectedIds.splice(index, 1)
      } else {
        this.selectedIds.push(id)
      }
    },
    toggleSelectAll() {
      if (this.busy) return
      if (this.isAllSelected) {
        this.selectedIds = []
      } else {
        this.selectedIds = this.playlists.map(p => p.id)
      }
    },
    async confirmExport() {
      if (this.busy || !this.selectedIds.length) return
      this.busy = true
      const signal = this.task.begin()
      const ids = this.selectedIds.slice()
      try {
        const res = await exportPlaylists(ids)
        if (signal.aborted) return
        const backup = res.data.data
        if (backup.playlists.length !== ids.length) throw new Error('Incomplete export')
        const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = `neon-playlists-${new Date().toISOString().split('T')[0]}.json`
        link.click()
        setTimeout(() => URL.revokeObjectURL(url), 10000)
        ElMessage.success(this.$t('my.exported', { n: backup.playlists.length }))
        this.cancelSelect()
      } catch {
        if (!signal.aborted) ElMessage.error(this.$t('my.exportFailed'))
      } finally {
        this.busy = false
      }
    },
    // 导入相关方法
    openNetEaseImport() {
      this.showImportMenu = false
      this.showNetEaseImport = true
    },
    triggerJsonImport() {
      this.showImportMenu = false
      this.$refs.importInput.click()
    },
    async handleImport(e) {
      const file = e.target.files[0]
      if (this.busy || !file) return
      const key = [file.name, file.size, file.lastModified].join('-')
      const signal = this.task.begin()
      this.busy = true
      let completed = 0
      try {
        const data = JSON.parse(await file.text())
        if (signal.aborted) return
        const summary = await restoreBackup(data, {
          retry: key === this.retryFile, signal,
          onProgress: result => { completed = result.imported + result.skipped }
        })
        if (signal.aborted) return
        this.retryFile = ''
        ElMessage.success(this.$t('my.importSummary', { ...summary, n: summary.imported }))
      } catch (err) {
        if (signal.aborted) return
        this.retryFile = key
        const message = err instanceof RangeError || err.response?.status === 413 ? 'my.largeImport'
          : err instanceof SyntaxError || err instanceof TypeError || err.response?.status === 400
            ? 'my.invalidImport' : 'my.importFailed'
        ElMessage.error(this.$t(message) + (completed ? ' · ' + this.$t('my.completed', { n: completed }) : ''))
      } finally {
        if (!signal.aborted) this.loadPlaylists()
        this.busy = false
        e.target.value = ''
      }
    }
  },
  beforeUnmount() {
    this.request.cancel()
    this.task.cancel()
  },
  mounted() {
    this.hasNetease = isNeteaseLoggedIn()
    this.hasLocal = !!localStorage.getItem('auth_token')
    this.source = this.hasNetease ? 'netease' : 'local'
    this.loadPlaylists()
  }
}
</script>

<style lang="scss" scoped>
.my-playlists-container {
  width: 100%;
  padding: 20px;
  max-width: 800px;
  margin: 0 auto;
}

.header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin-bottom: 16px;

}

/* 页面在 L1 面板里：歌单行、输入框、选中条都是 L2 平涂，不再套 LiquidCard */
.source-switch {
  flex: none;
}

.header-actions {
  margin-left: auto;
  display: flex;
  gap: 8px;
  align-items: center;

  .select-hint {
    font-size: 13px;
    color: var(--ink-2);
    font-variant-numeric: tabular-nums;
  }

  .neon-btn i {
    font-size: 12px;
    opacity: 0.8;
  }

  .import-dropdown {
    position: relative;

    /* 下拉菜单是 L3 浮层 */
    .dropdown-menu {
      position: absolute;
      top: 100%;
      right: 0;
      margin-top: 6px;
      padding: 4px;
      background: var(--glass-l3);
      backdrop-filter: blur(24px) saturate(1.1);
      -webkit-backdrop-filter: blur(24px) saturate(1.1);
      border-radius: 12px;
      box-shadow: var(--glass-l3-shadow), inset 0 1px 0 var(--glass-l3-shine), inset 0 0 0 1px var(--hair);
      overflow: hidden;
      z-index: 100;
      min-width: 160px;
    }

    .dropdown-item {
      height: 36px;
      padding: 0 12px;
      border-radius: 8px;
      display: flex;
      align-items: center;
      gap: 10px;
      cursor: pointer;
      font-size: 13px;
      color: var(--ink-1);
      white-space: nowrap;
      transition: background-color 150ms var(--ease);

      &:hover {
        background: var(--glass-l2-hover);
      }

      i {
        width: 16px;
        color: var(--ink-3);
      }
    }
  }
}

.select-all-bar {
  margin-bottom: 12px;
  padding: 8px 12px;
  background: var(--glass-l2);
  box-shadow: inset 0 1px 0 var(--glass-l2-hi);
  border-radius: 8px;

  .checkbox-label {
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    font-size: 13px;
    color: var(--ink-1);

    input[type="checkbox"] {
      width: 16px;
      height: 16px;
      cursor: pointer;
      accent-color: var(--solid);
    }
  }
}

.create-playlist {
  display: flex;
  gap: 8px;
  margin-bottom: 16px;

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
    width: 36px;
    height: 36px;
    padding: 0;
  }
}

.playlists-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0 -8px;
}

.playlist-item {
  border-radius: 12px;
  cursor: pointer;
  transition: background-color 150ms var(--ease);

  &:hover {
    background: var(--glass-l2-hover);
  }

  &.selected {
    background: var(--glass-l2-strong);
    box-shadow: inset 0 1px 0 var(--glass-l2-hi);
  }
}

.playlist-content-wrapper {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  height: 64px;
  padding: 0 8px;
}

.playlist-item .checkbox-wrapper {
  display: flex;

  input[type="checkbox"] {
    width: 16px;
    height: 16px;
    cursor: pointer;
    accent-color: var(--solid);
  }
}

.playlist-cover {
  width: 48px;
  height: 48px;
  border-radius: 8px;
  /* 封面图片到之前先有个底色占位，不会从空白突然出现 */
  background-color: var(--glass-l2);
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
  color: var(--ink-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.playlist-count {
  font-size: 12px;
  line-height: 16px;
  margin-top: 2px;
  color: var(--ink-3);
  font-variant-numeric: tabular-nums;
}

/* 删除只在 hover 时出现 */
.playlist-actions {
  opacity: 0;
  transition: opacity 150ms var(--ease);

  i {
    display: block;
    color: var(--ink-3);
    cursor: pointer;
    padding: 8px;
    border-radius: 8px;
    transition: color 150ms var(--ease), background-color 150ms var(--ease);

    &:hover {
      color: var(--ink-1);
      background: var(--glass-l2);
    }
  }
}

.playlist-item:hover .playlist-actions {
  opacity: 1;
}

@media (hover: none) {
  .playlist-actions {
    opacity: 1;
  }
}

/* 骨架：用玻璃层级色块 + 缓慢呼吸，和真实条目同尺寸（手机端双列网格同样适用） */
.playlist-item.is-skeleton {
  cursor: default;
  pointer-events: none;
}

.sk-line {
  margin: 4px 0;
}

.sk-line--sub {
  width: 22%;
  height: 10px;
}

.empty-state {
  text-align: center;
  padding: 64px 20px;
  color: var(--ink-3);

  i {
    font-size: 40px;
    margin-bottom: 16px;
  }

  p {
    font-size: 14px;
  }
}

/* Mobile Optimization: 歌单库双列网格 */
@media screen and (max-width: 520px) {
  .my-playlists-container {
    padding: 8px 4px 24px 4px;
  }

  .playlists-list {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 12px;
    margin: 0;
  }

  .playlist-item {
    background: var(--glass-l2);
    box-shadow: inset 0 1px 0 var(--glass-l2-hi);
  }

  .playlist-content-wrapper {
    flex-direction: column;
    align-items: flex-start;
    gap: 0;
    padding: 12px;
    height: auto;
  }

  .playlist-cover {
    width: 100%;
    height: auto;
    aspect-ratio: 1;
    margin-bottom: 10px;
    border-radius: 8px;
  }

  .playlist-info {
    margin-left: 0;
    width: 100%;
    text-align: left;
  }

  .playlist-name {
    font-size: 14px;
    line-height: 1.3;
    margin-bottom: 4px;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    white-space: normal;
  }

  .header {
    flex-wrap: wrap;
    gap: 8px;
  }

  /* 网格卡片上隐藏删除按钮，保持简洁（长按/桌面端管理） */
  .playlist-actions {
    display: none;
  }
}
</style>
