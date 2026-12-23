import { Router, type RequestHandler } from 'express'
import { z } from 'zod'
import { findActiveEntryByAccessToken } from '../repositories/entries.repository'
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
import { consumeRateLimit } from '../utils/rate-limit'
import { sendSuccess } from '../utils/response'
import { parseInput } from '../utils/validation'

/**
 * H5 验光单识别接口（无需登录，凭不可猜测的用户访问凭证关联）
 *   POST /recognition/recognize   上传验光单图片 → 百度 OCR → 解析 + 入库 + 返回结果
 *   GET  /recognition/latest      按访问凭证查最近一次识别结果
 *   GET  /recognition/history     按访问凭证查全部历史
 *
 * 安全边界：不再接受自增 userId 作为身份依据，杜绝遍历读取他人验光健康数据。
 */

/** H5 用户访问凭证：64 位小写十六进制随机串 */
const accessTokenSchema = z
  .string({ required_error: '用户凭证不能为空', invalid_type_error: '用户凭证必须为字符串' })
  .regex(/^[0-9a-f]{64}$/, '用户凭证无效，请重新扫码提交')

/** 上传请求体：图片 base64（不含 data: 前缀）+ 用户访问凭证 + 可选文件名 */
const recognizeSchema = z.object({
  accessToken: accessTokenSchema,
  image: z
    .string({ required_error: '图片不能为空' })
    .min(100, '图片数据无效'),
  imageName: z.string().max(255, '文件名过长').optional().default('')
})

/** 查询参数：用户访问凭证 */
const tokenQuerySchema = z.object({ accessToken: accessTokenSchema })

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

/** 按凭证解析用户，失败统一返回 40301（不泄露他人记录是否存在） */
async function resolveEntryByToken(accessToken: string) {
  const entry = await findActiveEntryByAccessToken(accessToken)
  if (!entry) {
    throw new ApiError(ErrorCode.FORBIDDEN, '用户凭证无效或已失效，请重新扫码提交')
  }
  return entry
}

/** OCR 额度保护：单 IP 每小时 10 次、单凭证每小时 20 次 */
const OCR_WINDOW_MS = 60 * 60 * 1000
const ocrRateLimit: RequestHandler = (req, _res, next) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown'
  const checks = [consumeRateLimit(`ocr:ip:${ip}`, 10, OCR_WINDOW_MS)]
  const token = req.body?.accessToken
  if (typeof token === 'string' && /^[0-9a-f]{64}$/.test(token)) {
    checks.push(consumeRateLimit(`ocr:token:${token}`, 20, OCR_WINDOW_MS))
  }
  if (checks.some((c) => !c.allowed)) {
    next(new ApiError(ErrorCode.RATE_LIMITED, '识别请求过于频繁，请稍后再试'))
    return
  }
  next()
}

const router = Router()

/**
 * 上传识别：同步返回（百度 OCR 通常 1-3 秒）
 * 结果无论成功与否都落库：低置信度也入库标记 need_review，便于后台统计。
 */
router.post(
  '/recognize',
  ocrRateLimit,
  asyncHandler(async (req, res) => {
    const payload = parseInput(recognizeSchema, req.body)
    const { base64, bytes } = normalizeImageBase64(payload.image)
    if (bytes === 0) {
      throw new ApiError(ErrorCode.INVALID_PARAMS, '图片数据为空')
    }

    const entry = await resolveEntryByToken(payload.accessToken)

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
    const { accessToken } = parseInput(tokenQuerySchema, req.query)
    const entry = await resolveEntryByToken(accessToken)
    const latest = await findLatestByEntryId(entry.id)
    sendSuccess(res, latest)
  })
)

/** 查询全部识别历史 */
router.get(
  '/history',
  asyncHandler(async (req, res) => {
    const { accessToken } = parseInput(tokenQuerySchema, req.query)
    const entry = await resolveEntryByToken(accessToken)
    const history = await listByEntryId(entry.id)
    sendSuccess(res, history)
  })
)

export default router
