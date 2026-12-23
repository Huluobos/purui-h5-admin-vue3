import { pool } from '../db/pool'
import type { UserListItem } from '../types/domain'
import { verifyPassword } from '../utils/password'

/**
 * 用户（users 表）数据访问层
 * - 由原 admin_users 表迁移重命名而来，权限简化为：
 *   username === 'admin' 即管理员（系统管理员），其余均为营销人员；
 * - 软删除通过 deleted_at 列标记，所有查询默认加 deleted_at IS NULL。
 */

// ===========================================================================
// 类型定义
// ===========================================================================

/** users 表行（含密码哈希，仅登录时使用） */
export type AdminRow = {
  id: number
  username: string
  password_hash: string
  name: string
  is_active: boolean
  deleted_at: Date | null
}

/** 带会话信息的登录用户行 */
export type SessionUserRow = {
  session_id: number
  user_id: number
  username: string
  name: string
}

/**
 * 用户列表查询中间行（PostgreSQL 返回下划线命名）
 * 由 pool.query 接收后手动映射到领域类型 UserListItem。
 */
type UserListRow = {
  id: number
  username: string
  name: string
  is_active: boolean
  wechat_qrcode_url: string
  last_login_at: Date | null
  created_at: Date
  deleted_at: Date | null
}

/** 登录时使用的用户列 */
const AUTH_COLUMNS = 'id, username, password_hash, name, is_active, deleted_at'

/** 用户列表 / 下拉选择使用的列（不含密码） */
const USER_LIST_COLUMNS =
  'id, username, name, is_active, wechat_qrcode_url, last_login_at, created_at, deleted_at'

/** 转义 LIKE 通配符 */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (matched) => `\\${matched}`)
}

/** 数据库行 → 领域类型 UserListItem（驼峰命名） */
function mapUserRow(row: UserListRow) {
  return {
    id: String(row.id),
    username: row.username,
    name: row.name,
    role: row.username === 'admin' ? ('admin' as const) : ('user' as const),
    isActive: row.is_active,
    wechatQrcodeUrl: row.wechat_qrcode_url ?? '',
    lastLoginAt: row.last_login_at ? row.last_login_at.toISOString() : undefined,
    createdAt: row.created_at.toISOString()
  }
}

// ===========================================================================
// 鉴权相关（登录 / 会话 / 审计）
// ===========================================================================

/** 按账号名查询活跃用户（含密码哈希，仅登录时使用） */
export async function findUserByUsername(username: string): Promise<AdminRow | null> {
  const { rows } = await pool.query<AdminRow>(
    `SELECT ${AUTH_COLUMNS} FROM users WHERE username = $1 LIMIT 1`,
    [username]
  )
  // 软删除用户不允许登录
  const user = rows[0] ?? null
  if (user && user.deleted_at) return null
  return user
}

/** 创建登录会话（user_sessions 表） */
export async function createSession(input: {
  userId: number
  tokenHash: string
  expiresAt: Date
  ip: string
  userAgent: string
}): Promise<void> {
  await pool.query(
    `INSERT INTO user_sessions (user_id, token_hash, expires_at, ip, user_agent)
     VALUES ($1, $2, $3, $4, $5)`,
    [input.userId, input.tokenHash, input.expiresAt, input.ip, input.userAgent]
  )
}

/**
 * 用令牌哈希查询有效会话
 * 过期、已吊销、账号被停用、账号已被软删除的会话都视为未登录。
 */
export async function findActiveSession(tokenHash: string): Promise<SessionUserRow | null> {
  const { rows } = await pool.query<SessionUserRow>(
    `SELECT s.id AS session_id, u.id AS user_id, u.username, u.name
       FROM user_sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1
        AND s.revoked_at IS NULL
        AND s.expires_at > now()
        AND u.is_active = TRUE
        AND u.deleted_at IS NULL
      LIMIT 1`,
    [tokenHash]
  )
  return rows[0] ?? null
}

/** 吊销会话（退出登录） */
export async function revokeSession(tokenHash: string): Promise<void> {
  await pool.query(
    `UPDATE user_sessions
        SET revoked_at = now()
      WHERE token_hash = $1 AND revoked_at IS NULL`,
    [tokenHash]
  )
}

/** 记录最近登录时间 */
export async function updateLastLogin(userId: number): Promise<void> {
  await pool.query('UPDATE users SET last_login_at = now(), updated_at = now() WHERE id = $1', [userId])
}

// ===========================================================================
// 审计日志（audit_logs 表）
// ===========================================================================

/** 写入后台操作审计日志 */
export async function insertAuditLog(input: {
  userId: number
  username: string
  action: string
  targetType?: string
  targetId?: string
  detail?: Record<string, unknown>
  ip: string
  userAgent: string
}): Promise<void> {
  await pool.query(
    `INSERT INTO audit_logs
       (user_id, username, action, target_type, target_id, detail, ip, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)`,
    [
      input.userId,
      input.username,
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
export async function insertAuditLogSafely(
  input: Parameters<typeof insertAuditLog>[0]
): Promise<void> {
  try {
    await insertAuditLog(input)
  } catch (error) {
    const { logger } = await import('../utils/logger')
    logger.error({ err: error, action: input.action }, '写入后台操作审计日志失败')
  }
}

// ===========================================================================
// 用户管理 CRUD
// ===========================================================================

/** 判断账号是否已存在（含软删除，不允许重复） */
/** 判断账号是否已存在（含软删除用户，因为 username 有 UNIQUE 约束） */
export async function existsUsername(username: string): Promise<boolean> {
  const { rows } = await pool.query<{ exists: boolean }>(
    'SELECT EXISTS (SELECT 1 FROM users WHERE username = $1) AS exists',
    [username]
  )
  return rows[0]?.exists === true
}

/** 新增用户 */
export async function createUser(input: {
  username: string
  passwordHash: string
  name: string
  wechatQrcodeUrl?: string
}): Promise<number> {
  const { rows } = await pool.query<{ id: number }>(
    `INSERT INTO users (username, password_hash, name, is_active, wechat_qrcode_url)
     VALUES ($1, $2, $3, TRUE, $4)
     RETURNING id`,
    [input.username, input.passwordHash, input.name, input.wechatQrcodeUrl ?? '']
  )
  return rows[0].id
}

/**
 * 查询活跃用户列表
 * @param keyword 可选，按 username / name 模糊搜索
 */
export async function listUsers(keyword?: string): Promise<UserListItem[]> {
  const params: unknown[] = []
  const conditions: string[] = ['deleted_at IS NULL']
  const placeholder = (value: unknown): string => {
    params.push(value)
    return `$${params.length}`
  }
  if (keyword && keyword.trim()) {
    const pattern = `%${escapeLike(keyword.trim())}%`
    const p = placeholder(pattern)
    conditions.push(`(username ILIKE ${p} ESCAPE '\\' OR name ILIKE ${p} ESCAPE '\\')`)
  }
  const { rows } = await pool.query<UserListRow>(
    `SELECT ${USER_LIST_COLUMNS} FROM users
      WHERE ${conditions.join(' AND ')}
      ORDER BY id ASC`,
    params
  )
  return rows.map(mapUserRow)
}

/** 用户模糊搜索（供营销活动选择营销人员使用，仅活跃用户） */
export async function searchUsers(keyword: string): Promise<UserListItem[]> {
  const pattern = `%${escapeLike(keyword.trim())}%`
  const { rows } = await pool.query<UserListRow>(
    `SELECT ${USER_LIST_COLUMNS} FROM users
      WHERE deleted_at IS NULL
        AND is_active = TRUE
        AND (username ILIKE $1 ESCAPE '\\' OR name ILIKE $1 ESCAPE '\\')
      ORDER BY id ASC
      LIMIT 20`,
    [pattern]
  )
  return rows.map(mapUserRow)
}

/** 按 ID 查活跃用户（不含密码） */
export async function findActiveUserById(id: number): Promise<UserListItem | null> {
  const { rows } = await pool.query<UserListRow>(
    `SELECT ${USER_LIST_COLUMNS} FROM users WHERE id = $1 AND deleted_at IS NULL`,
    [id]
  )
  const row = rows[0]
  if (!row) return null
  return mapUserRow(row)
}

/**
 * 更新用户密码哈希
 * 只改 password_hash 和 updated_at，其他字段不受影响。
 * 返回值为实际更新行数，0 表示用户不存在或已被软删除。
 */
export async function updatePassword(id: number, passwordHash: string): Promise<boolean> {
  const result = await pool.query(
    `UPDATE users
        SET password_hash = $1, updated_at = now()
      WHERE id = $2 AND deleted_at IS NULL`,
    [passwordHash, id]
  )
  return (result.rowCount ?? 0) > 0
}

/** 更新营销人员微信二维码地址（传空串可清除） */
export async function updateWechatQrcode(id: number, url: string): Promise<boolean> {
  const result = await pool.query(
    `UPDATE users
        SET wechat_qrcode_url = $1, updated_at = now()
      WHERE id = $2 AND deleted_at IS NULL`,
    [url, id]
  )
  return (result.rowCount ?? 0) > 0
}

/**
 * 吊销指定用户的全部会话
 * 修改密码后调用，确保旧密码签发的所有会话令牌立即失效。
 */
export async function revokeAllSessionsForUser(userId: number): Promise<void> {
  await pool.query(
    `UPDATE user_sessions
        SET revoked_at = now()
      WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId]
  )
}

/** 软删除用户（admin 账号禁止删除） */
export async function softDeleteUser(id: number): Promise<boolean> {
  // 保护 admin 账号
  const { rows: adminCheck } = await pool.query<{ username: string }>(
    'SELECT username FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1',
    [id]
  )
  if (adminCheck[0]?.username === 'admin') return false

  const result = await pool.query(
    `UPDATE users SET deleted_at = now(), updated_at = now()
      WHERE id = $1 AND deleted_at IS NULL`,
    [id]
  )
  return (result.rowCount ?? 0) > 0
}

// ===========================================================================
// 密码修改辅助（服务层 changePassword 使用）
// ===========================================================================

/** 按 ID 查活跃用户（带密码哈希，营销人员改自己密码时校验原密码用） */
export async function findUserByIdWithPassword(id: number): Promise<AdminRow | null> {
  const { rows } = await pool.query<AdminRow>(
    `SELECT ${AUTH_COLUMNS} FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [id]
  )
  return rows[0] ?? null
}

/** 校验指定用户的密码是否正确（营销人员改自己密码时必须验证原密码） */
export async function verifyPasswordForUser(id: number, password: string): Promise<boolean> {
  const user = await findUserByIdWithPassword(id)
  if (!user) return false
  return verifyPassword(password, user.password_hash)
}

/** 判断是否 admin 账号（username === 'admin'） */
export function isAdminUsername(username: string): boolean {
  return username === 'admin'
}
