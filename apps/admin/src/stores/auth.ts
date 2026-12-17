import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { fetchProfile, login as loginApi, logout as logoutApi } from '@/api/auth'
import { STORAGE_KEYS } from '@/config'
import type { AdminUser, LoginPayload } from '@/types/admin'
import { read, readJSON, remove, write, writeJSON } from '@/utils/storage'

/**
 * 后台登录状态
 * 负责令牌与用户信息的持久化，页面只关心状态，不直接操作 localStorage。
 */
export const useAuthStore = defineStore('auth', () => {
  // 初始化时从本地恢复，避免刷新页面丢失登录态
  const token = ref<string>(read(STORAGE_KEYS.token))
  const user = ref<AdminUser | null>(readJSON<AdminUser>(STORAGE_KEYS.user))

  /** 是否已登录（仅判断令牌是否存在，令牌有效性由接口校验） */
  const isLoggedIn = computed(() => Boolean(token.value))
  /**
   * 是否为管理员：统一用 username === 'admin' 判断，
   * 与后端 middleware/auth.ts 保持一致，role 字段仅用于展示标签。
   */
  const isAdmin = computed(() => user.value?.username === 'admin')
  /** 是否允许导出 */
  const canExport = computed(() => isAdmin.value)
  /** 展示名称：优先姓名，其次账号 */
  const displayName = computed(() => user.value?.name || user.value?.username || '未登录')
  /** 角色中文名：管理员（系统管理员）/ 营销人员 */
  const roleLabel = computed(() => (isAdmin.value ? '管理员' : '营销人员'))

  /** 登录并持久化令牌 */
  async function login(payload: LoginPayload): Promise<void> {
    const result = await loginApi(payload)
    token.value = result.token
    user.value = result.user
    write(STORAGE_KEYS.token, result.token)
    writeJSON(STORAGE_KEYS.user, result.user)
  }

  /** 拉取当前登录用户（刷新页面后本地只有令牌时使用） */
  async function loadProfile(): Promise<void> {
    if (!token.value) return
    const profile = await fetchProfile()
    user.value = profile
    writeJSON(STORAGE_KEYS.user, profile)
  }

  /** 仅清理本地登录态（登录失效时调用，不再请求后端） */
  function clearSession(): void {
    token.value = ''
    user.value = null
    remove(STORAGE_KEYS.token)
    remove(STORAGE_KEYS.user)
  }

  /** 主动退出登录：先通知服务端，再清理本地状态 */
  async function logout(): Promise<void> {
    try {
      await logoutApi()
    } catch {
      // 服务端异常不影响本地退出，避免用户被卡在已失效的登录态中
    } finally {
      clearSession()
    }
  }

  return {
    token,
    user,
    isLoggedIn,
    isAdmin,
    canExport,
    displayName,
    roleLabel,
    login,
    loadProfile,
    clearSession,
    logout
  }
})
