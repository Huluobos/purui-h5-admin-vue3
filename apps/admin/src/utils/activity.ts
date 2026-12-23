/** 活动状态枚举（与后端 domain.ts / activity-status.ts 保持一致） */
export type ActivityStatus = 'ongoing' | 'pending' | 'expired'

/** 活动状态中文名与 Element Plus 标签类型 */
export const ACTIVITY_STATUS_META: Record<
  ActivityStatus,
  { label: string; tagType: 'success' | 'warning' | 'info' }
> = {
  ongoing: { label: '正在进行', tagType: 'success' },
  pending: { label: '待开始', tagType: 'warning' },
  expired: { label: '已过期', tagType: 'info' }
}

/**
 * 根据开始/结束时间计算活动状态（与后端口径一致）：
 * - 待开始 pending：startTime 非空且 now < startTime
 * - 已过期 expired：endTime 非空且 now > endTime
 * - 正在进行 ongoing：其余情况（含时间为空的存量活动）
 */
export function getActivityStatus(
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

/**
 * 把日期选择器产出的本地时间字符串 `YYYY-MM-DD HH:mm:ss` 转为 ISO 8601（UTC）。
 * 由于列表/表单展示用 formatDateTime 也是按浏览器本地时区，这里按同样的本地时区解析，
 * 保证「填什么时间就显示什么时间」。空值原样返回 null。
 */
export function toIsoDateTime(value?: string | null): string | null {
  if (!value || !value.trim()) return null
  const date = new Date(value.trim().replace(' ', 'T'))
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

/**
 * ISO 8601 → 日期选择器所需的本地时间字符串 `YYYY-MM-DD HH:mm:ss`。
 * 与 formatDateTime 保持同一时区口径。
 */
function pad(value: number): string {
  return String(value).padStart(2, '0')
}

export function toDateTimeInput(value?: string | null): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

/**
 * 看板「我的活动」数量卡片点击 → 营销活动页路由 query。
 * 传入具体状态带上 activityStatus 筛选，传空串表示查看全部活动。
 */
export function buildMyActivitiesQuery(
  status: ActivityStatus | ''
): { activityStatus?: ActivityStatus } {
  return status ? { activityStatus: status } : {}
}
