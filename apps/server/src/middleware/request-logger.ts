import type { RequestHandler } from 'express'
import { randomUUID } from 'node:crypto'
import { logger } from '../utils/logger'

/**
 * 请求日志中间件
 * - 为每个请求生成链路 ID（优先复用上游 x-request-id），写入响应头；
 * - 请求结束时记录方法、路径、状态码与耗时，便于排查慢请求与错误。
 * - 不记录请求体与手机号等敏感信息。
 */
export const requestLogger: RequestHandler = (req, res, next) => {
  const incomingId = req.headers['x-request-id']
  const requestId =
    typeof incomingId === 'string' && incomingId.trim() !== '' ? incomingId.trim() : randomUUID()

  req.requestId = requestId
  res.setHeader('X-Request-Id', requestId)

  const startedAt = process.hrtime.bigint()
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6
    const payload = {
      requestId,
      method: req.method,
      path: req.originalUrl,
      status: res.statusCode,
      durationMs: Math.round(durationMs),
      ip: req.ip
    }
    if (res.statusCode >= 500) {
      logger.error(payload, '请求处理完成（服务端错误）')
    } else if (res.statusCode >= 400) {
      logger.warn(payload, '请求处理完成（客户端错误）')
    } else {
      logger.info(payload, '请求处理完成')
    }
  })

  next()
}
