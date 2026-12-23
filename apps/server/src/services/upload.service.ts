import { randomBytes } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'
import sharp, { type Metadata } from 'sharp'
import { env } from '../config/env'
import { ApiError, ErrorCode } from '../utils/errors'
import { logger } from '../utils/logger'

/**
 * 自建图片 CDN 存储服务
 *
 * 设计要点（适配 2 核 / 1.6GiB 轻量服务器）：
 * - 图片直接落盘到 UPLOAD_DIR/YYYY/MM/<随机名>.<ext>，由 Nginx 以 /cdn/ 静态别名对外提供；
 * - 不做实时缩放/转码，避免图片处理占用 CPU 与内存；
 * - 仅接受 JPEG / PNG / WEBP / GIF，通过文件头魔数 + sharp 元数据双重校验，
 *   拒绝 SVG（可执行脚本导致 XSS）与伪装扩展名的文件；
 * - 文件名完全随机，杜绝路径穿越与覆盖已有文件。
 */

type ImageFormat = {
  ext: 'jpg' | 'png' | 'webp' | 'gif'
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif'
}

/** 支持的图片格式与大小上限（2MB） */
export const MAX_UPLOAD_BYTES = env.uploadMaxBytes
export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const

/** 图片最大边长，防止超大尺寸图片消耗客户端/服务端内存 */
const MAX_DIMENSION = 8000

/** 根据文件头魔数识别真实图片格式 */
function detectImageFormat(buffer: Buffer): ImageFormat | null {
  if (buffer.length < 12) return null
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: 'jpg', mimeType: 'image/jpeg' }
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { ext: 'png', mimeType: 'image/png' }
  }
  // GIF: GIF87a / GIF89a
  if (buffer.subarray(0, 6).toString('ascii').match(/^GIF8[79]a$/)) {
    return { ext: 'gif', mimeType: 'image/gif' }
  }
  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mimeType: 'image/webp' }
  }
  return null
}

/** 解析存储根目录（相对路径按 cwd 解析） */
function getUploadRoot(): string {
  return isAbsolute(env.uploadDir) ? env.uploadDir : resolve(process.cwd(), env.uploadDir)
}

export interface SavedImage {
  /** 站点内相对路径，可直接作为 <img src> / 数据库字段值使用 */
  url: string
  filename: string
  size: number
  mimeType: string
}

/**
 * 校验并保存上传图片
 * @param buffer 原始文件字节
 */
export async function saveImage(buffer: Buffer): Promise<SavedImage> {
  if (!buffer.length) {
    throw new ApiError(ErrorCode.INVALID_PARAMS, '上传文件为空')
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    throw new ApiError(
      ErrorCode.INVALID_PARAMS,
      `图片大小不能超过 ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)}MB`
    )
  }

  const format = detectImageFormat(buffer)
  if (!format) {
    throw new ApiError(ErrorCode.INVALID_PARAMS, '仅支持 JPG / PNG / WEBP / GIF 图片')
  }

  // 用 sharp 再校验一次是否为可解码的有效图片，并限制尺寸（防压缩炸弹）
  let metadata: Metadata
  try {
    metadata = await sharp(buffer, { limitInputPixels: 40_000_000 }).metadata()
  } catch {
    throw new ApiError(ErrorCode.INVALID_PARAMS, '图片内容无效或已损坏')
  }
  if (
    !metadata.width ||
    !metadata.height ||
    metadata.width > MAX_DIMENSION ||
    metadata.height > MAX_DIMENSION
  ) {
    throw new ApiError(ErrorCode.INVALID_PARAMS, '图片尺寸超出限制')
  }

  const now = new Date()
  const year = String(now.getFullYear())
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const filename = `${randomBytes(16).toString('hex')}.${format.ext}`
  const dir = join(getUploadRoot(), year, month)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, filename), buffer)

  const url = `/cdn/${year}/${month}/${filename}`
  logger.info({ url, size: buffer.length, mimeType: format.mimeType }, '图片已上传至自建 CDN')
  return { url, filename, size: buffer.length, mimeType: format.mimeType }
}
