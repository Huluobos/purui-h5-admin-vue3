import { pool } from '../db/pool'
import type { AdminRole } from '../types/domain'
import { logger } from '../utils/logger'

/**
 * 后台账号、会话与审计日志的数据访问层
 */

/** 后台账号行 */
export type AdminRow = {
  id: number
  username: string
  password_hash: string
  name: string
  role: AdminRole
  is_active: boolean
}

/** 带会话信息的登录账号行 */
export type SessionAdminRow = {
  session_id: number
  admin_id: number
  username: string
  name: string
  role: AdminRole
}

/** 按账号名查询后台账号（含密码哈希，仅登录时使用） */
export async function findAdminByUsername(username: string): Promise<AdminRow | null> {
  const { rows } = await pool.query<AdminRow>(
    `SELECT id, username, password_hash, name, role, is_active
       FROM admin_users
      WHERE username = $1
      LIMIT 1`,
    [username]
  )
  return rows[0] ?? null
}

/** 创建登录会话 */
export async function createSession(input: {
  adminId: number
  tokenHash: string
  expiresAt: Date
  ip: string
  userAgent: string
}): Promise<void> {
  await pool.query(
    `INSERT INTO admin_sessions (admin_id, token_hash, expires_at, ip, user_agent)
     VALUES ($1, $2, $3, $4, $5)`,
    [input.adminId, input.tokenHash, input.expiresAt, input.ip, input.userAgent]
  )
}

/**
 * 用令牌哈希查询有效会话
 * 过期、已吊销、账号被停用的会话都视为未登录。
 */
export async function findActiveSession(tokenHash: string): Promise<SessionAdminRow | null> {
  const { rows } = await pool.query<SessionAdminRow>(
    `SELECT s.id AS session_id, u.id AS admin_id, u.username, u.name, u.role
       FROM admin_sessions s
       JOIN admin_users u ON u.id = s.admin_id
      WHERE s.token_hash = $1
        AND s.revoked_at IS NULL
        AND s.expires_at > now()
        AND u.is_active = TRUE
      LIMIT 1`,
    [tokenHash]
  )
  return rows[0] ?? null
}

/** 吊销会话（退出登录） */
export async function revokeSession(tokenHash: string): Promise<void> {
  await pool.query(
    `UPDATE admin_sessions
        SET revoked_at = now()
      WHERE token_hash = $1 AND revoked_at IS NULL`,
    [tokenHash]
  )
}

/** 记录最近登录时间 */
export async function updateLastLogin(adminId: number): Promise<void> {
  await pool.query('UPDATE admin_users SET last_login_at = now(), updated_at = now() WHERE id = $1', [
    adminId
  ])
}

/** 写入后台操作审计日志 */
export async function insertAuditLog(input: {
  adminId: number
  adminUsername: string
  action: string
  targetType?: string
  targetId?: string
  detail?: Record<string, unknown>
  ip: string
  userAgent: string
}): Promise<void> {
  await pool.query(
    `INSERT INTO admin_audit_logs
       (admin_id, admin_username, action, target_type, target_id, detail, ip, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)`,
    [
      input.adminId,
      input.adminUsername,
      input.action,
      input.targetType ?? null,
      input.targetId ?? null,
      JSON.stringify(input.detail ?? {}),
      input.ip,
      input.userAgent
    ]
  )
}

/**
 * 安全写入审计日志
 * 审计失败不影响主流程（例如删除已经成功），只记录错误日志。
 */
export async function insertAuditLogSafely(input: Parameters<typeof insertAuditLog>[0]): Promise<void> {
  try {
    await insertAuditLog(input)
  } catch (error) {
    logger.error({ err: error, action: input.action }, '写入后台操作审计日志失败')
  }
}
