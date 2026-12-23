import { API_ERROR_CODES } from '@/types/api'
import {
  type ActivityFieldConfig,
  type ActivityStatus,
  type ComponentId,
  type FormDraft,
  type PersonPayload,
  COMPONENT_DICT,
  isChildrenListComponent,
  isParentComponent
} from '@/types/entry'

/**
 * 表单 → 人员列表 整理
 *
 * 根据活动配置的组件清单，从 FormDraft 中抽出家长 + 孩子两个 PersonPayload[]，
 * 家长 isChild=false，孩子 isChild=true。
 *
 * 组件与 draft 字段的映射：
 *   1(姓名)       → selfName        → 家长 name（未配家长姓名时用本人）
 *   2(家长姓名)    → parentName      → 家长 name
 *   3(手机号)     → selfMobile      → 家长 mobile（未配家长手机号时用本人）
 *   4(家长手机号)  → parentMobile    → 家长 mobile
 *   5(年龄)       → selfAge         → 家长 age（未配家长年龄时用本人）
 *   6(家长年龄)    → parentAge      → 家长 age
 *   7(性别)       → selfGender      → 家长 gender（家长无单独性别组件）
 *   10(孩子列表)   → children[]     → 每个 ChildDraft 抽成一条 isChild=true
 *
 * 约定：家长记录永远存在（至少有姓名+手机号），即便活动没配置家长侧组件。
 * 这样能保证批量提交至少有 1 位家长（契约 §6.1 的硬性要求）。
 */

/** 带错误码的批量校验结果：null 表示全部通过 */
export interface ValidationIssue {
  code: number
  /** 面向用户的提示 */
  message: string
  /** 关联组件（没有则是全局错误，比如「至少 1 位家长」） */
  componentId?: ComponentId
}

/** 校验手机号格式 */
export function isValidMobile(mobile: string): boolean {
  return /^1[3-9]\d{9}$/.test(mobile)
}

/** 校验年龄（1–120 整数） */
export function isValidAge(age: unknown): boolean {
  return typeof age === 'number' && Number.isInteger(age) && age >= 1 && age <= 120
}

/** 判断活动是否配置了某个组件 */
export function hasComponent(fields: ActivityFieldConfig[], id: ComponentId): ActivityFieldConfig | null {
  return fields.find((f) => f.componentId === id) ?? null
}

/** 针对 FormDraft 做必填校验，返回全部问题列表（前端只提示第一个即可） */
export function validateForm(
  draft: FormDraft,
  fields: ActivityFieldConfig[]
): ValidationIssue[] {
  const issues: ValidationIssue[] = []

  const selfName = hasComponent(fields, 1)
  const parentName = hasComponent(fields, 2)
  const selfMobile = hasComponent(fields, 3)
  const parentMobile = hasComponent(fields, 4)
  const selfAge = hasComponent(fields, 5)
  const parentAge = hasComponent(fields, 6)
  // 性别组件本身无必填选项，仅为选项展示；此处不做额外校验，直接由 buildParentPerson 抽值
  void hasComponent(fields, 7)
  void hasComponent(fields, 8)
  const children = hasComponent(fields, 10)

  // 手机号组件（3 或 4）至少要有一个，否则家长 mobile 为 undefined 会导致后端 NOT NULL 约束失败
  const hasAnyMobile = !!selfMobile || !!parentMobile
  if (!hasAnyMobile) {
    issues.push({
      code: API_ERROR_CODES.INVALID_PARAM,
      message: '活动未配置手机号字段，请联系管理员'
    })
  }

  // 姓名：未配家长姓名时，本人姓名也作为家长姓名来源，必填
  const needParentName = (parentName && parentName.isRequired) || (!parentName && selfName?.isRequired)
  if (needParentName) {
    const value = parentName ? draft.parentName : draft.selfName
    if (!value?.trim()) {
      issues.push({
        code: API_ERROR_CODES.INVALID_PARAM,
        message: `请填写${parentName ? '家长' : ''}姓名`,
        componentId: parentName?.componentId ?? selfName?.componentId
      })
    }
  }

  // 手机号
  const needParentMobile = (parentMobile && parentMobile.isRequired) || (!parentMobile && selfMobile?.isRequired)
  if (needParentMobile) {
    const value = parentMobile ? draft.parentMobile : draft.selfMobile
    if (!isValidMobile(value)) {
      issues.push({
        code: API_ERROR_CODES.INVALID_PARAM,
        message: '请填写正确的手机号',
        componentId: parentMobile?.componentId ?? selfMobile?.componentId
      })
    }
  }

  // 年龄（选填；填了就必须合法）
  if (selfAge) {
    if (draft.selfAge !== null && draft.selfAge !== undefined && !isValidAge(draft.selfAge)) {
      issues.push({
        code: API_ERROR_CODES.INVALID_PARAM,
        message: '年龄需在 1-120 之间',
        componentId: 5
      })
    }
  }
  if (parentAge) {
    if (draft.parentAge !== null && draft.parentAge !== undefined && !isValidAge(draft.parentAge)) {
      issues.push({
        code: API_ERROR_CODES.INVALID_PARAM,
        message: '家长年龄需在 1-120 之间',
        componentId: 6
      })
    }
  }

  // 孩子列表（必填时至少 1 个孩子；每个孩子要校验姓名、年龄、手机号）
  if (children?.isRequired) {
    if (draft.children.length === 0) {
      issues.push({
        code: API_ERROR_CODES.INVALID_PARAM,
        message: '请至少添加一位孩子',
        componentId: 10
      })
    }
  }
  draft.children.forEach((child, idx) => {
    if (!child.name?.trim()) {
      issues.push({
        code: API_ERROR_CODES.INVALID_PARAM,
        message: `第 ${idx + 1} 位孩子：请填写姓名`,
        componentId: 10
      })
    }
    if (child.mobile && !isValidMobile(child.mobile)) {
      issues.push({
        code: API_ERROR_CODES.INVALID_PARAM,
        message: `第 ${idx + 1} 位孩子：手机号格式不正确`,
        componentId: 10
      })
    }
    if (child.age !== undefined && child.age !== null && !isValidAge(child.age)) {
      issues.push({
        code: API_ERROR_CODES.INVALID_PARAM,
        message: `第 ${idx + 1} 位孩子：年龄需在 1-120 之间`,
        componentId: 10
      })
    }
  })

  return issues
}

/**
 * 从 FormDraft + 活动 fields 抽出家长 PersonPayload
 * 规则：家长侧字段优先取，未配置时 fallback 到对应「本人」字段，保证至少有一条家长记录。
 */
export function buildParentPerson(
  draft: FormDraft,
  fields: ActivityFieldConfig[]
): PersonPayload {
  const hasParentName = !!hasComponent(fields, 2)
  const hasParentMobile = !!hasComponent(fields, 4)
  const hasParentAge = !!hasComponent(fields, 6)
  const hasParentGender = !!hasComponent(fields, 8)

  const hasSelfMobile = !!hasComponent(fields, 3)

  const name = (hasParentName ? draft.parentName : draft.selfName).trim()
  // 家长手机号：优先家长组件 → 回退本人组件 → 两端都没配则 undefined（允许不传）
  const mobile = hasParentMobile
    ? draft.parentMobile || undefined
    : hasSelfMobile
      ? draft.selfMobile || undefined
      : undefined
  // 家长性别：优先家长性别组件（id=8）→ 回退本人性别组件（id=7）→ 默认 0
  const gender = hasParentGender
    ? draft.parentGender
    : draft.selfGender
  // 活动无单独的家长年龄组件：若配了则用家长年龄，否则回退本人年龄；年龄为 null 时不传（后端允许可选）
  const age = hasParentAge ? draft.parentAge : (draft.selfAge ?? undefined)

  return {
    name,
    mobile,
    gender,
    age: age ?? undefined,
    isChild: false
  }
}

/** 从 FormDraft.children 抽出所有孩子 PersonPayload */
export function buildChildPersons(draft: FormDraft): PersonPayload[] {
  return draft.children.map((child) => ({
    name: child.name.trim(),
    // 孩子 mobile 可选：空串或 undefined 都不传
    mobile: child.mobile ? child.mobile : undefined,
    gender: child.gender ?? 0,
    age: child.age ?? undefined,
    isChild: true
  }))
}

/** 判断活动是否配置了孩子列表（仅用来决定是否抽 children） */
export function activityHasChildrenList(fields: ActivityFieldConfig[]): boolean {
  return fields.some((f) => isChildrenListComponent(f.componentId))
}

/**
 * 汇总：整理出 PersonPayload[]（家长在前，孩子紧随其后）
 * 同时返回整理过程中发现的校验问题（可用于在提交前给用户一个总览错误列表）。
 */
export function buildPersons(
  draft: FormDraft,
  fields: ActivityFieldConfig[]
): { persons: PersonPayload[]; issues: ValidationIssue[] } {
  const issues = validateForm(draft, fields)
  const parent = buildParentPerson(draft, fields)
  const children = activityHasChildrenList(fields) ? buildChildPersons(draft) : []
  return {
    persons: [parent, ...children],
    issues
  }
}

export { COMPONENT_DICT, isChildrenListComponent, isParentComponent }

/**
 * 生成批次幂等键（一次活动会话一个）。
 * 后端按此字段判断同一次请求的重试，避免弱网重试导致重复落库。
 * 格式：batch_{毫秒时间戳}_{32 位 hex}
 */
export function createRequestId(): string {
  const hex =
    typeof crypto !== 'undefined' && crypto.getRandomValues
      ? Array.from(crypto.getRandomValues(new Uint8Array(16)))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('')
      : Math.random().toString(16).slice(2).padEnd(32, '0')
  return `batch_${Date.now().toString(36)}_${hex}`
}

/**
 * 根据开始/结束时间计算活动状态（后端已在 activityStatus 下发，此处仅作兜底）。
 * 口径与后端 activity-status.ts 一致：任一时间为空表示不限制。
 */
export function resolveActivityStatus(
  startTime?: string | null,
  endTime?: string | null,
  now: number = Date.now()
): ActivityStatus {
  if (endTime) {
    const end = Date.parse(endTime)
    if (!Number.isNaN(end) && now > end) return 'expired'
  }
  if (startTime) {
    const start = Date.parse(startTime)
    if (!Number.isNaN(start) && now < start) return 'pending'
  }
  return 'ongoing'
}

/** ISO 时间 → YYYY-MM-DD HH:mm:ss（浏览器本地时区） */
export function formatActivityTime(value?: string | null): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}
