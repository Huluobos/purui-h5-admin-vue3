import type { ApiErrorCode } from '@/types/api'

/**
 * 业务异常
 * 携带后端返回的业务错误码，页面可据此做分支处理。
 * 典型场景：40402 活动不存在 → 直接提示；40901 手机号重复 → 表单内提示。
 */
export class ApiError extends Error {
  /** 业务错误码，见 src/types/api.ts */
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

/** 判断错误码是否在联合类型里（用于把 unknown error code 收窄） */
export function isKnownApiErrorCode(code: number): code is ApiErrorCode {
  switch (code) {
    case 40001:
    case 40101:
    case 40301:
    case 40400:
    case 40401:
    case 40402:
    case 40901:
    case 40902:
    case 50000:
      return true
    default:
      return false
  }
}
