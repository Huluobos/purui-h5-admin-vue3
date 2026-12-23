import { Router, type NextFunction, type Request, type Response } from 'express'
import multer from 'multer'
import { requireAuth } from '../middleware/auth'
import { MAX_UPLOAD_BYTES, saveImage } from '../services/upload.service'
import { asyncHandler } from '../utils/async-handler'
import { ApiError, ErrorCode } from '../utils/errors'
import { consumeRateLimit } from '../utils/rate-limit'
import { sendSuccess } from '../utils/response'

/**
 * 自建图片 CDN 上传接口
 *   POST /admin/upload/image   multipart/form-data，字段名 file，仅后台登录用户可用
 *
 * 返回站点内相对路径 /cdn/YYYY/MM/<随机名>.<ext>，Nginx 对 /cdn/ 做只读静态服务。
 * 单张上限 2MB，按账号 + IP 限流 60 次/小时，避免轻量服务器被刷爆磁盘。
 */
const router = Router()

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1
  }
})

/** 把 multer 中间件包装成可走统一错误处理的 Express 中间件 */
function handleMulter(req: Request, res: Response, next: NextFunction): void {
  upload.single('file')(req, res, (err: unknown) => {
    if (!err) {
      next()
      return
    }
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        next(
          new ApiError(
            ErrorCode.INVALID_PARAMS,
            `图片大小不能超过 ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)}MB`
          )
        )
        return
      }
      next(new ApiError(ErrorCode.INVALID_PARAMS, '上传参数不正确，请只选择一张图片'))
      return
    }
    next(err)
  })
}

router.post(
  '/image',
  requireAuth,
  handleMulter,
  asyncHandler(async (req, res) => {
    const operator = req.admin!
    const limit = consumeRateLimit(
      `upload:user:${operator.id}:ip:${req.ip}`,
      60,
      60 * 60 * 1000
    )
    if (!limit.allowed) {
      throw new ApiError(ErrorCode.RATE_LIMITED, '上传过于频繁，请稍后再试')
    }
    if (!req.file) {
      throw new ApiError(ErrorCode.INVALID_PARAMS, '请选择要上传的图片（字段名 file）')
    }
    const result = await saveImage(req.file.buffer)
    sendSuccess(res, result, '上传成功')
  })
)

export default router
