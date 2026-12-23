/**
 * 领域类型定义
 *
 * 字段名与两个前端保持一致（H5：apps/h5/src/types/entry.ts，
 * 后台：apps/admin/src/types/submission.ts），后端不做下划线/驼峰二次映射。
 */

/** 性别：0 未知 / 1 男 / 2 女 */
export type GenderCode = 0 | 1 | 2

/**
 * 用户角色（简化版）：
 *   username === 'admin' 即为管理员（系统管理员），其余账号均为营销人员。
 *   仅用于前端展示标签和后端统一判断。
 *
 * 项目中的三类身份：
 *   - 扫码用户（客户）：H5 端提交表单的终端用户，数据存放在 entries 表；
 *   - 营销人员：登录后台的渠道/管理端账号，除管理员外均为营销人员；
 *   - 管理员：admin 账号，拥有全量数据可见性与全部管理操作权限。
 */
export type UserRole = 'admin' | 'user'

/** 后台登录用户（与前端 AdminUser 一致） */
export interface AdminUser {
  id: string
  username: string
  name: string
  role: UserRole
}

// ===========================================================================
// 组件字典：H5 表单可配置的 10 种组件（固定枚举，后端与前端共用）
// ===========================================================================

/** 表单组件 ID（固定枚举：1-8 + 10，共 9 项） */
export type ComponentId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 10

/** 组件字典项 */
export interface ComponentDictItem {
  id: ComponentId
  /** 中文名称 */
  label: string
  /** 对应后端字段（方便校验时查表） */
  field: string
}

/** 固定 9 种组件字典（导出供前后端共用） */
export const COMPONENT_DICT: Record<ComponentId, ComponentDictItem> = {
  1: { id: 1, label: '姓名', field: 'parent_name' },
  2: { id: 2, label: '家长姓名', field: 'parent_name' },
  3: { id: 3, label: '手机号', field: 'parent_mobile' },
  4: { id: 4, label: '家长手机号', field: 'parent_mobile' },
  5: { id: 5, label: '年龄', field: 'parent_age' },
  6: { id: 6, label: '家长年龄', field: 'parent_age' },
  7: { id: 7, label: '性别', field: 'parent_gender' },
  8: { id: 8, label: '家长性别', field: 'parent_gender' },
  10: { id: 10, label: '孩子列表', field: 'children' }
} as const

// ===========================================================================
// 用户管理
// ===========================================================================

/** 用户列表项（不含密码） */
export interface UserListItem {
  id: string
  username: string
  name: string
  /** admin 账号返回 admin，其余返回 user */
  role: UserRole
  isActive: boolean
  /** 营销人员微信二维码图片地址（自建 CDN 相对路径，空串表示未设置） */
  wechatQrcodeUrl: string
  lastLoginAt?: string
  createdAt: string
}

/** 新增用户入参（后端自动给默认密码 123456，前端不传密码） */
export interface CreateUserInput {
  username: string
  name: string
  /** 选填，营销人员微信二维码图片地址 */
  wechatQrcodeUrl?: string
}

// ===========================================================================
// 营销活动
// ===========================================================================

/** 活动状态：ongoing 正在进行 / pending 待开始 / expired 已过期 */
export type ActivityStatus = 'ongoing' | 'pending' | 'expired'

/** 营销活动主表列表项 */
export interface ActivityListItem {
  id: string
  name: string
  /** 营销人员用户 ID */
  userId: string
  /** 营销人员名称（JOIN users.name 得来） */
  userName: string
  logoUrl: string
  companyName: string
  /** 合作企业 logo 图片 URL（选填，空串表示未设置） */
  companyLogoUrl: string
  /** 活动人数预估（选填，null 表示未填写） */
  expectedAudience: number | null
  /** 活动开始时间（ISO 8601，null 表示不限制） */
  startTime: string | null
  /** 活动结束时间（ISO 8601，null 表示不限制） */
  endTime: string | null
  /** 服务端按开始/结束时间计算的活动状态（H5 与后台通用） */
  activityStatus: ActivityStatus
  createdAt: string
  updatedAt: string
}

/** 营销活动表单组件配置 */
export interface ActivityFieldConfig {
  id: string
  componentId: ComponentId
  isRequired: boolean
}

/** 营销活动详情（主表 + 组件配置，供后台查看和 H5 渲染） */
export interface ActivityDetail {
  id: string
  name: string
  userId: string
  userName: string
  logoUrl: string
  companyName: string
  companyLogoUrl: string
  expectedAudience: number | null
  /** 活动开始时间（ISO 8601，null 表示不限制） */
  startTime: string | null
  /** 活动结束时间（ISO 8601，null 表示不限制） */
  endTime: string | null
  /** 服务端按开始/结束时间计算的活动状态（H5 用此判断能否进入表单） */
  activityStatus: ActivityStatus
  /** 营销人员姓名（H5 活动未开始/已过期时引流展示） */
  marketerName: string
  /** 营销人员微信二维码图片地址（H5 引流弹窗用） */
  wechatQrcodeUrl: string
  createdAt: string
  updatedAt: string
  /** 表单组件配置列表，按创建顺序返回 */
  fields: ActivityFieldConfig[]
  /**
   * 当前请求活动是否已有未删除提交记录（后端根据 activityId 查询）。
   * 返回给 H5 用于判断"再次扫码进来是否需要直接跳成功页"。
   * 后台管理端不使用该字段，仅 H5 使用。
   */
  alreadySubmitted?: boolean
}

/** 创建营销活动入参（服务层已校验） */
export interface CreateActivityInput {
  name: string
  userId: string
  logoUrl: string
  companyName: string
  /** 合作企业 logo（选填，空串表示未设置） */
  companyLogoUrl: string
  /** 活动人数预估（选填，null 表示未填写） */
  expectedAudience: number | null
  /** 活动开始时间（ISO 8601，选填，null 表示不限制） */
  startTime?: string | null
  /** 活动结束时间（ISO 8601，选填，null 表示不限制） */
  endTime?: string | null
  /** 组件配置列表（至少 1 个） */
  fields: Array<{
    componentId: ComponentId
    isRequired: boolean
  }>
}

// ===========================================================================
// H5 批量提交（家长 + 多条孩子）
// ===========================================================================

/** H5 单个人员提交项（家长或孩子通用） */
export interface PersonSubmissionInput {
  name: string
  mobile: string
  gender: GenderCode
  age?: number
  /** TRUE 为孩子，FALSE 为家长；孩子记录入库后绑定家长 parent_entry_id */
  isChild: boolean
}

/** H5 批量提交整体入参（服务层已校验） */
export interface BatchSubmitInput {
  /** 营销活动 ID（必填，确定活动上下文） */
  activityId: string
  /** 家长 + 孩子合并列表，家长记录在前（或 isChild=false） */
  persons: PersonSubmissionInput[]
  /** 幂等键 */
  requestId: string
  /** 隐私同意（后端强校验） */
  agreePolicy: boolean
}

// ===========================================================================
// 提交记录（保留旧结构，扩展营销活动关联字段）
// ===========================================================================

/** 单条提交记录（后台列表 / 详情读取结构） */
export interface SubmissionRecord {
  /** 数据库行 id：H5 用户 id（区分于可登录后台的营销人员 id） */
  id: number
  recordId: string
  name: string
  mobile: string
  gender: GenderCode
  /** 年龄为选填，未填写时不下发该字段 */
  age?: number
  channel: string
  scene: string
  requestId: string
  /** H5 用户访问凭证：仅在 H5 提交响应里返回本人凭证，后台列表/导出绝不填充 */
  accessToken?: string
  /** 隐私合规：是否同意个人信息处理规则 */
  agreePolicy?: boolean
  /** 来源 IP（审计与风控） */
  sourceIp?: string
  /** 来源浏览器 UA */
  userAgent?: string
  /** 服务端落库时间，ISO 8601（UTC） */
  submittedAt: string
  /** 数据库创建时间 */
  createdAt?: string
  /** 数据库更新时间 */
  updatedAt?: string
  /** 软删除时间（非空表示已删除） */
  deletedAt?: string
  /** 执行删除的后台账号 */
  deletedBy?: string
  /** 是否孩子记录 */
  isChild?: boolean
  /** 关联家长的 recordId */
  parentRecordId?: string
  /** 所属营销活动 ID */
  marketingActivityId?: string
  /** 所属营销人员 ID */
  marketingUserId?: string
  /** 联表查询：活动名称 */
  activityName?: string
  /** 联表查询：合作企业名称 */
  enterpriseName?: string
  /** 联表查询：营销人员姓名 */
  marketerName?: string
}

/** 列表筛选条件（导出接口复用同一套条件） */
export interface SubmissionFilter {
  keyword?: string
  gender?: GenderCode
  startDate?: string
  endDate?: string
  /** 按营销活动 ID 精确筛选（后台传参） */
  activityId?: string
  /** 按营销人员 ID 精确筛选（仅管理员可用；营销人员由服务端强制为自己） */
  marketerId?: string
  /** 按合作企业名称模糊筛选 */
  companyKeyword?: string
  /** 按活动名称模糊筛选 */
  activityName?: string
}

/** 分页结果（与前端 PageResult 一致） */
export interface PageResult<T> {
  list: T[]
  total: number
  page: number
  pageSize: number
}

// ===========================================================================
// 统计
// ===========================================================================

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

/**
 * 数据看板总览（与前端 StatsOverview 一致）
 *
 * 数据可见性由服务端按登录角色强制：营销人员只能看到自己名下的提交记录，
 * 管理员看到全量。所有统计口径都不再包含「近 7 天」与「来源渠道分布」。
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
  /** 营销人员获客统计：按提交数量倒序 */
  acquisition: DistributionItem[]
  /** 营销人员活动数量统计：按活动数量倒序 */
  activityCount: DistributionItem[]
}

/**
 * 看板「我的活动」数量统计（营销人员维度）
 * 数据可见范围由服务端 DataScope 强制：营销人员仅统计自己名下的活动，
 * 管理员调用时不限制（但看板仅对营销人员展示该模块）。
 */
export interface MyActivityCounts {
  /** 活动总数量 */
  total: number
  /** 待开始数量 */
  pending: number
  /** 已过期数量 */
  expired: number
  /** 正在进行数量 */
  ongoing: number
}

// ===========================================================================
// 活动数据码（H5 公开展示，按 activityId 读取本场活动获客数据）
// ===========================================================================

/** 数据码获客列表中的一条记录（一个家长或孩子 = 一条 entry） */
export interface ActivityDataRecord {
  name: string
  mobile: string
  gender: GenderCode
  age: number | null
  /** 是否孩子记录 */
  isChild: boolean
  /** 提交时间（ISO 8601） */
  submittedAt: string
}

/**
 * 活动数据码分析结果（H5 /data 页面展示）
 *
 * 口径：
 *   - total = 该活动下未删除的 entries 记录数（家长 + 孩子各计 1）；
 *   - parentCount / childCount = 按 is_child 拆分，仅当活动配置了孩子列表组件时有意义；
 *   - genderDistribution 固定返回男 / 女 / 未知三组；
 *   - records 按提交时间倒序。
 *
 * 注意：数据码是公开二维码（H5 无登录），任何持有码的人都能看到下列数据（含手机号），
 * 后端不做登录鉴权，产品上应控制数据码的传播范围。
 *
 * 对外字段最小化：只返回合作企业可展示信息（合作企业 logo / 名称、活动名、活动时间）
 * 与用户填写数据；宣发 logo（logo_url）与营销人员等内部字段一律不返回。
 */
export interface ActivityDataAnalysis {
  activityId: string
  activityName: string
  /** 合作企业名称 */
  companyName: string
  /** 合作企业 logo（对外展示，空串表示未设置） */
  companyLogoUrl: string
  /** 活动时间（活动创建时间，ISO 8601） */
  activityTime: string
  /** 活动是否配置了孩子列表组件（component_id = 10） */
  hasChildren: boolean
  /** 获客总数（提交人员总数） */
  total: number
  /** 家长人数 */
  parentCount: number
  /** 孩子人数 */
  childCount: number
  /** 性别分布 */
  genderDistribution: DistributionItem[]
  /** 获客列表 */
  records: ActivityDataRecord[]
}

/** 登录结果（与前端 LoginResult 一致） */
export interface LoginResult {
  token: string
  user: AdminUser
}
