import { env } from '../config/env'
import {
  createSession,
  findAdminByUsername,
  insertAuditLogSafely,
  revokeSession,
  updateLastLogin,
  type AdminRow
} from '../repositories/admins.repository'
import type { AdminUser, LoginResult } from '../types/domain'
import { ApiError, ErrorCode } from '../utils/errors'
import { logger } from '../utils/logger'
import { verifyPassword } from '../utils/password'
import { createSessionToken, hashToken } from '../utils/token'

/** 请求元信息 */
interface AuthContext {
  ip: string
  userAgent: string
}

/** 数据库行 → 前端 AdminUser（id 统一为字符串） */
function toAdminUser(row: AdminRow): AdminUser {
  return {
    id: String(row.id),
    username: row.username,
    name: row.name,
    role: row.role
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
  const admin = await findAdminByUsername(username)
  const passwordMatched = admin ? await verifyPassword(password, admin.password_hash) : false

  if (!admin || !admin.is_active || !passwordMatched) {
    logger.warn({ username, ip: context.ip }, '后台登录失败：账号或密码错误')
    throw new ApiError(ErrorCode.LOGIN_FAILED, '账号或密码错误')
  }

  const token = createSessionToken()
  const tokenHash = hashToken(token)
  const expiresAt = new Date(Date.now() + env.sessionTtlHours * 60 * 60 * 1000)

  await createSession({
    adminId: admin.id,
    tokenHash,
    expiresAt,
    ip: context.ip,
    userAgent: context.userAgent
  })
  await updateLastLogin(admin.id)
  await insertAuditLogSafely({
    adminId: admin.id,
    adminUsername: admin.username,
    action: 'login',
    ip: context.ip,
    userAgent: context.userAgent
  })

  logger.info({ adminId: admin.id, username: admin.username, role: admin.role }, '后台登录成功')
  return { token, user: toAdminUser(admin) }
}

/** 退出登录：吊销当前会话令牌 */
export async function logout(
  admin: AdminUser,
  tokenHash: string,
  context: AuthContext
): Promise<void> {
  await revokeSession(tokenHash)
  await insertAuditLogSafely({
    adminId: Number(admin.id),
    adminUsername: admin.username,
    action: 'logout',
    ip: context.ip,
    userAgent: context.userAgent
  })
  logger.info({ adminId: admin.id, username: admin.username }, '后台账号已退出登录')
}
