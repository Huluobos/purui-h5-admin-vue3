import { Router } from 'express'
import { z } from 'zod'
import { requireAuth } from '../middleware/auth'
import { findDataToken } from '../repositories/activities.repository'
import {
  addActivity,
  deleteActivity,
  getActivityDetail,
  getActivityList,
  updateActivity
} from '../services/marketing.service'
import type { ComponentId } from '../types/domain'
import { parseActivityTime, type ActivityStatus } from '../utils/activity-status'
import { asyncHandler } from '../utils/async-handler'
import { ApiError, ErrorCode } from '../utils/errors'
import { sendSuccess } from '../utils/response'
import { resolveScope } from '../utils/scope'
import { emptyToUndefined, parseInput } from '../utils/validation'

/**
 * 营销活动接口
 *   POST   /admin/activities                 创建营销活动（主表 + 副表同事务写入）
 *   GET    /admin/activities                 活动列表（筛选：nameKeyword / userId / companyKeyword / startDate / endDate / activityStatus）
 *   GET    /admin/activities/:activityId    活动详情 + 表单组件配置
 *   PUT    /admin/activities/:activityId    编辑营销活动（主表 UPDATE + 副表整体替换）
 *   DELETE /admin/activities/:activityId    软删除营销活动（副表配置同步软删）
 *
 * 权限：所有登录用户均可查看、创建、编辑、删除。
 * 数据隔离：营销人员只能看到并操作自己创建的活动（由服务端强制，前端隐藏只是交互优化）。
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

/** 合法的组件 ID（固定枚举，强类型 ComponentId） */
const COMPONENT_IDS: ComponentId[] = [1, 2, 3, 4, 5, 6, 7, 8, 10]
const componentIdSchema = z
  .number({ required_error: '不能为空', invalid_type_error: '必须为数字' })
  .int('必须为整数')
  .refine(
    (value): value is ComponentId => COMPONENT_IDS.includes(value as ComponentId),
    `组件类型必须为 ${COMPONENT_IDS.join(', ')} 之一`
  )

// ===========================================================================
// 活动时间字段校验（支持 YYYY-MM-DD HH:mm:ss 与带时区 ISO 8601）
// ===========================================================================

const activityTimeSchema = (label: string) =>
  z.preprocess(
    (value) => (value === '' || value === null || value === undefined ? undefined : value),
    z
      .string({ required_error: `请选择${label}`, invalid_type_error: `${label}必须为字符串` })
      .transform((value, ctx) => {
        const iso = parseActivityTime(value)
        if (!iso) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `${label}格式不正确，应为 YYYY-MM-DD HH:mm:ss`
          })
          return z.NEVER
        }
        return iso
      })
  )

const ACTIVITY_STATUSES: ActivityStatus[] = ['ongoing', 'pending', 'expired']

// ===========================================================================
// 创建营销活动
// ===========================================================================

const createActivitySchema = z
  .object({
    name: trimmedRequiredString(100),
    // 营销人员用户 ID（数字字符串）
    userId: z
      .string({ required_error: '不能为空', invalid_type_error: '必须为字符串' })
      .regex(/^\d+$/, '营销人员 ID 格式不正确'),
    // 选填的宣发 logo 和合作企业信息，没传时兜底为空串
    logoUrl: z
      .preprocess(
        (value) => (typeof value === 'string' ? value.trim() : value),
        z.string({ invalid_type_error: '必须为字符串' }).max(500, '最长 500 字符')
      )
      .default(''),
    companyName: z
      .preprocess(
        (value) => (typeof value === 'string' ? value.trim() : value),
        z.string({ invalid_type_error: '必须为字符串' }).max(200, '最长 200 字符')
      )
      .default(''),
    // 合作企业 logo（选填，图片 URL）
    companyLogoUrl: z
      .preprocess(
        (value) => (typeof value === 'string' ? value.trim() : value),
        z.string({ invalid_type_error: '必须为字符串' }).max(500, '最长 500 字符')
      )
      .default(''),
    // 活动人数预估（必填，非负整数 0–1000000）
    expectedAudience: z
      .number({ required_error: '请填写活动人数预估', invalid_type_error: '请填写活动人数预估' })
      .int('必须为整数')
      .min(0, '不能为负数')
      .max(1000000, '最大 1000000'),
    // 活动开始 / 结束时间（必填，格式 YYYY-MM-DD HH:mm:ss 或带时区 ISO 8601）
    startTime: activityTimeSchema('活动开始时间'),
    endTime: activityTimeSchema('活动结束时间'),
    // 表单组件配置（至少 1 个，componentId 不允许重复）
    fields: z
      .array(
        z.object({
          componentId: componentIdSchema,
          isRequired: z.boolean().default(false)
        }),
        { required_error: '不能为空', invalid_type_error: '必须为数组' }
      )
      .min(1, '至少配置 1 个表单组件')
      .refine(
        (arr) => new Set(arr.map((f) => f.componentId)).size === arr.length,
        '组件类型不能重复'
      )
  })
  .refine(
    (data) => !data.startTime || !data.endTime || Date.parse(data.endTime) >= Date.parse(data.startTime),
    { message: '不能早于活动开始时间', path: ['endTime'] }
  )

router.post(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const payload = parseInput(createActivitySchema, req.body)
    const detail = await addActivity(
      {
        name: payload.name,
        userId: payload.userId,
        logoUrl: payload.logoUrl,
        companyName: payload.companyName,
        companyLogoUrl: payload.companyLogoUrl,
        expectedAudience: payload.expectedAudience ?? null,
        startTime: payload.startTime ?? null,
        endTime: payload.endTime ?? null,
        fields: payload.fields.map((f) => ({
          componentId: f.componentId as ComponentId,
          isRequired: f.isRequired
        }))
      },
      { operator: req.admin?.username },
      req.admin
    )
    sendSuccess(res, detail, '创建成功')
  })
)

// ===========================================================================
// 活动列表（支持筛选）
// ===========================================================================

const dateString = z.preprocess(
  emptyToUndefined,
  z
    .string({ invalid_type_error: '必须为字符串' })
    .regex(/^\d{4}-\d{2}-\d{2}$/, '格式应为 YYYY-MM-DD')
    .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), '不是有效日期')
)

const listQuerySchema = z.object({
  nameKeyword: z.preprocess(
    emptyToUndefined,
    z.string({ invalid_type_error: '必须为字符串' }).max(100, '最多 100 字符').optional()
  ),
  userId: z.preprocess(
    emptyToUndefined,
    z
      .union([
        z.coerce.number({ invalid_type_error: '必须为数字' }).int('必须为正整数'),
        z.string({ invalid_type_error: '必须为字符串' }).regex(/^\d+$/, '营销人员 ID 格式不正确')
      ])
      .transform((v) => Number(v))
      .optional()
  ),
  companyKeyword: z.preprocess(
    emptyToUndefined,
    z.string({ invalid_type_error: '必须为字符串' }).max(200, '最多 200 字符').optional()
  ),
  startDate: dateString.optional(),
  endDate: dateString.optional(),
  activityStatus: z.preprocess(
    emptyToUndefined,
    z.enum(ACTIVITY_STATUSES as [ActivityStatus, ...ActivityStatus[]], {
      invalid_type_error: '必须为 ongoing / pending / expired 之一'
    }).optional()
  )
})

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const q = parseInput(listQuerySchema, req.query)
    sendSuccess(
      res,
      await getActivityList(
        {
          nameKeyword: q.nameKeyword,
          userId: q.userId,
          companyKeyword: q.companyKeyword,
          startDate: q.startDate,
          endDate: q.endDate,
          activityStatus: q.activityStatus
        },
        req.admin
      ),
      '获取成功'
    )
  })
)

// ===========================================================================
// 活动详情（含表单组件配置）
// ===========================================================================

const activityIdParamSchema = z.object({
  activityId: z
    .string({ required_error: '不能为空' })
    .regex(/^\d+$/, '活动 ID 格式不正确')
})

router.get(
  '/:activityId',
  requireAuth,
  asyncHandler(async (req, res) => {
    const params = parseInput(activityIdParamSchema, req.params)
    sendSuccess(res, await getActivityDetail(params.activityId, req.admin), '获取成功')
  })
)

// ===========================================================================
// 数据码访问凭证（仅后台鉴权后下发，供生成数据码二维码）
// ===========================================================================

router.get(
  '/:activityId/data-token',
  requireAuth,
  asyncHandler(async (req, res) => {
    const params = parseInput(activityIdParamSchema, req.params)
    const token = await findDataToken(Number(params.activityId), resolveScope(req.admin))
    if (!token) {
      throw new ApiError(ErrorCode.ACTIVITY_NOT_FOUND, '活动不存在或已删除')
    }
    sendSuccess(res, { dataToken: token }, '获取成功')
  })
)

// ===========================================================================
// 编辑营销活动（主表 + 副表同事务更新）
// ===========================================================================

router.put(
  '/:activityId',
  requireAuth,
  asyncHandler(async (req, res) => {
    const params = parseInput(activityIdParamSchema, req.params)
    const payload = parseInput(createActivitySchema, req.body)
    const detail = await updateActivity(
      params.activityId,
      {
        name: payload.name,
        userId: payload.userId,
        logoUrl: payload.logoUrl,
        companyName: payload.companyName,
        companyLogoUrl: payload.companyLogoUrl,
        expectedAudience: payload.expectedAudience ?? null,
        startTime: payload.startTime ?? null,
        endTime: payload.endTime ?? null,
        fields: payload.fields.map((f) => ({
          componentId: f.componentId as ComponentId,
          isRequired: f.isRequired
        }))
      },
      { operator: req.admin?.username },
      req.admin
    )
    sendSuccess(res, detail, '更新成功')
  })
)

// ===========================================================================
// 软删除营销活动（所有登录用户，服务端按 DataScope 限定只能删自己名下活动）
// ===========================================================================

router.delete(
  '/:activityId',
  requireAuth,
  asyncHandler(async (req, res) => {
    const params = parseInput(activityIdParamSchema, req.params)
    await deleteActivity(params.activityId, { operator: req.admin?.username }, req.admin)
    sendSuccess(res, null, '删除成功')
  })
)

export default router
