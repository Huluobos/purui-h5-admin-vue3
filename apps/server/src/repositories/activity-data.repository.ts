import { pool } from '../db/pool'
import type {
  ActivityDataAnalysis,
  ActivityDataRecord,
  DistributionItem,
  GenderCode
} from '../types/domain'

/**
 * 活动数据码统计的数据访问层（H5 /data 页面使用）
 *
 * 与看板统计的区别：
 *   - 看板按登录角色（DataScope）限定可见范围；
 *   - 数据码是公开二维码，客户无需登录，但必须持有数据码链接中携带的
 *     data_token（不可猜测的随机凭证），按 activityId + data_token 双重校验，
 *     杜绝通过自增 activityId 遍历他人获客数据（姓名/手机号）。
 *
 * 统计口径：
 *   - 只统计未删除（deleted_at IS NULL）的提交记录；
 *   - total = 该活动下所有 entry 记录数（家长 + 孩子各计 1）；
 *   - parentCount / childCount = 按 is_child 拆分；
 *   - 是否展示家长/孩子维度由活动是否配置孩子列表组件（component_id = 10）决定。
 */

/** 活动元信息查询行（仅取对外可展示字段，不含营销人员等内部信息） */
interface ActivityMetaRow {
  id: number
  name: string
  company_name: string
  /** 合作企业 logo（对外展示），宣发 logo_url 不再对外返回 */
  company_logo_url: string
  /** 活动时间（活动创建时间） */
  created_at: Date
}

/** 获客汇总行 */
interface SummaryRow {
  total: number
  parent_count: number
  child_count: number
}

/** 性别分布查询行 */
interface GenderRow {
  gender: number
  count: number
}

/** 获客列表查询行 */
interface RecordRow {
  name: string
  mobile: string
  gender: number
  age: number | null
  is_child: boolean
  submitted_at: Date
}

/**
 * 读取单场活动的获客数据分析
 *
 * @param activityId 营销活动 ID（数字）
 * @param dataToken  数据码链接携带的访问凭证（与活动 data_token 列比对）
 * @returns 分析结果；活动不存在、已删除或凭证不匹配时返回 null
 */
export async function loadActivityData(
  activityId: number,
  dataToken: string
): Promise<ActivityDataAnalysis | null> {
  // 1) 活动元信息（必须未删除且 data_token 匹配）
  //    只 SELECT 对外可展示字段：活动名、合作企业名、合作企业 logo、活动时间。
  //    刻意不返回 logo_url（宣发 logo）、user_id（营销人员）、data_token 等内部字段。
  const metaResult = await pool.query<ActivityMetaRow>(
    `SELECT id, name, company_name, company_logo_url, created_at
       FROM marketing_activities
      WHERE id = $1 AND data_token = $2 AND deleted_at IS NULL
      LIMIT 1`,
    [activityId, dataToken]
  )
  const meta = metaResult.rows[0]
  if (!meta) return null

  // 2) 活动是否配置孩子列表组件（component_id = 10）
  const fieldResult = await pool.query<{ exists: boolean }>(
    `SELECT EXISTS(
        SELECT 1 FROM marketing_activity_fields
         WHERE activity_id = $1 AND component_id = 10 AND deleted_at IS NULL
      ) AS exists`,
    [activityId]
  )
  const hasChildren = fieldResult.rows[0]?.exists ?? false

  // 3) 汇总 + 性别分布 + 获客列表（互不依赖，并行查询）
  const [summaryResult, genderResult, recordsResult] = await Promise.all([
    pool.query<SummaryRow>(
      `SELECT count(*)::bigint AS total,
              count(*) FILTER (WHERE NOT is_child)::bigint AS parent_count,
              count(*) FILTER (WHERE is_child)::bigint AS child_count
         FROM entries
        WHERE marketing_activity_id = $1 AND deleted_at IS NULL`,
      [activityId]
    ),
    pool.query<GenderRow>(
      `SELECT gender, count(*)::bigint AS count
         FROM entries
        WHERE marketing_activity_id = $1 AND deleted_at IS NULL
        GROUP BY gender`,
      [activityId]
    ),
    // 获客列表：只 SELECT 用户填写的字段（姓名/手机号/性别/年龄）、提交时间与孩子标记。
    // 严禁取 id / marketing_user_id / marketing_activity_id / request_id 等内部 ID 字段，
    // 避免通过公开数据码泄露给合作企业。
    pool.query<RecordRow>(
      `SELECT name, mobile, gender, age, is_child, submitted_at
         FROM entries
        WHERE marketing_activity_id = $1 AND deleted_at IS NULL
        ORDER BY submitted_at DESC, id DESC`,
      [activityId]
    )
  ])

  const summary = summaryResult.rows[0] ?? { total: 0, parent_count: 0, child_count: 0 }

  // 性别分布固定返回男 / 女 / 未知三组（与看板口径一致）
  const countByGender = new Map<number, number>()
  for (const row of genderResult.rows) countByGender.set(row.gender, Number(row.count))
  const genderDistribution: DistributionItem[] = [
    { label: '男', value: countByGender.get(1) ?? 0 },
    { label: '女', value: countByGender.get(2) ?? 0 },
    { label: '未知', value: countByGender.get(0) ?? 0 }
  ]

  const records: ActivityDataRecord[] = recordsResult.rows.map((row) => ({
    name: row.name,
    mobile: row.mobile,
    gender: row.gender as GenderCode,
    age: row.age,
    isChild: row.is_child,
    submittedAt: row.submitted_at.toISOString()
  }))

  return {
    activityId: String(meta.id),
    activityName: meta.name,
    companyName: meta.company_name,
    // 合作企业 logo（对外展示），不再返回宣发 logo
    companyLogoUrl: meta.company_logo_url,
    // 活动时间：活动创建时间（ISO 8601）
    activityTime: meta.created_at.toISOString(),
    hasChildren,
    total: Number(summary.total),
    parentCount: Number(summary.parent_count),
    childCount: Number(summary.child_count),
    genderDistribution,
    records
  }
}
