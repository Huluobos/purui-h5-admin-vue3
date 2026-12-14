import { pool } from '../db/pool'
import type { DistributionItem, StatsOverview, TodayScanStat, TrendPoint } from '../types/domain'
import { formatChannelLabel } from '../utils/channel'

/**
 * 看板统计数据访问层
 * 统计口径：
 *   - 「今日」「近 7 天」「趋势」「当日扫码」均按业务时区的自然日计算；
 *   - 已软删除的记录不计入任何统计；
 *   - 渠道分布按渠道中文名聚合，未收录渠道原样展示。
 */

type SummaryRow = {
  total: number
  today: number
  last_7_days: number
  latest_submitted_at: Date | null
}

/** 总览统计：累计、今日、近 7 天、最新提交时间 */
async function querySummary(timeZone: string): Promise<SummaryRow> {
  const { rows } = await pool.query<SummaryRow>(
    `SELECT count(*)::bigint AS total,
            count(*) FILTER (
              WHERE (submitted_at AT TIME ZONE $1)::date = (now() AT TIME ZONE $1)::date
            )::bigint AS today,
            count(*) FILTER (
              WHERE (submitted_at AT TIME ZONE $1)::date >= (now() AT TIME ZONE $1)::date - 6
            )::bigint AS last_7_days,
            max(submitted_at) AS latest_submitted_at
       FROM entries
      WHERE deleted_at IS NULL`,
    [timeZone]
  )
  return (
    rows[0] ?? { total: 0, today: 0, last_7_days: 0, latest_submitted_at: null }
  )
}

/** 近 N 天趋势：无数据的日期补 0 */
async function queryTrend(timeZone: string, trendDays: number): Promise<TrendPoint[]> {
  const { rows } = await pool.query<{ date: string; count: number }>(
    `SELECT to_char(days.day::date, 'YYYY-MM-DD') AS date,
            count(e.id)::bigint AS count
       FROM generate_series(
              ((now() AT TIME ZONE $1)::date - ($2::int - 1))::timestamp,
              ((now() AT TIME ZONE $1)::date)::timestamp,
              interval '1 day'
            ) AS days(day)
       LEFT JOIN entries e
         ON e.deleted_at IS NULL
        AND (e.submitted_at AT TIME ZONE $1)::date = days.day::date
      GROUP BY days.day
      ORDER BY days.day`,
    [timeZone, trendDays]
  )
  return rows.map((row) => ({ date: row.date, count: Number(row.count) }))
}

/** 性别分布：固定返回男 / 女 / 未知三组 */
async function queryGenderDistribution(): Promise<DistributionItem[]> {
  const { rows } = await pool.query<{ gender: number; count: number }>(
    `SELECT gender, count(*)::bigint AS count
       FROM entries
      WHERE deleted_at IS NULL
      GROUP BY gender`
  )
  const countByGender = new Map<number, number>()
  for (const row of rows) countByGender.set(row.gender, Number(row.count))
  return [
    { label: '男', value: countByGender.get(1) ?? 0 },
    { label: '女', value: countByGender.get(2) ?? 0 },
    { label: '未知', value: countByGender.get(0) ?? 0 }
  ]
}

/** 渠道分布：按中文名聚合，数量倒序 */
async function queryChannelDistribution(): Promise<DistributionItem[]> {
  const { rows } = await pool.query<{ channel: string; count: number }>(
    `SELECT channel, count(*)::bigint AS count
       FROM entries
      WHERE deleted_at IS NULL
      GROUP BY channel`
  )
  return rows
    .map((row) => ({ label: formatChannelLabel(row.channel), value: Number(row.count) }))
    .sort((a, b) => b.value - a.value)
}

/** 看板总览：并行查询四组统计，减少串行等待 */
export async function loadStatsOverview(timeZone: string, trendDays: number): Promise<StatsOverview> {
  const [summary, trend, genderDistribution, channelDistribution] = await Promise.all([
    querySummary(timeZone),
    queryTrend(timeZone, trendDays),
    queryGenderDistribution(),
    queryChannelDistribution()
  ])

  return {
    total: Number(summary.total),
    today: Number(summary.today),
    last7Days: Number(summary.last_7_days),
    latestSubmittedAt: summary.latest_submitted_at
      ? summary.latest_submitted_at.toISOString()
      : '',
    trend,
    genderDistribution,
    channelDistribution
  }
}

/**
 * 当日扫码数量
 * 口径：提交日期为今天且 channel = 'qr'，与列表
 * 「channel=qr + 提交日期=今天」筛选后的 total 完全一致。
 */
export async function loadTodayScanStat(timeZone: string): Promise<TodayScanStat> {
  const { rows } = await pool.query<{ date: string; count: number }>(
    `SELECT to_char(now() AT TIME ZONE $1, 'YYYY-MM-DD') AS date,
            count(*)::bigint AS count
       FROM entries
      WHERE deleted_at IS NULL
        AND channel = 'qr'
        AND (submitted_at AT TIME ZONE $1)::date = (now() AT TIME ZONE $1)::date`,
    [timeZone]
  )
  const row = rows[0]
  return {
    date: row?.date ?? '',
    count: Number(row?.count ?? 0)
  }
}
