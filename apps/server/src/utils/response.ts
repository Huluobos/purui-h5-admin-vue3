import type { Response } from 'express'
import { ErrorCode } from './errors'

/** 统一响应结构（与两个前端约定的 ApiResponse 一致） */
export interface ApiResponseBody<T> {
  code: number
  message: string
  data: T
}

/** 成功响应：HTTP 200 + code 0 */
export function sendSuccess<T>(res: Response, data: T, message = 'ok'): void {
  const body: ApiResponseBody<T> = { code: ErrorCode.SUCCESS, message, data }
  res.status(200).json(body)
}

/** 失败响应：业务错误码与 HTTP 状态码一起返回，前端按 code 分支处理 */
export function sendError(
  res: Response,
  code: number,
  message: string,
  httpStatus: number
): void {
  const body: ApiResponseBody<null> = { code, message, data: null }
  res.status(httpStatus).json(body)
}
