/**
 * 用户管理相关类型
 * 与后端 apps/server/src/types/domain.ts 对齐。
 */

/**
 * 用户列表项（后台管理使用，不含密码）
 *
 * 权限简化：后端 username === 'admin' 即管理员，其余账号 role 一律为 'user'。
 */
export interface UserListItem {
  id: string
  username: string
  /** 展示名称 */
  name: string
  /** admin / user */
  role: 'admin' | 'user'
  isActive: boolean
  /** 最近登录时间，首次创建时可能为 null/undefined */
  lastLoginAt?: string
  createdAt: string
}

/** 新增用户入参 */
export interface CreateUserPayload {
  username: string
  password: string
  name: string
}
