import { appConfig } from '@/config'
import type { AdminUser, LoginPayload, LoginResult } from '@/types/admin'
import { request } from './http'
import { mockApi } from './mock'

/**
 * 后台认证接口
 * 接口路径约定（与项目1共用同一后端）：
 *   POST /admin/auth/login    账号密码登录
 *   GET  /admin/auth/profile  获取当前登录用户
 *   POST /admin/auth/logout   退出登录
 */

/** 登录 */
export function login(payload: LoginPayload): Promise<LoginResult> {
  if (appConfig.useMock) {
    return mockApi.login(payload)
  }
  return request<LoginResult>({
    url: '/admin/auth/login',
    method: 'post',
    data: payload
  })
}

/** 获取当前登录用户信息 */
export function fetchProfile(): Promise<AdminUser> {
  if (appConfig.useMock) {
    return mockApi.profile()
  }
  return request<AdminUser>({
    url: '/admin/auth/profile',
    method: 'get'
  })
}

/** 退出登录：服务端负责让令牌失效 */
export function logout(): Promise<void> {
  if (appConfig.useMock) {
    return mockApi.logout()
  }
  return request<void>({
    url: '/admin/auth/logout',
    method: 'post'
  })
}
