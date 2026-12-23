/** 后端统一响应体（三端共用，见 doc/营销码管理接口契约.md §2） */
export interface ApiResponse<T> {
  code: number
  message: string
  data: T
}

/**
 * 业务错误码
 *
 * 与后台管理系统、接口项目保持统一口径。
 * code === 0 表示成功，非 0 为业务错误。
 */
export const API_ERROR_CODES = {
  /** 参数校验失败（缺字段 / 格式不对） */
  INVALID_PARAM: 40001,
  /** 未登录或登录态失效 */
  UNAUTHORIZED: 40101,
  /** 无操作权限 */
  FORBIDDEN: 40301,
  /** 接口路径不存在 */
  NOT_FOUND: 40400,
  /** 记录不存在（用户 / 提交记录） */
  RECORD_NOT_FOUND: 40401,
  /** 营销活动不存在或已关闭 */
  ACTIVITY_NOT_FOUND: 40402,
  /** 手机号重复（全局唯一：同一批次或历史任一记录已用） */
  MOBILE_DUPLICATED: 40901,
  /** 账号已存在 */
  ACCOUNT_EXISTS: 40902,
  /** OCR 识别不清晰，前端提示重拍 */
  OCR_LOW_CONFIDENCE: 42201,
  /** 活动尚未开始 */
  ACTIVITY_NOT_STARTED: 42202,
  /** 活动已过期 */
  ACTIVITY_EXPIRED: 42203,
  /** 服务端内部错误 */
  SERVER_ERROR: 50000
} as const

/** 业务错误码类型（联合字面量） */
export type ApiErrorCode = (typeof API_ERROR_CODES)[keyof typeof API_ERROR_CODES]
