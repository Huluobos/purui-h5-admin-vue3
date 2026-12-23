/**
 * 营销活动、表单配置、人员模型、批量提交相关类型
 *
 * 命名与 doc/营销码管理接口契约.md 保持一致，便于 H5 / 后台 / 接口三端共用。
 */

/** 性别：0 未知 / 1 男 / 2 女 */
export type GenderCode = 0 | 1 | 2

/**
 * 组件字典 ID（后端 marketing_activity_fields.component_id 的取值范围）
 * 扩展自契约 §1.3，10 保留给孩子列表；
 * 1/3/5/7 是「本人」字段，2/4/6 是「家长」字段。
 */
export type ComponentId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 10

/** 组件字典项（前后端共用，见契约 §10） */
export interface ComponentDictItem {
  /** 组件 ID */
  id: ComponentId
  /** 中文名，给 H5 label */
  label: string
  /** 内部字段名（仅用于代码可读性，后端不依赖） */
  field: string
}

/**
 * 组件字典（前后端共用的常量）
 * H5 渲染时按 activity.fields[].componentId 查字典决定显示什么组件。
 */
export const COMPONENT_DICT: Record<ComponentId, ComponentDictItem> = {
  1: { id: 1, label: '姓名',       field: 'self_name'   },
  2: { id: 2, label: '家长姓名',   field: 'parent_name' },
  3: { id: 3, label: '手机号',     field: 'self_mobile' },
  4: { id: 4, label: '家长手机号', field: 'parent_mobile' },
  5: { id: 5, label: '年龄',       field: 'self_age'    },
  6: { id: 6, label: '家长年龄',   field: 'parent_age'  },
  7: { id: 7, label: '性别',       field: 'self_gender' },
  8: { id: 8, label: '家长性别',   field: 'parent_gender' },
  10: { id: 10, label: '孩子列表', field: 'children'    }
}

/** 是否为家长侧字段（2/4/6/8） */
export function isParentComponent(id: ComponentId): boolean {
  return id === 2 || id === 4 || id === 6 || id === 8
}

/** 是否为孩子列表组件（id=10 是特殊组件） */
export function isChildrenListComponent(id: ComponentId): boolean {
  return id === 10
}

// ===== 营销活动 =====

/** 单个组件配置（来自 marketing_activity_fields） */
export interface ActivityFieldConfig {
  /** 数据库主键 */
  id: string
  /** 组件字典 ID */
  componentId: ComponentId
  /** 是否必填 */
  isRequired: boolean
}

/** 活动状态：ongoing 正在进行 / pending 待开始 / expired 已过期 */
export type ActivityStatus = 'ongoing' | 'pending' | 'expired'

/** 营销活动详情 + 表单配置（H5 端使用，见契约 §5.3） */
export interface MarketingActivity {
  /** 活动 ID */
  id: string
  /** 活动名称 */
  name: string
  /** 营销人员用户 ID */
  userId: string
  /** 营销人员姓名 */
  userName: string
  /** 宣发 logo URL（空串兜底） */
  logoUrl: string
  /** 合作企业名称（空串兜底；与 companyLogoUrl 二选一，名称优先） */
  companyName: string
  /** 合作企业 logo URL（空串兜底；仅 companyName 为空时展示） */
  companyLogoUrl: string
  /** 活动开始时间（ISO 8601，null 表示不限制） */
  startTime: string | null
  /** 活动结束时间（ISO 8601，null 表示不限制） */
  endTime: string | null
  /** 服务端计算的活动状态（H5 据此决定进入表单还是展示引流提示） */
  activityStatus: ActivityStatus
  /** 所属营销人员姓名（未开始/已过期时引流弹窗展示） */
  marketerName: string
  /** 所属营销人员微信二维码图片地址（未开始/已过期时引流弹窗展示） */
  wechatQrcodeUrl: string
  /** 创建时间（ISO 8601） */
  createdAt: string
  /** 更新时间（ISO 8601） */
  updatedAt: string
  /** 表单组件配置，按 created_at 排序（后端保证） */
  fields: ActivityFieldConfig[]
  /**
   * 当前请求设备/手机号是否已对该活动提交过（后端可选返回）。
   * 后端暂未实现时，H5 自行用 localStorage 判断。
   */
  alreadySubmitted?: boolean
}

// ===== 人员模型 =====

/** 批量提交里的一条人（家长或孩子，见契约 §6.1） */
export interface PersonPayload {
  /** 姓名，必填 */
  name: string
  /** 手机号（家长必填；孩子可选，未填时不传） */
  mobile?: string
  /** 性别：0 未知 / 1 男 / 2 女，可空 */
  gender?: GenderCode
  /** 年龄；孩子必填，家长可空 */
  age?: number
  /** 家长= false；孩子= true */
  isChild: boolean
}

/** 孩子列表里的一条孩子（前端内部态，整理成 PersonPayload 时 isChild=true） */
export interface ChildDraft {
  /** 姓名 */
  name: string
  /** 手机号（孩子一般不需要；可选） */
  mobile?: string
  /** 性别 */
  gender?: GenderCode
  /** 年龄，必填 */
  age?: number
}

/** 表单里的草稿模型（承载「家长 + 孩子 + 组件」的全部状态） */
export interface FormDraft {
  // 1/2 姓名（self = 本人 / parent = 家长）
  selfName: string
  parentName: string
  // 3/4 手机号
  selfMobile: string
  parentMobile: string
  // 5/6 年龄；家长默认值 18（组件 id=5）
  selfAge: number | null
  parentAge: number | null
  // 7 性别（本人）
  selfGender: GenderCode
  // 8 家长性别（独立于本人性别，组件 id=8 时使用）
  parentGender: GenderCode
  // 10 孩子列表
  children: ChildDraft[]
}

/** 创建一个空的表单草稿（带合理默认值） */
export function createEmptyDraft(): FormDraft {
  return {
    selfName: '',
    parentName: '',
    selfMobile: '',
    parentMobile: '',
    selfAge: 18,
    parentAge: null,
    selfGender: 0,
    parentGender: 0,
    children: []
  }
}

// ===== 批量提交 =====

/** 批量提交请求体（见契约 §6.1） */
export interface BatchSubmitPayload {
  /** 活动 ID */
  activityId: string
  /** 批次幂等键 */
  requestId: string
  /** 隐私同意 */
  agreePolicy: boolean
  /** 至少 1 人，至少 1 位家长 */
  persons: PersonPayload[]
}

/** 批量提交响应里的一条人（家长 / 孩子各自返回一条） */
export interface BatchSubmitPersonResult {
  /** 用户 id（entries 表数据库行 id），仅兼容旧记录展示 */
  id: number
  /** H5 用户访问凭证（64位随机hex），验光单识别接口凭此鉴权 */
  accessToken?: string
  /** 记录编号，后台按此查询 */
  recordId: string
  name: string
  mobile: string
  gender: GenderCode
  age: number | null
  /** 固定为 qr（扫码），后端自动填 */
  channel: 'qr'
  /** scene 存批次 id */
  scene: string
  /** 个人幂等键：batchRequestId_p{index}，后端自动生成 */
  requestId: string
  submittedAt: string
  marketingActivityId: string
  marketingUserId: string
  /** true = 孩子记录，存在时必带 parentRecordId */
  isChild?: true
  /** 仅孩子记录：绑定家长的 recordId */
  parentRecordId?: string
}

/** 批量提交整体结果（persons 逐条返回，家长在前，孩子紧随其家长） */
export type BatchSubmitResult = BatchSubmitPersonResult[]

/** 成功页用到的精简信息（从批量提交结果里取） */
export interface SuccessSummary {
  /** 批次 requestId（用于展示） */
  requestId: string
  /** 家长记录编号（优先展示家长） */
  recordId: string
  /** 提交时间（取 batch 内任意一条） */
  submittedAt: string
  /** 总人数（家长 + 孩子） */
  personCount: number
}

/** 从批量提交结果中抽出成功页要展示的信息 */
export function summarizeBatchResult(
  batchResult: BatchSubmitResult,
  batchRequestId: string
): SuccessSummary {
  const parent = batchResult.find((p) => !p.isChild) ?? batchResult[0]
  const submittedAt = batchResult[0]?.submittedAt ?? new Date().toISOString()
  return {
    requestId: batchRequestId,
    recordId: parent?.recordId ?? '',
    submittedAt,
    personCount: batchResult.length
  }
}

// ===== 活动数据码（合作企业扫码查看本场活动获客数据） =====

/** 数据码获客列表中的一条记录（家长或孩子各一条） */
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

/** 性别分布项（label 为男 / 女 / 未知，value 为数量） */
export interface DataDistributionItem {
  label: string
  value: number
}

/** 活动数据码分析结果（H5 /data 页面展示） */
export interface ActivityDataAnalysis {
  activityId: string
  activityName: string
  /** 合作企业名称 */
  companyName: string
  /** 合作企业 logo（对外展示，空串表示未设置） */
  companyLogoUrl: string
  /** 活动时间（活动创建时间，ISO 8601） */
  activityTime: string
  /** 活动是否配置了孩子列表组件 */
  hasChildren: boolean
  /** 获客总数（提交人员总数） */
  total: number
  /** 家长人数 */
  parentCount: number
  /** 孩子人数 */
  childCount: number
  /** 性别分布 */
  genderDistribution: DataDistributionItem[]
  /** 获客列表 */
  records: ActivityDataRecord[]
}

/** 性别码 → 中文（未知兜底） */
export function formatGenderLabel(gender: GenderCode): string {
  return gender === 1 ? '男' : gender === 2 ? '女' : '未知'
}
