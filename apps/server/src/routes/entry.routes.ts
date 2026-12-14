import { Router } from 'express'
import { z } from 'zod'
import { submitEntry } from '../services/entry.service'
import type { GenderCode } from '../types/domain'
import { asyncHandler } from '../utils/async-handler'
import { getRequestMeta } from '../utils/request-meta'
import { sendSuccess } from '../utils/response'
import { parseInput } from '../utils/validation'

/**
 * H5 表单提交接口
 * POST /entry/submit
 * 注意：生产环境由 Nginx 把 /api 前缀转发到本服务，前端实际请求 /api/entry/submit。
 */
const router = Router()

/** 必填字符串：去首尾空格后不能为空 */
const trimmedRequiredString = (maxLength: number) =>
  z.preprocess(
    (value) => (typeof value === 'string' ? value.trim() : value),
    z
      .string({ required_error: '不能为空', invalid_type_error: '必须为字符串' })
      .min(1, '不能为空')
      .max(maxLength, `最多 ${maxLength} 个字符`)
  )

/**
 * 提交表单校验规则（与 apps/h5/src/views/entry/index.vue 的前端校验保持一致）
 * 服务端不信任前端校验结果，全部规则重新复核。
 */
const submitSchema = z.object({
  // 姓名：必填，≤20 字
  name: trimmedRequiredString(20),
  // 手机号：必填，11 位大陆手机号
  mobile: z
    .string({ required_error: '不能为空', invalid_type_error: '必须为字符串' })
    .regex(/^1[3-9]\d{9}$/, '格式不正确，请填写 11 位手机号'),
  // 性别：0 未知 / 1 男 / 2 女，未传按 0 处理
  gender: z
    .number({ invalid_type_error: '必须为数字' })
    .int('必须为整数')
    .refine(
      (value) => value === 0 || value === 1 || value === 2,
      '只能为 0（未知）/ 1（男）/ 2（女）'
    )
    .default(0),
  // 年龄：选填，1-120 的整数；前端未填写时传 null
  age: z
    .union([
      z
        .number({ invalid_type_error: '必须为数字' })
        .int('必须为整数')
        .min(1, '需为 1-120 之间的整数')
        .max(120, '需为 1-120 之间的整数'),
      z.null()
    ])
    .optional()
    .transform((value) => (value === null || value === undefined ? undefined : value)),
  // 来源渠道：空值兜底为扫码
  channel: z.preprocess(
    (value) =>
      typeof value === 'string' && value.trim() === ''
        ? 'qr'
        : typeof value === 'string'
          ? value.trim()
          : value,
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

export default router
