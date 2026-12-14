import { CHANNEL_LABELS } from '@/config'
import type { GenderCode } from '@/types/submission'

/** 数字补零，保证日期时间宽度一致 */
function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/**
 * ISO 时间字符串 -> 本地时区 YYYY-MM-DD HH:mm:ss
 * 后端统一返回 ISO 8601（UTC），展示时转成用户本地时间，避免出现「差 8 小时」的疑问。
 */
export function formatDateTime(value?: string): string {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

/**
 * 手机号脱敏：138****8000
 * 列表页默认脱敏，详情页展示完整号码，降低敏感信息泄露风险。
 */
export function maskPhone(mobile?: string): string {
  if (!mobile) return '-'
  return mobile.length === 11 ? `${mobile.slice(0, 3)}****${mobile.slice(7)}` : mobile
}

/** 性别编码转中文 */
export function formatGender(gender: GenderCode): string {
  if (gender === 1) return '男'
  if (gender === 2) return '女'
  return '未知'
}

/** 渠道编码转中文，未收录的编码原样展示，便于发现后端新增渠道 */
export function formatChannel(channel?: string): string {
  if (!channel) return '未知'
  return CHANNEL_LABELS[channel] ?? channel
}

/** 日期键（YYYY-MM-DD，本地时区），用于按天分组统计 */
export function toDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
