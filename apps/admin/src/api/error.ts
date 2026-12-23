/**
 * 业务错误码约定（与后端 apps/server/src/utils/errors.ts 完全对齐）
 *
 * 前端统一读取响应体中的 code 判断失败原因，不要在页面里硬编码魔法数字。
 * 新增活动、用户管理等场景使用的错误码一并补齐。
 */
export const API_ERROR_CODES = {
  /** 成功 */
  SUCCESS: 0,
  /** 参数校验失败（缺字段、格式不正确等） */
  INVALID_PARAMS: 40001,
  /** 未登录或令牌失效 */
  UNAUTHORIZED: 40101,
  /** 账号或密码错误（登录时使用） */
  LOGIN_FAILED: 40102,
  /** 已登录但无操作权限 */
  FORBIDDEN: 40301,
  /** 记录不存在（提交记录、用户通用） */
  RECORD_NOT_FOUND: 40401,
  /** 营销活动不存在或已关闭 */
  ACTIVITY_NOT_FOUND: 40402,
  /** 活动尚未开始 */
  ACTIVITY_NOT_STARTED: 42202,
  /** 活动已过期 */
  ACTIVITY_EXPIRED: 42203,
  /** 手机号重复（提交表单） */
  MOBILE_DUPLICATED: 40901,
  /** 请求过于频繁（公开接口限流） */
  RATE_LIMITED: 42901,
  /** 账号已存在（新增用户时账号重复） */
  ACCOUNT_EXISTED: 40902,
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
