<template>
  <div class="admin-users">
    <div class="adm-page-head">
      <h1 class="adm-page-title">用户</h1>
      <div class="head-tools">
        <IconField>
          <InputIcon class="pi pi-search" />
          <InputText
            v-model="search"
            placeholder="搜索用户名"
            aria-label="搜索用户名"
            @keyup.enter="loadUsers(1)"
          />
        </IconField>
        <Button label="新建用户" icon="pi pi-plus" :disabled="createLoading" @click="openCreateDialog" />
      </div>
    </div>

    <DataTable
      :value="users"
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
      <template #empty><span class="adm-muted">{{ search ? '没有匹配的用户' : '还没有用户' }}</span></template>

      <Column field="id" header="ID" style="width: 64px">
        <template #body="{ data }"><span class="adm-mono adm-muted">{{ data.id }}</span></template>
      </Column>
      <Column field="username" header="用户名">
        <template #body="{ data }">
          {{ data.username }}<span v-if="data.id === currentUserId" class="adm-muted">（你）</span>
        </template>
      </Column>
      <Column field="is_admin" header="管理员" style="width: 96px">
        <template #body="{ data }">
          <ToggleSwitch
            :modelValue="data.is_admin"
            :disabled="data.id === currentUserId || pending.has(data.id)"
            :aria-label="`${data.username} 是否为管理员`"
            @update:modelValue="toggleAdmin(data, $event)"
          />
        </template>
      </Column>
      <Column field="playlist_count" header="歌单" headerClass="adm-num" bodyClass="adm-num" style="width: 80px" />
      <Column field="created_at" header="注册时间" style="width: 140px">
        <template #body="{ data }"><span class="adm-mono adm-muted">{{ formatDate(data.created_at) }}</span></template>
      </Column>
      <Column header="" bodyClass="adm-num" style="width: 104px">
        <template #body="{ data }">
          <Button
            icon="pi pi-key"
            severity="secondary"
            text
            size="small"
            :aria-label="`重置 ${data.username} 的密码`"
            v-tooltip.top="'重置密码'"
            :disabled="resetLoading || pending.has(data.id)" @click="openResetDialog(data)"
          />
          <Button
            icon="pi pi-trash"
            severity="secondary"
            text
            size="small"
            :disabled="data.id === currentUserId || data.is_admin || pending.has(data.id)"
            :aria-label="`删除 ${data.username}`"
            v-tooltip.top="data.is_admin ? '请先取消管理员再删除' : '删除用户'"
            @click="confirmDelete(data)"
          />
        </template>
      </Column>
    </DataTable>

    <!-- 新建用户弹窗 -->
    <Dialog
      v-model:visible="createDialog"
      modal
      header="新建用户"
      :style="{ width: '400px' }"
      :draggable="false"
    >
      <form @submit.prevent="handleCreate" class="adm-form">
        <div class="adm-field">
          <label for="create-username">用户名</label>
          <InputText id="create-username" v-model="createForm.username" maxlength="50" fluid autofocus />
        </div>
        <div class="adm-field">
          <label for="create-password">密码</label>
          <Password inputId="create-password" v-model="createForm.password" :feedback="false" toggle-mask fluid />
          <span class="adm-hint">至少 6 位</span>
        </div>
        <div class="adm-inline">
          <label for="create-admin">设为管理员<span class="adm-hint" style="display:block">可以管理所有用户和歌单</span></label>
          <ToggleSwitch inputId="create-admin" v-model="createForm.is_admin" />
        </div>
        <Message v-if="createError" severity="error" :closable="false">{{ createError }}</Message>
        <div class="adm-actions">
          <Button type="button" label="取消" severity="secondary" outlined @click="createDialog = false" />
          <Button type="submit" label="创建" :loading="createLoading" />
        </div>
      </form>
    </Dialog>

    <!-- 重置密码弹窗 -->
    <Dialog
      v-model:visible="resetDialog"
      modal
      :header="`重置 ${resetTarget?.username || ''} 的密码`"
      :style="{ width: '400px' }"
      :draggable="false"
    >
      <form @submit.prevent="handleReset" class="adm-form">
        <div class="adm-field">
          <label for="reset-password">新密码</label>
          <Password inputId="reset-password" v-model="resetPassword" :feedback="false" toggle-mask fluid autofocus />
          <span class="adm-hint">至少 6 位。重置后该用户所有已登录的设备都需要重新登录</span>
        </div>
        <Message v-if="resetError" severity="error" :closable="false">{{ resetError }}</Message>
        <div class="adm-actions">
          <Button type="button" label="取消" severity="secondary" outlined @click="resetDialog = false" />
          <Button type="submit" label="重置密码" :loading="resetLoading" />
        </div>
      </form>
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
import ToggleSwitch from 'primevue/toggleswitch'
import Dialog from 'primevue/dialog'
import Password from 'primevue/password'
import Message from 'primevue/message'
import Tooltip from 'primevue/tooltip'
import { getAdminUsers, createAdminUser, updateAdminUser, deleteAdminUser } from '../../api/adminApi'

export default {
  name: 'AdminUsers',
  components: {
    Button,
    InputText,
    IconField,
    InputIcon,
    DataTable,
    Column,
    ToggleSwitch,
    Dialog,
    Password,
    Message
  },
  directives: {
    tooltip: Tooltip
  },
  data() {
    return {
      users: [],
      total: 0,
      page: 1,
      pageSize: 10,
      search: '',
      loading: false,
      pageRequest: latestRequest(),
      pending: new Set(),
      disposed: false,
      // 新建
      createDialog: false,
      createForm: { username: '', password: '', is_admin: false },
      createLoading: false,
      createError: '',
      // 重置密码
      resetDialog: false,
      resetTarget: null,
      resetPassword: '',
      resetLoading: false,
      resetError: ''
    }
  },
  computed: {
    currentUserId() {
      try {
        return JSON.parse(localStorage.getItem('user_info') || '{}').id
      } catch (e) {
        return null
      }
    }
  },
  watch: {
    // 输入即搜，停顿 300ms 再请求
    search() {
      this.pageRequest.cancel()
      clearTimeout(this.searchTimer)
      this.searchTimer = setTimeout(() => this.loadUsers(1), 300)
    }
  },
  created() {
    this.loadUsers()
  },
  beforeUnmount() {
    this.disposed = true
    this.pageRequest.cancel()
    clearTimeout(this.searchTimer)
  },
  methods: {
    formatDate(d) {
      return dayjs(d).format('YYYY-MM-DD')
    },
    async loadUsers(page) {
      if (this.disposed) return
      clearTimeout(this.searchTimer)
      const signal = this.pageRequest.begin()
      if (page) this.page = page
      this.loading = true
      try {
        const res = await getAdminUsers({ page: this.page, pageSize: this.pageSize, search: this.search, signal })
        if (signal.aborted) return
        if (res.data.code === 200) {
          this.users = res.data.data.list.map(u => ({
            ...u,
            playlist_count: parseInt(u.playlist_count, 10)
          }))
          this.total = res.data.data.total
        }
      } catch (err) {
        if (!signal.aborted) this.toastError(err, '加载用户列表失败')
      } finally {
        if (!signal.aborted) this.loading = false
      }
    },
    onPage(event) {
      this.page = event.page + 1
      this.pageSize = event.rows
      this.loadUsers()
    },
    // ---------- 新建 ----------
    openCreateDialog() {
      this.createForm = { username: '', password: '', is_admin: false }
      this.createError = ''
      this.createDialog = true
    },
    async handleCreate() {
      if (this.createLoading) return
      const { username, password } = this.createForm
      if (!username || !password) {
        this.createError = '用户名和密码不能为空'
        return
      }
      if (password.length < 6) {
        this.createError = '密码至少6个字符'
        return
      }
      this.createLoading = true
      try {
        await createAdminUser(this.createForm)
        this.createDialog = false
        this.$toast.add({ severity: 'success', summary: '创建成功', detail: `用户 ${username} 已创建`, life: 3000 })
        this.loadUsers()
      } catch (err) {
        this.createError = err.response?.data?.msg || '创建失败'
      } finally {
        this.createLoading = false
      }
    },
    // ---------- 管理员开关 ----------
    async toggleAdmin(user, value) {
      if (this.pending.has(user.id)) return
      this.pending.add(user.id)
      try {
        await updateAdminUser(user.id, { is_admin: value })
        user.is_admin = value
        if (!this.disposed) this.loadUsers()
        this.$toast.add({
          severity: 'success',
          summary: '更新成功',
          detail: `${user.username} ${value ? '已设为管理员' : '已取消管理员'}`,
          life: 3000
        })
      } catch (err) {
        this.toastError(err, '更新失败')
      } finally {
        this.pending.delete(user.id)
      }
    },
    // ---------- 重置密码 ----------
    openResetDialog(user) {
      this.resetTarget = user
      this.resetPassword = ''
      this.resetError = ''
      this.resetDialog = true
    },
    async handleReset() {
      if (this.resetLoading || !this.resetTarget) return
      if (!this.resetPassword || this.resetPassword.length < 6) {
        this.resetError = '密码至少6个字符'
        return
      }
      this.resetLoading = true
      try {
        await updateAdminUser(this.resetTarget.id, { password: this.resetPassword })
        this.resetDialog = false
        this.$toast.add({ severity: 'success', summary: '重置成功', detail: `${this.resetTarget.username} 的密码已重置`, life: 3000 })
      } catch (err) {
        this.resetError = err.response?.data?.msg || '重置失败'
      } finally {
        this.resetLoading = false
      }
    },
    // ---------- 删除 ----------
    confirmDelete(user) {
      this.$confirm.require({
        message: `确定删除用户「${user.username}」吗？该用户的 ${user.playlist_count} 个歌单及其中歌曲会一并删除，此操作不可恢复。`,
        header: '删除用户',
        icon: 'pi pi-exclamation-triangle',
        rejectProps: { label: '取消', severity: 'secondary', outlined: true },
        acceptProps: { label: '删除' },
        accept: async () => {
          if (this.disposed || this.pending.has(user.id)) return
          this.pending.add(user.id)
          try {
            await deleteAdminUser(user.id)
            this.$toast.add({ severity: 'success', summary: '删除成功', detail: `用户 ${user.username} 已删除`, life: 3000 })
            // 若当前页删空则回退一页
            if (this.users.length === 1 && this.page > 1) this.page -= 1
            this.loadUsers()
          } catch (err) {
            this.toastError(err, '删除失败')
          } finally {
            this.pending.delete(user.id)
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
.admin-users {
  display: flex;
  flex-direction: column;
  gap: 20px;
  max-width: 1200px;
}

.head-tools {
  display: flex;
  align-items: center;
  gap: 8px;

  :deep(.p-inputtext) {
    width: 240px;
  }
}

@media (max-width: 768px) {
  .head-tools {
    width: 100%;

    :deep(.p-iconfield) {
      flex: 1;
    }

    :deep(.p-inputtext) {
      width: 100%;
    }
  }
}
</style>
