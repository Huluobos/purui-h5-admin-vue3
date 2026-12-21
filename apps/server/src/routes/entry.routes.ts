import { Router } from 'express'
import { z } from 'zod'
import { softDeleteBatchByScene } from '../repositories/entries.repository'
import { getActivityData } from '../services/activity-data.service'
import { submitBatch, submitEntry } from '../services/entry.service'
import { getActivityDetail } from '../services/marketing.service'
import { ApiError, ErrorCode } from '../utils/errors'
import type { GenderCode } from '../types/domain'
import { asyncHandler } from '../utils/async-handler'
import { getRequestMeta } from '../utils/request-meta'
import { sendSuccess } from '../utils/response'
import { parseInput } from '../utils/validation'

/**
 * H5 接口（无需登录）
 *   GET  /entry/activity/:activityId   按 activityId 获取活动信息 + 表单配置（供 H5 渲染）
 *   GET  /entry/activity-data/:activityId  按 activityId 获取本场活动获客数据分析（数据码页面）
 *   POST /entry/submit                 单条表单提交（兼容旧 H5）
 *   POST /entry/submit-batch           批量提交（家长 + 多条孩子）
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

/** 手机号：11 位大陆手机号 */
const mobileString = z
  .string({ required_error: '不能为空', invalid_type_error: '必须为字符串' })
  .regex(/^1[3-9]\d{9}$/, '格式不正确，请填写 11 位手机号')

/** 性别：0 未知 / 1 男 / 2 女 */
const genderEnum = z
  .number({ invalid_type_error: '必须为数字' })
  .int('必须为整数')
  .refine((value) => value === 0 || value === 1 || value === 2, '只能为 0（未知）/ 1（男）/ 2（女）')
  .default(0)

/** 年龄：1-120，可空 */
const ageOrNull = z
  .union([
    z.number({ invalid_type_error: '必须为数字' }).int('必须为整数').min(1, '需为 1-120 之间的整数').max(120, '需为 1-120 之间的整数'),
    z.null()
  ])
  .optional()
  .transform((value) => (value === null || value === undefined ? undefined : value))

// ===========================================================================
// H5：按 activityId 获取活动信息 + 表单组件配置
// ===========================================================================

const activityIdParamSchema = z.object({
  activityId: z
    .string({ required_error: '不能为空' })
    .regex(/^\d+$/, '活动 ID 格式不正确')
})

router.get(
  '/activity/:activityId',
  asyncHandler(async (req, res) => {
    const params = parseInput(activityIdParamSchema, req.params)
    const detail = await getActivityDetail(params.activityId)
    sendSuccess(res, detail, '获取成功')
  })
)

// ===========================================================================
// H5：数据码页面（合作企业扫码查看本场活动获客数据）
// ===========================================================================

/**
 * 按 activityId 返回单场活动的获客数据分析。
 * 数据码为公开二维码，无需登录；活动不存在或已删除返回 40402。
 */
router.get(
  '/activity-data/:activityId',
  asyncHandler(async (req, res) => {
    const params = parseInput(activityIdParamSchema, req.params)
    sendSuccess(res, await getActivityData(params.activityId), '获取成功')
  })
)

// ===========================================================================
// H5：单条表单提交（保留旧接口，兼容未迁移的 H5）
// ===========================================================================

const submitSchema = z.object({
  // 姓名：必填，≤20 字
  name: trimmedRequiredString(20),
  // 手机号：必填，11 位大陆手机号
  mobile: mobileString,
  // 性别：0 未知 / 1 男 / 2 女，未传按 0 处理
  gender: genderEnum,
  // 年龄：选填，1-120 的整数；前端未填写时传 null
  age: ageOrNull,
  // 来源渠道：空值兜底为扫码
  channel: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? 'qr' : typeof value === 'string' ? value.trim() : value),
    z.string({ invalid_type_error: '必须为字符串' }).max(32, '最多 32 个字符').default('qr')
  ),
  // 场景值：选填
  scene: z.preprocess(
    (value) => (typeof value === 'string' ? value.trim() : value),
    z.string({ invalid_type_error: '必须为字符串' }).max(64, '最多 64 个字符').default('')
  ),
  // 幂等键：一次表单会话一个
  requestId: trimmedRequiredString(64),
  // 隐私政策：必须勾选
  agreePolicy: z
    .boolean({ required_error: '不能为空', invalid_type_error: '必须为布尔值' })
    .refine((value) => value === true, '需先阅读并同意个人信息处理规则')
})

router.post(
  '/submit',
  asyncHandler(async (req, res) => {
    const payload = parseInput(submitSchema, req.body)
    const result = await submitEntry(
      {
        name: payload.name,
        mobile: payload.mobile,
        gender: payload.gender as GenderCode,
        age: payload.age,
        channel: payload.channel,
        scene: payload.scene,
        requestId: payload.requestId,
        agreePolicy: payload.agreePolicy
      },
      getRequestMeta(req)
    )
    sendSuccess(res, result, '提交成功')
  })
)

// ===========================================================================
// H5：批量提交（家长 + 多条孩子）
// ===========================================================================

/** 单个人物（家长或孩子）提交项 */
const personInputSchema = z.object({
  name: trimmedRequiredString(20),
  mobile: mobileString,
  gender: genderEnum,
  age: ageOrNull,
  // TRUE 为孩子，FALSE 为家长
  isChild: z.boolean({ required_error: '不能为空', invalid_type_error: '必须为布尔值' })
})

const submitBatchSchema = z.object({
  // 营销活动 ID（必填，确定活动上下文）
  activityId: trimmedRequiredString(32),
  // 家长 + 孩子合并列表，家长（isChild=false）在前
  persons: z
    .array(personInputSchema, { required_error: '不能为空', invalid_type_error: '必须为数组' })
    .min(1, '至少提交 1 人'),
  // 批次级幂等键
  requestId: trimmedRequiredString(64),
  // 隐私同意（后端强校验）
  agreePolicy: z
    .boolean({ required_error: '不能为空', invalid_type_error: '必须为布尔值' })
    .refine((value) => value === true, '需先阅读并同意个人信息处理规则')
  // 渠道固定为 qr（扫码），不需要前端传
})

router.post(
  '/submit-batch',
  asyncHandler(async (req, res) => {
    const payload = parseInput(submitBatchSchema, req.body)

    // 家长必须存在（至少一个 isChild=false）
    const hasParent = payload.persons.some((p) => !p.isChild)
    if (!hasParent) {
      // 家长缺失：所有人员都是孩子，不合理
      const { ApiError, ErrorCode } = await import('../utils/errors')
      throw new ApiError(ErrorCode.INVALID_PARAMS, '至少需要包含一位家长')
    }

    const records = await submitBatch(
      {
        activityId: payload.activityId,
        persons: payload.persons.map((p) => ({
          name: p.name,
          mobile: p.mobile,
          gender: p.gender as GenderCode,
          age: p.age,
          isChild: p.isChild
        })),
        requestId: payload.requestId,
        agreePolicy: payload.agreePolicy
      },
      getRequestMeta(req)
    )
    sendSuccess(res, records, '提交成功')
  })
)

// ===========================================================================
// H5：用户自删整个批次（点击"再次提交"触发）
// ===========================================================================

/**
 * 用户撤销自己的整批提交。
 * - 客户端传 activityId + 当初提交时的 batchRequestId（= entries.scene）；
 * - 后端按 scene 把同批次全部记录软删：deleted_at = now()，deleted_by = NULL（NULL 表示用户自删，后台删除会填管理员账号）；
 * - 软删后同活动不再命中手机号唯一约束和幂等约束，用户重新提交可落新记录；
 * - 返回 deletedCount 表示本次软删的行数；如果是 0 则表示该批次已被软删过或从未提交。
 */
const revokeBatchSchema = z.object({
  activityId: trimmedRequiredString(32),
  // 批次幂等键（批量提交时前端生成的 batchRequestId），存入 entries.scene 字段
  requestId: trimmedRequiredString(64)
})

router.post(
  '/revoke-batch',
  asyncHandler(async (req, res) => {
    const payload = parseInput(revokeBatchSchema, req.body)

    // 活动必须存在（用户撤销时活动可能已关闭）——只校验存在性，不校验未关闭
    // 复用 resolveActivityForSubmit 或简单查一下即可，这里简单查
    const { findActivityForSubmit } = await import('../repositories/activities.repository')
    const act = await findActivityForSubmit(Number(payload.activityId))
    if (!act) {
      throw new ApiError(ErrorCode.ACTIVITY_NOT_FOUND, '活动不存在或已关闭')
    }

    const deletedCount = await softDeleteBatchByScene(payload.requestId)
    if (deletedCount === 0) {
      throw new ApiError(ErrorCode.RECORD_NOT_FOUND, '未找到可撤销的提交记录（可能已撤销或从未提交过）')
    }

    sendSuccess(res, { deletedCount }, '撤销成功')
  })
)

export default router
