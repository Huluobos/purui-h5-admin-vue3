/**
 * 后台账号与登录相关类型
 * 后台账号体系与 H5 用户体系相互独立：H5 用户是数据来源，后台账号只负责管理权限。
 *
 * 注意：与后端 apps/server/src/types/domain.ts 保持一致，
 * role 仅作为展示标签，实际管理员权限统一通过 username === 'admin' 判断。
 */

/** 后台角色：admin=管理员（系统管理员）/ user=营销人员 */
export type AdminRole = 'admin' | 'user'

/** 后台登录用户信息 */
export interface AdminUser {
  /** 账号主键 */
  id: string
  /** 登录账号 */
  username: string
  /** 展示名称 */
  name: string
  /** 角色 */
  role: AdminRole
}

/** 登录入参 */
export interface LoginPayload {
  username: string
  password: string
}

/** 登录结果 */
export interface LoginResult {
  /** 访问令牌，后续请求通过 Authorization: Bearer <token> 携带 */
  token: string
  /** 登录用户信息 */
  user: AdminUser
}
