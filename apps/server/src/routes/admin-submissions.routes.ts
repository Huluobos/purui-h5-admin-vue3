import { Router, type Request } from 'express'
import { z } from 'zod'
import { requireAdmin, requireAuth } from '../middleware/auth'
import {
  deleteSubmission,
  exportSubmissions,
  getSubmissionDetail,
  listSubmissions
} from '../services/submission.service'
import type { AdminUser } from '../types/domain'
import { asyncHandler } from '../utils/async-handler'
import { ApiError, ErrorCode } from '../utils/errors'
import { getRequestMeta } from '../utils/request-meta'
import { sendSuccess } from '../utils/response'
import { emptyToUndefined, parseInput } from '../utils/validation'

/**
 * 后台提交记录接口
 *   GET    /admin/submissions            分页查询（所有登录用户均可）
 *   GET    /admin/submissions/export     CSV 导出（仅管理员）
 *   GET    /admin/submissions/:recordId  记录详情（所有登录用户均可）
 *   DELETE /admin/submissions/:recordId  删除单条记录（仅管理员，软删除）
 * 注意：/export 必须注册在 /:recordId 之前，否则会被当成记录编号。
 *
 * 数据隔离：营销人员只能看到自己名下的提交记录，由服务端强制（见 scope 工具）。
 */
const router = Router()

/** 日期参数：YYYY-MM-DD，且必须是真实存在的日期 */
const dateString = z.preprocess(
  emptyToUndefined,
  z
    .string({ invalid_type_error: '必须为字符串' })
    .regex(/^\d{4}-\d{2}-\d{2}$/, '格式应为 YYYY-MM-DD')
    .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), '不是有效日期')
)

/** 列表与导出共用的筛选条件 */
const filterSchema = z.object({
  keyword: z.preprocess(
    emptyToUndefined,
    z.string({ invalid_type_error: '必须为字符串' }).max(50, '最多 50 个字符').optional()
  ),
  gender: z.preprocess(
    emptyToUndefined,
    z.coerce
      .number({ invalid_type_error: '必须为数字' })
      .int('必须为整数')
      .refine((value) => value === 0 || value === 1 || value === 2, '只能为 0/1/2')
      .optional()
  ),
  // 按营销活动 ID 筛选（后台传数字，Schema 里转成 string 统一）
  activityId: z.preprocess(
    emptyToUndefined,
    z
      .union([
        z.coerce.number({ invalid_type_error: '必须为数字' }).int('必须为整数'),
        z.string({ invalid_type_error: '必须为字符串' }).regex(/^\d+$/, '活动 ID 格式不正确')
      ])
      .transform((v) => String(v))
      .optional()
  ),
  // 按营销人员 ID 筛选（仅管理员有效；营销人员由服务端强制为自己）
  marketerId: z.preprocess(
    emptyToUndefined,
    z
      .union([
        z.coerce.number({ invalid_type_error: '必须为数字' }).int('必须为整数'),
        z.string({ invalid_type_error: '必须为字符串' }).regex(/^\d+$/, '营销人员 ID 格式不正确')
      ])
      .transform((v) => String(v))
      .optional()
  ),
  // 按合作企业名称模糊筛选
  companyKeyword: z.preprocess(
    emptyToUndefined,
    z.string({ invalid_type_error: '必须为字符串' }).max(200, '最多 200 个字符').optional()
  ),
  // 按活动名称模糊筛选
  activityName: z.preprocess(
    emptyToUndefined,
    z.string({ invalid_type_error: '必须为字符串' }).max(100, '最多 100 个字符').optional()
  ),
  startDate: dateString.optional(),
  endDate: dateString.optional()
})

/** 分页查询参数 = 筛选条件 + 分页 */
const listQuerySchema = filterSchema
  .extend({
    page: z.coerce
      .number({ invalid_type_error: '必须为数字' })
      .int('必须为整数')
      .min(1, '最小为 1')
      .default(1),
    pageSize: z.coerce
      .number({ invalid_type_error: '必须为数字' })
      .int('必须为整数')
      .min(1, '最小为 1')
      .max(100, '最大为 100')
      .default(20)
  })
  .refine((value) => !value.startDate || !value.endDate || value.startDate <= value.endDate, {
    message: '不能晚于结束日期',
    path: ['startDate']
  })

/** 记录编号参数 */
const recordIdSchema = z.preprocess(
  (value) => (typeof value === 'string' ? value.trim() : value),
  z
    .string({ required_error: '不能为空', invalid_type_error: '必须为字符串' })
    .min(1, '不能为空')
    .max(64, '最多 64 个字符')
)

/** 取当前登录账号（requireAuth 之后一定有值） */
function getCurrentAdmin(req: Request): AdminUser {
  if (!req.admin) {
    throw new ApiError(ErrorCode.UNAUTHORIZED, '请先登录')
  }
  return req.admin
}

/** 导出 CSV：按当前筛选条件导出全量数据，仅管理员可用 */
router.get(
  '/export',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const filter = parseInput(filterSchema, req.query)
    const { filename, content } = await exportSubmissions(
      filter,
      getCurrentAdmin(req),
      getRequestMeta(req)
    )
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`)
    res.status(200).send(content)
  })
)

/** 分页查询提交记录 */
router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const query = parseInput(listQuerySchema, req.query)
    const result = await listSubmissions(query, query.page, query.pageSize, req.admin)
    sendSuccess(res, result)
  })
)

/** 记录详情 */
router.get(
  '/:recordId',
  requireAuth,
  asyncHandler(async (req, res) => {
    const recordId = parseInput(recordIdSchema, req.params.recordId)
    sendSuccess(res, await getSubmissionDetail(recordId))
  })
)

/** 删除单条记录：仅管理员，软删除后不可恢复 */
router.delete(
  '/:recordId',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const recordId = parseInput(recordIdSchema, req.params.recordId)
    await deleteSubmission(recordId, getCurrentAdmin(req), getRequestMeta(req))
    sendSuccess(res, null, '删除成功')
  })
)

export default router
