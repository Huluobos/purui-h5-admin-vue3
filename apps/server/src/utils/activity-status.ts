import { env } from '../config/env'
import { formatDateTime } from './date'

/** 活动状态枚举（与后台/H5 约定一致） */
export type ActivityStatus = 'ongoing' | 'pending' | 'expired'

/** 活动状态中文名 */
export const ACTIVITY_STATUS_LABELS: Record<ActivityStatus, string> = {
  ongoing: '正在进行',
  pending: '待开始',
  expired: '已过期'
}

/**
 * 按开始/结束时间计算活动状态。
 * - start/end 为 ISO 8601 字符串或 null/undefined；
 * - 任一时间为空表示不设该侧限制，存量活动（均为空）恒为 ongoing；
 * - 以服务端 now() 为准，避免客户端时钟偏差。
 */
export function resolveActivityStatus(
  startTime: string | null | undefined,
  endTime: string | null | undefined,
  now: Date = new Date()
): ActivityStatus {
  const nowMs = now.getTime()
  if (endTime) {
    const endMs = Date.parse(endTime)
    if (!Number.isNaN(endMs) && nowMs > endMs) return 'expired'
  }
  if (startTime) {
    const startMs = Date.parse(startTime)
    if (!Number.isNaN(startMs) && nowMs < startMs) return 'pending'
  }
  return 'ongoing'
}

/**
 * 把前端传入的活动时间解析为 UTC ISO 字符串。
 * - 接受 `YYYY-MM-DD HH:mm:ss`（按业务时区 APP_TIMEZONE 解释，默认 Asia/Shanghai）；
 * - 也接受带时区偏移的 ISO 8601 字符串；
 * - 非法返回 null，由上层 zod 校验报错。
 */
export function parseActivityTime(value: string | null | undefined): string | null {
  if (value === null || value === undefined || value.trim() === '') return null
  const text = value.trim()

  // 无时区偏移的本地时间：按业务时区补齐 +08:00（APP_TIMEZONE 默认 Asia/Shanghai）
  const localMatch = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/.exec(text)
  const normalized = localMatch ? `${localMatch[1]}T${localMatch[2]}+08:00` : text
  const ms = Date.parse(normalized)
  if (Number.isNaN(ms)) return null
  // 防呆：仅接受完整日期时间，不接受纯日期或纯数字
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(normalized)) return null
  return new Date(ms).toISOString()
}

/** 把 Date 格式化为业务时区的 YYYY-MM-DD HH:mm:ss（供提示文案与日志使用） */
export function formatActivityTime(date: Date): string {
  return formatDateTime(date, env.appTimezone)
}
