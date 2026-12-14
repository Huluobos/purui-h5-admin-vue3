import type { Request, RequestHandler } from 'express'
import { findActiveSession } from '../repositories/admins.repository'
import type { AdminRole } from '../types/domain'
import { ApiError, ErrorCode } from '../utils/errors'
import { hashToken } from '../utils/token'

/**
 * 后台鉴权中间件
 * 令牌通过 Authorization: Bearer <token> 携带，服务端按令牌哈希查询有效会话，
 * 登录失效统一返回 HTTP 401 + 业务码 40101，前端据此清理登录态并跳转登录页。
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
  req.admin = {
    id: String(session.admin_id),
    username: session.username,
    name: session.name,
    role: session.role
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
 * 角色校验（在 requireAuth 之后使用）
 * 目前仅管理员可删除记录、导出 CSV；查看员只读。
 */
export function requireRole(...roles: AdminRole[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.admin) {
      next(new ApiError(ErrorCode.UNAUTHORIZED, '请先登录'))
      return
    }
    if (!roles.includes(req.admin.role)) {
      next(new ApiError(ErrorCode.FORBIDDEN, '当前账号无权限执行该操作'))
      return
    }
    next()
  }
}
