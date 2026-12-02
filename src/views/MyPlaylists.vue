<template>
  <div class="my-playlists-container">
    <div class="header">
      <h1>我的歌单</h1>
      <div class="source-switch neon-seg" v-if="hasNetease && hasLocal">
        <button :class="{ active: source === 'netease' }" @click="switchSource('netease')">网易云</button>
        <button :class="{ active: source === 'local' }" @click="switchSource('local')">本地</button>
      </div>
      <div class="header-actions" v-if="source === 'local'">
        <template v-if="selectMode">
          <span class="select-hint">已选 {{ selectedIds.length }} 个</span>
          <button class="neon-btn neon-btn--secondary" @click="cancelSelect">取消</button>
          <button class="neon-btn neon-btn--primary" @click="confirmExport" :disabled="selectedIds.length === 0">
            <i class="fa fa-download"></i> 导出选中
          </button>
        </template>
        <template v-else>
          <button class="neon-btn neon-btn--secondary" @click="enterSelectMode">
            <i class="fa fa-download"></i> 导出
          </button>
          <div class="import-dropdown" :class="{ open: showImportMenu }">
            <button class="neon-btn neon-btn--secondary" @click="showImportMenu = !showImportMenu">
              <i class="fa fa-upload"></i> 导入 <i class="fa fa-caret-down"></i>
            </button>
            <div class="dropdown-menu" v-if="showImportMenu" @click.stop>
              <div class="dropdown-item" @click="openNetEaseImport">
                <i class="fa fa-cloud-download"></i> 从网易云导入
              </div>
              <div class="dropdown-item" @click="triggerJsonImport">
                <i class="fa fa-file-code-o"></i> 上传 JSON 文件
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
        placeholder="新建歌单"
        @keyup.enter="createNewPlaylist"
      />
      <button class="neon-btn neon-btn--primary" @click="createNewPlaylist" :disabled="!newPlaylistName.trim()" aria-label="新建歌单">
        <i class="fa fa-plus"></i>
      </button>
    </div>
    
    <!-- 选择模式下的全选 -->
    <div class="select-all-bar" v-if="selectMode && playlists.length > 0">
      <label class="checkbox-label">
        <input type="checkbox" :checked="isAllSelected" @change="toggleSelectAll" />
        全选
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
        class="playlist-item"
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
          <div class="playlist-cover" :style="{ backgroundImage: `url(${thumb(playlist.cover || defaultCover, 300)})` }"></div>
          <div class="playlist-info">
            <div class="playlist-name">{{ playlist.name }}</div>
            <div class="playlist-count">
              {{ playlist.song_count }} 首<template v-if="source === 'netease' && !playlist.isOwn"> · 收藏</template>
            </div>
          </div>
          <div class="playlist-actions" @click.stop v-if="!selectMode">
            <i class="fa fa-trash" @click="confirmDelete(playlist)"></i>
          </div>
        </div>
      </div>
    </div>

    <div class="empty-state" v-else>
      <i class="fa fa-music"></i>
      <p>还没有歌单，创建一个吧</p>
    </div>
  </div>
</template>

<script>
import { getMyPlaylists, createPlaylist, deletePlaylist, exportPlaylists, importPlaylists } from '../api/userApi'
import { getNeteaseUserPlaylists, createNeteasePlaylist, deleteNeteasePlaylist, unsubscribeNeteasePlaylist } from '../api/neteaseUserApi'
import { isNeteaseLoggedIn, getNeteaseProfile } from '../utils/neteaseAuth'
import { ElMessage } from 'element-plus/es/components/message'
import { ElMessageBox } from 'element-plus/es/components/message-box'
import { thumb } from '../utils/imgThumb'
import ImportFromNetEasePopup from '../components/ImportFromNetEasePopup.vue'

export default {
  name: 'MyPlaylists',
  // Trigger rebuild for styles
  components: {
    ImportFromNetEasePopup
  },
  data() {
    return {
      playlists: [],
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
      skeletonCount: 8,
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
      if (this.source === source) return
      this.source = source
      this.playlists = []
      this.cancelSelect()
      this.loadPlaylists()
    },
    async loadPlaylists() {
      this.loading = true
      try {
        if (this.source === 'netease') {
          const profile = getNeteaseProfile()
          if (!profile || !profile.userId) return
          const res = await getNeteaseUserPlaylists(profile.userId)
          if (res.data.code === 200) {
            this.playlists = (res.data.playlist || []).map(p => ({
              id: p.id,
              name: p.name,
              cover: p.coverImgUrl,
              song_count: p.trackCount,
              isOwn: !!(p.creator && p.creator.userId === profile.userId)
            }))
          }
          return
        }
        const res = await getMyPlaylists()
        if (res.data.code === 200) {
          this.playlists = res.data.data
        }
      } catch (err) {
        console.error('Load playlists error:', err)
      } finally {
        this.loading = false
      }
    },
    async createNewPlaylist() {
      if (!this.newPlaylistName.trim()) return

      try {
        const res = this.source === 'netease'
          ? await createNeteasePlaylist(this.newPlaylistName.trim())
          : await createPlaylist(this.newPlaylistName.trim())
        if (res.data.code === 200) {
          this.newPlaylistName = ''
          this.loadPlaylists()
          ElMessage.success('创建成功')
        } else {
          ElMessage.error(res.data.msg || '创建失败')
        }
      } catch (err) {
        ElMessage.error('创建失败')
      }
    },
    async confirmDelete(playlist) {
      const isNetease = this.source === 'netease'
      const isUnsubscribe = isNetease && !playlist.isOwn
      try {
        await ElMessageBox.confirm(
          isUnsubscribe ? `取消收藏歌单 "${playlist.name}"？` : `确定删除歌单 "${playlist.name}"？`,
          isUnsubscribe ? '取消收藏' : '删除确认',
          {
            confirmButtonText: isUnsubscribe ? '取消收藏' : '删除',
            cancelButtonText: '取消',
            type: 'warning',
            // 不锁滚动，避免滚动条消失导致布局跳动
            lockScroll: false
          }
        )

        let res
        if (isUnsubscribe) {
          res = await unsubscribeNeteasePlaylist(playlist.id)
        } else if (isNetease) {
          res = await deleteNeteasePlaylist(playlist.id)
        } else {
          res = await deletePlaylist(playlist.id)
        }
        if (res.data.code === 200) {
          this.loadPlaylists()
          ElMessage.success(isUnsubscribe ? '已取消收藏' : '删除成功')
        } else {
          ElMessage.error(res.data.msg || '操作失败')
        }
      } catch (err) {
        if (err !== 'cancel') {
          ElMessage.error('操作失败')
        }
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
    async confirmExport() {
      if (this.selectedIds.length === 0) return
      
      try {
        // 获取所有歌单数据
        const res = await exportPlaylists()
        if (res.data.code === 200) {
          // 只导出选中的歌单
          const allData = res.data.data
          const filteredPlaylists = allData.playlists.filter(p => 
            this.selectedIds.includes(p.id)
          )
          
          const exportData = {
            ...allData,
            playlists: filteredPlaylists
          }
          
          const dataStr = JSON.stringify(exportData, null, 2)
          const blob = new Blob([dataStr], { type: 'application/json' })
          const url = URL.createObjectURL(blob)
          const link = document.createElement('a')
          link.href = url
          link.download = `neon-playlists-${new Date().toISOString().split('T')[0]}.json`
          link.click()
          URL.revokeObjectURL(url)
          
          ElMessage.success(`成功导出 ${filteredPlaylists.length} 个歌单`)
          this.cancelSelect()
        }
      } catch (err) {
        ElMessage.error('导出失败')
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
      if (!file) return
      
      try {
        const text = await file.text()
        const data = JSON.parse(text)
        
        if (!data.playlists) {
          ElMessage.error('无效的导入文件')
          return
        }
        
        const res = await importPlaylists(data)
        if (res.data.code === 200) {
          this.loadPlaylists()
          ElMessage.success(res.data.msg)
        }
      } catch (err) {
        ElMessage.error('导入失败')
      } finally {
        e.target.value = ''
      }
    }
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

  h1 {
    margin: 0 auto 0 0;
    font-size: 20px;
    line-height: 28px;
    font-weight: 500;
    color: var(--ink-1);
  }
}

/* 页面在 L1 面板里：歌单行、输入框、选中条都是 L2 平涂，不再套 LiquidCard */
.source-switch {
  flex: none;
}

.header-actions {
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

.sk {
  background: var(--glass-l2-strong);
  animation: sk-pulse 1.4s ease-in-out infinite;
}

.sk-line {
  height: 12px;
  border-radius: 6px;
  margin: 4px 0;
}

.sk-line--sub {
  width: 22%;
  height: 10px;
}

@keyframes sk-pulse {
  0%,
  100% {
    opacity: 0.5;
  }
  50% {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .sk {
    animation: none;
  }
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

  .header h1 {
    font-size: 20px;
  }

  /* 网格卡片上隐藏删除按钮，保持简洁（长按/桌面端管理） */
  .playlist-actions {
    display: none;
  }
}
</style>
