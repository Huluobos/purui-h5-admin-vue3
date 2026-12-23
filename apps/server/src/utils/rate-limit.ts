/**
 * 进程内滑动窗口限流（单实例部署，无需 Redis）
 *
 * 用于保护公开且消耗第三方额度的接口（如百度高精度 OCR），
 * 超限返回 42901（HTTP 429）。重启后计数清零，适合轻量部署。
 */

interface RateBucket {
  count: number
  /** 窗口结束时间戳（ms） */
  resetAt: number
}

const buckets = new Map<string, RateBucket>()
let lastSweepAt = 0

/** 清理已过期桶，防止长时间运行内存无限增长 */
function sweepExpired(now: number): void {
  if (now - lastSweepAt < 60_000 && buckets.size < 10_000) return
  for (const [key, bucket] of buckets) {
    if (now >= bucket.resetAt) buckets.delete(key)
  }
  // 极端情况下（大量不同 IP 涌入）仍超上限时，清空最旧的一半桶
  if (buckets.size >= 10_000) {
    const excess = Math.ceil(buckets.size / 2)
    let removed = 0
    for (const key of buckets.keys()) {
      buckets.delete(key)
      if (++removed >= excess) break
    }
  }
  lastSweepAt = now
}

/**
 * 消费一次配额
 *
 * @param key      限流维度（如 `ocr:ip:1.2.3.4` / `ocr:token:xxx`）
 * @param limit    窗口内最大次数
 * @param windowMs 窗口长度（ms）
 * @returns allowed 是否放行；retryAfterSec 距离窗口重置的秒数
 */
export function consumeRateLimit(
  key: string,
  limit: number,
  windowMs: number
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now()
  sweepExpired(now)

  const bucket = buckets.get(key)
  if (!bucket || now >= bucket.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + windowMs })
    return { allowed: true, retryAfterSec: 0 }
  }
  if (bucket.count >= limit) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) }
  }
  bucket.count += 1
  return { allowed: true, retryAfterSec: 0 }
}
