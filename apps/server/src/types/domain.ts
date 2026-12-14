/**
 * 领域类型定义
 *
 * 字段名与两个前端保持完全一致（H5：apps/h5/src/types/entry.ts，
 * 后台：apps/admin/src/types/submission.ts），后端不做下划线/驼峰二次映射。
 */

/** 性别：0 未知 / 1 男 / 2 女 */
export type GenderCode = 0 | 1 | 2

/** 后台角色：admin 管理员（可删除、导出） / viewer 查看员（只读） */
export type AdminRole = 'admin' | 'viewer'

/** 后台登录用户（与前端 AdminUser 一致） */
export interface AdminUser {
  id: string
  username: string
  name: string
  role: AdminRole
}

/** 单条提交记录（后台列表 / 详情读取结构） */
export interface SubmissionRecord {
  recordId: string
  name: string
  mobile: string
  gender: GenderCode
  /** 年龄为选填，未填写时不下发该字段 */
  age?: number
  channel: string
  scene: string
  requestId: string
  /** 服务端落库时间，ISO 8601（UTC） */
  submittedAt: string
}

/** 列表筛选条件（导出接口复用同一套条件） */
export interface SubmissionFilter {
  keyword?: string
  gender?: GenderCode
  channel?: string
  startDate?: string
  endDate?: string
}

/** 分页结果（与前端 PageResult 一致） */
export interface PageResult<T> {
  list: T[]
  total: number
  page: number
  pageSize: number
}

/** 当日扫码数量 */
export interface TodayScanStat {
  /** 统计日期（业务时区下的 YYYY-MM-DD） */
  date: string
  count: number
}

/** 趋势图数据点 */
export interface TrendPoint {
  date: string
  count: number
}

/** 分布图数据项 */
export interface DistributionItem {
  label: string
  value: number
}

/** 数据看板总览（与前端 StatsOverview 一致） */
export interface StatsOverview {
  total: number
  today: number
  last7Days: number
  latestSubmittedAt: string
  trend: TrendPoint[]
  genderDistribution: DistributionItem[]
  channelDistribution: DistributionItem[]
}

/** 登录结果（与前端 LoginResult 一致） */
export interface LoginResult {
  token: string
  user: AdminUser
}
