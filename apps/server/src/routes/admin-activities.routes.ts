import { Router } from 'express'
import { z } from 'zod'
import { requireAuth } from '../middleware/auth'
import {
  addActivity,
  getActivityDetail,
  getActivityList,
  updateActivity
} from '../services/marketing.service'
import type { ComponentId } from '../types/domain'
import { asyncHandler } from '../utils/async-handler'
import { sendSuccess } from '../utils/response'
import { parseInput } from '../utils/validation'

/**
 * 营销活动接口
 *   POST /admin/activities                 创建营销活动（主表 + 副表同事务写入）
 *   GET  /admin/activities                 活动列表（返回主表全部字段）
 *   GET  /admin/activities/:activityId    活动详情 + 表单组件配置
 *   PUT  /admin/activities/:activityId    编辑营销活动（主表 UPDATE + 副表整体替换）
 *
 * 权限：所有登录用户均可查看、创建和编辑营销活动。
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
// 创建营销活动
// ===========================================================================

const createActivitySchema = z
  .object({
    name: trimmedRequiredString(100),
    // 营销人员用户 ID（数字字符串）
    userId: z
      .string({ required_error: '不能为空', invalid_type_error: '必须为字符串' })
      .regex(/^\d+$/, '营销人员 ID 格式不正确'),
    // 选填的宣发 logo 和企业名称，没传时兜底为空串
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
        fields: payload.fields.map((f) => ({
          componentId: f.componentId as ComponentId,
          isRequired: f.isRequired
        }))
      },
      { operator: req.admin?.username }
    )
    sendSuccess(res, detail, '创建成功')
  })
)

// ===========================================================================
// 活动列表
// ===========================================================================

router.get(
  '/',
  requireAuth,
  asyncHandler(async (_req, res) => {
    sendSuccess(res, await getActivityList(), '获取成功')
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
    sendSuccess(res, await getActivityDetail(params.activityId), '获取成功')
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
        fields: payload.fields.map((f) => ({
          componentId: f.componentId as ComponentId,
          isRequired: f.isRequired
        }))
      },
      { operator: req.admin?.username }
    )
    sendSuccess(res, detail, '更新成功')
  })
)

export default router
