import { appConfig } from '@/config'
import type { ChangePasswordPayload, CreateUserPayload, UserListItem } from '@/types/user'
import { cleanParams, request } from './http'
import { mockApi } from './mock'

/**
 * 用户管理接口（与 apps/server/src/routes/admin-users.routes.ts 对齐）
 *
 * - GET    /admin/users?keyword=xxx       用户列表
 * - GET    /admin/users/search?keyword=x  用户模糊搜索（营销活动选营销人员用）
 * - POST   /admin/users                    新增用户（仅管理员，后端给默认密码 123456）
 * - DELETE /admin/users/:id                删除用户（仅管理员）
 * - POST   /admin/users/:id/password       修改密码
 *     · 管理员 → 免原密码，可改任何人
 *     · 营销人员 → 只能改自己，必须传 oldPassword
 * - PUT    /admin/users/:id/wechat-qrcode  编辑营销人员微信二维码（仅管理员）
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

/** 新增用户（仅管理员；后端给默认密码 123456，前端不传密码） */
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
 * 修改密码
 *
 * 两条路径：
 * 1. 管理员重置他人密码 → 只传 newPassword，免原密码
 * 2. 任何用户改自己密码 → newPassword + oldPassword（后端校验 oldPassword 正确）
 *
 * 成功后服务端会吊销该用户全部会话，强制重新登录。
 */
export function changePassword(id: string, payload: ChangePasswordPayload): Promise<void> {
  if (appConfig.useMock) {
    return mockApi.changePassword(id, payload.newPassword)
  }
  return request<void>({
    url: `/admin/users/${id}/password`,
    method: 'post',
    data: payload
  })
}

/** 编辑营销人员微信二维码（仅管理员；传空串可清除） */
export function updateUserWechatQrcode(id: string, wechatQrcodeUrl: string): Promise<UserListItem> {
  if (appConfig.useMock) {
    return mockApi.updateUserWechatQrcode(id, wechatQrcodeUrl)
  }
  return request<UserListItem>({
    url: `/admin/users/${id}/wechat-qrcode`,
    method: 'put',
    data: { wechatQrcodeUrl }
  })
}
