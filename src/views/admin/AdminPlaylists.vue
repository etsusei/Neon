<template>
  <div class="admin-playlists">
    <div class="adm-page-head">
      <h1 class="adm-page-title">歌单</h1>
      <div class="head-tools">
        <IconField>
          <InputIcon class="pi pi-search" />
          <InputText
            v-model="search"
            placeholder="搜索歌单名"
            aria-label="搜索歌单名"
            @keyup.enter="loadPlaylists(1)"
          />
        </IconField>
      </div>
    </div>

    <DataTable
      :value="playlists"
      :loading="loading"
      lazy
      paginator
      :rows="pageSize"
      :totalRecords="total"
      :first="(page - 1) * pageSize"
      @page="onPage"
      dataKey="id"
      class="adm-card adm-table"
    >
      <template #empty><span class="adm-muted">{{ search ? '没有匹配的歌单' : '还没有歌单' }}</span></template>

      <Column field="id" header="ID" style="width: 64px">
        <template #body="{ data }"><span class="adm-mono adm-muted">{{ data.id }}</span></template>
      </Column>
      <Column field="name" header="歌单">
        <template #body="{ data }">
          <span class="name-cell">
            <img v-if="coverOf(data.cover)" :src="coverOf(data.cover)" class="cover" alt="" loading="lazy" referrerpolicy="no-referrer" />
            <span v-else class="cover cover-empty"></span>
            <span class="name-text">{{ data.name }}</span>
          </span>
        </template>
      </Column>
      <Column field="owner" header="创建者" style="width: 140px">
        <template #body="{ data }"><span class="adm-muted">{{ data.owner }}</span></template>
      </Column>
      <Column field="song_count" header="歌曲" headerClass="adm-num" bodyClass="adm-num" style="width: 80px" />
      <Column field="created_at" header="创建时间" style="width: 140px">
        <template #body="{ data }"><span class="adm-mono adm-muted">{{ formatDate(data.created_at) }}</span></template>
      </Column>
      <Column header="" bodyClass="adm-num" style="width: 104px">
        <template #body="{ data }">
          <Button
            icon="pi pi-eye"
            severity="secondary"
            text
            size="small"
            :aria-label="`查看 ${data.name} 的歌曲`"
            v-tooltip.top="'查看歌曲'"
            @click="openDetail(data)"
          />
          <Button
            icon="pi pi-trash"
            severity="secondary"
            text
            size="small"
            :aria-label="`删除歌单 ${data.name}`"
            v-tooltip.top="'删除歌单'"
            :disabled="pending.has(data.id)" @click="confirmDeletePlaylist(data)"
          />
        </template>
      </Column>
    </DataTable>

    <!-- 歌单详情弹窗 -->
    <Dialog
      v-model:visible="detailDialog"
      modal
      :style="{ width: '680px', maxWidth: '95vw' }"
      :draggable="false"
    >
      <template #header>
        <span class="detail-head">
          <span class="detail-title">{{ detail ? detail.name : '歌单详情' }}</span>
          <span v-if="detail" class="adm-muted">{{ detail.owner }} · {{ (detail.songs || []).length }} 首</span>
        </span>
      </template>
      <DataTable
        :value="detail?.songs || []"
        :loading="detailLoading"
        scrollable
        scrollHeight="440px"
        dataKey="id"
        class="adm-table detail-table"
      >
        <template #empty><span class="adm-muted">歌单是空的</span></template>
        <Column field="song_name" header="歌曲">
          <template #body="{ data }">
            <span class="name-cell">
              <img v-if="coverOf(data.cover)" :src="coverOf(data.cover)" class="cover" alt="" loading="lazy" referrerpolicy="no-referrer" />
              <span v-else class="cover cover-empty"></span>
              <span class="name-text">{{ data.song_name || data.song_id }}</span>
            </span>
          </template>
        </Column>
        <Column field="artist" header="歌手" style="width: 140px">
          <template #body="{ data }"><span class="adm-muted">{{ data.artist }}</span></template>
        </Column>
        <Column field="album" header="专辑" style="width: 140px">
          <template #body="{ data }"><span class="adm-muted">{{ data.album }}</span></template>
        </Column>
        <Column header="" bodyClass="adm-num" style="width: 56px">
          <template #body="{ data }">
            <Button
              icon="pi pi-times"
              severity="secondary"
              text
              size="small"
              :aria-label="`从歌单移除 ${data.song_name || data.song_id}`"
              v-tooltip.top="'移除歌曲'"
              :disabled="pending.has(detail.id)" @click="confirmRemoveSong(data)"
            />
          </template>
        </Column>
      </DataTable>
    </Dialog>
  </div>
</template>

<script>
import dayjs from 'dayjs'
import { latestRequest } from '../../utils/latestRequest'
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'
import IconField from 'primevue/iconfield'
import InputIcon from 'primevue/inputicon'
import DataTable from 'primevue/datatable'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import Tooltip from 'primevue/tooltip'
import { safeNeteaseThumb } from '../../utils/imgThumb'
import { getAdminPlaylists, getAdminPlaylistDetail, deleteAdminPlaylist, removeAdminPlaylistSong } from '../../api/adminApi'

export default {
  name: 'AdminPlaylists',
  components: {
    Button,
    InputText,
    IconField,
    InputIcon,
    DataTable,
    Column,
    Dialog
  },
  directives: {
    tooltip: Tooltip
  },
  data() {
    return {
      playlists: [],
      total: 0,
      page: 1,
      pageSize: 10,
      search: '',
      loading: false,
      pageRequest: latestRequest(),
      pending: new Set(),
      disposed: false,
      // 详情
      detailDialog: false,
      detailRequest: latestRequest(),
      detail: null,
      detailLoading: false
    }
  },
  watch: {
    detailDialog(open) {
      if (!open) this.detailRequest.cancel()
    },
    // 输入即搜，停顿 300ms 再请求
    search() {
      this.pageRequest.cancel()
      clearTimeout(this.searchTimer)
      this.searchTimer = setTimeout(() => this.loadPlaylists(1), 300)
    }
  },
  created() {
    this.loadPlaylists()
  },
  beforeUnmount() {
    this.disposed = true
    this.detailRequest.cancel()
    this.pageRequest.cancel()
    clearTimeout(this.searchTimer)
  },
  methods: {
    formatDate(d) {
      return dayjs(d).format('YYYY-MM-DD')
    },
    coverOf(url) {
      return safeNeteaseThumb(url, 80)
    },
    async loadPlaylists(page) {
      if (this.disposed) return
      clearTimeout(this.searchTimer)
      const signal = this.pageRequest.begin()
      if (page) this.page = page
      this.loading = true
      try {
        const res = await getAdminPlaylists({ page: this.page, pageSize: this.pageSize, search: this.search, signal })
        if (signal.aborted) return
        if (res.data.code === 200) {
          this.playlists = res.data.data.list.map(p => ({
            ...p,
            song_count: parseInt(p.song_count, 10)
          }))
          this.total = res.data.data.total
        }
      } catch (err) {
        if (!signal.aborted) this.toastError(err, '加载歌单列表失败')
      } finally {
        if (!signal.aborted) this.loading = false
      }
    },
    onPage(event) {
      this.page = event.page + 1
      this.pageSize = event.rows
      this.loadPlaylists()
    },
    // ---------- 详情 ----------
    async openDetail(playlist) {
      const signal = this.detailRequest.begin()
      this.detail = { ...playlist, songs: [] }
      this.detailDialog = true
      this.detailLoading = true
      try {
        const res = await getAdminPlaylistDetail(playlist.id, signal)
        if (signal.aborted || !this.detailDialog) return
        if (res.data.code === 200) {
          this.detail = res.data.data
        }
      } catch (err) {
        if (!signal.aborted) this.toastError(err, '加载歌单详情失败')
      } finally {
        if (!signal.aborted) this.detailLoading = false
      }
    },
    // ---------- 删除歌单 ----------
    confirmDeletePlaylist(playlist) {
      this.$confirm.require({
        message: `确定删除歌单「${playlist.name}」（创建者：${playlist.owner}，共 ${playlist.song_count} 首歌）吗？此操作不可恢复。`,
        header: '删除歌单',
        icon: 'pi pi-exclamation-triangle',
        rejectProps: { label: '取消', severity: 'secondary', outlined: true },
        acceptProps: { label: '删除' },
        accept: async () => {
          if (this.disposed || this.pending.has(playlist.id)) return
          this.pending.add(playlist.id)
          try {
            await deleteAdminPlaylist(playlist.id)
            this.$toast.add({ severity: 'success', summary: '删除成功', detail: `歌单「${playlist.name}」已删除`, life: 3000 })
            if (this.playlists.length === 1 && this.page > 1) this.page -= 1
            this.loadPlaylists()
          } catch (err) {
            this.toastError(err, '删除失败')
          } finally {
            this.pending.delete(playlist.id)
          }
        }
      })
    },
    // ---------- 移除歌曲 ----------
    confirmRemoveSong(song) {
      const detail = this.detail
      if (!detail || this.detailLoading) return
      const { id } = detail
      const songId = song.song_id
      this.$confirm.require({
        message: `确定从歌单中移除「${song.song_name || song.song_id}」吗？`,
        header: '移除歌曲',
        icon: 'pi pi-exclamation-triangle',
        rejectProps: { label: '取消', severity: 'secondary', outlined: true },
        acceptProps: { label: '移除' },
        accept: async () => {
          if (this.disposed || !this.detailDialog || this.detail !== detail || this.pending.has(id)) return
          this.pending.add(id)
          try {
            await removeAdminPlaylistSong(id, songId)
            if (this.disposed) return
            if (this.detail === detail) detail.songs = detail.songs.filter(s => s.song_id !== songId)
            else if (this.detailDialog && this.detail?.id === id) this.openDetail(this.detail)
            this.$toast.add({ severity: 'success', summary: '移除成功', detail: `已移除「${song.song_name || song.song_id}」`, life: 3000 })
            this.loadPlaylists()
          } catch (err) {
            this.toastError(err, '移除失败')
          } finally {
            this.pending.delete(id)
          }
        }
      })
    },
    toastError(err, fallback) {
      this.$toast.add({ severity: 'error', summary: '出错了', detail: err.response?.data?.msg || fallback, life: 4000 })
    }
  }
}
</script>

<style lang="scss" scoped>
.admin-playlists {
  display: flex;
  flex-direction: column;
  gap: 20px;
  max-width: 1200px;
}

.head-tools :deep(.p-inputtext) {
  width: 240px;
}

.name-cell {
  display: inline-flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  max-width: 100%;
}

.name-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cover {
  width: 32px;
  height: 32px;
  border-radius: 6px;
  object-fit: cover;
  flex-shrink: 0;
}

.cover-empty {
  background: var(--adm-raised);
  box-shadow: inset 0 0 0 1px var(--adm-hair);
}

.detail-head {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  font-size: 13px;
}

.detail-title {
  font-size: 16px;
  font-weight: 500;
  color: var(--adm-ink-1);
}

.detail-table {
  border-radius: 10px;
  box-shadow: 0 0 0 1px var(--adm-hair);
}

@media (max-width: 768px) {
  .head-tools {
    width: 100%;

    :deep(.p-iconfield),
    :deep(.p-inputtext) {
      width: 100%;
    }
  }
}
</style>
