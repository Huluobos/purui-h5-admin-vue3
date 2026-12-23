import type { AdminUser, LoginPayload, LoginResult } from '@/types/admin'
import type { PageResult } from '@/types/api'
import type {
  ActivityDetail,
  ActivityListItem,
  ActivityStatus,
  ComponentId,
  CreateActivityPayload,
  MyActivityCounts
} from '@/types/marketing'
import type { CreateUserPayload, UserListItem } from '@/types/user'
import type {
  GenderCode,
  MarketerStats,
  StatsOverview,
  SubmissionFilter,
  SubmissionQuery,
  SubmissionRecord,
  TodayScanStat,
  TrendPoint
} from '@/types/submission'
import { appConfig } from '@/config'
import { buildSubmissionCsv, defaultExportFilename } from '@/utils/csv'
import { toDateKey } from '@/utils/format'
import { getActivityStatus } from '@/utils/activity'
import { API_ERROR_CODES, ApiBusinessError } from './error'

/**
 * 本地模拟数据（VITE_USE_MOCK=true 时生效）
 *
 * 用途：后端接口未就绪时，后台可完整演示登录、筛选、分页、详情、删除、统计与导出。
 * 字段结构与项目1的提交记录完全一致，切换真实接口只需把 VITE_USE_MOCK 置为 false。
 * 注意：模拟数据只在开发环境启用，不会进入生产包。
 */

/** 模拟网络延迟 */
const delay = (ms = 260): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * 线性同余伪随机数
 * 固定种子保证每次刷新看到的数据基本一致，便于截图验收和联调核对。
 */
function createRandom(seed: number): () => number {
  let value = seed
  return () => {
    value = (value * 1664525 + 1013904223) % 4294967296
    return value / 4294967296
  }
}

const random = createRandom(20261214)

/** 从数组中随机取一项 */
function pick<T>(list: readonly T[]): T {
  return list[Math.floor(random() * list.length)] as T
}

const SURNAMES = ['王', '李', '张', '刘', '陈', '杨', '赵', '黄', '周', '吴', '徐', '孙', '胡', '朱', '高', '林']
const GIVEN_NAMES = ['伟', '芳', '娜', '敏', '静', '丽', '强', '磊', '洋', '艳', '勇', '军', '杰', '娟', '涛', '明', '超', '秀英']

/** 渠道及其场景值、权重（扫码为主，符合线下投放的实际占比） */
const CHANNEL_POOL = [
  { value: 'qr', weight: 6, scenes: ['qr_hall', 'qr_booth', 'qr_poster'] },
  { value: 'menu', weight: 3, scenes: ['menu_home'] },
  { value: 'link', weight: 1, scenes: ['share_card', 'sms_link'] }
]

/** 按权重随机选渠道 */
function pickChannel(): (typeof CHANNEL_POOL)[number] {
  const totalWeight = CHANNEL_POOL.reduce((sum, item) => sum + item.weight, 0)
  let point = random() * totalWeight
  for (const item of CHANNEL_POOL) {
    point -= item.weight
    if (point <= 0) return item
  }
  return CHANNEL_POOL[0] as (typeof CHANNEL_POOL)[number]
}

/** 模拟记录总数：足够覆盖分页、趋势和分布展示 */
const MOCK_TOTAL = 168
/** 数据生成基准时间：模块加载时固定，避免同一会话内数据漂移 */
const NOW = Date.now()

/** 生成模拟记录：时间分布在最近 30 天，越近的记录越密集 */
const mockRecords: SubmissionRecord[] = Array.from({ length: MOCK_TOTAL }, (_, index) => {
  const genderPool: GenderCode[] = [1, 1, 2, 2, 2, 0]
  const channel = pickChannel()
  // 指数分布让近几天的数据更多，趋势图更接近真实投放效果
  const daysAgo = Math.floor(Math.pow(random(), 1.8) * 30)
  const minutesAgo = Math.floor(random() * 24 * 60)
  const submittedAt = new Date(NOW - daysAgo * 86_400_000 - minutesAgo * 60_000).toISOString()
  // 约 40% 记录是孩子（isChild=true），家长约 60%；孩子姓名加小字区分但不加前缀
  const isChild = random() < 0.4

  return {
    recordId: `REC${String(index + 1).padStart(5, '0')}`,
    name: `${pick(SURNAMES)}${pick(GIVEN_NAMES)}`,
    mobile: `1${pick(['3', '5', '7', '8', '9'])}${String(Math.floor(random() * 1_000_000_000)).padStart(9, '0')}`,
    gender: pick(genderPool),
    isChild,
    // 年龄为非必填项：约 75% 的记录填写，其余不返回该字段，验证前端空值展示
    // 孩子（isChild=true）年龄集中在 6-18，家长集中在 25-60
    age: random() < 0.75
      ? isChild
        ? 6 + Math.floor(random() * 13)
        : 25 + Math.floor(random() * 36)
      : undefined,
    channel: channel.value,
    scene: pick(channel.scenes),
    requestId: `req_${String(index + 1).padStart(5, '0')}_${Math.floor(random() * 1_000_000)}`,
    submittedAt
  }
})

/** 按提交时间倒序，列表默认展示最新记录 */
function sortBySubmittedAtDesc(records: SubmissionRecord[]): SubmissionRecord[] {
  return records.sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))
}

/** 模拟账号：admin 可导出，viewer 只读 */
interface MockAccount {
  username: string
  password: string
  user: AdminUser
}

const MOCK_ACCOUNTS: MockAccount[] = [
  {
    username: 'admin',
    password: 'admin123',
    user: { id: '1', username: 'admin', name: '系统管理员', role: 'admin' }
  },
  {
    username: 'viewer',
    password: 'viewer123',
    user: { id: '2', username: 'viewer', name: '数据查看员', role: 'user' }
  }
]

/**
 * 模拟用户池（用于营销活动「选择营销人员」和用户管理列表）
 * 与 MOCK_ACCOUNTS 区分：后者只负责登录验证；
 * MOCK_USERS 覆盖 admin / viewer 再加上几个演示用的营销人员账号。
 */
const MOCK_USERS: UserListItem[] = ([
  {
    id: '1',
    username: 'admin',
    name: '系统管理员',
    role: 'admin',
    isActive: true,
    lastLoginAt: '2026-12-14T10:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: '2',
    username: 'viewer',
    name: '数据查看员',
    role: 'user',
    isActive: true,
    lastLoginAt: '2026-12-13T15:30:00.000Z',
    createdAt: '2026-06-01T00:00:00.000Z'
  },
  {
    id: '3',
    username: 'zhang_san',
    name: '张三',
    role: 'user',
    isActive: true,
    lastLoginAt: '2026-12-14T08:20:00.000Z',
    createdAt: '2026-08-10T00:00:00.000Z'
  },
  {
    id: '4',
    username: 'li_si',
    name: '李四',
    role: 'user',
    isActive: true,
    lastLoginAt: '2026-12-12T19:45:00.000Z',
    createdAt: '2026-09-01T00:00:00.000Z'
  },
  {
    id: '5',
    username: 'wang_wu',
    name: '王五',
    role: 'user',
    isActive: true,
    createdAt: '2026-10-15T00:00:00.000Z'
  }
] as Array<Omit<UserListItem, 'wechatQrcodeUrl'>>).map((u) => ({ ...u, wechatQrcodeUrl: '' }))

/**
 * 模拟营销活动池
 * 预置 3 条不同营销人员 + 不同组件配置的活动，便于演示二维码查看和列表浏览。
 */
let nextActivityId = 12 // 预置 5 条活动后，从 12 开始自增
const mockActivities: ActivityDetail[] = [
  {
    id: '1',
    name: '2026冬季招生活动',
    userId: '3',
    userName: '张三',
    logoUrl: 'https://cdn.example.com/logo-zhang.png',
    companyName: '普瑞教育',
    companyLogoUrl: 'https://cdn.example.com/company-purui.png',
    expectedAudience: 200,
    startTime: null,
    endTime: null,
    activityStatus: 'ongoing',
    createdAt: '2026-11-10T09:00:00.000Z',
    updatedAt: '2026-12-01T14:00:00.000Z',
    fields: [
      { id: '1', componentId: 1 as ComponentId, isRequired: true },
      { id: '2', componentId: 3 as ComponentId, isRequired: true },
      { id: '3', componentId: 5 as ComponentId, isRequired: false },
      { id: '4', componentId: 7 as ComponentId, isRequired: false },
      { id: '5', componentId: 10 as ComponentId, isRequired: true }
    ]
  },
  {
    id: '2',
    name: '2027春季校园宣讲会',
    userId: '4',
    userName: '李四',
    logoUrl: '',
    companyName: '普瑞教育·武汉分校',
    companyLogoUrl: '',
    expectedAudience: null,
    startTime: null,
    endTime: null,
    activityStatus: 'ongoing',
    createdAt: '2026-12-01T10:30:00.000Z',
    updatedAt: '2026-12-10T16:12:00.000Z',
    fields: [
      { id: '1', componentId: 1 as ComponentId, isRequired: true },
      { id: '2', componentId: 3 as ComponentId, isRequired: true }
    ]
  },
  {
    id: '3',
    name: '老带新活动',
    userId: '5',
    userName: '王五',
    logoUrl: 'https://cdn.example.com/laodaixin.png',
    companyName: '',
    companyLogoUrl: '',
    expectedAudience: 50,
    startTime: null,
    endTime: null,
    activityStatus: 'ongoing',
    createdAt: '2026-12-12T12:00:00.000Z',
    updatedAt: '2026-12-12T12:00:00.000Z',
    fields: [
      { id: '1', componentId: 1 as ComponentId, isRequired: true },
      { id: '2', componentId: 3 as ComponentId, isRequired: true },
      { id: '3', componentId: 10 as ComponentId, isRequired: true }
    ]
  },
  {
    id: '4',
    name: '2027寒假近视防控宣讲（待开始）',
    userId: '3',
    userName: '张三',
    logoUrl: '',
    companyName: '普瑞眼科',
    companyLogoUrl: '',
    expectedAudience: 120,
    startTime: new Date(Date.now() + 2 * 24 * 3600 * 1000).toISOString(),
    endTime: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
    activityStatus: 'pending',
    createdAt: '2026-12-20T08:00:00.000Z',
    updatedAt: '2026-12-20T08:00:00.000Z',
    fields: [
      { id: '1', componentId: 1 as ComponentId, isRequired: true },
      { id: '2', componentId: 3 as ComponentId, isRequired: true }
    ]
  },
  {
    id: '5',
    name: '秋季校园筛查活动（已过期）',
    userId: '4',
    userName: '李四',
    logoUrl: '',
    companyName: '普瑞教育·武汉分校',
    companyLogoUrl: '',
    expectedAudience: 80,
    startTime: new Date(Date.now() - 40 * 24 * 3600 * 1000).toISOString(),
    endTime: new Date(Date.now() - 10 * 24 * 3600 * 1000).toISOString(),
    activityStatus: 'expired',
    createdAt: '2026-11-01T08:00:00.000Z',
    updatedAt: '2026-11-01T08:00:00.000Z',
    fields: [
      { id: '1', componentId: 1 as ComponentId, isRequired: true },
      { id: '2', componentId: 3 as ComponentId, isRequired: true }
    ]
  }
]

/** 当前模拟登录用户，logout 后清空 */
let currentUser: AdminUser | null = null

/** 按筛选条件过滤并排序 */
function filterRecords(filter: SubmissionFilter): SubmissionRecord[] {
  const keyword = filter.keyword?.trim().toLowerCase() ?? ''
  const result = mockRecords.filter((record) => {
    if (keyword) {
      const haystack = `${record.name}${record.mobile}`.toLowerCase()
      if (!haystack.includes(keyword)) return false
    }
    if (typeof filter.gender === 'number' && record.gender !== filter.gender) return false
    // 按营销人员 ID 精确筛选
    if (filter.marketerId && record.marketingUserId !== filter.marketerId) return false
    // 按合作企业名称模糊筛选
    if (filter.companyKeyword) {
      const keyword = filter.companyKeyword.trim().toLowerCase()
      if (!(record.enterpriseName ?? '').toLowerCase().includes(keyword)) return false
    }
    // 按活动名称模糊筛选
    if (filter.activityName) {
      const keyword = filter.activityName.trim().toLowerCase()
      if (!(record.activityName ?? '').toLowerCase().includes(keyword)) return false
    }
    // 按本地日期比较，与列表展示口径一致
    const dateKey = toDateKey(new Date(record.submittedAt))
    if (filter.startDate && dateKey < filter.startDate) return false
    if (filter.endDate && dateKey > filter.endDate) return false
    return true
  })
  return sortBySubmittedAtDesc(result)
}

/** 统计某一天的提交数量 */
function countByDateKey(dateKey: string): number {
  return mockRecords.filter((record) => toDateKey(new Date(record.submittedAt)) === dateKey).length
}

/** 计算数据看板统计 */
function buildStats(): StatsOverview {
  const today = new Date()
  const todayKey = toDateKey(today)

  const total = mockRecords.length
  // 模拟数据未按时间排序，需遍历取最大时间作为最新提交时间
  const latestSubmittedAt = mockRecords.reduce(
    (latest, record) => (record.submittedAt > latest ? record.submittedAt : latest),
    ''
  )

  // 趋势：最近 N 天（含今天），没有数据的日期补 0
  const trend: TrendPoint[] = []
  for (let offset = appConfig.trendDays - 1; offset >= 0; offset -= 1) {
    const day = new Date()
    day.setHours(0, 0, 0, 0)
    day.setDate(day.getDate() - offset)
    const key = toDateKey(day)
    trend.push({ date: key, count: countByDateKey(key) })
  }

  const genderDistribution = [
    { label: '男', value: mockRecords.filter((record) => record.gender === 1).length },
    { label: '女', value: mockRecords.filter((record) => record.gender === 2).length },
    { label: '未知', value: mockRecords.filter((record) => record.gender === 0).length }
  ]

  // 已创建活动数量 + 最近一次活动带来的新增提交数
  const activityCount = mockActivities.length
  const latestActivity = [...mockActivities].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  )[0]
  const latestActivitySubmissionCount = latestActivity
    ? mockRecords.filter((record) => record.marketingActivityId === latestActivity.id).length
    : 0

  return {
    total,
    today: countByDateKey(todayKey),
    latestSubmittedAt,
    trend,
    genderDistribution,
    activityCount,
    latestActivitySubmissionCount
  }
}

/**
 * 模拟营销人员维度统计（仅管理员看板使用）
 *   - acquisition：各营销人员名下的提交数量；
 *   - activityCount：各营销人员创建的活动数量。
 */
function buildMarketerStats(): MarketerStats {
  const names = Array.from(
    new Set(mockActivities.map((activity) => activity.userName).filter(Boolean))
  )

  const acquisition = names
    .map((name) => ({
      label: name,
      value: mockRecords.filter((record) => record.marketerName === name).length
    }))
    .filter((item) => item.value > 0)
    .sort((a, b) => b.value - a.value)

  const activityCount = names
    .map((name) => ({
      label: name,
      value: mockActivities.filter((activity) => activity.userName === name).length
    }))
    .filter((item) => item.value > 0)
    .sort((a, b) => b.value - a.value)

  return { acquisition, activityCount }
}

export const mockApi = {
  /** 模拟登录：账号密码错误时抛出与真实接口一致的提示 */
  async login(payload: LoginPayload): Promise<LoginResult> {
    await delay(320)
    const account = MOCK_ACCOUNTS.find(
      (item) => item.username === payload.username && item.password === payload.password
    )
    if (!account) {
      throw new Error('账号或密码错误（模拟环境可用 admin / admin123）')
    }
    currentUser = { ...account.user }
    return {
      token: `mock-token-${account.username}-${Date.now()}`,
      user: currentUser
    }
  },

  /** 模拟获取当前登录用户 */
  async profile(): Promise<AdminUser> {
    await delay(120)
    if (!currentUser) {
      throw new Error('登录态已失效，请重新登录')
    }
    return currentUser
  },

  /** 模拟退出登录 */
  async logout(): Promise<void> {
    await delay(80)
    currentUser = null
  },

  /** 模拟分页列表查询 */
  async submissions(query: SubmissionQuery): Promise<PageResult<SubmissionRecord>> {
    await delay()
    const filtered = filterRecords(query)
    const page = Math.max(1, query.page || 1)
    const pageSize = Math.max(1, query.pageSize || appConfig.defaultPageSize)
    const start = (page - 1) * pageSize
    return {
      list: filtered.slice(start, start + pageSize),
      total: filtered.length,
      page,
      pageSize
    }
  },

  /** 模拟记录详情 */
  async detail(recordId: string): Promise<SubmissionRecord> {
    await delay(200)
    const record = mockRecords.find((item) => item.recordId === recordId)
    if (!record) {
      throw new ApiBusinessError(API_ERROR_CODES.RECORD_NOT_FOUND, '记录不存在或已被删除')
    }
    return record
  },

  /**
   * 模拟删除单条记录
   * 直接操作内存数组，删除后列表、统计、导出都会同步变化。
   */
  async deleteRecord(recordId: string): Promise<void> {
    await delay(240)
    const index = mockRecords.findIndex((item) => item.recordId === recordId)
    if (index === -1) {
      throw new ApiBusinessError(API_ERROR_CODES.RECORD_NOT_FOUND, '记录不存在或已被删除')
    }
    mockRecords.splice(index, 1)
  },

  /**
   * 模拟当日扫码数量
   * 口径与列表筛选「channel=qr + 提交日期=今天」保持一致。
   */
  async todayScan(): Promise<TodayScanStat> {
    await delay(160)
    const todayKey = toDateKey(new Date())
    return {
      date: todayKey,
      count: mockRecords.filter(
        (record) => record.channel === 'qr' && toDateKey(new Date(record.submittedAt)) === todayKey
      ).length
    }
  },

  /** 模拟数据看板统计 */
  async stats(): Promise<StatsOverview> {
    await delay(240)
    return buildStats()
  },

  /** 模拟营销人员维度统计（仅管理员看板使用） */
  async marketerStats(): Promise<MarketerStats> {
    await delay(240)
    return buildMarketerStats()
  },

  /** 模拟「我的活动」数量统计（按当前模拟登录用户过滤） */
  async myActivityCounts(): Promise<MyActivityCounts> {
    await delay(200)
    const mine = mockActivities.filter((a) => !currentUser || a.userId === currentUser.id)
    const counts: MyActivityCounts = { total: mine.length, pending: 0, ongoing: 0, expired: 0 }
    for (const activity of mine) {
      counts[getActivityStatus(activity.startTime, activity.endTime)]++
    }
    return counts
  },

  /** 模拟看板活动分页列表（按开始时间距当前远近排序） */
  async activityStatusList(
    status: 'pending' | 'ongoing',
    page: number,
    pageSize: number
  ): Promise<PageResult<ActivityListItem>> {
    await delay(200)
    const now = Date.now()
    const filtered = mockActivities
      .filter((a) => getActivityStatus(a.startTime, a.endTime) === status)
      .sort((a, b) => {
        if (!a.startTime && !b.startTime) return Number(a.id) - Number(b.id)
        if (!a.startTime) return 1
        if (!b.startTime) return -1
        const distanceA = Math.abs(Date.parse(a.startTime) - now)
        const distanceB = Math.abs(Date.parse(b.startTime) - now)
        return distanceA - distanceB || Number(a.id) - Number(b.id)
      })
      .map((a) => ({
        id: a.id,
        name: a.name,
        userId: a.userId,
        userName: a.userName,
        logoUrl: a.logoUrl,
        companyName: a.companyName,
        companyLogoUrl: a.companyLogoUrl,
        expectedAudience: a.expectedAudience,
        startTime: a.startTime,
        endTime: a.endTime,
        activityStatus: getActivityStatus(a.startTime, a.endTime),
        createdAt: a.createdAt,
        updatedAt: a.updatedAt
      }))
    return {
      list: filtered.slice((page - 1) * pageSize, page * pageSize),
      total: filtered.length,
      page,
      pageSize
    }
  },

  /** 模拟 CSV 导出：按当前筛选条件导出全量数据，而非仅当前页 */
  async exportCsv(filter: SubmissionFilter): Promise<{ blob: Blob; filename: string }> {
    await delay(400)
    return {
      blob: buildSubmissionCsv(filterRecords(filter)),
      filename: defaultExportFilename()
    }
  },

  // =========================================================================
  // 营销活动模拟方法
  // =========================================================================

  /** 模拟活动列表 */
  async listActivities(query: { activityStatus?: ActivityStatus } = {}): Promise<ActivityListItem[]> {
    await delay(180)
    // 列表项只含主表字段（不含 fields），按创建时间倒序
    return [...mockActivities]
      .filter((a) => !query.activityStatus || getActivityStatus(a.startTime, a.endTime) === query.activityStatus)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((a) => ({
        id: a.id,
        name: a.name,
        userId: a.userId,
        userName: a.userName,
        logoUrl: a.logoUrl,
        companyName: a.companyName,
        companyLogoUrl: a.companyLogoUrl,
        expectedAudience: a.expectedAudience,
        startTime: a.startTime,
        endTime: a.endTime,
        activityStatus: getActivityStatus(a.startTime, a.endTime),
        createdAt: a.createdAt,
        updatedAt: a.updatedAt
      }))
  },

  /** 模拟活动详情 */
  async getActivityDetail(activityId: string): Promise<ActivityDetail> {
    await delay(160)
    const detail = mockActivities.find((item) => item.id === activityId)
    if (!detail) {
      throw new ApiBusinessError(API_ERROR_CODES.ACTIVITY_NOT_FOUND, '营销活动不存在')
    }
    return detail
  },

  /** 模拟创建活动：写主表 + 副表（内存数组里 push 一条） */
  async createActivity(payload: CreateActivityPayload): Promise<ActivityDetail> {
    await delay(320)
    // userId 必须能查到用户
    const user = MOCK_USERS.find((u) => u.id === payload.userId && u.isActive)
    if (!user) {
      throw new ApiBusinessError(API_ERROR_CODES.INVALID_PARAMS, '所选营销人员不存在')
    }

    const newId = String(nextActivityId++)
    const now = new Date().toISOString()
    const newDetail: ActivityDetail = {
      id: newId,
      name: payload.name,
      userId: payload.userId,
      userName: user.name,
      logoUrl: payload.logoUrl || '',
      companyName: payload.companyName || '',
      companyLogoUrl: payload.companyLogoUrl || '',
      expectedAudience: payload.expectedAudience ?? null,
      startTime: payload.startTime ?? null,
      endTime: payload.endTime ?? null,
      activityStatus: getActivityStatus(payload.startTime, payload.endTime),
      createdAt: now,
      updatedAt: now,
      fields: payload.fields.map((f, idx) => ({
        id: String(idx + 1),
        componentId: f.componentId as ComponentId,
        isRequired: f.isRequired
      }))
    }
    mockActivities.push(newDetail)
    return newDetail
  },

  /** 模拟更新活动：在原条目上覆盖主表字段 + 重写组件副表 */
  async updateActivity(activityId: string, payload: CreateActivityPayload): Promise<ActivityDetail> {
    await delay(280)
    const index = mockActivities.findIndex((a) => a.id === activityId)
    if (index === -1) {
      throw new ApiBusinessError(API_ERROR_CODES.ACTIVITY_NOT_FOUND, '营销活动不存在')
    }
    // userId 必须能查到活跃用户
    const user = MOCK_USERS.find((u) => u.id === payload.userId && u.isActive)
    if (!user) {
      throw new ApiBusinessError(API_ERROR_CODES.INVALID_PARAMS, '所选营销人员不存在')
    }

    const now = new Date().toISOString()
    const original = mockActivities[index]
    const updated: ActivityDetail = {
      ...original,
      name: payload.name,
      userId: payload.userId,
      userName: user.name,
      logoUrl: payload.logoUrl || '',
      companyName: payload.companyName || '',
      companyLogoUrl: payload.companyLogoUrl || '',
      expectedAudience: payload.expectedAudience ?? null,
      startTime: payload.startTime ?? null,
      endTime: payload.endTime ?? null,
      activityStatus: getActivityStatus(payload.startTime, payload.endTime),
      updatedAt: now,
      // 组件副表：按 payload.fields 重写（复用原字段 id 会更贴近真实后端，
      // 这里简化处理：更新时从 1 开始自增，真实后端可保留原 id）
      fields: payload.fields.map((f, idx) => ({
        id: String(idx + 1),
        componentId: f.componentId as ComponentId,
        isRequired: f.isRequired
      }))
    }
    mockActivities[index] = updated
    return updated
  },

  /** 模拟软删除活动：从 mockActivities 数组里移除 */
  async deleteActivity(activityId: string): Promise<void> {
    await delay(200)
    const index = mockActivities.findIndex((a) => a.id === activityId)
    if (index === -1) {
      throw new ApiBusinessError(API_ERROR_CODES.ACTIVITY_NOT_FOUND, '营销活动不存在或已删除')
    }
    mockActivities.splice(index, 1)
  },

  // =========================================================================
  // 用户管理模拟方法
  // =========================================================================

  /** 模拟用户列表（按 username/name 模糊搜索） */
  async listUsers(keyword?: string): Promise<UserListItem[]> {
    await delay(180)
    const trimmed = keyword?.trim().toLowerCase() || ''
    const list = trimmed
      ? MOCK_USERS.filter((u) =>
          `${u.username}${u.name}`.toLowerCase().includes(trimmed)
        )
      : MOCK_USERS
    // 按创建时间倒序（新账号排前面）
    return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  },

  /** 模拟用户模糊搜索（最多 20 条活跃用户） */
  async searchUsers(keyword: string): Promise<UserListItem[]> {
    await delay(140)
    const trimmed = keyword.trim().toLowerCase()
    const list = MOCK_USERS.filter(
      (u) => u.isActive && `${u.username}${u.name}`.toLowerCase().includes(trimmed)
    )
    return list.slice(0, 20)
  },

  /** 模拟新增用户 */
  async createUser(payload: CreateUserPayload): Promise<UserListItem> {
    await delay(280)
    // admin 账号禁止通过接口创建
    if (payload.username.toLowerCase() === 'admin') {
      throw new ApiBusinessError(API_ERROR_CODES.ACCOUNT_EXISTED, 'admin 账号已存在')
    }
    // 账号全局唯一（含软删除历史，这里简化处理直接查 MOCK_USERS）
    if (MOCK_USERS.some((u) => u.username.toLowerCase() === payload.username.toLowerCase())) {
      throw new ApiBusinessError(API_ERROR_CODES.ACCOUNT_EXISTED, '账号已存在，请更换后重试')
    }
    // 当前登录账号必须是 admin（模拟 requireAdmin 中间件）
    if (currentUser?.username !== 'admin') {
      throw new ApiBusinessError(API_ERROR_CODES.FORBIDDEN, '当前账号无权限执行该操作')
    }

    const newId = String(MOCK_USERS.length + 1)
    const now = new Date().toISOString()
    const newUser: UserListItem = {
      id: newId,
      username: payload.username,
      name: payload.name,
      role: 'user',
      isActive: true,
      wechatQrcodeUrl: '',
      createdAt: now
    }
    MOCK_USERS.push(newUser)
    return newUser
  },

  /** 模拟删除用户 */
  async deleteUser(id: string): Promise<void> {
    await delay(260)
    const index = MOCK_USERS.findIndex((u) => u.id === id)
    if (index === -1) {
      throw new ApiBusinessError(API_ERROR_CODES.RECORD_NOT_FOUND, '用户不存在或已被删除')
    }
    // admin 账号禁止删除
    if (MOCK_USERS[index].username === 'admin') {
      throw new ApiBusinessError(API_ERROR_CODES.FORBIDDEN, 'admin 账号不允许删除')
    }
    // 非 admin 账号调用也应被拦截（模拟 requireAdmin 中间件）
    if (currentUser?.username !== 'admin') {
      throw new ApiBusinessError(API_ERROR_CODES.FORBIDDEN, '当前账号无权限执行该操作')
    }
    MOCK_USERS.splice(index, 1)
  },

  /**
   * 模拟修改 admin 账号密码
   * 仅 admin 账号可改 admin 自身的密码。
   * mock 环境不吊销会话，前端仍在本次会话中，演示更流畅。
   */
  async changePassword(id: string, newPassword: string): Promise<void> {
    await delay(260)
    // 非 admin 拦截（模拟 requireAdmin）
    if (currentUser?.username !== 'admin') {
      throw new ApiBusinessError(API_ERROR_CODES.FORBIDDEN, '当前账号无权限执行该操作')
    }
    const target = MOCK_USERS.find((u) => u.id === id)
    if (!target) {
      throw new ApiBusinessError(API_ERROR_CODES.RECORD_NOT_FOUND, '用户不存在或已被删除')
    }
    // 只能改 admin 自身的密码
    if (target.username !== 'admin' || currentUser.id !== id) {
      throw new ApiBusinessError(API_ERROR_CODES.FORBIDDEN, '仅可修改 admin 账号自身的密码')
    }
    if (newPassword.length < 6) {
      throw new ApiBusinessError(API_ERROR_CODES.INVALID_PARAMS, '新密码至少 6 位')
    }
    // mock 不做哈希存储，只在控制台记录一下，实际 MOCK_ACCOUNTS 里密码也同步更新
    const account = MOCK_ACCOUNTS.find((a) => a.username === 'admin')
    if (account) account.password = newPassword
  },

  /** 模拟图片上传：生成本地预览地址，不落盘 */
  async uploadImage(file: File): Promise<{ url: string; filename: string; size: number; mimeType: string }> {
    await delay(200)
    return {
      url: URL.createObjectURL(file),
      filename: file.name,
      size: file.size,
      mimeType: file.type
    }
  },

  /** 模拟编辑营销人员微信二维码 */
  async updateUserWechatQrcode(id: string, wechatQrcodeUrl: string): Promise<UserListItem> {
    await delay(240)
    if (currentUser?.username !== 'admin') {
      throw new ApiBusinessError(API_ERROR_CODES.FORBIDDEN, '当前账号无权限执行该操作')
    }
    const target = MOCK_USERS.find((u) => u.id === id)
    if (!target) {
      throw new ApiBusinessError(API_ERROR_CODES.RECORD_NOT_FOUND, '用户不存在或已被删除')
    }
    target.wechatQrcodeUrl = wechatQrcodeUrl
    return { ...target }
  }
}
