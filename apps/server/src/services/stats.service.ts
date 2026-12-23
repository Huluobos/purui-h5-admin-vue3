import { env } from '../config/env'
import { listActivitiesPagedByStatus } from '../repositories/activities.repository'
import {
  loadMarketerStats,
  loadMyActivityCounts,
  loadStatsOverview,
  loadTodayScanStat
} from '../repositories/stats.repository'
import type {
  ActivityListItem,
  AdminUser,
  MarketerStats,
  MyActivityCounts,
  PageResult,
  StatsOverview,
  TodayScanStat
} from '../types/domain'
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

/** 看板「我的活动」数量统计（按登录账号的数据可见范围） */
export function getMyActivityCounts(admin: AdminUser | undefined): Promise<MyActivityCounts> {
  return loadMyActivityCounts(resolveScope(admin))
}

/** 看板管理员活动列表（待开始 / 正在进行，按开始时间距当前远近排序、分页） */
export function getActivityStatusList(
  status: 'pending' | 'ongoing',
  page: number,
  pageSize: number
): Promise<PageResult<ActivityListItem>> {
  return listActivitiesPagedByStatus(status, page, pageSize)
}
