<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { ArrowDown, DataLine, Expand, Fold, SwitchButton, Tickets, Promotion, User } from '@element-plus/icons-vue'
import { appConfig } from '@/config'
import { useAuthStore } from '@/stores/auth'

/**
 * 后台主框架
 * 左侧菜单 + 顶部用户区 + 内容区；窄屏（平板/小窗口）自动折叠菜单。
 */
const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()

/** 菜单是否折叠 */
const isCollapse = ref(false)

/** 当前高亮菜单：详情页通过 meta.activeMenu 指定父级菜单 */
const activeMenu = computed(() => route.meta.activeMenu ?? route.path)

/** 页面标题（取自路由 meta） */
const pageTitle = computed(() => route.meta.title ?? '后台管理')

/** 头像占位文字：取展示名称首字 */
const avatarText = computed(() => authStore.displayName.slice(0, 1))

/** 窄屏断点监听，窗口尺寸变化时自动折叠菜单 */
let mediaQuery: MediaQueryList | null = null

function handleMediaChange(event: MediaQueryListEvent): void {
  isCollapse.value = event.matches
}

onMounted(() => {
  mediaQuery = window.matchMedia('(max-width: 1100px)')
  isCollapse.value = mediaQuery.matches
  mediaQuery.addEventListener('change', handleMediaChange)
})

onUnmounted(() => {
  mediaQuery?.removeEventListener('change', handleMediaChange)
})

/** 顶部用户下拉操作 */
async function handleCommand(command: string): Promise<void> {
  if (command !== 'logout') return

  try {
    await ElMessageBox.confirm('退出后需要重新登录，确定继续吗？', '退出登录', {
      type: 'warning',
      confirmButtonText: '退出',
      cancelButtonText: '取消'
    })
  } catch {
    // 用户取消，不做任何处理
    return
  }

  await authStore.logout()
  ElMessage.success('已退出登录')
  await router.replace({ name: 'login' })
}
</script>

<template>
  <el-container class="admin-layout">
    <!-- 左侧导航 -->
    <el-aside :width="isCollapse ? '64px' : '220px'" class="admin-aside">
      <div class="brand" :class="{ 'brand--mini': isCollapse }">
        <span class="brand__logo">普</span>
        <div v-if="!isCollapse" class="brand__text">
          <p class="brand__title">普瑞后台</p>
          <p class="brand__sub">项目2 · 数据管理</p>
        </div>
      </div>

      <el-menu
        :default-active="activeMenu"
        :collapse="isCollapse"
        :collapse-transition="false"
        router
        class="admin-menu"
        background-color="transparent"
        text-color="#c3cbd8"
        active-text-color="#ffffff"
      >
        <el-menu-item index="/dashboard">
          <el-icon><DataLine /></el-icon>
          <template #title>数据看板</template>
        </el-menu-item>
        <el-menu-item index="/submissions">
          <el-icon><Tickets /></el-icon>
          <template #title>提交记录</template>
        </el-menu-item>
        <el-menu-item index="/activities">
          <el-icon><Promotion /></el-icon>
          <template #title>营销活动</template>
        </el-menu-item>
        <!-- 用户管理仅 admin 账号可见，避免非管理员看到无权访问的菜单 -->
        <el-menu-item v-if="authStore.isAdmin" index="/users">
          <el-icon><User /></el-icon>
          <template #title>用户管理</template>
        </el-menu-item>
      </el-menu>

      <div v-if="!isCollapse" class="aside-footer">
        <p>数据来源：项目1 H5 表单</p>
        <p>V1.0.0</p>
      </div>
    </el-aside>

    <!-- 右侧主体 -->
    <el-container class="admin-body">
      <el-header class="admin-header">
        <div class="header-left">
          <el-button text class="collapse-btn" title="折叠 / 展开菜单" @click="isCollapse = !isCollapse">
            <el-icon :size="18">
              <component :is="isCollapse ? Expand : Fold" />
            </el-icon>
          </el-button>
          <div>
            <h1 class="header-title">{{ pageTitle }}</h1>
            <p class="header-sub">查看与管理 H5 表单收集的用户信息</p>
          </div>
        </div>

        <div class="header-right">
          <el-tag v-if="appConfig.useMock" type="warning" effect="plain" size="small">模拟数据</el-tag>

          <el-dropdown trigger="click" @command="handleCommand">
            <span class="user-entry">
              <el-avatar :size="30" class="user-avatar">{{ avatarText }}</el-avatar>
              <span class="user-name">{{ authStore.displayName }}</span>
              <el-tag size="small" :type="authStore.isAdmin ? 'success' : 'info'" effect="plain">
                {{ authStore.roleLabel }}
              </el-tag>
              <el-icon><ArrowDown /></el-icon>
            </span>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item command="logout">
                  <el-icon><SwitchButton /></el-icon>退出登录
                </el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </div>
      </el-header>

      <el-main class="admin-main">
        <!-- 直接渲染路由页面，不额外包裹过渡动画，避免列表/看板切换时动画阻塞交互 -->
        <router-view />
      </el-main>
    </el-container>
  </el-container>
</template>

<style scoped>
.admin-layout {
  height: 100vh;
  overflow: hidden;
}

/* ---------- 左侧导航 ---------- */
.admin-aside {
  display: flex;
  flex-direction: column;
  background-color: var(--app-aside-bg);
  transition: width 0.2s ease;
  overflow: hidden;
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 60px;
  padding: 0 16px;
  background-color: var(--app-aside-bg-deep);
  flex-shrink: 0;
}

.brand--mini {
  justify-content: center;
  padding: 0;
}

.brand__logo {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 9px;
  background: linear-gradient(135deg, #1989fa 0%, #4f7cff 100%);
  color: #fff;
  font-size: 16px;
  font-weight: 700;
  flex-shrink: 0;
}

.brand__title {
  margin: 0;
  color: #fff;
  font-size: 15px;
  font-weight: 600;
  white-space: nowrap;
}

.brand__sub {
  margin: 2px 0 0;
  color: rgba(255, 255, 255, 0.45);
  font-size: 11px;
  white-space: nowrap;
}

.admin-menu {
  flex: 1;
  padding: 10px 8px;
  border-right: none;
  overflow-x: hidden;
}

.admin-menu :deep(.el-menu-item) {
  height: 44px;
  margin-bottom: 4px;
  border-radius: 8px;
}

.admin-menu :deep(.el-menu-item:hover) {
  background-color: rgba(255, 255, 255, 0.08);
}

.admin-menu :deep(.el-menu-item.is-active) {
  background: linear-gradient(90deg, #1989fa 0%, #3f7cff 100%);
  color: #fff;
}

.aside-footer {
  padding: 12px 16px;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
  color: rgba(255, 255, 255, 0.32);
  font-size: 11px;
  line-height: 1.6;
}

.aside-footer p {
  margin: 0;
}

/* ---------- 顶部 ---------- */
.admin-body {
  min-width: 0;
}

.admin-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 60px;
  padding: 0 20px;
  background-color: #fff;
  border-bottom: 1px solid var(--app-border);
  box-shadow: 0 1px 2px rgba(16, 24, 40, 0.03);
}

.header-left {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.collapse-btn {
  padding: 6px;
  color: var(--app-text-secondary);
}

.header-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--app-text);
}

.header-sub {
  margin: 2px 0 0;
  font-size: 12px;
  color: var(--app-text-secondary);
}

.header-right {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-shrink: 0;
}

.user-entry {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  outline: none;
  color: var(--app-text);
}

.user-avatar {
  background: linear-gradient(135deg, #1989fa 0%, #4f7cff 100%);
  color: #fff;
  font-size: 14px;
}

.user-name {
  font-size: 13px;
  font-weight: 500;
}

/* ---------- 内容区 ---------- */
.admin-main {
  padding: 20px;
  background-color: var(--app-content-bg);
  overflow-y: auto;
}

/* 窄屏隐藏副标题，避免顶部拥挤 */
@media (max-width: 900px) {
  .header-sub {
    display: none;
  }

  .user-name {
    display: none;
  }
}
</style>
