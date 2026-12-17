import type { PageQuery } from './api'

/**
 * 用户提交记录：字段模型与接口契约
 *
 * 该结构对应项目1（H5）src/types/entry.ts 中的 EntryRecord，
 * 两者字段名、含义、枚举值必须保持一致，后台不做二次映射，避免联调时出现口径差异。
 *
 * 字段来源说明：
 * - 用户手填字段：name / mobile / gender / age，由 H5 表单直接提交；
 * - 提交元数据：channel / scene / requestId，与授权无关，保留用于投放分析与幂等校验；
 * - 服务端写入字段：recordId / submittedAt，前端不可伪造。
 *
 * 说明：项目1 已不再走微信授权或小程序获取用户信息，
 * 因此 openid / unionid 等微信授权字段以及单位、备注、协议勾选字段均已移除。
 *
 * 注意：若后续需要增加「后台处理状态」等管理侧字段，请以可选字段（?）追加，
 * 不要影响项目1提交数据的兼容性。
 */

/** 性别：0 未知 / 1 男 / 2 女 */
export type GenderCode = 0 | 1 | 2

/** 单条提交记录（后台列表与详情读取的统一结构） */
export interface SubmissionRecord {
  /** 记录主键，后台按此查询详情 */
  recordId: string
  /** 姓名（H5 提交原姓名，无「家长/孩子」前缀） */
  name: string
  /** 手机号（11 位，后台列表显示完整） */
  mobile: string
  /** 性别 */
  gender: GenderCode
  /** 是否孩子：true 表示孩子记录；false 表示家长记录 */
  isChild?: boolean
  /** 关联家长的 recordId */
  parentRecordId?: string
  /** 年龄（选填，1-120 的整数；未填写时后端不返回该字段） */
  age?: number
  /** 来源渠道，如 qr（扫码）、menu（公众号菜单） */
  channel: string
  /** 二维码场景值，用于区分不同投放点位 */
  scene: string
  /** 幂等键：H5 一次表单会话生成一个，用于防止弱网重试产生重复记录 */
  requestId: string
  /** 隐私合规：是否同意个人信息处理规则 */
  agreePolicy?: boolean
  /** 来源 IP */
  sourceIp?: string
  /** 来源浏览器 UA */
  userAgent?: string
  /** 服务端落库时间（ISO 8601 字符串） */
  submittedAt: string
  /** 数据库创建时间 */
  createdAt?: string
  /** 数据库更新时间 */
  updatedAt?: string
  /** 软删除时间（非空表示已被删除） */
  deletedAt?: string
  /** 执行删除的后台账号 */
  deletedBy?: string
  /** 所属营销活动 ID */
  marketingActivityId?: string
  /** 所属营销人员 ID */
  marketingUserId?: string
  /** 联表查询：活动名称 */
  activityName?: string
  /** 联表查询：合作企业 */
  enterpriseName?: string
  /** 联表查询：营销人员姓名 */
  marketerName?: string
}

/** 列表筛选条件（不含分页，导出接口复用同一套条件） */
export interface SubmissionFilter {
  /** 关键词：姓名 / 手机号 模糊匹配 */
  keyword?: string
  /** 性别精确筛选 */
  gender?: GenderCode
  /** 提交开始日期（YYYY-MM-DD，含当天） */
  startDate?: string
  /** 提交结束日期（YYYY-MM-DD，含当天） */
  endDate?: string
  /** 按营销活动 ID 精确筛选 */
  activityId?: string
  /**
   * 按营销人员 ID 精确筛选。
   * 仅管理员可用；营销人员由服务端强制限定为自己，前端隐藏该条件。
   */
  marketerId?: string
  /** 按合作企业名称模糊筛选 */
  companyKeyword?: string
  /** 按活动名称模糊筛选 */
  activityName?: string
}

/** 列表查询参数 = 筛选条件 + 分页 */
export interface SubmissionQuery extends SubmissionFilter, PageQuery {}

/**
 * H5 提交表单入参（项目1使用，后台仅用于契约对齐与类型复用）
 * 注意：手机号唯一，重复提交时后端返回业务码 40901。
 */
export interface SubmissionCreatePayload {
  /** 姓名 */
  name: string
  /** 手机号（11 位，唯一） */
  mobile: string
  /** 性别 */
  gender: GenderCode
  /** 年龄（选填，1-120 的整数） */
  age?: number
  /** 来源渠道 */
  channel: string
  /** 场景值 */
  scene: string
  /** 幂等键，防止弱网重试产生重复记录 */
  requestId: string
}

/** 当日扫码数量统计 */
export interface TodayScanStat {
  /** 统计日期（YYYY-MM-DD） */
  date: string
  /** 当日扫码渠道（channel=qr）的提交数量 */
  count: number
}

/** 趋势图数据点 */
export interface TrendPoint {
  /** 日期（YYYY-MM-DD） */
  date: string
  /** 当天提交数量 */
  count: number
}

/** 分布图数据项（性别、渠道等分组统计复用） */
export interface DistributionItem {
  /** 展示名称 */
  label: string
  /** 数量 */
  value: number
}

/**
 * 数据看板总览
 *
 * 数据可见性由服务端按登录角色强制：营销人员只能看到自己名下的提交记录。
 */
export interface StatsOverview {
  /** 累计提交记录数 */
  total: number
  /** 今日新增记录数 */
  today: number
  /** 最近一条记录的提交时间（ISO 8601 字符串），无数据时为空字符串 */
  latestSubmittedAt: string
  /** 近 N 天提交趋势，默认 14 天，见 appConfig.trendDays */
  trend: TrendPoint[]
  /** 性别分布 */
  genderDistribution: DistributionItem[]
  /** 已创建活动数量（当前可见范围内） */
  activityCount: number
  /** 最近一次创建的活动带来的新增提交数（无活动时为 0） */
  latestActivitySubmissionCount: number
}

/**
 * 营销人员维度统计（仅管理员可见）
 *   - acquisition：获客统计，y 轴为提交数量、x 轴为营销人员名称；
 *   - activityCount：活动数量统计，y 轴为创建的活动数量、x 轴为营销人员名称。
 */
export interface MarketerStats {
  /** 营销人员获客统计 */
  acquisition: DistributionItem[]
  /** 营销人员活动数量统计 */
  activityCount: DistributionItem[]
}
