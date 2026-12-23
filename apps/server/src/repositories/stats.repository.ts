import { pool } from '../db/pool'
import type {
  DistributionItem,
  MarketerStats,
  MyActivityCounts,
  StatsOverview,
  TodayScanStat,
  TrendPoint
} from '../types/domain'
import { applyScope, type DataScope } from '../utils/scope'
import { activityStatusCondition } from './activities.repository'

/**
 * 看板统计数据访问层
 *
 * 统计口径：
 *   - 「今日」「趋势」「当日扫码」均按业务时区的自然日计算；
 *   - 已软删除的记录不计入任何统计；
 *   - 所有统计都受 DataScope 约束：营销人员只统计自己名下的数据，管理员统计全量。
 *
 * 已下线的维度（不再返回）：
 *   - 近 7 天新增（last7Days）：与趋势图信息重复；
 *   - 来源渠道分布（channelDistribution）：渠道筛选已从列表移除，该维度失去意义。
 */

/** 总览统计行 */
type SummaryRow = {
  total: number
  today: number
  latest_submitted_at: Date | null
}

/**
 * 总览统计：累计、今日、最新提交时间
 * @param scope 数据可见范围
 */
async function querySummary(timeZone: string, scope: DataScope): Promise<SummaryRow> {
  const conditions = ['deleted_at IS NULL']
  const params: unknown[] = [timeZone]
  const placeholder = (value: unknown): string => {
    params.push(value)
    return `$${params.length}`
  }
  // 数据可见范围：营销人员只统计自己名下的提交
  applyScope(conditions, scope, 'marketing_user_id', placeholder)

  const { rows } = await pool.query<SummaryRow>(
    `SELECT count(*)::bigint AS total,
            count(*) FILTER (
              WHERE (submitted_at AT TIME ZONE $1)::date = (now() AT TIME ZONE $1)::date
            )::bigint AS today,
            max(submitted_at) AS latest_submitted_at
       FROM entries
      WHERE ${conditions.join(' AND ')}`,
    params
  )
  return rows[0] ?? { total: 0, today: 0, latest_submitted_at: null }
}

/**
 * 近 N 天趋势：无数据的日期补 0
 * @param scope 数据可见范围
 */
async function queryTrend(
  timeZone: string,
  trendDays: number,
  scope: DataScope
): Promise<TrendPoint[]> {
  const conditions = ['e.deleted_at IS NULL']
  const params: unknown[] = [timeZone, trendDays]
  const placeholder = (value: unknown): string => {
    params.push(value)
    return `$${params.length}`
  }
  // 数据可见范围：营销人员只统计自己名下的提交
  applyScope(conditions, scope, 'e.marketing_user_id', placeholder)

  const { rows } = await pool.query<{ date: string; count: number }>(
    `SELECT to_char(days.day::date, 'YYYY-MM-DD') AS date,
            count(e.id)::bigint AS count
       FROM generate_series(
              ((now() AT TIME ZONE $1)::date - ($2::int - 1))::timestamp,
              ((now() AT TIME ZONE $1)::date)::timestamp,
              interval '1 day'
            ) AS days(day)
       LEFT JOIN entries e
         ON ${conditions.join(' AND ')}
        AND (e.submitted_at AT TIME ZONE $1)::date = days.day::date
      GROUP BY days.day
      ORDER BY days.day`,
    params
  )
  return rows.map((row) => ({ date: row.date, count: Number(row.count) }))
}

/**
 * 性别分布：固定返回男 / 女 / 未知三组
 * @param scope 数据可见范围
 */
async function queryGenderDistribution(scope: DataScope): Promise<DistributionItem[]> {
  const conditions = ['deleted_at IS NULL']
  const params: unknown[] = []
  const placeholder = (value: unknown): string => {
    params.push(value)
    return `$${params.length}`
  }
  applyScope(conditions, scope, 'marketing_user_id', placeholder)

  const { rows } = await pool.query<{ gender: number; count: number }>(
    `SELECT gender, count(*)::bigint AS count
       FROM entries
      WHERE ${conditions.join(' AND ')}
      GROUP BY gender`,
    params
  )
  const countByGender = new Map<number, number>()
  for (const row of rows) countByGender.set(row.gender, Number(row.count))
  return [
    { label: '男', value: countByGender.get(1) ?? 0 },
    { label: '女', value: countByGender.get(2) ?? 0 },
    { label: '未知', value: countByGender.get(0) ?? 0 }
  ]
}

/**
 * 已创建活动数量 + 最近一次活动带来的新增提交数
 *
 * 「最近一次活动」= 当前可见范围内按创建时间倒序的第一条活动；
 * 其新增提交数 = 该活动下未删除的提交记录条数。
 *
 * @param scope 数据可见范围
 */
async function queryActivityMetrics(
  scope: DataScope
): Promise<{ activityCount: number; latestActivitySubmissionCount: number }> {
  const conditions = ['a.deleted_at IS NULL']
  const params: unknown[] = []
  const placeholder = (value: unknown): string => {
    params.push(value)
    return `$${params.length}`
  }
  applyScope(conditions, scope, 'a.user_id', placeholder)

  // 活动总数 + 最近一次创建的活动 ID
  const { rows } = await pool.query<{ activity_count: number; latest_activity_id: number | null }>(
    `SELECT count(*)::bigint AS activity_count,
            (array_agg(a.id ORDER BY a.created_at DESC, a.id DESC))[1] AS latest_activity_id
       FROM marketing_activities a
      WHERE ${conditions.join(' AND ')}`,
    params
  )

  const activityCount = Number(rows[0]?.activity_count ?? 0)
  const latestActivityId = rows[0]?.latest_activity_id ?? null
  if (!latestActivityId) {
    return { activityCount, latestActivitySubmissionCount: 0 }
  }

  // 最近一次活动的提交条数
  const { rows: submissionRows } = await pool.query<{ count: number }>(
    `SELECT count(*)::bigint AS count
       FROM entries
      WHERE deleted_at IS NULL AND marketing_activity_id = $1`,
    [latestActivityId]
  )

  return {
    activityCount,
    latestActivitySubmissionCount: Number(submissionRows[0]?.count ?? 0)
  }
}

/**
 * 看板总览：并行查询各组统计，减少串行等待
 * @param scope 数据可见范围
 */
export async function loadStatsOverview(
  timeZone: string,
  trendDays: number,
  scope: DataScope
): Promise<StatsOverview> {
  const [summary, trend, genderDistribution, activityMetrics] = await Promise.all([
    querySummary(timeZone, scope),
    queryTrend(timeZone, trendDays, scope),
    queryGenderDistribution(scope),
    queryActivityMetrics(scope)
  ])

  return {
    total: Number(summary.total),
    today: Number(summary.today),
    latestSubmittedAt: summary.latest_submitted_at
      ? summary.latest_submitted_at.toISOString()
      : '',
    trend,
    genderDistribution,
    activityCount: activityMetrics.activityCount,
    latestActivitySubmissionCount: activityMetrics.latestActivitySubmissionCount
  }
}

/**
 * 当日扫码数量
 * 口径：提交日期为今天且 channel = 'qr'，与列表
 * 「channel=qr + 提交日期=今天」筛选后的 total 完全一致。
 * @param scope 数据可见范围
 */
export async function loadTodayScanStat(timeZone: string, scope: DataScope): Promise<TodayScanStat> {
  const conditions = ['deleted_at IS NULL', "channel = 'qr'"]
  const params: unknown[] = [timeZone]
  const placeholder = (value: unknown): string => {
    params.push(value)
    return `$${params.length}`
  }
  applyScope(conditions, scope, 'marketing_user_id', placeholder)

  const { rows } = await pool.query<{ date: string; count: number }>(
    `SELECT to_char(now() AT TIME ZONE $1, 'YYYY-MM-DD') AS date,
            count(*)::bigint AS count
       FROM entries
      WHERE ${conditions.join(' AND ')}
        AND (submitted_at AT TIME ZONE $1)::date = (now() AT TIME ZONE $1)::date`,
    params
  )
  const row = rows[0]
  return {
    date: row?.date ?? '',
    count: Number(row?.count ?? 0)
  }
}

/**
 * 营销人员维度统计（仅管理员看板使用）
 *
 *   - acquisition：营销人员获客统计（y 轴提交数量，x 轴营销人员名称）；
 *   - activityCount：营销人员活动数量统计（y 轴活动数量，x 轴营销人员名称）。
 *
 * 只统计未删除的记录与未删除的活动；没有任何数据的营销人员不出现。
 */
export async function loadMarketerStats(): Promise<MarketerStats> {
  const { rows: acquisitionRows } = await pool.query<{ name: string; count: number }>(
    `SELECT u.name, count(e.id)::bigint AS count
       FROM users u
       LEFT JOIN entries e
         ON e.marketing_user_id = u.id
        AND e.deleted_at IS NULL
      WHERE u.deleted_at IS NULL
        AND u.is_active = TRUE
      GROUP BY u.id, u.name
      HAVING count(e.id) > 0
      ORDER BY count(e.id) DESC, u.name ASC`
  )

  const { rows: activityRows } = await pool.query<{ name: string; count: number }>(
    `SELECT u.name, count(a.id)::bigint AS count
       FROM users u
       LEFT JOIN marketing_activities a
         ON a.user_id = u.id
        AND a.deleted_at IS NULL
      WHERE u.deleted_at IS NULL
        AND u.is_active = TRUE
      GROUP BY u.id, u.name
      HAVING count(a.id) > 0
      ORDER BY count(a.id) DESC, u.name ASC`
  )

  return {
    acquisition: acquisitionRows.map((row) => ({ label: row.name, value: Number(row.count) })),
    activityCount: activityRows.map((row) => ({ label: row.name, value: Number(row.count) }))
  }
}

/**
 * 看板「我的活动」数量统计（总数量 + 待开始 / 已过期 / 正在进行）
 *
 * 口径与活动列表的状态筛选完全一致：
 *   - 只统计未软删除的活动；
 *   - 三种状态使用 activityStatusCondition 生成条件，互斥且之和等于 total；
 *   - 受 DataScope 约束：营销人员仅统计自己名下的活动。
 * @param scope 数据可见范围
 */
export async function loadMyActivityCounts(scope: DataScope): Promise<MyActivityCounts> {
  const conditions = ['a.deleted_at IS NULL']
  const params: unknown[] = []
  const placeholder = (value: unknown): string => {
    params.push(value)
    return `$${params.length}`
  }
  applyScope(conditions, scope, 'a.user_id', placeholder)

  const { rows } = await pool.query<{
    total: number
    pending: number
    expired: number
    ongoing: number
  }>(
    `SELECT count(*)::bigint AS total,
            count(*) FILTER (WHERE ${activityStatusCondition('pending')})::bigint AS pending,
            count(*) FILTER (WHERE ${activityStatusCondition('expired')})::bigint AS expired,
            count(*) FILTER (WHERE ${activityStatusCondition('ongoing')})::bigint AS ongoing
       FROM marketing_activities a
      WHERE ${conditions.join(' AND ')}`,
    params
  )
  const row = rows[0]
  return {
    total: Number(row?.total ?? 0),
    pending: Number(row?.pending ?? 0),
    expired: Number(row?.expired ?? 0),
    ongoing: Number(row?.ongoing ?? 0)
  }
}
