/** 后端统一响应体 */
export interface ApiResponse<T> {
  code: number
  message: string
  data: T
}

/**
 * 业务错误码约定
 *
 * 与后台管理系统、接口项目保持同一套编码：code === 0 表示成功，非 0 为业务错误。
 * 其中「手机号已存在」是项目1 提交接口的核心错误分支，H5 需要据此给出明确提示。
 */
export const API_ERROR_CODES = {
  /** 参数校验失败（姓名/手机号/年龄等格式问题） */
  INVALID_PARAM: 40001,
  /** 手机号已存在：同一手机号已提交过，禁止重复提交（与后台、接口项目统一为 40901） */
  MOBILE_DUPLICATED: 40901,
  /** 服务端内部错误 */
  SERVER_ERROR: 50000
} as const
