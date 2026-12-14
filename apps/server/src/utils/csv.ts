/**
 * CSV 生成工具
 * - 文件带 UTF-8 BOM，避免 Excel 打开中文乱码；
 * - 按 CSV 规范转义引号、逗号与换行；
 * - 对以 = + - @ 开头的内容加前导单引号，防止公式注入。
 */

/** UTF-8 BOM */
const BOM = '\uFEFF'

/** 单个单元格转义 */
function escapeCell(value: string): string {
  let text = value ?? ''
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`
  }
  if (/[",\n\r]/.test(text)) {
    text = `"${text.replace(/"/g, '""')}"`
  }
  return text
}

/**
 * 生成 CSV 文本
 * @param headers 表头
 * @param rows 数据行（与表头顺序一致）
 */
export function buildCsv(headers: string[], rows: string[][]): string {
  const lines = [headers.map(escapeCell).join(','), ...rows.map((row) => row.map(escapeCell).join(','))]
  return `${BOM}${lines.join('\r\n')}\r\n`
}
