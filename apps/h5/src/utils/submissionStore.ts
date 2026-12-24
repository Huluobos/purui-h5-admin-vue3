/**
 * 本地提交记录存储（localStorage）
 *
 * 用途：同一活动下，用户提交后再次扫码进来时，前端可直接跳成功页；
 *       同时为"再次提交"按钮提供清除记录的入口。
 *
 * 存储结构：
 *   key   = `h5:submitted:${activityId}`
 *   value = 成功页用的 summary 对象（由 home/index.vue 提交成功后写入）
 *
 * 注：后端也可以在 GET /entry/activity/:id 响应里返回 alreadySubmitted: true，
 *     前端优先使用后端返回，fallback 到本地记录。
 */

const PREFIX = 'h5:submitted:'

/** 成功页需要的精简信息（和 home/index.vue 里写入的保持对齐） */
export interface StoredSummary {
  activityId: string
  /** 用户 id（entries 表行 id），仅兼容旧记录展示 */
  userId?: number
  /** H5 用户访问凭证（64位随机hex），验光报告解读页鉴权使用 */
  accessToken?: string
  recordId: string
  submittedAt: string
  personCount: number
  companyName: string
  activityName: string
  logoUrl?: string
  /** 批次幂等键，success 页 revoke 时带回 */
  batchRequestId?: string
}

/** 写入：提交成功后调用 */
export function saveSubmitted(activityId: string, summary: StoredSummary): void {
  try {
    localStorage.setItem(PREFIX + activityId, JSON.stringify(summary))
  } catch {
    // localStorage 可能被禁用（无痕 / 隐私模式），静默忽略
  }
}

/**
 * 读取：重新扫码进来时，判断该活动是否已提交过
 * 兼容早期版本存的 summary 没有 userId 的情况，返回时按 recordId 兜底推导。
 */
export function getSubmitted(activityId: string): StoredSummary | null {
  try {
    const raw = localStorage.getItem(PREFIX + activityId)
    if (!raw) return null
    return JSON.parse(raw) as StoredSummary
  } catch {
    return null
  }
}

/**
 * 兜底读取：取本地最近一次提交的 summary（按 storedAt 无关，取最后写入的一条）。
 * 供成功页在 sessionStorage 丢失、又拿不到 activityId 时恢复展示用。
 */
export function getLatestSubmitted(): StoredSummary | null {
  try {
    const keys = Object.keys(localStorage).filter((k) => k.startsWith(PREFIX))
    if (keys.length === 0) return null
    let latest: StoredSummary | null = null
    for (const key of keys) {
      const raw = localStorage.getItem(key)
      if (!raw) continue
      try {
        const parsed = JSON.parse(raw) as StoredSummary
        if (!latest || (parsed.submittedAt || '') > (latest.submittedAt || '')) {
          latest = parsed
        }
      } catch {
        // 跳过损坏的记录
      }
    }
    return latest
  } catch {
    return null
  }
}

/** 清除：用户点击"再次提交"按钮时调用，清掉当前活动的记录 */
export function clearSubmitted(activityId: string): void {
  try {
    localStorage.removeItem(PREFIX + activityId)
  } catch {
    // 静默忽略
  }
}

/** 成功页摘要在 sessionStorage 中的统一 key */
export const SUCCESS_SUMMARY_KEY = 'entry_success_summary'

/**
 * 安全写入成功页摘要。
 * iOS 无痕模式 / 部分 Android WebView 与微信内核会禁用 sessionStorage，
 * 直接 setItem 会抛异常并中断提交后的跳转流程，因此统一兜底静默忽略。
 */
export function saveSessionSummary(summary: unknown): void {
  try {
    sessionStorage.setItem(SUCCESS_SUMMARY_KEY, JSON.stringify(summary))
  } catch {
    // 忽略
  }
}

/** 安全读取成功页摘要 */
export function readSessionSummary<T = unknown>(): T | null {
  try {
    const raw = sessionStorage.getItem(SUCCESS_SUMMARY_KEY)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}
