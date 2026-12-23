import sharp from 'sharp'
import { env } from '../config/env'
import { ApiError, ErrorCode } from '../utils/errors'
import { logger } from '../utils/logger'

/**
 * 百度智能云 OCR 服务：通用文字识别（高精度含位置版）
 *
 * - access_token 内存缓存，有效期内复用，避免每次请求都换取 token；
 * - 使用 Node 内置 fetch，不引入 axios/SDK 依赖；
 * - 图片以 base64（不含 data: 前缀）传入，由调用方负责压缩与体积校验；
 * - 针对验光小票实物照片常倒置拍摄的情况：开启百度方向检测，并在必要时
 *   服务端本地旋转图片后重新识别，保证词条坐标与文字方向一致。
 */

const TOKEN_URL = 'https://aip.baidubce.com/oauth/2.0/token'
// 高精度含位置版：实拍小票上数字行密集，标准版会把 "-3.25-2.25" 拆成零散词条，
// 高精度版能按整行返回，是这几个样张能稳定解析的关键。
const OCR_URL = 'https://aip.baidubce.com/rest/2.0/ocr/v1/accurate'

/** token 缓存：进程内单条即可，过期时间由百度返回（通常 30 天） */
let cachedToken = ''
let tokenExpiresAt = 0
/** 单飞锁：多个并发请求同时遇到 token 过期时只换取一次，避免打爆百度鉴权接口 */
let tokenRefreshPromise: Promise<string> | null = null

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
  /** 百度检测到的图像方向：0 正向 / 1 逆时针 90 / 2 逆时针 180 / 3 逆时针 270 */
  direction?: number
  /** 是否由服务端旋转图片后重新识别（用于排查投放效果） */
  rotated?: boolean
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
  if (tokenRefreshPromise) {
    return tokenRefreshPromise
  }

  tokenRefreshPromise = (async (): Promise<string> => {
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
        signal: AbortSignal.timeout(8000)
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
    tokenExpiresAt = Date.now() + (json.expires_in ?? 2592000) * 1000
    logger.info({ expiresIn: json.expires_in }, '百度 OCR token 已刷新')
    return cachedToken
  })()

  try {
    return await tokenRefreshPromise
  } finally {
    tokenRefreshPromise = null
  }
}

/**
 * 单次调用通用文字识别（高精度含位置版）
 */
async function callBaiduOcr(base64: string, detectDirection: boolean): Promise<OcrResult> {
  const token = await getAccessToken()

  // URLSearchParams 自动完成 base64 中 + / = 的百分号编码
  const body = new URLSearchParams()
  body.set('image', base64)
  body.set('recognize_granularity', 'small') // 词条级位置，解析列对齐必需
  body.set('probability', 'true') // 返回每个词条置信度
  body.set('detect_direction', detectDirection ? 'true' : 'false')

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
      signal: AbortSignal.timeout(12000)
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

/**
 * 结果结构完整度评分：用来判断这次 OCR 是否“读到的是正向小票”。
 * 倒置图片即便被百度按原样识别，也几乎不会出现这些结构标记。
 */
function scoreWords(words: OcrWord[]): number {
  const text = words.map((w) => w.words).join(' ').toUpperCase()
  let score = 0
  if (/<\s*R\s*>/i.test(text)) score += 10
  if (/<\s*L\s*>/i.test(text)) score += 10
  if (/\bPD\b/i.test(text)) score += 6
  if (/\b(?:REF|KRT)\s*\.?\s*DATA\b/i.test(text)) score += 6
  if (/\bNO\s*\.?/i.test(text)) score += 4
  if (/\bSN\b/i.test(text)) score += 4
  if (/\bS\s*\.?\s*E\s*\.?/i.test(text)) score += 3
  // 带两位小数的屈光度数值行
  score += words.filter((w) => /[+-]?\s*\d+\.\d{1,2}/.test(w.words)).length
  return score
}

/** 把图片旋转指定角度（顺时针）后重新编码为 JPEG base64 */
async function rotateImage(base64: string, degrees: number): Promise<string> {
  const buffer = await sharp(Buffer.from(base64, 'base64'))
    .rotate(degrees)
    .jpeg({ quality: 92, mozjpeg: true })
    .toBuffer()
  return buffer.toString('base64')
}

/**
 * 对外识别入口。
 *
 * 这批验光小票实物照片几乎全是倒置拍摄的，单靠 detect_direction 只能拿到方向值，
 * 不能保证 words_result 的坐标与文字方向一致。因此：
 * 1) 首次调用开启方向检测；
 * 2) 若方向非正向，或结果结构明显不完整，则服务端把图片转到正向再识别一次；
 * 3) 取结构更完整的一次结果，确保解析器拿到的行序、坐标、文字都对应正向图。
 */
export async function recognizeReceipt(base64: string): Promise<OcrResult> {
  const first = await callBaiduOcr(base64, true)
  const direction = first.direction ?? 0
  const firstScore = scoreWords(first.words)

  // 正向且结构完整：无需额外调用，节省一次百度额度
  if (direction === 0 && firstScore >= 6) return first

  // 百度 direction 定义：1=逆时针 90°、2=逆时针 180°、3=逆时针 270°；
  // sharp.rotate 为顺时针，故校正角度与 direction 数值一致。
  // direction=0 但结构极差时兜底尝试 180°，覆盖方向检测误判。
  const degrees = direction === 1 ? 90 : direction === 2 ? 180 : direction === 3 ? 270 : 180

  try {
    const rotatedBase64 = await rotateImage(base64, degrees)
    const second = await callBaiduOcr(rotatedBase64, false)
    const secondScore = scoreWords(second.words)
    if (secondScore > firstScore || secondScore >= 6) {
      logger.info({ direction, firstScore, secondScore }, 'OCR 旋转后重新识别，采用校正结果')
      return { ...second, direction, rotated: true }
    }
  } catch (error) {
    logger.warn({ err: error }, 'OCR 旋转重试失败，沿用首次识别结果')
  }

  return first
}
