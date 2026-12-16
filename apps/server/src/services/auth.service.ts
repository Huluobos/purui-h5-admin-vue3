import { env } from '../config/env'
import {
  createSession,
  findUserByUsername,
  insertAuditLogSafely,
  revokeSession,
  updateLastLogin
} from '../repositories/users.repository'
import type { AdminUser, LoginResult, UserRole } from '../types/domain'
import { ApiError, ErrorCode } from '../utils/errors'
import { logger } from '../utils/logger'
import { verifyPassword } from '../utils/password'
import { createSessionToken, hashToken } from '../utils/token'

/** 请求元信息 */
interface AuthContext {
  ip: string
  userAgent: string
}

/**
 * 数据库行 → 前端 AdminUser（id 统一为字符串）
 * 权限简化：username === 'admin' 即管理员，其余为普通用户。
 */
function toAdminUser(row: { id: number; username: string; name: string }): AdminUser {
  const role: UserRole = row.username === 'admin' ? 'admin' : 'user'
  return {
    id: String(row.id),
    username: row.username,
    name: row.name,
    role
  }
}

/**
 * 后台登录
 * 账号或密码错误统一返回 40102，不区分「账号不存在」与「密码错误」，避免账号枚举。
 */
export async function login(
  username: string,
  password: string,
  context: AuthContext
): Promise<LoginResult> {
  const user = await findUserByUsername(username)
  const passwordMatched = user ? await verifyPassword(password, user.password_hash) : false

  if (!user || !user.is_active || !passwordMatched) {
    logger.warn({ username, ip: context.ip }, '后台登录失败：账号或密码错误')
    throw new ApiError(ErrorCode.LOGIN_FAILED, '账号或密码错误')
  }

  const token = createSessionToken()
  const tokenHash = hashToken(token)
  const expiresAt = new Date(Date.now() + env.sessionTtlHours * 60 * 60 * 1000)

  await createSession({
    userId: user.id,
    tokenHash,
    expiresAt,
    ip: context.ip,
    userAgent: context.userAgent
  })
  await updateLastLogin(user.id)
  await insertAuditLogSafely({
    userId: user.id,
    username: user.username,
    action: 'login',
    ip: context.ip,
    userAgent: context.userAgent
  })

  logger.info({ userId: user.id, username: user.username }, '后台登录成功')
  return { token, user: toAdminUser(user) }
}

/** 退出登录：吊销当前会话令牌 */
export async function logout(
  admin: AdminUser,
  tokenHash: string,
  context: AuthContext
): Promise<void> {
  await revokeSession(tokenHash)
  await insertAuditLogSafely({
    userId: Number(admin.id),
    username: admin.username,
    action: 'logout',
    ip: context.ip,
    userAgent: context.userAgent
  })
  logger.info({ userId: admin.id, username: admin.username }, '后台账号已退出登录')
}
