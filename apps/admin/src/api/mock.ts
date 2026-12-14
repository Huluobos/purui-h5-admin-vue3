import type { AdminUser, LoginPayload, LoginResult } from '@/types/admin'
import type { PageResult } from '@/types/api'
import type {
  GenderCode,
  StatsOverview,
  SubmissionFilter,
  SubmissionQuery,
  SubmissionRecord,
  TodayScanStat,
  TrendPoint
} from '@/types/submission'
import { appConfig } from '@/config'
import { buildSubmissionCsv, defaultExportFilename } from '@/utils/csv'
import { formatChannel, toDateKey } from '@/utils/format'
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

  return {
    recordId: `REC${String(index + 1).padStart(5, '0')}`,
    name: `${pick(SURNAMES)}${pick(GIVEN_NAMES)}`,
    mobile: `1${pick(['3', '5', '7', '8', '9'])}${String(Math.floor(random() * 1_000_000_000)).padStart(9, '0')}`,
    gender: pick(genderPool),
    // 年龄为非必填项：约 75% 的记录填写，其余不返回该字段，验证前端空值展示
    age: random() < 0.75 ? 18 + Math.floor(random() * 43) : undefined,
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
    user: { id: '2', username: 'viewer', name: '数据查看员', role: 'viewer' }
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
    if (filter.channel && record.channel !== filter.channel) return false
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
  // 近 7 天含今天，从 6 天前的 00:00 开始计算
  const sevenDayStart = new Date()
  sevenDayStart.setHours(0, 0, 0, 0)
  sevenDayStart.setDate(sevenDayStart.getDate() - 6)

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

  // 渠道分布按中文名聚合，避免直接展示英文编码
  const channelMap = new Map<string, number>()
  for (const record of mockRecords) {
    const label = formatChannel(record.channel)
    channelMap.set(label, (channelMap.get(label) ?? 0) + 1)
  }
  const channelDistribution = [...channelMap.entries()]
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value)

  return {
    total,
    today: countByDateKey(todayKey),
    last7Days: mockRecords.filter(
      (record) => new Date(record.submittedAt).getTime() >= sevenDayStart.getTime()
    ).length,
    latestSubmittedAt,
    trend,
    genderDistribution,
    channelDistribution
  }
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

  /** 模拟 CSV 导出：按当前筛选条件导出全量数据，而非仅当前页 */
  async exportCsv(filter: SubmissionFilter): Promise<{ blob: Blob; filename: string }> {
    await delay(400)
    return {
      blob: buildSubmissionCsv(filterRecords(filter)),
      filename: defaultExportFilename()
    }
  }
}
