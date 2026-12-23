/**
 * 统一业务错误码（H5、后台、接口三边对齐）
 *
 * code === 0 表示成功，非 0 为业务错误。
 * 手机号重复统一使用 40901，前端按该错误码给出「请勿重复提交」的专用提示。
 */
export const ErrorCode = {
  /** 成功 */
  SUCCESS: 0,
  /** 参数校验失败（缺字段、格式不正确等） */
  INVALID_PARAMS: 40001,
  /** 手机号已存在，禁止重复提交 */
  MOBILE_DUPLICATED: 40901,
  /** 未登录或登录态失效 */
  UNAUTHORIZED: 40101,
  /** 账号或密码错误 */
  LOGIN_FAILED: 40102,
  /** 已登录但无操作权限（如非管理员删除用户、查看员导出） */
  FORBIDDEN: 40301,
  /** 接口路径不存在 */
  ROUTE_NOT_FOUND: 40400,
  /** 记录不存在或已被删除（营销活动、用户、提交记录通用） */
  RECORD_NOT_FOUND: 40401,
  /** 活动不存在（H5 按 activityId 取表单配置时返回） */
  ACTIVITY_NOT_FOUND: 40402,
  /** 活动尚未开始，禁止提交与入场 */
  ACTIVITY_NOT_STARTED: 42202,
  /** 活动已过期，禁止提交与入场 */
  ACTIVITY_EXPIRED: 42203,
  /** 账号已存在（新增用户时账号重复） */
  ACCOUNT_EXISTED: 40902,
  /** OCR 识别置信度太低或无可识别文字，前端提示重拍 */
  OCR_LOW_CONFIDENCE: 42201,
  /** 请求过于频繁（公开接口限流，如 OCR 额度保护） */
  RATE_LIMITED: 42901,
  /** 服务端内部错误 */
  SERVER_ERROR: 50000
} as const

export type ErrorCodeValue = (typeof ErrorCode)[keyof typeof ErrorCode]

/**
 * 业务错误码 → HTTP 状态码映射
 *
 * 与两个前端及接口契约保持一致：
 * - 业务类错误（参数校验、手机号重复、无权限、记录不存在）HTTP 返回 200，
 *   由响应体 code 区分具体原因，前端拦截器统一按 code 处理；
 * - 登录失效返回 HTTP 401（前端据此清理登录态），未知路径 404，服务端异常 500。
 */
const HTTP_STATUS_BY_CODE: Record<number, number> = {
  [ErrorCode.INVALID_PARAMS]: 200,
  [ErrorCode.MOBILE_DUPLICATED]: 200,
  [ErrorCode.UNAUTHORIZED]: 401,
  [ErrorCode.LOGIN_FAILED]: 401,
  [ErrorCode.FORBIDDEN]: 200,
  [ErrorCode.ROUTE_NOT_FOUND]: 404,
  [ErrorCode.RECORD_NOT_FOUND]: 200,
  [ErrorCode.ACTIVITY_NOT_FOUND]: 200,
  [ErrorCode.ACTIVITY_NOT_STARTED]: 200,
  [ErrorCode.ACTIVITY_EXPIRED]: 200,
  [ErrorCode.ACCOUNT_EXISTED]: 200,
  [ErrorCode.OCR_LOW_CONFIDENCE]: 200,
  [ErrorCode.RATE_LIMITED]: 429,
  [ErrorCode.SERVER_ERROR]: 500
}

/**
 * 业务异常
 * 路由/服务层只抛该异常，由统一错误处理中间件转换成 { code, message, data } 响应。
 */
export class ApiError extends Error {
  /** 业务错误码 */
  readonly code: number
  /** 对应的 HTTP 状态码 */
  readonly httpStatus: number

  constructor(code: ErrorCodeValue | number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.httpStatus = HTTP_STATUS_BY_CODE[code] ?? 400
  }
}
