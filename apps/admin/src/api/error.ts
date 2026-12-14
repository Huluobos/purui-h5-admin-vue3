/**
 * 业务错误码约定
 *
 * 项目1 H5 提交接口与后台管理接口共用同一套错误码，
 * 前端统一读取响应体中的 code 判断失败原因，不要在页面里硬编码魔法数字。
 */
export const API_ERROR_CODES = {
  /** 成功 */
  SUCCESS: 0,
  /** 参数校验失败（缺字段、格式不正确等） */
  INVALID_PARAMS: 40001,
  /** 手机号已提交过（提交表单时的重复校验） */
  MOBILE_DUPLICATED: 40901,
  /** 未登录或令牌失效 */
  UNAUTHORIZED: 40101,
  /** 记录不存在或已被删除 */
  RECORD_NOT_FOUND: 40401,
  /** 服务器内部错误 */
  SERVER_ERROR: 50000
} as const

/** 业务错误码的联合类型 */
export type ApiErrorCode = (typeof API_ERROR_CODES)[keyof typeof API_ERROR_CODES]

/**
 * 业务异常
 * 把后端返回的 code 一并带到 UI 层，页面可以针对特定错误码做差异化处理，
 * 例如删除时发现记录已不存在（40401）可以自动刷新列表。
 */
export class ApiBusinessError extends Error {
  /** 后端业务错误码 */
  readonly code: number

  constructor(code: number, message: string) {
    super(message)
    this.name = 'ApiBusinessError'
    this.code = code
  }
}
