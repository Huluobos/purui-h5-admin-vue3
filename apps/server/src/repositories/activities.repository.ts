import type { PoolClient } from 'pg'
import { pool, withTransaction } from '../db/pool'
import type {
  ActivityDetail,
  ActivityFieldConfig,
  ActivityListItem,
  ComponentId,
  CreateActivityInput
} from '../types/domain'

/**
 * 营销活动数据访问层
 * - 主表：marketing_activities（活动基本信息）
 * - 副表：marketing_activity_fields（表单组件配置，按创建顺序渲染）
 * - 创建活动在同一事务中写入主表 + 副表，保证数据一致性。
 */

// ===========================================================================
// 类型定义
// ===========================================================================

/** 活动主表行（含 JOIN 的用户名称） */
type ActivityRow = {
  id: number
  name: string
  user_id: number
  logo_url: string
  company_name: string
  created_at: Date
  updated_at: Date
  deleted_at: Date | null
  user_name: string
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
const ACTIVITY_LIST_COLUMNS =
  'a.id, a.name, a.user_id, a.logo_url, a.company_name, a.created_at, a.updated_at, a.deleted_at, u.name AS user_name'

// ===========================================================================
// 映射工具（DB 行 → 接口结构）
// ===========================================================================

function mapActivityRow(row: ActivityRow): ActivityListItem {
  return {
    id: String(row.id),
    name: row.name,
    userId: String(row.user_id),
    userName: row.user_name,
    logoUrl: row.logo_url,
    companyName: row.company_name,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString()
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
  /** 宣发企业名称模糊匹配 */
  companyKeyword?: string
  /** 创建时间起点（YYYY-MM-DD） */
  startDate?: string
  /** 创建时间终点（YYYY-MM-DD） */
  endDate?: string
}

/** 转义 LIKE 通配符 */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (matched) => `\\${matched}`)
}

/** 活动列表（后台使用，支持筛选，按创建时间倒序） */
export async function listActivities(
  filter: ActivityListFilter = {}
): Promise<ActivityListItem[]> {
  const conditions: string[] = ['a.deleted_at IS NULL']
  const params: unknown[] = []

  if (filter.nameKeyword) {
    params.push(`%${escapeLike(filter.nameKeyword)}%`)
    conditions.push(`a.name ILIKE $${params.length} ESCAPE '\\'`)
  }
  if (filter.userId) {
    params.push(filter.userId)
    conditions.push(`a.user_id = $${params.length}`)
  }
  if (filter.companyKeyword) {
    params.push(`%${escapeLike(filter.companyKeyword)}%`)
    conditions.push(`a.company_name ILIKE $${params.length} ESCAPE '\\'`)
  }
  if (filter.startDate) {
    params.push(`${filter.startDate}T00:00:00Z`)
    conditions.push(`a.created_at >= $${params.length}::timestamptz`)
  }
  if (filter.endDate) {
    params.push(`${filter.endDate}T23:59:59Z`)
    conditions.push(`a.created_at <= $${params.length}::timestamptz`)
  }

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
 * 软删除营销活动
 * - 把 deleted_at 置为 now()，后续 listActivities / findActivityWithFields 均会过滤掉；
 * - 同时软删 marketing_activity_fields 副表配置（保留历史）。
 * - 不存在或已删除返回 false。
 */
export async function softDeleteActivity(activityId: number): Promise<boolean> {
  const result = await pool.query(
    `UPDATE marketing_activities
        SET deleted_at = now(), updated_at = now()
      WHERE id = $1 AND deleted_at IS NULL`,
    [activityId]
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
 */
export async function findActivityWithFields(
  activityId: number
): Promise<ActivityDetail | null> {
  const activityResult = await pool.query<ActivityRow>(
    `SELECT ${ACTIVITY_LIST_COLUMNS}
       FROM marketing_activities a
       JOIN users u ON u.id = a.user_id
      WHERE a.id = $1 AND a.deleted_at IS NULL
      LIMIT 1`,
    [activityId]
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

  return {
    ...mapActivityRow(activityRow),
    fields: fieldsResult.rows.map(mapFieldRow)
  }
}

/**
 * 仅检查活动是否存在（不查组件，用于提交时校验 activityId）
 * 返回活动的 user_id（营销人员），便于 entries 表写入 marketing_user_id。
 */
export async function findActivityForSubmit(
  activityId: number
): Promise<{ id: number; userId: number } | null> {
  const { rows } = await pool.query<{ id: number; user_id: number }>(
    `SELECT id, user_id FROM marketing_activities
      WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [activityId]
  )
  const row = rows[0]
  return row ? { id: row.id, userId: row.user_id } : null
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
      `INSERT INTO marketing_activities (name, user_id, logo_url, company_name)
       VALUES ($1, $2, $3, $4)
       RETURNING id, name, user_id, logo_url, company_name, created_at, updated_at, deleted_at`,
      [input.name, Number(input.userId), input.logoUrl, input.companyName]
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

    // 3. 查询营销人员名称（users 表）
    const userResult = await client.query<{ name: string }>(
      'SELECT name FROM users WHERE id = $1',
      [Number(input.userId)]
    )
    const userName = userResult.rows[0]?.name ?? ''

    return {
      id: String(newActivityId),
      name: activityRow.name,
      userId: String(activityRow.user_id),
      userName,
      logoUrl: activityRow.logo_url,
      companyName: activityRow.company_name,
      createdAt: activityRow.created_at.toISOString(),
      updatedAt: activityRow.updated_at.toISOString(),
      fields: fieldResult.rows.map(mapFieldRow)
    }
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
  input: CreateActivityInput
): Promise<ActivityDetail | null> {
  return withTransaction(async (client: PoolClient) => {
    // 1. 检查活动是否存在
    const existCheck = await client.query<{ id: number }>(
      'SELECT id FROM marketing_activities WHERE id = $1 AND deleted_at IS NULL LIMIT 1',
      [activityId]
    )
    if (existCheck.rows.length === 0) return null

    // 2. 更新主表（刷新 updated_at）
    const activityResult = await client.query<ActivityRow>(
      `UPDATE marketing_activities
          SET name = $1, user_id = $2, logo_url = $3, company_name = $4, updated_at = now()
        WHERE id = $5
        RETURNING id, name, user_id, logo_url, company_name, created_at, updated_at, deleted_at`,
      [input.name, Number(input.userId), input.logoUrl, input.companyName, activityId]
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

    // 5. 查询营销人员名称
    const userResult = await client.query<{ name: string }>(
      'SELECT name FROM users WHERE id = $1',
      [Number(input.userId)]
    )
    const userName = userResult.rows[0]?.name ?? ''

    return {
      id: String(activityRow.id),
      name: activityRow.name,
      userId: String(activityRow.user_id),
      userName,
      logoUrl: activityRow.logo_url,
      companyName: activityRow.company_name,
      createdAt: activityRow.created_at.toISOString(),
      updatedAt: activityRow.updated_at.toISOString(),
      fields: fieldResult.rows.map(mapFieldRow)
    }
  })
}
