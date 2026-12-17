/**
 * 全局应用配置
 * 所有可变参数统一在此集中，避免业务代码中出现硬编码。
 */

import type { ComponentDictItem, ComponentId } from '@/types/marketing'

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

/**
 * 宣发 Logo 默认值
 * 与 H5 端 apps/h5/src/config/index.ts 的 appConfig.logo 保持一致，
 * H5 渲染时优先用活动专属 logo，为空则回退到这个默认值。
 * 后台创建活动时把它作为 logo 输入框的默认值，减少每次手工填写。
 */
export const DEFAULT_LOGO_URL = 'https://cdn.shoppingm.cn/live//pr/logo/ccprykyy-logo.webp'

/** localStorage 键名统一管理，避免散落各处导致清理不干净 */
export const STORAGE_KEYS = {
  token: 'p2:token',
  user: 'p2:user'
} as const

/** 性别筛选项（枚举值与项目1 GenderCode 完全一致） */
export const GENDER_OPTIONS = [
  { label: '未知', value: 0 },
  { label: '男', value: 1 },
  { label: '女', value: 2 }
] as const

/**
 * 来源渠道字典
 * qr（扫码）、menu（公众号菜单）为项目1约定的值，其余值做兜底展示，
 * 后端新增渠道时只需在此补充中文名即可。
 *
 * 说明：渠道筛选已从提交记录列表下线，本字典仅用于记录详情与 CSV 导出展示。
 */
export const CHANNEL_LABELS: Record<string, string> = {
  qr: '扫码',
  menu: '公众号菜单',
  link: '链接分享',
  sms: '短信链接',
  other: '其他'
}

// ===========================================================================
// 组件字典（营销活动表单配置用）
// 与后端 apps/server/src/types/domain.ts 保持一致，前后端共用同一套字典。
// ===========================================================================

/** 固定 9 种组件字典 ID（后端固定枚举：1-8 + 10） */
export const COMPONENT_IDS: ComponentId[] = [1, 2, 3, 4, 5, 6, 7, 8, 10]

/** 组件字典（按 componentId 查询） */
export const COMPONENT_DICT: Record<ComponentId, ComponentDictItem> = {
  1: { id: 1, label: '姓名', field: 'parent_name' },
  2: { id: 2, label: '家长姓名', field: 'parent_name' },
  3: { id: 3, label: '手机号', field: 'parent_mobile' },
  4: { id: 4, label: '家长手机号', field: 'parent_mobile' },
  5: { id: 5, label: '年龄', field: 'parent_age' },
  6: { id: 6, label: '家长年龄', field: 'parent_age' },
  7: { id: 7, label: '性别', field: 'parent_gender' },
  8: { id: 8, label: '家长性别', field: 'parent_gender' },
  10: { id: 10, label: '孩子列表', field: 'children' }
} as const

/**
 * 组件字典按顺序展开（用于 checkbox 组）
 * 顺序与后端 COMPONENT_IDS 数组一致，便于 H5 端按此顺序渲染表单。
 */
export const COMPONENT_OPTIONS = COMPONENT_IDS.map((id) => COMPONENT_DICT[id])

/**
 * 从 localStorage 读取的"上次选择的营销人员"键
 * 营销活动创建表单默认回填此用户，减少重复选择操作。
 */
export const LAST_SELECTED_USER_KEY = 'p2:last-selected-user'
