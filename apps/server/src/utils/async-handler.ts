import type { NextFunction, Request, RequestHandler, Response } from 'express'

/**
 * 异步路由包装
 * Express 4 不会自动捕获 async 函数中的异常，这里统一 catch 后交给错误处理中间件。
 */
export function asyncHandler(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>
): RequestHandler {
  return (req, res, next) => {
    handler(req, res, next).catch(next)
  }
}
