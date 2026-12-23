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
  /** 营销人员微信二维码图片地址（自建 CDN 相对路径，空串表示未设置） */
  wechatQrcodeUrl: string
  /** 最近登录时间，首次创建时可能为 null/undefined */
  lastLoginAt?: string
  createdAt: string
}

/** 新增用户入参（后端自动给默认密码 123456，前端不传密码） */
export interface CreateUserPayload {
  username: string
  name: string
}

/** 修改密码入参：管理员重置时只传 newPassword；营销人员改自己时需带 oldPassword */
export interface ChangePasswordPayload {
  newPassword: string
  /** 营销人员改自己密码时必填，管理员重置时不传或忽略 */
  oldPassword?: string
}
