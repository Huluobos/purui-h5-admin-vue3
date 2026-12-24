import type { ActivityDataRecord } from '@/types/entry'
import { formatGenderLabel } from '@/types/entry'

/**
 * H5 活动数据码 CSV 导出工具
 *
 * 把获客列表导出为 CSV（含 UTF-8 BOM，避免 Excel 打开中文乱码），
 * 供合作企业在手机上「一键导出」本场活动数据。
 * 与后台 utils/csv.ts 保持同样的转义与公式注入防护规则。
 *
 * 脱敏原则（对外导出）：只输出「用户填写信息 + 提交时间 + 身份」白名单字段。
 * 严禁加入任何内部字段：记录 ID、活动 ID、营销人员 ID / 姓名、场景值、requestId 等。
 * 即便后端接口将来扩展了字段，这里也按白名单显式取值，不会被动泄露。
 */

/** 转义单个单元格（含 Excel 公式注入防护） */
function escapeCsvCell(value: string): string {
  const text = value ?? ''
  // 以 = + - @ 开头的内容会被 Excel 当作公式执行，前置单引号规避
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text
  return `"${safe.replace(/"/g, '""')}"`
}

/** 时间戳（ISO 8601）→ 本地可读字符串 YYYY-MM-DD HH:mm */
function formatSubmittedAt(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** 列表表头：是否含「身份」列由 hasChildren 决定 */
function buildHeaders(hasChildren: boolean): string[] {
  const base = ['序号', '姓名', '手机号', '性别', '年龄', '提交时间']
  return hasChildren ? [...base, '身份'] : base
}

/**
 * 根据获客记录生成 CSV Blob
 * @param records 获客列表（后端已按提交时间倒序）
 * @param hasChildren 活动是否配置孩子列表，决定是否导出「身份」列
 */
export function buildActivityDataCsv(records: ActivityDataRecord[], hasChildren: boolean): Blob {
  const lines = [buildHeaders(hasChildren).join(',')]
  records.forEach((record, index) => {
    const cells = [
      String(index + 1),
      record.name,
      record.mobile,
      formatGenderLabel(record.gender),
      record.age === null || record.age === undefined ? '' : String(record.age),
      formatSubmittedAt(record.submittedAt)
    ]
    if (hasChildren) cells.push(record.isChild ? '孩子' : '家长')
    lines.push(cells.map(escapeCsvCell).join(','))
  })
  return new Blob([`\ufeff${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' })
}

/** 默认文件名：活动获客数据_活动ID_时间戳.csv */
export function defaultDataFilename(activityId: string): string {
  const now = new Date()
  const pad = (n: number): string => String(n).padStart(2, '0')
  const date = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`
  const time = `${pad(now.getHours())}${pad(now.getMinutes())}`
  return `活动获客数据_${activityId}_${date}_${time}.csv`
}

/** 触发浏览器下载 CSV */
export function downloadCsv(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  // 立即 revoke 会导致部分 Android WebView / iOS 内核在下载开始前丢失 blob
  window.setTimeout(() => URL.revokeObjectURL(url), 3000)
}
