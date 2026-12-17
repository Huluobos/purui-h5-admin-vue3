import { env } from '../config/env'
import {
  loadMarketerStats,
  loadStatsOverview,
  loadTodayScanStat
} from '../repositories/stats.repository'
import type { AdminUser, MarketerStats, StatsOverview, TodayScanStat } from '../types/domain'
import { resolveScope } from '../utils/scope'

/**
 * 看板统计服务
 *
 * 时区与趋势天数统一取自环境变量，保证「今日」「趋势」口径与业务一致。
 * 数据可见范围由登录角色决定（营销人员只看自己、管理员看全量），
 * 全部通过 resolveScope 传给仓储层，服务层不做二次过滤。
 */

/** 看板总览（按登录角色限定可见范围） */
export function getStatsOverview(admin: AdminUser | undefined): Promise<StatsOverview> {
  return loadStatsOverview(env.appTimezone, env.trendDays, resolveScope(admin))
}

/** 当日扫码数量（按登录角色限定可见范围） */
export function getTodayScanStat(admin: AdminUser | undefined): Promise<TodayScanStat> {
  return loadTodayScanStat(env.appTimezone, resolveScope(admin))
}

/**
 * 营销人员维度统计
 * 仅管理员可访问（由路由层的 requireAdmin 保证），返回全量数据。
 */
export function getMarketerStats(): Promise<MarketerStats> {
  return loadMarketerStats()
}
