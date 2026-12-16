import {
  createUser,
  existsUsername,
  findActiveUserById,
  insertAuditLogSafely,
  listUsers,
  revokeAllSessionsForUser,
  searchUsers,
  softDeleteUser,
  updatePassword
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
// 新增用户
// ===========================================================================

/**
 * 新增后台用户
 * - 账号全局唯一（含软删除的历史账号）；
 * - 密码使用 scrypt 哈希存储，永不明文；
 * - admin 账号已预置，不允许通过此接口创建（由 seed 脚本负责）。
 */
export async function addUser(
  input: CreateUserInput,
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

  const passwordHash = await hashPassword(input.password)
  const newId = await createUser({
    username: input.username,
    passwordHash,
    name: input.name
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
  logger.info({ operator: operator.username, targetUser: input.username }, '新增后台用户')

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
// 修改用户密码（仅 admin 账号自身）
// ===========================================================================

/**
 * 修改后台用户密码
 * - 仅 username === 'admin' 的账号可调用；
 * - admin 账号改自己的密码后，该用户的所有会话将被吊销，旧密码签发的登录态全部失效；
 * - 新密码哈希存储，永不明文返回。
 */
export async function changePassword(
  userId: string,
  newPassword: string,
  operator: AdminUser,
  context: AuditContext
): Promise<void> {
  // 额外保护：只允许 admin 账号改自己的密码（服务端二次校验，不依赖路由中间件）
  if (operator.username !== 'admin') {
    throw new ApiError(ErrorCode.FORBIDDEN, '当前账号无权限修改密码')
  }
  if (operator.id !== userId) {
    throw new ApiError(ErrorCode.FORBIDDEN, '仅可修改 admin 账号自身的密码')
  }

  if (!/^\d+$/.test(userId)) {
    throw new ApiError(ErrorCode.INVALID_PARAMS, '用户 ID 格式不正确')
  }

  const targetUser = await findActiveUserById(Number(userId))
  if (!targetUser) {
    throw new ApiError(ErrorCode.RECORD_NOT_FOUND, '用户不存在或已被删除')
  }
  // 进一步保护：只能改 admin 账号
  if (targetUser.username !== 'admin') {
    throw new ApiError(ErrorCode.FORBIDDEN, '仅可修改 admin 账号自身的密码')
  }

  const passwordHash = await hashPassword(newPassword)
  const updated = await updatePassword(Number(userId), passwordHash)
  if (!updated) {
    throw new ApiError(ErrorCode.SERVER_ERROR, '密码更新失败')
  }

  // 吊销该用户全部会话，强制所有端（包括当前会话）使用新密码重新登录
  await revokeAllSessionsForUser(Number(userId))

  await insertAuditLogSafely({
    userId: Number(operator.id),
    username: operator.username,
    action: 'change_password',
    targetType: 'user',
    targetId: userId,
    detail: { targetUsername: targetUser.username },
    ip: context.ip,
    userAgent: context.userAgent
  })
  logger.info({ operator: operator.username }, 'admin 账号密码已修改，所有会话已吊销')
}
