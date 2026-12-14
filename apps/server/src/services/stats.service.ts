import { env } from '../config/env'
import { loadStatsOverview, loadTodayScanStat } from '../repositories/stats.repository'
import type { StatsOverview, TodayScanStat } from '../types/domain'

/**
 * 看板统计服务
 * 时区与趋势天数统一取自环境变量，保证「今日」「近 7 天」口径与业务一致。
 */

/** 看板总览 */
export function getStatsOverview(): Promise<StatsOverview> {
  return loadStatsOverview(env.appTimezone, env.trendDays)
}

/** 当日扫码数量 */
export function getTodayScanStat(): Promise<TodayScanStat> {
  return loadTodayScanStat(env.appTimezone)
}
