<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { ArrowDown, DataLine, Expand, Fold, Lock, Promotion, SwitchButton, Tickets, User } from '@element-plus/icons-vue'
import { appConfig } from '@/config'
import { changePassword } from '@/api/users'
import { UNAUTHORIZED_EVENT } from '@/api/http'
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

/** 是否为管理员（admin 账号），用于改密码弹窗判断是否需要原密码 */
const isAdmin = computed(() => authStore.isAdmin)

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

// ===========================================================================
// 头像下拉 + 修改密码弹窗
// ===========================================================================

/** 改密码弹窗状态 */
const pwdDialogVisible = ref(false)
const pwdDialogLoading = ref(false)
interface PwdFormState {
  oldPassword: string
  newPassword: string
  confirmPassword: string
}
const pwdForm = reactive<PwdFormState>({ oldPassword: '', newPassword: '', confirmPassword: '' })
const pwdFormRef = ref()
const pwdFormRules = computed(() => ({
  // 管理员免原密码，营销人员必须填
  oldPassword: isAdmin.value
    ? []
    : [{ required: true, message: '请输入原密码', trigger: 'blur' }],
  newPassword: [
    { required: true, message: '请输入新密码', trigger: 'blur' },
    { min: 6, max: 128, message: '密码长度 6–128 位', trigger: 'blur' }
  ],
  confirmPassword: [
    { required: true, message: '请再次输入新密码', trigger: 'blur' },
    {
      validator: (_rule: unknown, value: string, callback: (err?: Error) => void) => {
        if (!value) {
          callback(new Error('请再次输入新密码'))
        } else if (value !== pwdForm.newPassword) {
          callback(new Error('两次输入的密码不一致'))
        } else {
          callback()
        }
      },
      trigger: 'blur'
    }
  ]
}))

function openChangePassword(): void {
  pwdForm.oldPassword = ''
  pwdForm.newPassword = ''
  pwdForm.confirmPassword = ''
  pwdDialogVisible.value = true
  pwdFormRef.value?.clearValidate()
}

async function handleChangePasswordSubmit(): Promise<void> {
  if (!pwdFormRef.value) return
  try {
    await pwdFormRef.value.validate()
  } catch {
    return
  }
  const userId = authStore.user?.id
  if (!userId) {
    ElMessage.error('登录态异常，请刷新后重试')
    return
  }
  pwdDialogLoading.value = true
  try {
    await changePassword(userId, {
      newPassword: pwdForm.newPassword,
      // 管理员免原密码，营销人员必须带上
      oldPassword: isAdmin.value ? undefined : pwdForm.oldPassword
    })
    ElMessage.success('密码修改成功，即将跳转登录页')
    pwdDialogVisible.value = false
    // 清除本地登录态 + 派发事件让应用跳登录页
    authStore.clearSession()
    window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT))
  } catch (error) {
    ElMessage.error((error as Error).message || '密码修改失败')
  } finally {
    pwdDialogLoading.value = false
  }
}

/** 顶部用户下拉操作 */
async function handleCommand(command: string): Promise<void> {
  if (command === 'changePassword') {
    openChangePassword()
    return
  }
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
    </el-aside>

    <el-container>
      <el-header class="admin-header">
        <div class="header-left">
          <el-button
            text
            class="collapse-btn"
            title="折叠 / 展开菜单"
            @click="isCollapse = !isCollapse"
          >
            <el-icon :size="18">
              <Fold v-if="!isCollapse" />
              <Expand v-else />
            </el-icon>
          </el-button>
          <h1 class="page-title">{{ pageTitle }}</h1>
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
                <el-dropdown-item command="changePassword">
                  <el-icon><Lock /></el-icon>修改密码
                </el-dropdown-item>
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

    <!-- 修改密码弹窗：嵌在布局底部，任何页面都能弹出 -->
    <el-dialog
      v-model="pwdDialogVisible"
      :title="isAdmin ? '修改密码（管理员免原密码）' : '修改密码'"
      width="420px"
      :close-on-click-modal="false"
      append-to-body
    >
      <el-alert
        type="info"
        show-icon
        :closable="false"
        :title="isAdmin
          ? '管理员可直接输入新密码，无需原密码。'
          : '请先输入原密码，再设置新密码。'"
        style="margin-bottom: 16px"
      />
      <el-form
        ref="pwdFormRef"
        :model="pwdForm"
        :rules="pwdFormRules"
        label-width="96px"
        @submit.prevent
      >
        <el-form-item v-if="!isAdmin" label="原密码" prop="oldPassword">
          <el-input
            v-model="pwdForm.oldPassword"
            type="password"
            show-password
            placeholder="请输入当前登录密码"
            maxlength="128"
          />
        </el-form-item>
        <el-form-item label="新密码" prop="newPassword">
          <el-input
            v-model="pwdForm.newPassword"
            type="password"
            show-password
            placeholder="6–128 位"
            maxlength="128"
          />
        </el-form-item>
        <el-form-item label="确认密码" prop="confirmPassword">
          <el-input
            v-model="pwdForm.confirmPassword"
            type="password"
            show-password
            placeholder="再次输入新密码"
            maxlength="128"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="pwdDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="pwdDialogLoading" @click="handleChangePasswordSubmit">
          确认修改
        </el-button>
      </template>
    </el-dialog>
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
  color: #6b7584;
  font-size: 11px;
}

.admin-menu {
  flex: 1;
  border-right: none;
  padding: 8px 10px;
}

.admin-menu :deep(.el-menu-item) {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 42px;
  margin-bottom: 4px;
  border-radius: 8px;
  padding: 0 12px;
  transition: background-color 0.15s;
}

.admin-menu :deep(.el-menu-item:hover) {
  background-color: rgba(255, 255, 255, 0.06);
}

.admin-menu :deep(.el-menu-item.is-active) {
  background: linear-gradient(90deg, rgba(79, 124, 255, 0.25) 0%, transparent 100%);
  color: #fff;
}

.admin-menu :deep(.el-menu-item .el-icon) {
  margin-right: 0;
}

/* ---------- 顶部导航 ---------- */
.admin-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 60px;
  padding: 0 20px;
  background-color: var(--app-bg);
  border-bottom: 1px solid var(--app-border);
  flex-shrink: 0;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 8px;
}

.collapse-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 6px;
  border-radius: 6px;
  color: var(--app-text-secondary);
}

.collapse-btn:hover {
  background-color: var(--app-bg-hover);
  color: var(--app-text);
}

.page-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}

.header-right {
  display: flex;
  align-items: center;
  gap: 12px;
}

.user-entry {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  padding: 4px 10px 4px 4px;
  border-radius: 20px;
  transition: background-color 0.15s;
}

.user-entry:hover {
  background-color: var(--app-bg-hover);
}

.user-avatar {
  background: linear-gradient(135deg, #1989fa 0%, #4f7cff 100%);
  color: #fff;
  font-weight: 600;
}

.user-name {
  font-size: 14px;
  font-weight: 500;
}

/* ---------- 内容区 ---------- */
.admin-main {
  background-color: var(--app-bg);
  padding: 20px;
  overflow: auto;
}

/* ---------- 窄屏 ---------- */
@media (max-width: 768px) {
  .user-name,
  .user-entry .el-tag {
    display: none;
  }

  .page-title {
    font-size: 14px;
  }
}
</style>
