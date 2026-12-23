import { Router } from 'express'
import { z } from 'zod'
import { requireAdmin, requireAuth } from '../middleware/auth'
import {
  addUser,
  changePassword,
  deleteUser,
  getUserList,
  searchUser,
  updateUserWechatQrcode
} from '../services/user-management.service'
import { asyncHandler } from '../utils/async-handler'
import { getRequestMeta } from '../utils/request-meta'
import { sendSuccess } from '../utils/response'
import { emptyToUndefined, parseInput } from '../utils/validation'

/**
 * 用户管理接口
 *   GET    /admin/users              用户列表
 *   GET    /admin/users/search       用户模糊搜索（营销活动选营销人员）
 *   POST   /admin/users              新增用户（仅管理员，默认密码 123456）
 *   DELETE /admin/users/:id          删除用户（仅管理员，admin 禁止删除）
 *   POST   /admin/users/:id/password 修改密码
 *     · 管理员 → 免原密码，可改任何人（含自己）
 *     · 营销人员 → 只能改自己，必须传 oldPassword
 *   PUT    /admin/users/:id/wechat-qrcode 编辑营销人员微信二维码（仅管理员）
 *
 * 所有密码修改后，目标用户全部会话会被吊销，强制重新登录。
 */
const router = Router()

// ===========================================================================
// 共用校验规则
// ===========================================================================

/** 去首尾空格后非空，限制最大长度 */
const trimmedRequiredString = (maxLength: number) =>
  z.preprocess(
    (value) => (typeof value === 'string' ? value.trim() : value),
    z
      .string({ required_error: '不能为空', invalid_type_error: '必须为字符串' })
      .min(1, '不能为空')
      .max(maxLength, `最多 ${maxLength} 个字符`)
  )

/** 用户 ID 路径参数（纯数字） */
const userIdParamSchema = z.object({
  id: z
    .string({ required_error: '不能为空' })
    .regex(/^\d+$/, '用户 ID 格式不正确')
})

// ===========================================================================
// 用户列表 / 搜索
// ===========================================================================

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
// 新增用户（仅管理员；后端给默认密码 123456，前端不传）
// ===========================================================================

const createUserSchema = z.object({
  username: trimmedRequiredString(64),
  name: trimmedRequiredString(64),
  wechatQrcodeUrl: z.preprocess(
    emptyToUndefined,
    z.string({ invalid_type_error: '必须为字符串' }).max(500, '最多 500 个字符').optional()
  )
})

router.post(
  '/',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const payload = parseInput(createUserSchema, req.body)
    const operator = req.admin!
    const newUser = await addUser(payload, operator, getRequestMeta(req))
    sendSuccess(res, newUser, '新增成功，默认密码 123456')
  })
)

// ===========================================================================
// 删除用户（仅管理员）
// ===========================================================================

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
// 修改密码（管理员重置 / 营销人员改自己）
// ===========================================================================

/**
 * 请求体：
 * - newPassword  必填（至少 6 位）
 * - oldPassword  营销人员改自己时必填；管理员重置时不传或忽略
 */
const changePasswordBodySchema = z.object({
  newPassword: z
    .string({ required_error: '请输入新密码', invalid_type_error: '必须为字符串' })
    .min(6, '新密码至少 6 位')
    .max(128, '长度超出限制'),
  oldPassword: z.preprocess(
    emptyToUndefined,
    z.string({ invalid_type_error: '必须为字符串' }).min(1).max(128).optional()
  )
})

router.post(
  '/:id/password',
  requireAuth,
  asyncHandler(async (req, res) => {
    const params = parseInput(userIdParamSchema, req.params)
    const payload = parseInput(changePasswordBodySchema, req.body)
    await changePassword(
      params.id,
      payload.newPassword,
      req.admin!,
      getRequestMeta(req),
      { oldPassword: payload.oldPassword }
    )
    sendSuccess(res, null, '密码修改成功，请使用新密码重新登录')
  })
)

// ===========================================================================
// 编辑营销人员微信二维码（仅管理员）
// ===========================================================================

const wechatQrcodeBodySchema = z.object({
  /** 自建 CDN 上传返回的 /cdn/... 路径；空串表示清除 */
  wechatQrcodeUrl: z.string({ required_error: '请上传微信二维码图片', invalid_type_error: '必须为字符串' }).max(500, '最多 500 个字符')
})

router.put(
  '/:id/wechat-qrcode',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const params = parseInput(userIdParamSchema, req.params)
    const payload = parseInput(wechatQrcodeBodySchema, req.body)
    const user = await updateUserWechatQrcode(
      params.id,
      payload.wechatQrcodeUrl.trim(),
      req.admin!,
      getRequestMeta(req)
    )
    sendSuccess(res, user, '微信二维码已更新')
  })
)

export default router
