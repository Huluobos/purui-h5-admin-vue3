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

/** 读取：重新扫码进来时，判断该活动是否已提交过 */
export function getSubmitted(activityId: string): StoredSummary | null {
  try {
    const raw = localStorage.getItem(PREFIX + activityId)
    if (!raw) return null
    return JSON.parse(raw) as StoredSummary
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
