/**
 * 渠道与性别的展示字典
 * 与 apps/admin/src/config/index.ts 的 CHANNEL_LABELS、GENDER_OPTIONS 保持同步，
 * 后端新增渠道时需同步两个前端字典。
 */

/** 渠道编码 → 中文名（未收录的编码原样返回，便于发现新增渠道） */
export const CHANNEL_LABELS: Record<string, string> = {
  qr: '扫码',
  menu: '公众号菜单',
  link: '链接分享',
  sms: '短信链接',
  other: '其他'
}

/** 渠道编码转中文名 */
export function formatChannelLabel(channel: string): string {
  return CHANNEL_LABELS[channel] ?? channel
}

/** 性别编码转中文名 */
export function formatGenderLabel(gender: number): string {
  if (gender === 1) return '男'
  if (gender === 2) return '女'
  return '未知'
}
