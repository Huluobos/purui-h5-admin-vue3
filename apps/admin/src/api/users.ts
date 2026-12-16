import { appConfig } from '@/config'
import type { CreateUserPayload, UserListItem } from '@/types/user'
import { cleanParams, request } from './http'
import { mockApi } from './mock'

/**
 * 用户管理接口（与 apps/server/src/routes/admin-users.routes.ts 对齐）
 *
 * - GET    /admin/users?keyword=xxx       用户列表
 * - GET    /admin/users/search?keyword=x  用户模糊搜索（营销活动选营销人员用）
 * - POST   /admin/users                    新增用户（仅管理员）
 * - DELETE /admin/users/:id                删除用户（仅管理员）
 * - POST   /admin/users/:id/password       修改 admin 账号自身密码（仅 admin）
 */

/** 用户列表 */
export function fetchUsers(keyword?: string): Promise<UserListItem[]> {
  if (appConfig.useMock) {
    return mockApi.listUsers(keyword)
  }
  return request<UserListItem[]>({
    url: '/admin/users',
    method: 'get',
    params: cleanParams({ keyword })
  })
}

/** 用户模糊搜索（最多返回 20 条） */
export function searchUsers(keyword: string): Promise<UserListItem[]> {
  if (appConfig.useMock) {
    return mockApi.searchUsers(keyword)
  }
  return request<UserListItem[]>({
    url: '/admin/users/search',
    method: 'get',
    params: cleanParams({ keyword })
  })
}

/** 新增用户（仅管理员） */
export function createUser(payload: CreateUserPayload): Promise<UserListItem> {
  if (appConfig.useMock) {
    return mockApi.createUser(payload)
  }
  return request<UserListItem>({
    url: '/admin/users',
    method: 'post',
    data: payload
  })
}

/** 删除用户（仅管理员；admin 账号禁止删除） */
export function deleteUser(id: string): Promise<void> {
  if (appConfig.useMock) {
    return mockApi.deleteUser(id)
  }
  return request<void>({
    url: `/admin/users/${id}`,
    method: 'delete'
  })
}

/**
 * 修改 admin 账号自身密码（仅 admin 调用）
 * 修改成功后服务端会吊销该用户的所有会话，前端后续会收到 401 并自动跳登录页。
 */
export function changePassword(id: string, newPassword: string): Promise<void> {
  if (appConfig.useMock) {
    return mockApi.changePassword(id, newPassword)
  }
  return request<void>({
    url: `/admin/users/${id}/password`,
    method: 'post',
    data: { newPassword }
  })
}
