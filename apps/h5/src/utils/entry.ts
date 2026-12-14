/**
 * 扫码入口相关工具
 */

/** 默认来源渠道 */
export const DEFAULT_CHANNEL = 'qr'

/** 入口来源信息 */
export interface EntrySource {
  /** 渠道：qr 扫码 / menu 菜单入口 / link 分享链接 */
  channel: string
  /** 二维码场景值：区分投放点位，后台可按此维度统计 */
  scene: string
}

/**
 * 读取入口来源参数
 * 兼容两种传参方式：
 * 1. hash 路由内 query：#/entry?scene=xxx（路由 query）
 * 2. hash 之前的 query：/?scene=xxx#/entry（location.search）
 * @param routeQuery 当前路由的 query 对象
 */
export function readEntrySource(routeQuery: Record<string, unknown> = {}): EntrySource {
  const search = new URLSearchParams(window.location.search)
  const pick = (key: string): string => {
    const fromRoute = routeQuery[key]
    if (typeof fromRoute === 'string' && fromRoute) return fromRoute
    return search.get(key) || ''
  }
  return {
    channel: pick('channel') || DEFAULT_CHANNEL,
    scene: pick('scene')
  }
}

/** 生成提交幂等键（时间戳 + 随机串，长度可控且无需依赖 uuid 库） */
export function createRequestId(): string {
  const random = Math.random().toString(36).slice(2, 10)
  return `req_${Date.now().toString(36)}_${random}`
}

/** 手机号格式校验 */
export function isValidMobile(value: string): boolean {
  return /^1[3-9]\d{9}$/.test(value)
}
