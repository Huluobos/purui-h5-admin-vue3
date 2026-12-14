import type { NextFunction, Request, Response } from 'express'
import { ApiError, ErrorCode } from '../utils/errors'
import { logger } from '../utils/logger'
import { sendError } from '../utils/response'

/** body-parser 抛出的错误带有 type 字段 */
interface BodyParserError {
  type?: string
}

/** 未匹配到任何路由 */
export function notFoundHandler(_req: Request, _res: Response, next: NextFunction): void {
  next(new ApiError(ErrorCode.ROUTE_NOT_FOUND, '接口不存在'))
}

/**
 * 统一错误处理
 * 所有异常最终都转换成 { code, message, data: null }，并映射成合适的 HTTP 状态码。
 */
export function errorHandler(
  error: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (res.headersSent) return

  // 业务异常：按约定返回错误码
  if (error instanceof ApiError) {
    const payload = {
      requestId: req.requestId,
      code: error.code,
      message: error.message,
      method: req.method,
      path: req.originalUrl
    }
    if (error.httpStatus >= 500) {
      logger.error(payload, '业务请求处理失败')
    } else {
      logger.warn(payload, '业务请求被拒绝')
    }
    sendError(res, error.code, error.message, error.httpStatus)
    return
  }

  // 请求体过大
  if (typeof error === 'object' && error !== null && (error as BodyParserError).type === 'entity.too.large') {
    sendError(res, ErrorCode.INVALID_PARAMS, '请求体过大', 413)
    return
  }

  // JSON 解析失败
  if (error instanceof SyntaxError) {
    sendError(res, ErrorCode.INVALID_PARAMS, '请求体不是合法的 JSON', 400)
    return
  }

  // 未预期异常：记录堆栈，对外只返回通用提示，避免泄露内部实现
  logger.error(
    { err: error, requestId: req.requestId, method: req.method, path: req.originalUrl },
    '未捕获的服务端异常'
  )
  sendError(res, ErrorCode.SERVER_ERROR, '服务器内部错误，请稍后重试', 500)
}
