import {
  createUser,
  existsUsername,
  findActiveUserById,
  findUserByIdWithPassword,
  insertAuditLogSafely,
  listUsers,
  revokeAllSessionsForUser,
  searchUsers,
  softDeleteUser,
  updatePassword,
  updateWechatQrcode,
  verifyPasswordForUser
} from '../repositories/users.repository'
import type {
  AdminUser,
  CreateUserInput,
  UserListItem
} from '../types/domain'
import { ApiError, ErrorCode } from '../utils/errors'
import { hashPassword } from '../utils/password'
import { logger } from '../utils/logger'

/** 请求元信息（审计用） */
interface AuditContext {
  ip: string
  userAgent: string
}

/** 新增用户默认密码 */
const DEFAULT_PASSWORD = '123456'

// ===========================================================================
// 用户列表 / 搜索
// ===========================================================================

/** 用户列表（后台管理使用） */
export async function getUserList(keyword?: string): Promise<UserListItem[]> {
  return listUsers(keyword)
}

/** 用户模糊搜索（营销活动选择营销人员时使用，限制最多 20 条） */
export async function searchUser(keyword: string): Promise<UserListItem[]> {
  const trimmed = keyword.trim()
  if (!trimmed) return []
  return searchUsers(trimmed)
}

// ===========================================================================
// 新增用户（仅管理员）
// ===========================================================================

/**
 * 新增后台用户
 * - 后端统一给默认密码 123456，管理员无需指定；
 * - 登录后可自行在头像下拉中修改密码；
 * - admin 账号已预置，不允许通过此接口创建。
 */
export async function addUser(
  input: Omit<CreateUserInput, 'password'>,
  operator: AdminUser,
  context: AuditContext
): Promise<UserListItem> {
  // admin 账号不允许通过接口创建
  if (input.username === 'admin') {
    throw new ApiError(ErrorCode.ACCOUNT_EXISTED, 'admin 账号已存在，不允许重复创建')
  }

  if (await existsUsername(input.username)) {
    throw new ApiError(ErrorCode.ACCOUNT_EXISTED, '账号已存在，请更换后重试')
  }

  const passwordHash = await hashPassword(DEFAULT_PASSWORD)
  const newId = await createUser({
    username: input.username,
    passwordHash,
    name: input.name,
    wechatQrcodeUrl: input.wechatQrcodeUrl
  })

  const newUser = await findActiveUserById(newId)
  if (!newUser) {
    throw new ApiError(ErrorCode.SERVER_ERROR, '新增用户后查询失败')
  }

  await insertAuditLogSafely({
    userId: Number(operator.id),
    username: operator.username,
    action: 'create_user',
    targetType: 'user',
    targetId: String(newId),
    detail: { targetUsername: input.username },
    ip: context.ip,
    userAgent: context.userAgent
  })
  logger.info({ operator: operator.username, targetUser: input.username }, '新增后台用户（默认密码 123456）')

  return newUser
}

// ===========================================================================
// 删除用户（仅管理员）
// ===========================================================================

/**
 * 软删除用户（仅管理员可用）
 * - admin 账号禁止删除；
 * - 已软删除的用户不可重复删除。
 */
export async function deleteUser(
  userId: string,
  operator: AdminUser,
  context: AuditContext
): Promise<void> {
  if (!/^\d+$/.test(userId)) {
    throw new ApiError(ErrorCode.INVALID_PARAMS, '用户 ID 格式不正确')
  }

  const deleted = await softDeleteUser(Number(userId))
  if (!deleted) {
    // admin 账号被拦截时返回明确提示；其他情况返回通用提示
    const check = await findActiveUserById(Number(userId))
    if (check?.username === 'admin') {
      throw new ApiError(ErrorCode.FORBIDDEN, 'admin 账号不允许删除')
    }
    throw new ApiError(ErrorCode.RECORD_NOT_FOUND, '用户不存在或已被删除')
  }

  await insertAuditLogSafely({
    userId: Number(operator.id),
    username: operator.username,
    action: 'delete_user',
    targetType: 'user',
    targetId: userId,
    ip: context.ip,
    userAgent: context.userAgent
  })
  logger.info({ operator: operator.username, targetUserId: userId }, '后台用户已软删除')
}

// ===========================================================================
// 修改密码（两条路径：管理员重置 / 用户改自己）
// ===========================================================================

/**
 * 统一的密码修改入口，按 operator 角色分两条路径：
 *
 * 1. operator 是管理员（role === 'admin'）：可以给任意用户重置密码，
 *    **免原密码**，相当于「管理员重置他人密码」或「管理员改自己密码」。
 * 2. operator 是营销人员：只能改自己的密码，
 *    **必须传 oldPassword**，验证正确后才能更新。
 *
 * 所有密码修改后，目标用户的全部会话会被吊销，强制重新登录。
 */
export async function changePassword(
  targetUserId: string,
  newPassword: string,
  operator: AdminUser,
  context: AuditContext,
  options?: {
    /** 营销人员改自己密码时必填原密码，管理员重置时不传 */
    oldPassword?: string
  }
): Promise<void> {
  if (!/^\d+$/.test(targetUserId)) {
    throw new ApiError(ErrorCode.INVALID_PARAMS, '用户 ID 格式不正确')
  }

  const targetUser = await findActiveUserById(Number(targetUserId))
  if (!targetUser) {
    throw new ApiError(ErrorCode.RECORD_NOT_FOUND, '用户不存在或已被删除')
  }

  // ---- 路径 1：管理员重置（role === 'admin'），免原密码 ----
  if (operator.role === 'admin') {
    await doUpdate(Number(targetUser.id), targetUser.username, newPassword, operator, context, true)
    return
  }

  // ---- 路径 2：营销人员，只能改自己，必须传原密码 ----
  if (operator.id !== targetUserId) {
    throw new ApiError(ErrorCode.FORBIDDEN, '当前账号只能修改自己的密码')
  }
  if (!options?.oldPassword) {
    throw new ApiError(ErrorCode.INVALID_PARAMS, '请输入原密码')
  }
  // 取带密码哈希的完整用户记录，校验原密码
  const userWithPassword = await findUserByIdWithPassword(Number(targetUserId))
  if (!userWithPassword) {
    throw new ApiError(ErrorCode.INVALID_PARAMS, '用户不存在')
  }
  const ok = await verifyPasswordForUser(Number(targetUserId), options.oldPassword)
  if (!ok) {
    throw new ApiError(ErrorCode.INVALID_PARAMS, '原密码不正确')
  }
  await doUpdate(Number(targetUser.id), targetUser.username, newPassword, operator, context, false)
}

/** 实际执行密码更新 + 吊销会话 + 写审计日志 */
async function doUpdate(
  targetUserId: number,
  targetUsername: string,
  newPassword: string,
  operator: AdminUser,
  context: AuditContext,
  isResetByAdmin: boolean
): Promise<void> {
  const passwordHash = await hashPassword(newPassword)
  const updated = await updatePassword(Number(targetUserId), passwordHash)
  if (!updated) {
    throw new ApiError(ErrorCode.SERVER_ERROR, '密码更新失败')
  }

  // 吊销该用户全部会话，强制所有端（包括当前会话）使用新密码重新登录
  await revokeAllSessionsForUser(Number(targetUserId))

  await insertAuditLogSafely({
    userId: Number(operator.id),
    username: operator.username,
    action: isResetByAdmin ? 'reset_password' : 'change_password',
    targetType: 'user',
    targetId: String(targetUserId),
    detail: {
      targetUsername,
      isSelf: operator.id === String(targetUserId),
      resetByAdmin: isResetByAdmin
    },
    ip: context.ip,
    userAgent: context.userAgent
  })
  logger.info(
    { operator: operator.username, targetUser: targetUsername, isReset: isResetByAdmin },
    '用户密码已修改，所有会话已吊销'
  )
}

// ===========================================================================
// 编辑用户信息（营销人员微信二维码，仅管理员）
// ===========================================================================

/**
 * 更新营销人员微信二维码图片地址
 * - 仅管理员可操作（路由层 requireAdmin 保证）；
 * - url 传空串表示清除已设置的二维码；
 * - 只接受本服务自建 CDN 的 /cdn/ 路径，避免存入任意外链。
 */
export async function updateUserWechatQrcode(
  targetUserId: string,
  url: string,
  operator: AdminUser,
  context: AuditContext
): Promise<UserListItem> {
  if (!/^\d+$/.test(targetUserId)) {
    throw new ApiError(ErrorCode.INVALID_PARAMS, '用户 ID 格式不正确')
  }
  if (url && !/^\/cdn\/[A-Za-z0-9_./-]+\.(jpg|jpeg|png|webp|gif)$/i.test(url)) {
    throw new ApiError(ErrorCode.INVALID_PARAMS, '微信二维码必须是通过上传接口获取的图片地址')
  }

  const target = await findActiveUserById(Number(targetUserId))
  if (!target) {
    throw new ApiError(ErrorCode.RECORD_NOT_FOUND, '用户不存在或已被删除')
  }

  const updated = await updateWechatQrcode(Number(target.id), url)
  if (!updated) {
    throw new ApiError(ErrorCode.SERVER_ERROR, '微信二维码更新失败')
  }

  await insertAuditLogSafely({
    userId: Number(operator.id),
    username: operator.username,
    action: 'update_user_wechat_qrcode',
    targetType: 'user',
    targetId: target.id,
    detail: { targetUsername: target.username, cleared: !url },
    ip: context.ip,
    userAgent: context.userAgent
  })
  logger.info(
    { operator: operator.username, targetUser: target.username, url: url || '(cleared)' },
    '营销人员微信二维码已更新'
  )

  const refreshed = await findActiveUserById(Number(target.id))
  if (!refreshed) {
    throw new ApiError(ErrorCode.SERVER_ERROR, '更新后查询用户失败')
  }
  return refreshed
}
