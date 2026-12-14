/**
 * 按指定时区格式化时间
 * 统计口径（今日、近 7 天、趋势、当日扫码）统一使用业务时区，避免服务器 UTC 时区导致「差 8 小时」。
 */

interface ZonedParts {
  year: string
  month: string
  day: string
  hour: string
  minute: string
  second: string
}

/** 取出某一时刻在指定时区下的年月日时分秒 */
function getZonedParts(date: Date, timeZone: string): ZonedParts {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  })
  const map: Record<string, string> = {}
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') map[part.type] = part.value
  }
  return {
    year: map.year ?? '1970',
    month: map.month ?? '01',
    day: map.day ?? '01',
    hour: map.hour ?? '00',
    minute: map.minute ?? '00',
    second: map.second ?? '00'
  }
}

/** 日期键：YYYY-MM-DD（业务时区） */
export function formatDateKey(date: Date, timeZone: string): string {
  const parts = getZonedParts(date, timeZone)
  return `${parts.year}-${parts.month}-${parts.day}`
}

/** 文件名用时间戳：YYYYMMDD_HHmm（业务时区） */
export function formatCompactTimestamp(date: Date, timeZone: string): string {
  const parts = getZonedParts(date, timeZone)
  return `${parts.year}${parts.month}${parts.day}_${parts.hour}${parts.minute}`
}

/** 导出用时间：YYYY-MM-DD HH:mm:ss（业务时区） */
export function formatDateTime(date: Date, timeZone: string): string {
  const parts = getZonedParts(date, timeZone)
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`
}
