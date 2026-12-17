import { Router } from 'express'
import { z } from 'zod'
import { findActiveEntryById } from '../repositories/entries.repository'
import {
  findLatestByEntryId,
  insertOcrResult,
  listByEntryId
} from '../repositories/ocr.repository'
import {
  CONFIDENCE_THRESHOLD,
  parseReceipt,
  type ReceiptResult
} from '../services/receipt-parser'
import { recognizeReceipt } from '../services/ocr.service'
import { ApiError, ErrorCode } from '../utils/errors'
import { asyncHandler } from '../utils/async-handler'
import { sendSuccess } from '../utils/response'
import { parseInput } from '../utils/validation'

/**
 * H5 验光单识别接口（无需登录，凭用户 id 关联）
 *   POST /recognition/recognize   上传验光单图片 → 百度 OCR → 解析 + 入库 + 返回结果
 *   GET  /recognition/latest      按用户 id 查最近一次识别结果
 *   GET  /recognition/history     按用户 id 查全部历史
 */

/** 用户 id：正整数 */
const userIdSchema = z.coerce
  .number({ invalid_type_error: '用户 id 必须为数字' })
  .int('用户 id 必须为整数')
  .positive('用户 id 必须为正整数')

/** 上传请求体：图片 base64（不含 data: 前缀）+ 用户 id + 可选文件名 */
const recognizeSchema = z.object({
  userId: userIdSchema,
  image: z
    .string({ required_error: '图片不能为空' })
    .min(100, '图片数据无效'),
  imageName: z.string().max(255, '文件名过长').optional().default('')
})

/** 校验 base64 并去掉 data URL 前缀，同时检查解码后体积（限制 4MB） */
function normalizeImageBase64(raw: string): { base64: string; bytes: number } {
  let base64 = raw.trim()
  // 兼容前端误传 data:image/...;base64, 前缀
  const comma = base64.indexOf(',')
  if (base64.startsWith('data:') && comma > 0) {
    base64 = base64.slice(comma + 1)
  }
  if (!/^[A-Za-z0-9+/=]+$/.test(base64)) {
    throw new ApiError(ErrorCode.INVALID_PARAMS, '图片数据格式不正确')
  }
  const approxBytes = Math.floor((base64.length * 3) / 4)
  if (approxBytes > 4 * 1024 * 1024) {
    throw new ApiError(ErrorCode.INVALID_PARAMS, '图片过大，请压缩后重试')
  }
  return { base64, bytes: approxBytes }
}

const router = Router()

/**
 * 上传识别：同步返回（百度 OCR 通常 1-3 秒，前端 axios 15 秒超时内完成）
 * 结果无论成功与否都落库：低置信度也入库标记 need_review，便于后台统计。
 */
router.post(
  '/recognize',
  asyncHandler(async (req, res) => {
    const payload = parseInput(recognizeSchema, req.body)
    const { base64, bytes } = normalizeImageBase64(payload.image)
    if (bytes === 0) {
      throw new ApiError(ErrorCode.INVALID_PARAMS, '图片数据为空')
    }

    // 校验用户存在且未删除
    const entry = await findActiveEntryById(payload.userId)
    if (!entry) {
      throw new ApiError(ErrorCode.RECORD_NOT_FOUND, '用户信息不存在或已失效，请重新报名')
    }

    // 调百度 OCR
    const ocr = await recognizeReceipt(base64)

    // 解析验光字段
    const outcome = parseReceipt(ocr)

    // 关键字段缺失 / 低置信度：仍落库并原样返回已识别出的部分结果，
    // 由前端展开结果卡片展示（未识别出的字段留空），同时提示建议重拍。
    const status: 'success' | 'need_review' =
      !outcome.ok || outcome.result.confidence < CONFIDENCE_THRESHOLD ? 'need_review' : 'success'

    const saved = await insertOcrResult({
      entryId: entry.id,
      recordId: entry.recordId,
      status,
      result: outcome.result,
      raw: { words_result: ocr.words, direction: ocr.direction },
      confidence: outcome.result.confidence,
      imageName: payload.imageName
    })

    sendSuccess(
      res,
      {
        ...saved,
        result: outcome.result as ReceiptResult,
        missing: outcome.missing
      },
      status === 'success' ? '识别成功' : '识别完成，部分字段未识别'
    )
  })
)

/** 查询最近一次识别结果 */
router.get(
  '/latest',
  asyncHandler(async (req, res) => {
    const userId = parseInput(userIdSchema, req.query.userId)
    const entry = await findActiveEntryById(userId)
    if (!entry) {
      throw new ApiError(ErrorCode.RECORD_NOT_FOUND, '用户信息不存在或已失效')
    }
    const latest = await findLatestByEntryId(entry.id)
    sendSuccess(res, latest)
  })
)

/** 查询全部识别历史 */
router.get(
  '/history',
  asyncHandler(async (req, res) => {
    const userId = parseInput(userIdSchema, req.query.userId)
    const entry = await findActiveEntryById(userId)
    if (!entry) {
      throw new ApiError(ErrorCode.RECORD_NOT_FOUND, '用户信息不存在或已失效')
    }
    const history = await listByEntryId(entry.id)
    sendSuccess(res, history)
  })
)

export default router
