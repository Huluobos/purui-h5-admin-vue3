/**
 * 业务异常
 * 携带后端返回的业务错误码，页面可据此做分支处理（如手机号重复）。
 */
export class ApiError extends Error {
  /** 业务错误码，见 src/types/api.ts 中的 API_ERROR_CODES */
  readonly code: number

  constructor(code: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.code = code
  }
}

/** 判断错误是否为指定的业务错误码 */
export function isApiErrorWithCode(error: unknown, code: number): boolean {
  return error instanceof ApiError && error.code === code
}
