import type { SubmissionRecord } from '@/types/submission'
import { formatChannel, formatDateTime, formatGender, toDateKey } from './format'

/**
 * CSV 导出工具
 * 说明：表格中的用户输入内容可能包含逗号、引号、换行，必须按 CSV 规范转义；
 * 同时防范 CSV 公式注入（以 = + - @ 开头的内容会被 Excel 当作公式执行）。
 */

/** CSV 表头：顺序与 buildSubmissionCsv 中的字段顺序严格对应 */
const CSV_HEADERS = ['记录ID', '姓名', '手机号', '性别', '年龄', '来源渠道', '场景值', '提交时间']

/** 转义单个单元格 */
function escapeCsvCell(value: string): string {
  const text = value ?? ''
  // 公式注入防护：Excel 会执行以 = + - @ 开头的单元格内容
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text
  return `"${safe.replace(/"/g, '""')}"`
}

/** 根据记录列表生成 CSV 文件（含 UTF-8 BOM，避免 Excel 打开中文乱码） */
export function buildSubmissionCsv(records: SubmissionRecord[]): Blob {
  const lines = [CSV_HEADERS.join(',')]
  for (const record of records) {
    lines.push(
      [
        record.recordId,
        record.name,
        record.mobile,
        formatGender(record.gender),
        // 年龄为非必填项，未填写时导出空单元格而不是 undefined
        record.age === undefined ? '' : String(record.age),
        formatChannel(record.channel),
        record.scene,
        formatDateTime(record.submittedAt)
      ]
        .map(escapeCsvCell)
        .join(',')
    )
  }
  return new Blob([`\ufeff${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' })
}

/** 默认导出文件名：提交记录_20261214_1030.csv */
export function defaultExportFilename(): string {
  const now = new Date()
  const date = toDateKey(now).replace(/-/g, '')
  const time = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`
  return `提交记录_${date}_${time}.csv`
}

/** 触发浏览器下载 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  // 释放内存，避免大文件导出后残留
  URL.revokeObjectURL(url)
}
