import { env } from '../config/env'
import { ApiError, ErrorCode } from '../utils/errors'
import { logger } from '../utils/logger'

/**
 * 百度智能云 OCR 服务：通用文字识别（标准含位置版）
 *
 * - access_token 内存缓存，有效期内复用，避免每次请求都换取 token；
 * - 使用 Node 24 内置 fetch，不引入 axios/SDK 依赖；
 * - 图片以 base64（不含 data: 前缀）传入，由调用方负责压缩与体积校验。
 */

const TOKEN_URL = 'https://aip.baidubce.com/oauth/2.0/token'
const OCR_URL = 'https://aip.baidubce.com/rest/2.0/ocr/v1/general'

/** token 缓存：进程内单条即可，过期时间由百度返回（通常 30 天） */
let cachedToken = ''
let tokenExpiresAt = 0

/** 百度返回的错误结构 */
interface BaiduError {
  error_code?: number
  error_msg?: string
}

/** 单个词条（含位置与置信度） */
export interface OcrWord {
  words: string
  location?: { left: number; top: number; width: number; height: number }
  probability?: number
}

export interface OcrResult {
  words: OcrWord[]
  direction?: number
}

/**
 * 获取 access_token（带内存缓存）
 * 提前 10 分钟过期，避免边界时刻用到即将失效的 token。
 */
async function getAccessToken(): Promise<string> {
  const now = Date.now()
  if (cachedToken && now < tokenExpiresAt - 10 * 60 * 1000) {
    return cachedToken
  }

  const { apiKey, secretKey } = env.baiduOcr
  if (!apiKey || !secretKey) {
    throw new ApiError(ErrorCode.SERVER_ERROR, 'OCR 服务未配置密钥，请联系管理员')
  }

  const url = new URL(TOKEN_URL)
  url.searchParams.set('grant_type', 'client_credentials')
  url.searchParams.set('client_id', apiKey)
  url.searchParams.set('client_secret', secretKey)

  let json: { access_token?: string; expires_in?: number } & BaiduError
  try {
    const resp = await fetch(url.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json;charset=UTF-8' },
      body: '{}',
      signal: AbortSignal.timeout(10000)
    })
    json = (await resp.json()) as typeof json
  } catch (error) {
    logger.error({ err: error }, '百度 OCR 换取 token 网络失败')
    throw new ApiError(ErrorCode.SERVER_ERROR, 'OCR 服务连接失败，请稍后重试')
  }

  if (!json.access_token) {
    logger.error({ resp: json }, '百度 OCR 换取 token 失败')
    throw new ApiError(ErrorCode.SERVER_ERROR, 'OCR 服务鉴权失败，请联系管理员')
  }

  cachedToken = json.access_token
  tokenExpiresAt = now + (json.expires_in ?? 2592000) * 1000
  logger.info({ expiresIn: json.expires_in }, '百度 OCR token 已刷新')
  return cachedToken
}

/**
 * 调用通用文字识别（标准含位置版）
 * @param base64 图片 base64 字符串（不含 data:image/...;base64, 前缀）
 */
export async function recognizeReceipt(base64: string): Promise<OcrResult> {
  const token = await getAccessToken()

  // URLSearchParams 自动完成 base64 中 + / = 的百分号编码
  const body = new URLSearchParams()
  body.set('image', base64)
  body.set('recognize_granularity', 'small') // 词条级位置，解析列对齐必需
  body.set('probability', 'true') // 返回每个词条置信度
  body.set('detect_direction', 'false')

  let json: {
    words_result?: Array<{
      words: string
      location?: { left: number; top: number; width: number; height: number }
      // 百度该接口返回数值；部分版本/接口返回 { average, min, variance }，两种都兼容
      probability?: number | { average?: number; min?: number }
    }>
    direction?: number
  } & BaiduError

  try {
    const resp = await fetch(`${OCR_URL}?access_token=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(20000)
    })
    json = (await resp.json()) as typeof json
  } catch (error) {
    logger.error({ err: error }, '百度 OCR 识别请求网络失败')
    throw new ApiError(ErrorCode.SERVER_ERROR, 'OCR 识别服务连接失败，请稍后重试')
  }

  if (json.error_code) {
    logger.error({ code: json.error_code, msg: json.error_msg }, '百度 OCR 返回错误')
    // token 过期等错误：清缓存，下次重新换取
    if (json.error_code === 110 || json.error_code === 111 || json.error_code === 19) {
      cachedToken = ''
      tokenExpiresAt = 0
    }
    throw new ApiError(ErrorCode.SERVER_ERROR, `OCR 识别失败：${json.error_msg || json.error_code}`)
  }

  const words: OcrWord[] = (json.words_result ?? []).map((item) => {
    let probability: number | undefined
    if (typeof item.probability === 'number') {
      probability = item.probability
    } else if (item.probability && typeof item.probability.average === 'number') {
      probability = item.probability.average
    }
    return {
      words: item.words,
      ...(item.location ? { location: item.location } : {}),
      ...(probability !== undefined ? { probability } : {})
    }
  })

  // 未识别到文字时不再抛错：返回空词条，由解析器产出全空结果并标记 need_review，
  // 前端据此展开结果卡片（字段留空）并提示重拍。
  return { words, ...(json.direction !== undefined ? { direction: json.direction } : {}) }
}
