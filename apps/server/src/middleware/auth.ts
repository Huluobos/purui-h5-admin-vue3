import type { Request, RequestHandler } from 'express'
import { findActiveSession } from '../repositories/users.repository'
import type { UserRole } from '../types/domain'
import { ApiError, ErrorCode } from '../utils/errors'
import { hashToken } from '../utils/token'

/**
 * 后台鉴权中间件
 * 令牌通过 Authorization: Bearer <token> 携带，服务端按令牌哈希查询有效会话，
 * 登录失效统一返回 HTTP 401 + 业务码 40101，前端据此清理登录态并跳转登录页。
 *
 * 权限简化：username === 'admin' 即管理员（系统管理员），其余账号均为营销人员。
 * 营销人员的数据可见范围由 utils/scope.ts 统一处理。
 */

/** 从请求头解析令牌 */
function readBearerToken(req: Request): string {
  const header = req.headers.authorization
  if (!header || !header.startsWith('Bearer ')) {
    throw new ApiError(ErrorCode.UNAUTHORIZED, '请先登录')
  }
  const token = header.slice('Bearer '.length).trim()
  if (!token) {
    throw new ApiError(ErrorCode.UNAUTHORIZED, '请先登录')
  }
  return token
}

/** 校验令牌并把登录账号写入 req.admin */
async function authenticate(req: Request): Promise<void> {
  const tokenHash = hashToken(readBearerToken(req))
  const session = await findActiveSession(tokenHash)
  if (!session) {
    throw new ApiError(ErrorCode.UNAUTHORIZED, '登录已失效，请重新登录')
  }
  // 权限简化：username 为 admin 即管理员，其余均为营销人员
  const role: UserRole = session.username === 'admin' ? 'admin' : 'user'
  req.admin = {
    id: String(session.user_id),
    username: session.username,
    name: session.name,
    role
  }
  req.sessionTokenHash = tokenHash
}

/** 必须登录 */
export const requireAuth: RequestHandler = (req, _res, next) => {
  authenticate(req)
    .then(() => next())
    .catch(next)
}

/**
 * 管理员专属中间件（在 requireAuth 之后使用）
 * 仅 username === 'admin' 的账号可通过；
 * 非管理员尝试执行管理员专属操作（删除用户、删除提交记录等）时调用。
 */
export const requireAdmin: RequestHandler = (req, _res, next) => {
  if (!req.admin) {
    next(new ApiError(ErrorCode.UNAUTHORIZED, '请先登录'))
    return
  }
  if (req.admin.role !== 'admin') {
    next(new ApiError(ErrorCode.FORBIDDEN, '当前账号无权限执行该操作'))
    return
  }
  next()
}
