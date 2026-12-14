import { Router } from 'express'
import { z } from 'zod'
import { requireAuth } from '../middleware/auth'
import { login, logout } from '../services/auth.service'
import type { AdminUser } from '../types/domain'
import { asyncHandler } from '../utils/async-handler'
import { ApiError, ErrorCode } from '../utils/errors'
import { getRequestMeta } from '../utils/request-meta'
import { sendSuccess } from '../utils/response'
import { parseInput } from '../utils/validation'

/**
 * 后台认证接口
 *   POST /admin/auth/login    账号密码登录
 *   GET  /admin/auth/profile  获取当前登录用户
 *   POST /admin/auth/logout   退出登录（令牌立即失效）
 */
const router = Router()

/** 登录入参 */
const loginSchema = z.object({
  username: z.preprocess(
    (value) => (typeof value === 'string' ? value.trim() : value),
    z
      .string({ required_error: '不能为空', invalid_type_error: '必须为字符串' })
      .min(1, '不能为空')
      .max(64, '最多 64 个字符')
  ),
  password: z
    .string({ required_error: '不能为空', invalid_type_error: '必须为字符串' })
    .min(1, '不能为空')
    .max(128, '长度超出限制')
})

/** 取当前登录账号（requireAuth 之后一定有值） */
function requireAdmin(req: Parameters<typeof getRequestMeta>[0]): AdminUser {
  if (!req.admin) {
    throw new ApiError(ErrorCode.UNAUTHORIZED, '请先登录')
  }
  return req.admin
}

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const payload = parseInput(loginSchema, req.body)
    const result = await login(payload.username, payload.password, getRequestMeta(req))
    sendSuccess(res, result, '登录成功')
  })
)

router.get(
  '/profile',
  requireAuth,
  asyncHandler(async (req, res) => {
    sendSuccess(res, requireAdmin(req))
  })
)

router.post(
  '/logout',
  requireAuth,
  asyncHandler(async (req, res) => {
    const admin = requireAdmin(req)
    if (req.sessionTokenHash) {
      await logout(admin, req.sessionTokenHash, getRequestMeta(req))
    }
    sendSuccess(res, null, '已退出登录')
  })
)

export default router
