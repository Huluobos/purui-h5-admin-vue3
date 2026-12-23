/**
 * 营销活动相关类型
 *
 * 字段与后端 apps/server/src/types/domain.ts 保持一致，前端不做二次映射。
 */

/** 固定组件字典 ID（1-8 + 10，共 9 项，与后端 domain.ts 保持一致） */
export type ComponentId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 10

/** 组件字典项 */
export interface ComponentDictItem {
  id: ComponentId
  /** 中文名称 */
  label: string
  /** 对应后端字段（后端校验时查表用） */
  field: string
}

/** 活动状态：ongoing 正在进行 / pending 待开始 / expired 已过期 */
export type ActivityStatus = 'ongoing' | 'pending' | 'expired'

/** 看板「我的活动」数量统计（仅营销人员看板展示） */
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

/** 营销活动主表列表项 */
export interface ActivityListItem {
  id: string
  /** 营销活动名称 */
  name: string
  /** 营销人员用户 ID */
  userId: string
  /** 营销人员姓名（JOIN users.name 得到） */
  userName: string
  /** 宣发 logo 图片 URL */
  logoUrl: string
  /** 合作企业名称 */
  companyName: string
  /** 合作企业 logo 图片 URL（选填，空串表示未设置） */
  companyLogoUrl: string
  /** 活动人数预估（新建必填；存量历史数据可能为 null） */
  expectedAudience: number | null
  /** 活动开始时间（ISO 8601，新建必填；存量历史数据可能为 null） */
  startTime: string | null
  /** 活动结束时间（ISO 8601，新建必填；存量历史数据可能为 null） */
  endTime: string | null
  /** 服务端计算的活动状态（列表亦可在前端按时间再计算） */
  activityStatus: ActivityStatus
  createdAt: string
  updatedAt: string
}

/** 营销活动表单组件配置副表项 */
export interface ActivityFieldConfig {
  id: string
  componentId: ComponentId
  isRequired: boolean
}

/** 营销活动详情（主表 + 组件配置） */
export interface ActivityDetail {
  id: string
  name: string
  userId: string
  userName: string
  logoUrl: string
  companyName: string
  companyLogoUrl: string
  expectedAudience: number | null
  /** 活动开始时间（ISO 8601，新建必填；存量历史数据可能为 null） */
  startTime: string | null
  /** 活动结束时间（ISO 8601，新建必填；存量历史数据可能为 null） */
  endTime: string | null
  /** 服务端计算的活动状态 */
  activityStatus: ActivityStatus
  createdAt: string
  updatedAt: string
  /** 组件配置列表，按创建顺序返回 */
  fields: ActivityFieldConfig[]
}

/** 创建营销活动入参（前端 → 后端） */
export interface CreateActivityPayload {
  name: string
  userId: string
  logoUrl: string
  companyName: string
  /** 合作企业 logo（选填） */
  companyLogoUrl: string
  /** 活动人数预估（必填，非负整数） */
  expectedAudience: number
  /** 活动开始时间（ISO 8601 或 YYYY-MM-DD HH:mm:ss，必填） */
  startTime: string
  /** 活动结束时间（ISO 8601 或 YYYY-MM-DD HH:mm:ss，必填） */
  endTime: string
  /** 组件配置数组（至少 1 个，componentId 不可重复） */
  fields: Array<{
    componentId: number
    isRequired: boolean
  }>
}
