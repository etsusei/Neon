<template>
  <div class="admin-layout">
    <Toast position="top-right" />
    <ConfirmDialog :draggable="false" />

    <!-- 侧边栏 -->
    <aside class="admin-sidebar">
      <div class="sidebar-brand">
        <span class="brand-name">Neon</span>
        <span class="brand-sub">管理</span>
      </div>

      <nav class="sidebar-nav" aria-label="管理后台">
        <router-link
          v-for="item in navItems"
          :key="item.route"
          :to="{ name: item.route }"
          class="nav-item"
          active-class="nav-item-active"
        >
          <i :class="item.icon" aria-hidden="true"></i>
          <span>{{ item.label }}</span>
        </router-link>
      </nav>

      <div class="sidebar-footer">
        <span class="footer-avatar" aria-hidden="true">{{ usernameInitial }}</span>
        <span class="footer-who">
          <span class="footer-username">{{ username }}</span>
          <span class="footer-role">管理员</span>
        </span>
        <Button
          :icon="isDark ? 'pi pi-sun' : 'pi pi-moon'"
          severity="secondary"
          text
          size="small"
          :aria-label="isDark ? '切换为浅色模式' : '切换为深色模式'"
          v-tooltip.top="isDark ? '浅色模式' : '深色模式'"
          @click="toggleDark"
        />
        <Button
          icon="pi pi-home"
          severity="secondary"
          text
          size="small"
          aria-label="返回前台"
          v-tooltip.top="'返回前台'"
          @click="$router.push('/')"
        />
        <Button
          icon="pi pi-sign-out"
          severity="secondary"
          text
          size="small"
          aria-label="退出登录"
          v-tooltip.top="'退出登录'"
          @click="logout"
        />
      </div>
    </aside>

    <!-- 内容区 -->
    <main class="admin-content">
      <router-view />
    </main>
  </div>
</template>

<script>
import Button from 'primevue/button'
import Toast from 'primevue/toast'
import ConfirmDialog from 'primevue/confirmdialog'
import Tooltip from 'primevue/tooltip'
import { clearNeteaseLogin } from '../../utils/neteaseAuth'

const DARK_KEY = 'admin_dark_mode'

export default {
  name: 'AdminLayout',
  components: {
    Button,
    Toast,
    ConfirmDialog
  },
  directives: {
    tooltip: Tooltip
  },
  data() {
    return {
      isDark: false,
      navItems: [
        { route: 'AdminDashboard', label: '概览', icon: 'pi pi-chart-bar' },
        { route: 'AdminUsers', label: '用户', icon: 'pi pi-users' },
        { route: 'AdminPlaylists', label: '歌单', icon: 'pi pi-list' }
      ]
    }
  },
  computed: {
    username() {
      try {
        return JSON.parse(localStorage.getItem('user_info') || '{}').username || 'Admin'
      } catch (e) {
        return 'Admin'
      }
    },
    usernameInitial() {
      return this.username.charAt(0).toUpperCase()
    }
  },
  created() {
    // 管理后台的设计变量挂在 html 上：弹窗、Toast 会 teleport 到 body，也要能取到
    document.documentElement.classList.add('admin-theme')
    // 恢复深色模式偏好
    this.isDark = localStorage.getItem(DARK_KEY) === '1'
    this.applyDark()
  },
  unmounted() {
    // 离开管理后台时移除这些 class，不影响前台页面
    document.documentElement.classList.remove('admin-dark', 'admin-theme')
  },
  methods: {
    toggleDark() {
      this.isDark = !this.isDark
      localStorage.setItem(DARK_KEY, this.isDark ? '1' : '0')
      this.applyDark()
    },
    applyDark() {
      document.documentElement.classList.toggle('admin-dark', this.isDark)
    },
    logout() {
      localStorage.removeItem('auth_token')
      localStorage.removeItem('user_info')
      // 与前台设置页的退出一致：同时清掉网易云登录态，避免共享设备上残留
      clearNeteaseLogin()
      this.$router.push('/login')
    }
  }
}
</script>

<style lang="scss">
/*
 * 管理后台设计变量（非 scoped，挂在 html.admin-theme 上，teleport 出去的弹窗也能用）。
 * 规则与前台一致：石墨中性色 + 墨色，没有强调色；颜色只来自专辑封面。
 */
html.admin-theme {
  --adm-side: #fafafa;
  --adm-page: #fafafa;
  --adm-card: #ffffff;
  --adm-raised: #f4f4f5;
  --adm-hair: rgba(23, 23, 23, 0.08);
  --adm-ink-1: #171717;
  --adm-ink-2: #525252;
  --adm-ink-3: #737373;
  --adm-bar: #171717;
  --adm-track: #e4e4e7;
  --adm-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
  --adm-font: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  --adm-mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
  --adm-ease: cubic-bezier(0.22, 1, 0.36, 1);
}

html.admin-theme.admin-dark {
  --adm-side: #0f0f10;
  --adm-page: #141415;
  --adm-card: #19191b;
  --adm-raised: #232325;
  --adm-hair: rgba(237, 237, 237, 0.08);
  --adm-ink-1: #ededed;
  --adm-ink-2: #a1a1a6;
  --adm-ink-3: #85858b;
  --adm-bar: #ededed;
  --adm-track: #3f3f46;
  --adm-shadow: none;
}

/* 后台通用：等宽数字、标题、卡片、表格。
   前台 #app 设了全局 text-align: center，后台统一改回左对齐 */
.admin-layout,
.admin-theme .p-dialog,
.admin-theme .p-toast {
  font-family: var(--adm-font);
  font-variant-numeric: tabular-nums;
  text-align: left;
}

.admin-theme .adm-mono {
  font-family: var(--adm-mono);
  font-size: 12px;
}

.admin-theme .adm-muted {
  color: var(--adm-ink-3);
}

.admin-theme .adm-page-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  min-height: 36px;
}

.admin-theme .adm-page-title {
  margin: 0;
  font-size: 22px;
  line-height: 28px;
  font-weight: 500;
  letter-spacing: -0.01em;
  color: var(--adm-ink-1);
}

.admin-theme .adm-card {
  background: var(--adm-card);
  border-radius: 14px;
  box-shadow: 0 0 0 1px var(--adm-hair), var(--adm-shadow);
}

/* PrimeVue DataTable：表头弱化、行高统一、只用细线 */
.admin-theme .adm-table {
  overflow: hidden;

  .p-datatable-table-container {
    border-radius: 14px 14px 0 0;
  }

  .p-datatable-thead > tr > th {
    background: var(--adm-card);
    color: var(--adm-ink-3);
    font-size: 12px;
    font-weight: 400;
    padding: 10px 16px;
    border-color: var(--adm-hair);
  }

  .p-datatable-tbody > tr {
    background: var(--adm-card);
    transition: background-color 150ms var(--adm-ease);

    &:hover {
      background: var(--adm-raised);
    }

    > td {
      padding: 6px 16px;
      height: 48px;
      border-color: var(--adm-hair);
      color: var(--adm-ink-1);
      font-size: 14px;
    }
  }

  .p-paginator {
    background: var(--adm-card);
    border-top: 1px solid var(--adm-hair);
    border-radius: 0 0 14px 14px;
    font-family: var(--adm-mono);
    font-size: 12px;
  }

  .adm-num {
    text-align: right;
  }

  th.adm-num .p-datatable-column-header-content {
    justify-content: flex-end;
  }
}

/* 弹窗表单：标签用次要墨色，按钮右对齐 */
.admin-theme .adm-form {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding-top: 4px;

  .adm-field {
    display: flex;
    flex-direction: column;
    gap: 6px;

    > label {
      font-size: 13px;
      color: var(--adm-ink-2);
    }
  }

  .adm-hint {
    font-size: 12px;
    color: var(--adm-ink-3);
  }

  .adm-inline {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    font-size: 14px;
    color: var(--adm-ink-1);
  }

  .adm-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding-top: 4px;
  }
}
</style>

<style lang="scss" scoped>
.admin-layout {
  display: flex;
  min-height: 100vh;
  background: var(--adm-page);
  color: var(--adm-ink-1);
}

/* ---------- 侧边栏 ---------- */
.admin-sidebar {
  width: 232px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 24px;
  padding: 16px 12px;
  background: var(--adm-side);
  box-shadow: inset -1px 0 0 var(--adm-hair);
  position: sticky;
  top: 0;
  height: 100vh;
}

.sidebar-brand {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 4px 8px;

  .brand-name {
    font-size: 16px;
    font-weight: 600;
    letter-spacing: -0.01em;
  }

  .brand-sub {
    font-size: 12px;
    color: var(--adm-ink-3);
  }
}

.sidebar-nav {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.nav-item {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 34px;
  padding: 0 8px;
  border-radius: 8px;
  color: var(--adm-ink-2);
  text-decoration: none;
  font-size: 14px;
  transition: background-color 150ms var(--adm-ease), color 150ms var(--adm-ease);

  i {
    width: 16px;
    font-size: 14px;
    color: var(--adm-ink-3);
  }

  &:hover {
    background: var(--adm-raised);
    color: var(--adm-ink-1);
  }
}

.nav-item-active {
  background: var(--adm-card);
  color: var(--adm-ink-1);
  font-weight: 500;
  box-shadow: 0 0 0 1px var(--adm-hair), var(--adm-shadow);

  i {
    color: var(--adm-ink-1);
  }
}

.sidebar-footer {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 8px;
}

.footer-avatar {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 500;
  color: var(--adm-ink-2);
  background: var(--adm-raised);
  box-shadow: inset 0 0 0 1px var(--adm-hair);
  margin-right: 4px;
}

.footer-who {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  line-height: 1.3;

  .footer-username {
    font-size: 13px;
    font-weight: 500;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .footer-role {
    font-size: 12px;
    color: var(--adm-ink-3);
  }
}

/* ---------- 内容区 ---------- */
.admin-content {
  flex: 1;
  min-width: 0;
  padding: 28px 32px 40px;
}

@media (max-width: 768px) {
  .admin-sidebar {
    width: 60px;
    padding: 16px 8px;
    align-items: center;

    .brand-sub,
    .footer-who,
    .footer-avatar,
    .nav-item span {
      display: none;
    }

    .sidebar-brand {
      padding: 4px 0;
    }

    .nav-item {
      justify-content: center;
      width: 40px;
      padding: 0;
    }

    .sidebar-footer {
      flex-direction: column;
      padding: 0;
    }
  }

  .admin-content {
    padding: 20px 16px;
  }
}
</style>
