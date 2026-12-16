import { Router } from 'express'
import { z } from 'zod'
import { requireAdmin, requireAuth } from '../middleware/auth'
import {
  addUser,
  changePassword,
  deleteUser,
  getUserList,
  searchUser
} from '../services/user-management.service'
import { asyncHandler } from '../utils/async-handler'
import { getRequestMeta } from '../utils/request-meta'
import { sendSuccess } from '../utils/response'
import { emptyToUndefined, parseInput } from '../utils/validation'

/**
 * 用户管理接口
 *   GET    /admin/users              用户列表
 *   GET    /admin/users/search?keyword=xxx  用户模糊搜索（供选择营销人员用）
 *   POST   /admin/users              新增用户
 *   DELETE /admin/users/:id          删除用户（仅管理员）
 *   POST   /admin/users/:id/password 修改 admin 账号自身密码（仅 admin 调用，修改后所有会话吊销）
 *
 * 权限：所有登录用户可查看列表和搜索，仅管理员可新增/删除/修改密码。
 *       admin 账号禁止删除。
 */
const router = Router()

// ===========================================================================
// 共用校验规则
// ===========================================================================

/** 必填字符串：去首尾空格后不能为空 */
const trimmedRequiredString = (maxLength: number) =>
  z.preprocess(
    (value) => (typeof value === 'string' ? value.trim() : value),
    z
      .string({ required_error: '不能为空', invalid_type_error: '必须为字符串' })
      .min(1, '不能为空')
      .max(maxLength, `最多 ${maxLength} 个字符`)
  )

// ===========================================================================
// 用户列表
// ===========================================================================

/** 列表查询参数 */
const listQuerySchema = z.object({
  keyword: z.preprocess(
    emptyToUndefined,
    z.string({ invalid_type_error: '必须为字符串' }).max(50, '最多 50 个字符').optional()
  )
})

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const query = parseInput(listQuerySchema, req.query)
    sendSuccess(res, await getUserList(query.keyword), '获取成功')
  })
)

// ===========================================================================
// 用户模糊搜索（供营销活动选择营销人员）
// ===========================================================================

const searchQuerySchema = z.object({
  keyword: trimmedRequiredString(50)
})

router.get(
  '/search',
  requireAuth,
  asyncHandler(async (req, res) => {
    const query = parseInput(searchQuerySchema, req.query)
    sendSuccess(res, await searchUser(query.keyword), '搜索成功')
  })
)

// ===========================================================================
// 新增用户（仅管理员）
// ===========================================================================

const createUserSchema = z.object({
  username: trimmedRequiredString(64),
  password: z
    .string({ required_error: '不能为空', invalid_type_error: '必须为字符串' })
    .min(6, '至少 6 位')
    .max(128, '长度超出限制'),
  name: trimmedRequiredString(64)
})

router.post(
  '/',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const payload = parseInput(createUserSchema, req.body)
    const operator = req.admin!
    const newUser = await addUser(
      {
        username: payload.username,
        password: payload.password,
        name: payload.name
      },
      operator,
      getRequestMeta(req)
    )
    sendSuccess(res, newUser, '新增成功')
  })
)

// ===========================================================================
// 删除用户（仅管理员）
// ===========================================================================

const userIdParamSchema = z.object({
  id: z
    .string({ required_error: '不能为空' })
    .regex(/^\d+$/, '用户 ID 格式不正确')
})

router.delete(
  '/:id',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const params = parseInput(userIdParamSchema, req.params)
    await deleteUser(params.id, req.admin!, getRequestMeta(req))
    sendSuccess(res, null, '删除成功')
  })
)

// ===========================================================================
// 修改 admin 账号自身密码（仅 admin 调用）
// ===========================================================================

const changePasswordBodySchema = z.object({
  /** 新密码：沿用新增用户的校验尺度，至少 6 位 */
  newPassword: z
    .string({ required_error: '不能为空', invalid_type_error: '必须为字符串' })
    .min(6, '至少 6 位')
    .max(128, '长度超出限制')
})

router.post(
  '/:id/password',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const params = parseInput(userIdParamSchema, req.params)
    const payload = parseInput(changePasswordBodySchema, req.body)
    const operator = req.admin!
    await changePassword(params.id, payload.newPassword, operator, getRequestMeta(req))
    sendSuccess(res, null, '密码修改成功，请使用新密码重新登录')
  })
)

export default router
