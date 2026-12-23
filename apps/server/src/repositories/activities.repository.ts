import type { PoolClient } from 'pg'
import { pool, withTransaction } from '../db/pool'
import type {
  ActivityDetail,
  ActivityFieldConfig,
  ActivityListItem,
  ActivityStatus,
  ComponentId,
  CreateActivityInput,
  PageResult
} from '../types/domain'
import { resolveActivityStatus } from '../utils/activity-status'
import { applyScope, type DataScope } from '../utils/scope'

/**
 * 营销活动数据访问层
 * - 主表：marketing_activities（活动基本信息）
 * - 副表：marketing_activity_fields（表单组件配置，按创建顺序渲染）
 * - 创建活动在同一事务中写入主表 + 副表，保证数据一致性。
 * - 所有查询都受 DataScope 约束：营销人员只能看到/操作自己创建的活动。
 */

// ===========================================================================
// 类型定义
// ===========================================================================

/** 活动主表行（含 JOIN 的用户名称） */
export type ActivityRow = {
  id: number
  name: string
  user_id: number
  logo_url: string
  company_name: string
  company_logo_url: string
  expected_audience: number | null
  start_time: Date | null
  end_time: Date | null
  created_at: Date
  updated_at: Date
  deleted_at: Date | null
  user_name: string
  user_wechat_qrcode_url: string
}

/** 组件配置副表行 */
type ActivityFieldRow = {
  id: number
  activity_id: number
  component_id: number
  is_required: boolean
  created_at: Date
}

/** 主表查询列 */
export const ACTIVITY_LIST_COLUMNS =
  'a.id, a.name, a.user_id, a.logo_url, a.company_name, a.company_logo_url, ' +
  'a.expected_audience, a.start_time, a.end_time, a.created_at, a.updated_at, a.deleted_at, ' +
  'u.name AS user_name, u.wechat_qrcode_url AS user_wechat_qrcode_url'

// ===========================================================================
// 映射工具（DB 行 → 接口结构）
// ===========================================================================

export function mapActivityRow(row: ActivityRow): ActivityListItem {
  const startTime = row.start_time ? row.start_time.toISOString() : null
  const endTime = row.end_time ? row.end_time.toISOString() : null
  return {
    id: String(row.id),
    name: row.name,
    userId: String(row.user_id),
    userName: row.user_name,
    logoUrl: row.logo_url,
    companyName: row.company_name,
    companyLogoUrl: row.company_logo_url,
    expectedAudience: row.expected_audience,
    startTime,
    endTime,
    activityStatus: resolveActivityStatus(startTime, endTime),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString()
  }
}

/** 把活动主表行映射为 ActivityDetail（含营销人员微信二维码与组件列表） */
function mapActivityDetail(
  row: ActivityRow,
  fields: ActivityFieldRow[],
  marketerName: string,
  wechatQrcodeUrl: string
): ActivityDetail {
  return {
    ...mapActivityRow(row),
    marketerName,
    wechatQrcodeUrl,
    fields: fields.map(mapFieldRow)
  }
}

function mapFieldRow(row: ActivityFieldRow): ActivityFieldConfig {
  return {
    id: String(row.id),
    componentId: row.component_id as ComponentId,
    isRequired: row.is_required
  }
}

// ===========================================================================
// 活动列表 / H5 详情
// ===========================================================================

/** 活动列表查询筛选条件 */
export interface ActivityListFilter {
  /** 活动名称模糊匹配 */
  nameKeyword?: string
  /** 营销人员用户 ID 精确匹配 */
  userId?: number
  /** 合作企业名称模糊匹配 */
  companyKeyword?: string
  /** 创建时间起点（YYYY-MM-DD） */
  startDate?: string
  /** 创建时间终点（YYYY-MM-DD） */
  endDate?: string
  /** 活动状态筛选：ongoing 正在进行 / pending 待开始 / expired 已过期 */
  activityStatus?: ActivityStatus
}

/** 转义 LIKE 通配符 */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (matched) => `\\${matched}`)
}

/**
 * 活动状态对应的 SQL 条件，口径与 utils/activity-status.ts 的 resolveActivityStatus 一致：
 * - pending：开始时间未到
 * - expired：结束时间已过
 * - ongoing：其余情况（含时间为空的存量活动）
 */
export function activityStatusCondition(status: ActivityStatus): string {
  if (status === 'pending') return 'a.start_time IS NOT NULL AND a.start_time > now()'
  if (status === 'expired') return 'a.end_time IS NOT NULL AND a.end_time < now()'
  return '(a.start_time IS NULL OR a.start_time <= now()) AND (a.end_time IS NULL OR a.end_time >= now())'
}

/**
 * 活动列表（后台使用，支持筛选，按创建时间倒序）
 * @param scope 数据可见范围（营销人员只能看到自己创建的活动）
 */
export async function listActivities(
  filter: ActivityListFilter = {},
  scope: DataScope = {}
): Promise<ActivityListItem[]> {
  const conditions: string[] = ['a.deleted_at IS NULL']
  const params: unknown[] = []
  const placeholder = (value: unknown): string => {
    params.push(value)
    return `$${params.length}`
  }

  if (filter.nameKeyword) {
    conditions.push(`a.name ILIKE ${placeholder(`%${escapeLike(filter.nameKeyword)}%`)} ESCAPE '\\'`)
  }
  if (filter.userId) {
    conditions.push(`a.user_id = ${placeholder(filter.userId)}`)
  }
  if (filter.companyKeyword) {
    conditions.push(
      `a.company_name ILIKE ${placeholder(`%${escapeLike(filter.companyKeyword)}%`)} ESCAPE '\\'`
    )
  }
  if (filter.startDate) {
    conditions.push(`a.created_at >= ${placeholder(`${filter.startDate}T00:00:00Z`)}::timestamptz`)
  }
  if (filter.endDate) {
    conditions.push(`a.created_at <= ${placeholder(`${filter.endDate}T23:59:59Z`)}::timestamptz`)
  }
  if (filter.activityStatus) {
    conditions.push(activityStatusCondition(filter.activityStatus))
  }

  // 数据可见范围：营销人员只能看到自己创建的活动
  applyScope(conditions, scope, 'a.user_id', placeholder)

  const whereSql = `WHERE ${conditions.join(' AND ')}`

  const { rows } = await pool.query<ActivityRow>(
    `SELECT ${ACTIVITY_LIST_COLUMNS}
       FROM marketing_activities a
       JOIN users u ON u.id = a.user_id
      ${whereSql}
      ORDER BY a.created_at DESC, a.id DESC`,
    params
  )
  return rows.map(mapActivityRow)
}

/**
 * 看板分析模块：按活动状态分页查询活动列表（仅管理员使用）
 *
 * 排序口径：以开始时间为排序条件，离当前时间越近的越靠前——
 *   - pending（待开始）：start_time ASC NULLS LAST，最早即将开始的在前；
 *   - ongoing（正在进行）：start_time DESC NULLS LAST，最近刚开始的在前，
 *     未设置开始时间的存量活动排在最后；
 *   同时间按 id ASC 保证稳定排序。
 *
 * @param status   活动状态（pending / ongoing）
 * @param page     页码（从 1 开始）
 * @param pageSize 每页条数
 * @param scope    数据可见范围（防御性限制；路由层已要求管理员）
 */
export async function listActivitiesPagedByStatus(
  status: 'pending' | 'ongoing',
  page: number,
  pageSize: number,
  scope: DataScope = {}
): Promise<PageResult<ActivityListItem>> {
  const conditions: string[] = ['a.deleted_at IS NULL', activityStatusCondition(status)]
  const params: unknown[] = []
  const placeholder = (value: unknown): string => {
    params.push(value)
    return `$${params.length}`
  }
  applyScope(conditions, scope, 'a.user_id', placeholder)

  const whereSql = `WHERE ${conditions.join(' AND ')}`
  const orderBy =
    status === 'pending'
      ? 'a.start_time ASC NULLS LAST, a.id ASC'
      : 'a.start_time DESC NULLS LAST, a.id ASC'

  // 分页参数只追加给列表查询，避免并行执行时污染 COUNT 查询的参数数组
  const countParams = [...params]
  const listParams = [...params]
  const listPlaceholder = (value: unknown): string => {
    listParams.push(value)
    return `$${listParams.length}`
  }

  const [{ rows: countRows }, { rows }] = await Promise.all([
    pool.query<{ count: number }>(
      `SELECT count(*)::bigint AS count
         FROM marketing_activities a
        ${whereSql}`,
      countParams
    ),
    pool.query<ActivityRow>(
      `SELECT ${ACTIVITY_LIST_COLUMNS}
         FROM marketing_activities a
         JOIN users u ON u.id = a.user_id
        ${whereSql}
        ORDER BY ${orderBy}
        LIMIT ${listPlaceholder(pageSize)} OFFSET ${listPlaceholder((page - 1) * pageSize)}`,
      listParams
    )
  ])

  return {
    list: rows.map(mapActivityRow),
    total: Number(countRows[0]?.count ?? 0),
    page,
    pageSize
  }
}

/**
 * 软删除营销活动
 * - 把 deleted_at 置为 now()，后续 listActivities / findActivityWithFields 均会过滤掉；
 * - 同时软删 marketing_activity_fields 副表配置（保留历史）。
 * - 不存在或已删除返回 false。
 */
export async function softDeleteActivity(
  activityId: number,
  scope: DataScope = {}
): Promise<boolean> {
  const conditions = ['id = $1', 'deleted_at IS NULL']
  const params: unknown[] = [activityId]
  applyScope(conditions, scope, 'user_id', (value) => {
    params.push(value)
    return `$${params.length}`
  })
  const result = await pool.query(
    `UPDATE marketing_activities
        SET deleted_at = now(), updated_at = now()
      WHERE ${conditions.join(' AND ')}`,
    params
  )
  if ((result.rowCount ?? 0) === 0) return false

  // 同步软删副表字段配置（活动已删，字段配置不再有意义）
  await pool.query(
    `UPDATE marketing_activity_fields
        SET deleted_at = now()
      WHERE activity_id = $1 AND deleted_at IS NULL`,
    [activityId]
  )
  return true
}

/**
 * 按活动 ID 查询活动详情（含组件配置）
 * 供 H5 和后台共用的详情接口使用。
 *
 * @param scope 数据可见范围；营销人员查询他人活动时返回 null（视为不存在）
 */
export async function findActivityWithFields(
  activityId: number,
  scope: DataScope = {}
): Promise<ActivityDetail | null> {
  const conditions = ['a.id = $1', 'a.deleted_at IS NULL']
  const params: unknown[] = [activityId]

  // 数据可见范围：营销人员只能查看自己创建的活动
  if (scope.marketerId !== undefined) {
    params.push(scope.marketerId)
    conditions.push(`a.user_id = $${params.length}`)
  }

  const activityResult = await pool.query<ActivityRow>(
    `SELECT ${ACTIVITY_LIST_COLUMNS}
       FROM marketing_activities a
       JOIN users u ON u.id = a.user_id
      WHERE ${conditions.join(' AND ')}
      LIMIT 1`,
    params
  )
  const activityRow = activityResult.rows[0]
  if (!activityRow) return null

  const fieldsResult = await pool.query<ActivityFieldRow>(
    `SELECT id, activity_id, component_id, is_required, created_at
       FROM marketing_activity_fields
      WHERE activity_id = $1 AND deleted_at IS NULL
      ORDER BY created_at ASC, id ASC`,
    [activityId]
  )

  return mapActivityDetail(
    activityRow,
    fieldsResult.rows,
    activityRow.user_name,
    activityRow.user_wechat_qrcode_url
  )
}

/**
 * 读取活动的数据码访问凭证（仅后台鉴权接口调用）
 *
 * data_token 绝不能通过公开的 /entry/activity/:activityId 下发，
 * 否则任何扫码用户都能拿到数据码凭证、绕过数据码访问控制。
 * 受 DataScope 约束：营销人员只能读取自己名下活动的凭证。
 */
export async function findDataToken(
  activityId: number,
  scope: DataScope = {}
): Promise<string | null> {
  const conditions = ['id = $1', 'deleted_at IS NULL']
  const params: unknown[] = [activityId]
  if (scope.marketerId !== undefined) {
    params.push(scope.marketerId)
    conditions.push(`user_id = $${params.length}`)
  }
  const { rows } = await pool.query<{ data_token: string }>(
    `SELECT data_token FROM marketing_activities
      WHERE ${conditions.join(' AND ')} LIMIT 1`,
    params
  )
  return rows[0]?.data_token ?? null
}

/**
 * 仅检查活动是否存在及时间范围（不查组件，用于提交时校验 activityId）
 * 返回活动的 user_id（营销人员）与开始/结束时间，便于写入 marketing_user_id 与状态校验。
 */
export async function findActivityForSubmit(
  activityId: number
): Promise<{ id: number; userId: number; startTime: string | null; endTime: string | null } | null> {
  const { rows } = await pool.query<{
    id: number
    user_id: number
    start_time: Date | null
    end_time: Date | null
  }>(
    `SELECT id, user_id, start_time, end_time FROM marketing_activities
      WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [activityId]
  )
  const row = rows[0]
  return row
    ? {
        id: row.id,
        userId: row.user_id,
        startTime: row.start_time ? row.start_time.toISOString() : null,
        endTime: row.end_time ? row.end_time.toISOString() : null
      }
    : null
}

// ===========================================================================
// 创建活动（主表 + 副表同事务）
// ===========================================================================

/**
 * 创建营销活动：主表 + 副表配置在同一事务中写入，
 * 任何一步失败即整体回滚，避免出现「活动创建了但没有组件」的孤儿数据。
 */
export async function createActivity(input: CreateActivityInput): Promise<ActivityDetail> {
  return withTransaction(async (client: PoolClient) => {
    // 1. 写入主表
    const activityResult = await client.query<ActivityRow>(
      `INSERT INTO marketing_activities
         (name, user_id, logo_url, company_name, company_logo_url, expected_audience, start_time, end_time)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, name, user_id, logo_url, company_name, company_logo_url,
                 expected_audience, start_time, end_time, created_at, updated_at, deleted_at`,
      [
        input.name,
        Number(input.userId),
        input.logoUrl,
        input.companyName,
        input.companyLogoUrl,
        input.expectedAudience,
        input.startTime ?? null,
        input.endTime ?? null
      ]
    )
    const activityRow = activityResult.rows[0]
    const newActivityId = activityRow.id

    // 2. 批量写入组件配置（按输入顺序）
    const fieldValuesSql = input.fields
      .map((_, index) => `($1, $${index * 2 + 2}, $${index * 2 + 3})`)
      .join(', ')
    const fieldParams: unknown[] = [newActivityId]
    for (const field of input.fields) {
      fieldParams.push(field.componentId, field.isRequired)
    }
    // 批量 INSERT RETURNING：PostgreSQL 多 VALUES 的 RETURNING 行顺序
    // 与 VALUES 中指定的顺序一致，所以不需要 ORDER BY（RETURNING 子句也不支持 ORDER BY）
    const fieldResult = await client.query<ActivityFieldRow>(
      `INSERT INTO marketing_activity_fields (activity_id, component_id, is_required)
       VALUES ${fieldValuesSql}
       RETURNING id, activity_id, component_id, is_required, created_at`,
      fieldParams
    )

    // 3. 查询营销人员名称与微信二维码（users 表）
    const userResult = await client.query<{ name: string; wechat_qrcode_url: string }>(
      'SELECT name, wechat_qrcode_url FROM users WHERE id = $1',
      [Number(input.userId)]
    )
    const userName = userResult.rows[0]?.name ?? ''
    const wechatQrcodeUrl = userResult.rows[0]?.wechat_qrcode_url ?? ''

    return mapActivityDetail(activityRow, fieldResult.rows, userName, wechatQrcodeUrl)
  })
}

// ===========================================================================
// 编辑活动（主表 + 副表同事务更新）
// ===========================================================================

/**
 * 编辑营销活动：主表字段 UPDATE，副表组件配置整体替换
 * - 活动不存在或已软删除返回 null（上层据此抛 40402）；
 * - 组件配置替换策略：旧配置统一软删（SET deleted_at = now()），
 *   再批量 INSERT 新配置，保证历史数据可追溯；
 * - 刷新主表 updated_at，活动 id 不变。
 */
export async function updateActivity(
  activityId: number,
  input: CreateActivityInput,
  scope: DataScope = {}
): Promise<ActivityDetail | null> {
  return withTransaction(async (client: PoolClient) => {
    // 1. 检查活动是否存在且在可见范围内
    const existConditions = ['id = $1', 'deleted_at IS NULL']
    const existParams: unknown[] = [activityId]
    if (scope.marketerId !== undefined) {
      existParams.push(scope.marketerId)
      existConditions.push(`user_id = $${existParams.length}`)
    }
    const existCheck = await client.query<{ id: number }>(
      `SELECT id FROM marketing_activities
        WHERE ${existConditions.join(' AND ')} LIMIT 1`,
      existParams
    )
    if (existCheck.rows.length === 0) return null

    // 2. 更新主表（刷新 updated_at）
    const activityResult = await client.query<ActivityRow>(
      `UPDATE marketing_activities
          SET name = $1, user_id = $2, logo_url = $3, company_name = $4,
              company_logo_url = $5, expected_audience = $6,
              start_time = $7, end_time = $8, updated_at = now()
        WHERE id = $9
        RETURNING id, name, user_id, logo_url, company_name, company_logo_url,
                  expected_audience, start_time, end_time, created_at, updated_at, deleted_at`,
      [
        input.name,
        Number(input.userId),
        input.logoUrl,
        input.companyName,
        input.companyLogoUrl,
        input.expectedAudience,
        input.startTime ?? null,
        input.endTime ?? null,
        activityId
      ]
    )
    const activityRow = activityResult.rows[0]

    // 3. 软删旧组件配置（保留历史，不做物理删除）
    await client.query(
      `UPDATE marketing_activity_fields
          SET deleted_at = now()
        WHERE activity_id = $1 AND deleted_at IS NULL`,
      [activityId]
    )

    // 4. 批量 INSERT 新组件配置
    const fieldValuesSql = input.fields
      .map((_, index) => `($1, $${index * 2 + 2}, $${index * 2 + 3})`)
      .join(', ')
    const fieldParams: unknown[] = [activityId]
    for (const field of input.fields) {
      fieldParams.push(field.componentId, field.isRequired)
    }
    const fieldResult = await client.query<ActivityFieldRow>(
      `INSERT INTO marketing_activity_fields (activity_id, component_id, is_required)
       VALUES ${fieldValuesSql}
       RETURNING id, activity_id, component_id, is_required, created_at`,
      fieldParams
    )

    // 5. 查询营销人员名称与微信二维码
    const userResult = await client.query<{ name: string; wechat_qrcode_url: string }>(
      'SELECT name, wechat_qrcode_url FROM users WHERE id = $1',
      [Number(input.userId)]
    )
    const userName = userResult.rows[0]?.name ?? ''
    const wechatQrcodeUrl = userResult.rows[0]?.wechat_qrcode_url ?? ''

    return mapActivityDetail(activityRow, fieldResult.rows, userName, wechatQrcodeUrl)
  })
}
