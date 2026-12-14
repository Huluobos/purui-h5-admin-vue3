/**
 * 全局应用配置
 * 所有可变参数统一在此集中，避免业务代码中出现硬编码。
 */

const env = import.meta.env

export const appConfig = {
  /** 系统标题 */
  title: env.VITE_APP_TITLE || '普瑞后台管理系统',
  /** 接口基础路径（与项目1共用同一套后端服务） */
  apiBase: env.VITE_API_BASE || '/api',
  /** 是否启用本地模拟数据（后端未就绪时可完整演示） */
  useMock: env.VITE_USE_MOCK === 'true',
  /** 列表默认每页条数 */
  defaultPageSize: 20,
  /** 数据看板趋势图展示天数 */
  trendDays: 14
} as const

/** localStorage 键名统一管理，避免散落各处导致清理不干净 */
export const STORAGE_KEYS = {
  token: 'p2:token',
  user: 'p2:user'
} as const

/** 性别筛选项（枚举值与项目1 GenderCode 完全一致） */
export const GENDER_OPTIONS = [
  { label: '男', value: 1 },
  { label: '女', value: 2 },
  { label: '未知', value: 0 }
] as const

/**
 * 来源渠道字典
 * qr（扫码）、menu（公众号菜单）为项目1约定的值，其余值做兜底展示，
 * 后端新增渠道时只需在此补充中文名即可。
 */
export const CHANNEL_LABELS: Record<string, string> = {
  qr: '扫码',
  menu: '公众号菜单',
  link: '链接分享',
  sms: '短信链接',
  other: '其他'
}

/** 渠道筛选项 */
export const CHANNEL_OPTIONS = [
  { label: '扫码', value: 'qr' },
  { label: '公众号菜单', value: 'menu' },
  { label: '链接分享', value: 'link' },
  { label: '短信链接', value: 'sms' },
  { label: '其他', value: 'other' }
] as const
