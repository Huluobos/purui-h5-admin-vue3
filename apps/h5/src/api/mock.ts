import { API_ERROR_CODES } from '@/types/api'
import type {
  ActivityDataAnalysis,
  ActivityDataRecord,
  ActivityFieldConfig,
  BatchSubmitPayload,
  BatchSubmitResult,
  MarketingActivity,
  PersonPayload
} from '@/types/entry'
import { clearSubmitted, getSubmitted } from '@/utils/submissionStore'
import { ApiError } from './error'

/**
 * 本地模拟数据（VITE_USE_MOCK=true 时生效）
 * 目的：前端可在后端接口未就绪时跑通「活动 → 填写 → 批量提交 → 成功」全链路。
 * 模拟数据覆盖：
 *   - 多活动不同 fields 组合（验证未配置组件不渲染）
 *   - 批次级幂等（同一 requestId 多次调用返回同一份结果）
 *   - 全局手机号重复（40901）
 *   - 批次内手机号不能互相重复
 *   - 至少 1 位家长校验（40001）
 * 以上规则与 doc/营销码管理接口契约.md §6.1 完全对齐。
 */

/** 模拟网络延迟 */
const delay = (ms = 300): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** 活动预设：不同 activityId 返回不同组件配置，验证 H5 动态渲染 */
const ACTIVITY_PRESETS: Record<string, { name: string; companyName: string; fields: ActivityFieldConfig[] }> = {
  // 家长姓名 + 手机号 + 年龄 + 性别 + 孩子列表（默认活动）
  '1': {
    name: '2026 春季视力筛查活动',
    companyName: '普瑞眼科',
    fields: [
      { id: 'f1', componentId: 2, isRequired: true },
      { id: 'f2', componentId: 4, isRequired: true },
      { id: 'f3', componentId: 6, isRequired: false },
      { id: 'f4', componentId: 7, isRequired: false },
      { id: 'f5', componentId: 10, isRequired: true }
    ]
  },
  // 只配置「本人姓名 + 手机号 + 年龄 + 性别」，无孩子列表
  '2': {
    name: '近视手术意向登记',
    companyName: '普瑞眼科',
    fields: [
      { id: 'g1', componentId: 1, isRequired: true },
      { id: 'g2', componentId: 3, isRequired: true },
      { id: 'g3', componentId: 5, isRequired: false },
      { id: 'g4', componentId: 7, isRequired: false }
    ]
  },
  // 家长 + 孩子列表，且家长手机号必填、家长姓名必填
  '3': {
    name: '军警院校体检登记',
    companyName: '普瑞眼科',
    fields: [
      { id: 'h1', componentId: 2, isRequired: true },
      { id: 'h2', componentId: 4, isRequired: true },
      { id: 'h3', componentId: 10, isRequired: true }
    ]
  }
}

/** 模拟数据库：已落库手机号（用于演示 40901） */
const usedMobiles = new Set<string>([
  // 预置一个被占用的号码，前端可以直接拿来测重复提交
  '13800000000'
])

/** 批次级幂等缓存：requestId → 结果快照 */
const batchCache = new Map<string, BatchSubmitResult>()

/** 构造一个模拟活动（活动不存在时抛 40402） */
export async function buildMockActivity(activityId: string): Promise<MarketingActivity> {
  await delay(250)
  const preset = ACTIVITY_PRESETS[activityId]
  if (!preset) {
    throw new ApiError(API_ERROR_CODES.ACTIVITY_NOT_FOUND, '营销活动不存在或已关闭')
  }
  // mock 模式下用 localStorage 判断该活动是否已提交过
  const alreadySubmitted = !!getSubmitted(activityId)
  return {
    id: activityId,
    name: preset.name,
    userId: '1',
    userName: '张三',
    logoUrl: 'https://cdn.shoppingm.cn/live//pr/logo/ccprykyy-logo.webp',
    companyName: preset.companyName,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    fields: preset.fields,
    alreadySubmitted
  }
}

/** 校验单个人是否合法（供 mockBatchSubmit 内部使用） */
function validatePerson(person: PersonPayload): ApiError | null {
  if (!person.name?.trim()) {
    return new ApiError(API_ERROR_CODES.INVALID_PARAM, '姓名不能为空')
  }
  // 家长 mobile 必填且合法；孩子 mobile 可选
  const mobile = person.mobile?.trim()
  if (person.isChild) {
    if (mobile && !/^1[3-9]\d{9}$/.test(mobile)) {
      return new ApiError(API_ERROR_CODES.INVALID_PARAM, '手机号格式不正确')
    }
  } else {
    if (!mobile || !/^1[3-9]\d{9}$/.test(mobile)) {
      return new ApiError(API_ERROR_CODES.INVALID_PARAM, '手机号格式不正确')
    }
  }
  return null
}

/** 批量提交：按契约 §6.1 的全部校验规则 */
export async function mockBatchSubmit(payload: BatchSubmitPayload): Promise<BatchSubmitResult> {
  await delay(500)

  // 批次级幂等：同一 requestId 多次调用直接返回首次结果
  if (batchCache.has(payload.requestId)) {
    return batchCache.get(payload.requestId)!
  }

  if (!payload.agreePolicy) {
    throw new ApiError(API_ERROR_CODES.INVALID_PARAM, '请先阅读并同意个人信息处理规则')
  }
  if (!payload.persons || payload.persons.length === 0) {
    throw new ApiError(API_ERROR_CODES.INVALID_PARAM, '请至少填写一位人员')
  }
  // 至少 1 位家长
  const hasParent = payload.persons.some((p) => !p.isChild)
  if (!hasParent) {
    throw new ApiError(API_ERROR_CODES.INVALID_PARAM, '请至少填写一位家长')
  }

  // 批次内手机号不能重复（mobile 空值跳过，孩子间空值不冲突）
  const inBatch = new Set<string>()
  for (const person of payload.persons) {
    const err = validatePerson(person)
    if (err) throw err
    const mobile = person.mobile?.trim()
    if (!mobile) continue
    if (inBatch.has(mobile)) {
      throw new ApiError(API_ERROR_CODES.INVALID_PARAM, '同一批次内手机号不能重复')
    }
    inBatch.add(mobile)
    if (usedMobiles.has(mobile)) {
      throw new ApiError(API_ERROR_CODES.MOBILE_DUPLICATED, '该手机号已提交过，请勿重复提交')
    }
  }

  // 落库：家长在前、孩子紧随其家长
  const submittedAt = new Date().toISOString()
  let parentRecordId = ''
  const result: BatchSubmitResult = []
  for (let i = 0; i < payload.persons.length; i++) {
    const p = payload.persons[i]
    const recordId = `rec_${Date.now().toString(36)}_p${i}`
    const mobile = p.mobile?.trim() ?? ''
    const row = {
      id: i + 1,
      recordId,
      name: p.name,
      mobile,
      gender: p.gender ?? 0,
      age: p.age ?? null,
      channel: 'qr' as const,
      scene: payload.requestId,
      requestId: `${payload.requestId}_p${i}`,
      submittedAt,
      marketingActivityId: payload.activityId,
      marketingUserId: '1'
    }
    if (p.isChild) {
      result.push({ ...row, isChild: true, parentRecordId })
    } else {
      parentRecordId = recordId
      result.push(row)
    }
    // 只有真填了手机号才写入 usedMobiles，避免空串被重复拒绝
    if (mobile) usedMobiles.add(mobile)
  }

  batchCache.set(payload.requestId, result)
  return result
}

/** 单条提交的 mock（保留用于旧接口兼容） */
export async function mockSingleSubmit(payload: {
  name: string
  mobile: string
  gender?: number
  age?: number | null
  requestId: string
  agreePolicy: boolean
  channel?: string
  scene?: string
  activityId?: string
}): Promise<{ recordId: string; submittedAt: string }> {
  await delay(300)
  if (!payload.agreePolicy) {
    throw new ApiError(API_ERROR_CODES.INVALID_PARAM, '请先阅读并同意个人信息处理规则')
  }
  if (!payload.name.trim()) throw new ApiError(API_ERROR_CODES.INVALID_PARAM, '姓名不能为空')
  if (!/^1[3-9]\d{9}$/.test(payload.mobile)) {
    throw new ApiError(API_ERROR_CODES.INVALID_PARAM, '手机号格式不正确')
  }
  if (usedMobiles.has(payload.mobile)) {
    throw new ApiError(API_ERROR_CODES.MOBILE_DUPLICATED, '该手机号已提交过，请勿重复提交')
  }
  usedMobiles.add(payload.mobile)
  return {
    recordId: `rec_${Date.now().toString(36)}`,
    submittedAt: new Date().toISOString()
  }
}

/**
 * 构造模拟的活动获客数据分析（数据码页面）
 * 与真实接口同结构；活动不存在时抛 40402。
 * 若 sessionStorage 里有本活动提交的记录，合并进去便于本地联调。
 */
export async function buildMockActivityData(activityId: string): Promise<ActivityDataAnalysis> {
  await delay(250)
  const preset = ACTIVITY_PRESETS[activityId]
  if (!preset) {
    throw new ApiError(API_ERROR_CODES.ACTIVITY_NOT_FOUND, '营销活动不存在或已关闭')
  }

  const hasChildren = preset.fields.some((f) => f.componentId === 10)
  const records: ActivityDataRecord[] = [
    { name: '王小明', mobile: '13800138001', gender: 1, age: 8, isChild: true, submittedAt: '2026-12-18T09:30:00.000Z' },
    { name: '李女士', mobile: '13800138002', gender: 2, age: 36, isChild: false, submittedAt: '2026-12-18T09:29:00.000Z' },
    { name: '张女士', mobile: '13800138003', gender: 2, age: 34, isChild: false, submittedAt: '2026-12-17T15:10:00.000Z' },
    { name: '陈先生', mobile: '13800138004', gender: 1, age: 40, isChild: false, submittedAt: '2026-12-17T11:05:00.000Z' }
  ]
  const visible = hasChildren ? records : records.filter((r) => !r.isChild)
  const parentCount = visible.filter((r) => !r.isChild).length
  const childCount = visible.filter((r) => r.isChild).length

  return {
    activityId,
    activityName: preset.name,
    companyName: preset.companyName,
    companyLogoUrl: '',
    activityTime: '2026-12-17T08:00:00.000Z',
    hasChildren,
    total: visible.length,
    parentCount,
    childCount,
    genderDistribution: [
      { label: '男', value: visible.filter((r) => r.gender === 1).length },
      { label: '女', value: visible.filter((r) => r.gender === 2).length },
      { label: '未知', value: visible.filter((r) => r.gender === 0).length }
    ],
    records: visible
  }
}

/**
 * mock 用户撤销整批提交
 * - 从 batchCache 删除该 requestId 的缓存
 * - 从 usedMobiles 移除本批次用到的手机号（允许重新提交）
 * - 返回 deletedCount
 */
export async function mockRevokeBatch(payload: {
  activityId: string
  requestId: string
}): Promise<{ deletedCount: number }> {
  await delay(120)
  const cached = batchCache.get(payload.requestId)
  let count = 0

  if (cached) {
    batchCache.delete(payload.requestId)
    // 手机号从 usedMobiles 撤下（让用户可重新提交）
    for (const r of cached) {
      if (r.mobile) usedMobiles.delete(r.mobile)
      count++
    }
  }

  // 清除本地记录，让后续 getActivity 的 alreadySubmitted 重新判 false
  clearSubmitted(payload.activityId)

  if (count === 0) {
    throw new ApiError(
      API_ERROR_CODES.RECORD_NOT_FOUND,
      '未找到可撤销的提交记录（可能已撤销或从未提交过）'
    )
  }

  return { deletedCount: count }
}
