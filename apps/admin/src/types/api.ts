/**
 * 后端通用接口契约
 * 与项目1（H5）保持一致的约定：统一响应体 { code, message, data }，code === 0 视为成功。
 */

/** 统一响应结构 */
export interface ApiResponse<T> {
  /** 业务状态码，0 表示成功 */
  code: number
  /** 提示信息，失败时用于展示 */
  message: string
  /** 业务数据 */
  data: T
}

/** 分页查询通用参数 */
export interface PageQuery {
  /** 页码，从 1 开始 */
  page: number
  /** 每页条数 */
  pageSize: number
}

/** 分页结果 */
export interface PageResult<T> {
  /** 当前页数据 */
  list: T[]
  /** 满足条件的总条数 */
  total: number
  /** 当前页码 */
  page: number
  /** 每页条数 */
  pageSize: number
}
