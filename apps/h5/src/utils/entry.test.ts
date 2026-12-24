import { afterEach, describe, expect, it, vi } from 'vitest'
import { API_ERROR_CODES } from '@/types/api'
import { readSessionSummary, saveSessionSummary } from './submissionStore'
import {
  createEmptyDraft,
  type ActivityFieldConfig,
  type FormDraft
} from '@/types/entry'
import {
  buildChildPersons,
  buildParentPerson,
  buildPersons,
  createRequestId,
  formatActivityTime,
  resolveActivityStatus,
  isValidAge,
  isValidMobile,
  validateForm
} from './entry'

/**
 * 活动预设 A：家长姓名 + 家长手机号（必填）+ 家长年龄（选填）+ 孩子列表（必填）
 */
const ACTIVITY_A_FIELDS: ActivityFieldConfig[] = [
  { id: 'f1', componentId: 2, isRequired: true },
  { id: 'f2', componentId: 4, isRequired: true },
  { id: 'f3', componentId: 6, isRequired: false },
  { id: 'f4', componentId: 10, isRequired: true }
]

/**
 * 活动预设 B：本人姓名（必填）+ 本人手机号（必填）+ 年龄（选填）+ 性别（选填）
 * 没有家长组件，buildPersons 应回退到「本人」字段作为家长记录
 */
const ACTIVITY_B_FIELDS: ActivityFieldConfig[] = [
  { id: 'g1', componentId: 1, isRequired: true },
  { id: 'g2', componentId: 3, isRequired: true },
  { id: 'g3', componentId: 5, isRequired: false },
  { id: 'g4', componentId: 7, isRequired: false }
]

// ========== 基础工具 ==========
describe('基础工具', () => {
  describe('isValidMobile', () => {
    it('校验合法手机号', () => {
      expect(isValidMobile('13800138000')).toBe(true)
      expect(isValidMobile('19900138000')).toBe(true)
    })
    it('拒绝非法手机号', () => {
      expect(isValidMobile('')).toBe(false)
      expect(isValidMobile('123')).toBe(false)
      expect(isValidMobile('23800138000')).toBe(false)
      expect(isValidMobile('11800138000')).toBe(false)
      expect(isValidMobile('1380013800a')).toBe(false)
    })
  })

  describe('isValidAge', () => {
    it('1-120 整数有效', () => {
      expect(isValidAge(1)).toBe(true)
      expect(isValidAge(120)).toBe(true)
      expect(isValidAge(35)).toBe(true)
    })
    it('边界/类型无效', () => {
      expect(isValidAge(0)).toBe(false)
      expect(isValidAge(121)).toBe(false)
      expect(isValidAge(1.5)).toBe(false)
      expect(isValidAge('35')).toBe(false)
      expect(isValidAge(null)).toBe(false)
    })
  })

  describe('createRequestId', () => {
    it('每次生成不同的值', () => {
      const a = createRequestId()
      const b = createRequestId()
      expect(a).not.toBe(b)
      expect(a).toMatch(/^batch_[0-9a-z]+_[0-9a-f]+$/)
    })
  })
})

// ========== 必填校验 ==========
describe('validateForm · 必填校验', () => {
  it('家长姓名必填但为空 → 40001', () => {
    const draft: FormDraft = createEmptyDraft()
    draft.parentMobile = '13800138000'
    // 同时缺孩子列表（组件 10 必填），所以 issues 至少 2 条
    draft.children = [{ name: '张小宝', age: 8 }]
    const issues = validateForm(draft, ACTIVITY_A_FIELDS)
    const nameIssue = issues.find((i) => i.componentId === 2)
    expect(nameIssue).toBeDefined()
    expect(nameIssue!.code).toBe(API_ERROR_CODES.INVALID_PARAM)
    expect(nameIssue!.message).toContain('家长姓名')
  })

  it('家长手机号必填但为空 → 40001', () => {
    const draft: FormDraft = createEmptyDraft()
    draft.parentName = '张女士'
    const issues = validateForm(draft, ACTIVITY_A_FIELDS)
    expect(issues.some((i) => i.componentId === 4)).toBe(true)
  })

  it('家长手机号格式错误 → 40001', () => {
    const draft: FormDraft = createEmptyDraft()
    draft.parentName = '张女士'
    draft.parentMobile = 'abc'
    draft.children = [{ name: '张小宝', age: 8 }]
    const issues = validateForm(draft, ACTIVITY_A_FIELDS)
    expect(issues.some((i) => i.message.includes('正确的手机号'))).toBe(true)
  })

  it('孩子列表必填但为空 → 40001', () => {
    const draft: FormDraft = createEmptyDraft()
    draft.parentName = '张女士'
    draft.parentMobile = '13800138000'
    const issues = validateForm(draft, ACTIVITY_A_FIELDS)
    expect(issues.some((i) => i.componentId === 10)).toBe(true)
    expect(issues.some((i) => i.message.includes('至少添加一位孩子'))).toBe(true)
  })

  it('孩子姓名为空 → 40001 且指出第 N 位', () => {
    const draft: FormDraft = createEmptyDraft()
    draft.parentName = '张女士'
    draft.parentMobile = '13800138000'
    draft.children = [
      { name: '', age: 8 },
      { name: '张小宝', age: 6 }
    ]
    const issues = validateForm(draft, ACTIVITY_A_FIELDS)
    expect(issues.some((i) => i.message.includes('第 1 位孩子'))).toBe(true)
  })

  it('孩子手机号格式错误 → 40001', () => {
    const draft: FormDraft = createEmptyDraft()
    draft.parentName = '张女士'
    draft.parentMobile = '13800138000'
    draft.children = [
      { name: '张小宝', mobile: '000', age: 8 }
    ]
    const issues = validateForm(draft, ACTIVITY_A_FIELDS)
    expect(issues.some((i) => i.message.includes('手机号格式'))).toBe(true)
  })

  it('孩子年龄越界 → 40001', () => {
    const draft: FormDraft = createEmptyDraft()
    draft.parentName = '张女士'
    draft.parentMobile = '13800138000'
    draft.children = [{ name: '张小宝', age: 200 }]
    const issues = validateForm(draft, ACTIVITY_A_FIELDS)
    expect(issues.some((i) => i.message.includes('年龄'))).toBe(true)
  })

  it('家长年龄越界 → 40001', () => {
    const draft: FormDraft = createEmptyDraft()
    draft.parentName = '张女士'
    draft.parentMobile = '13800138000'
    draft.parentAge = -5
    draft.children = [{ name: '张小宝', age: 8 }]
    const issues = validateForm(draft, ACTIVITY_A_FIELDS)
    expect(issues.some((i) => i.componentId === 6)).toBe(true)
  })

  it('全部合法 → 0 问题', () => {
    const draft: FormDraft = createEmptyDraft()
    draft.parentName = '张女士'
    draft.parentMobile = '13800138000'
    draft.parentAge = 35
    draft.children = [
      { name: '张小宝', age: 8, gender: 2, mobile: '13900139000' },
      { name: '张小星', age: 6, gender: 1 }
    ]
    const issues = validateForm(draft, ACTIVITY_A_FIELDS)
    expect(issues).toEqual([])
  })
})

// ========== 人员列表整理结构 ==========
describe('buildPersons · 人员列表结构', () => {
  it('活动 A（家长字段 + 孩子列表）→ 1 家长 + 2 孩子', () => {
    const draft: FormDraft = createEmptyDraft()
    draft.parentName = '张女士'
    draft.parentMobile = '13800138000'
    draft.parentAge = 35
    draft.selfGender = 2
    draft.children = [
      { name: '张小宝', age: 8, gender: 2, mobile: '13900139000' },
      { name: '张小星', age: 6, gender: 1 }
    ]
    const { persons, issues } = buildPersons(draft, ACTIVITY_A_FIELDS)
    expect(issues).toEqual([])
    expect(persons).toHaveLength(3)

    // 家长在前
    expect(persons[0]).toMatchObject({
      name: '张女士',
      mobile: '13800138000',
      gender: 2,
      age: 35,
      isChild: false
    })
    // 家长字段来源正确：活动配了家长年龄组件 → 取 parentAge，不取 selfAge(18)
    expect(persons[0].age).toBe(35)

    // 孩子紧随其家长
    expect(persons[1]).toMatchObject({
      name: '张小宝',
      mobile: '13900139000',
      gender: 2,
      age: 8,
      isChild: true
    })
    expect(persons[2]).toMatchObject({
      name: '张小星',
      // 孩子未填 mobile → undefined（不传）
      gender: 1,
      age: 6,
      isChild: true
    })
    expect(persons[2].mobile).toBeUndefined()
  })

  it('活动 B（无家长组件）→ 回退 self 字段作为家长记录', () => {
    const draft: FormDraft = createEmptyDraft()
    draft.selfName = '李同学'
    draft.selfMobile = '13700137000'
    draft.selfAge = 22
    draft.selfGender = 1
    // 活动 B 没配孩子列表组件，整理时 children 数组会被忽略
    const { persons, issues } = buildPersons(draft, ACTIVITY_B_FIELDS)
    expect(issues).toEqual([])
    expect(persons).toHaveLength(1)
    expect(persons[0]).toMatchObject({
      name: '李同学',
      mobile: '13700137000',
      gender: 1,
      age: 22,
      isChild: false
    })
  })

  it('活动 A 的家长字段在 buildParentPerson 里独立可用', () => {
    const draft: FormDraft = createEmptyDraft()
    draft.parentName = '王女士'
    draft.parentMobile = '13600136000'
    draft.parentAge = 42
    draft.selfGender = 0
    const parent = buildParentPerson(draft, ACTIVITY_A_FIELDS)
    expect(parent.name).toBe('王女士')
    expect(parent.mobile).toBe('13600136000')
    expect(parent.age).toBe(42)
    expect(parent.isChild).toBe(false)
  })
})

// ========== 孩子 isChild 标识 ==========
describe('buildChildPersons · isChild 标识', () => {
  it('所有孩子 PersonPayload 的 isChild 必为 true', () => {
    const draft: FormDraft = createEmptyDraft()
    draft.children = [
      { name: 'A', age: 5 },
      { name: 'B', age: 9 },
      { name: 'C', age: 3, gender: 2, mobile: '13500135000' }
    ]
    const kids = buildChildPersons(draft)
    expect(kids).toHaveLength(3)
    kids.forEach((p) => {
      expect(p.isChild).toBe(true)
      expect(typeof p.name).toBe('string')
      // mobile 可选：填了是 string，没填是 undefined
      if (p.name === 'C') {
        expect(typeof p.mobile).toBe('string')
      } else {
        expect(p.mobile).toBeUndefined()
      }
    })
    // 性别/年龄能正确带出
    expect(kids[2].gender).toBe(2)
    expect(kids[2].age).toBe(3)
    expect(kids[2].mobile).toBe('13500135000')
  })
})

// ========== 边界 ==========
describe('边界', () => {
  it('活动未配孩子列表组件时，buildPersons 不抽 children', () => {
    const draft: FormDraft = createEmptyDraft()
    draft.selfName = '张'
    draft.selfMobile = '13800138000'
    draft.children = [{ name: '小宝', age: 8 }] // 数据存在但活动未配该组件
    const { persons } = buildPersons(draft, ACTIVITY_B_FIELDS)
    expect(persons).toHaveLength(1)
    expect(persons[0].isChild).toBe(false)
  })

  it('年龄为 null 时不参与校验（仅校验 1-120 整数）', () => {
    const draft: FormDraft = createEmptyDraft()
    draft.parentName = '张女士'
    draft.parentMobile = '13800138000'
    // parentAge 保持 null（未填），是允许的
    draft.children = [{ name: '张小宝', age: 8 }]
    const issues = validateForm(draft, ACTIVITY_A_FIELDS)
    expect(issues).toEqual([])
  })
})

describe('resolveActivityStatus · H5 活动状态兜底', () => {
  const NOW = Date.parse('2026-12-23T12:00:00+08:00')
  const START = '2026-12-23T10:00:00+08:00'
  const END = '2026-12-24T10:00:00+08:00'

  it('无开始/结束时间 → 正在进行', () => {
    expect(resolveActivityStatus(null, null, NOW)).toBe('ongoing')
  })

  it('未到开始时间 → 待开始', () => {
    expect(resolveActivityStatus('2026-12-24T00:00:00+08:00', END, NOW)).toBe('pending')
  })

  it('已过结束时间 → 已过期', () => {
    expect(resolveActivityStatus(START, '2026-12-20T00:00:00+08:00', NOW)).toBe('expired')
  })

  it('进行中 → ongoing', () => {
    expect(resolveActivityStatus(START, END, NOW)).toBe('ongoing')
  })

  it('formatActivityTime 输出 YYYY-MM-DD HH:mm:ss 或空串', () => {
    expect(formatActivityTime('2026-12-23T12:00:00+08:00')).toBe('2026-12-23 12:00:00')
    expect(formatActivityTime(null)).toBe('')
  })
})

/** 无痕模式 / 微信 WebView 禁用 sessionStorage 时不能中断提交与跳转 */
describe('sessionStorage 安全封装', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('存储可用时正常写入与读取', () => {
    const store = new Map<string, string>()
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v) },
      removeItem: (k: string) => { store.delete(k) }
    })
    saveSessionSummary({ recordId: 'R1' })
    expect(readSessionSummary<{ recordId: string }>()?.recordId).toBe('R1')
  })

  it('隐私模式抛异常时不中断主流程', () => {
    vi.stubGlobal('sessionStorage', {
      getItem: () => { throw new Error('SecurityError') },
      setItem: () => { throw new Error('QuotaExceededError') },
      removeItem: () => { throw new Error('SecurityError') }
    })
    expect(() => saveSessionSummary({ recordId: 'R2' })).not.toThrow()
    expect(readSessionSummary()).toBeNull()
  })

  it('损坏数据返回 null 而不抛错', () => {
    vi.stubGlobal('sessionStorage', {
      getItem: () => '{bad json',
      setItem: () => undefined,
      removeItem: () => undefined
    })
    expect(readSessionSummary()).toBeNull()
  })
})
