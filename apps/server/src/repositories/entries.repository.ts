import type { PoolClient } from 'pg'
import { pool, withTransaction } from '../db/pool'
import type {
  GenderCode,
  PageResult,
  SubmissionFilter,
  SubmissionRecord
} from '../types/domain'
import { applyScope, type DataScope } from '../utils/scope'

/**
 * 提交记录数据访问层
 * 所有 SQL 集中在此，服务层只关心业务规则，不拼接 SQL。
 *
 * 扩展字段（迁移 002）：
 *   marketing_activity_id / marketing_user_id：关联营销活动上下文
 *   is_child / parent_entry_id：支持「家长 + 多条孩子」批量提交场景
 */

// ===========================================================================
// 类型定义
// ===========================================================================

/** 新增单条提交记录的入参（保留旧接口） */
export interface NewEntryInput {
  name: string
  mobile: string
  gender: GenderCode
  age?: number
  channel: string
  scene: string
  requestId: string
  agreePolicy: boolean
  sourceIp: string
  userAgent: string
}

/**
 * 批量写入时单个人物（家长或孩子）的字段
 * 每个人员有独立的 requestId（批次级幂等时自动生成）。
 * agreePolicy / sourceIp / userAgent 从外层统一传入。
 */
export interface PersonRowInput {
  name: string
  mobile: string
  gender: GenderCode
  age?: number
  isChild: boolean
  /** 该人员独立的幂等键（批次级幂等时自动生成） */
  requestId: string
}

/** 数据库行结构（PostgreSQL 下划线命名） */
type EntryRow = {
  id: number
  record_id: string
  name: string
  mobile: string
  gender: number
  age: number | null
  channel: string
  scene: string
  request_id: string
  /** H5 用户访问凭证（仅提交响应返回，后台列表不对外下发） */
  access_token: string
  agree_policy: boolean
  source_ip: string | null
  user_agent: string | null
  submitted_at: Date
  created_at: Date
  updated_at: Date
  deleted_at: Date | null
  deleted_by: string | null
  is_child: boolean
  parent_entry_id: number | null
  parent_record_id: string | null
  marketing_activity_id: number | null
  marketing_user_id: number | null
  // 联表字段：活动名称、合作企业、营销人员名称（均来自 marketing_activities / users）
  activity_name: string | null
  company_name: string | null
  marketer_name: string | null
}

/** 查询列，与 mapEntry 一一对应
 * 含 3 个 LEFT JOIN：
 *   - p   →  parent entries（家长 record_id）
 *   - act →  marketing_activities（活动名称、合作企业）
 *   - m   →  users（营销人员姓名，marketing_user_id 指向 users.id）
 */
const ENTRY_COLUMNS = `
  e.id, e.record_id, e.name, e.mobile, e.gender, e.age, e.channel, e.scene,
  e.request_id, e.agree_policy, e.source_ip, e.user_agent,
  e.submitted_at, e.created_at, e.updated_at, e.deleted_at, e.deleted_by,
  e.is_child, e.parent_entry_id,
  p.record_id AS parent_record_id, e.marketing_activity_id, e.marketing_user_id,
  act.name AS activity_name, act.company_name AS company_name,
  m.name AS marketer_name
`

/** 主表 FROM 子句，带 3 个 LEFT JOIN */
const ENTRY_FROM = `
  entries e
  LEFT JOIN entries p ON p.id = e.parent_entry_id
  LEFT JOIN marketing_activities act ON act.id = e.marketing_activity_id AND act.deleted_at IS NULL
  LEFT JOIN users m ON m.id = e.marketing_user_id AND m.is_active = TRUE AND m.deleted_at IS NULL
`

/** 数据库行 → 接口返回结构（驼峰） */
function mapEntry(row: EntryRow): SubmissionRecord {
  return {
    id: row.id,
    recordId: row.record_id,
    name: row.name,
    mobile: row.mobile,
    gender: row.gender as GenderCode,
    ...(row.age === null ? {} : { age: row.age }),
    channel: row.channel,
    scene: row.scene,
    requestId: row.request_id,
    // 合规字段
    agreePolicy: row.agree_policy,
    ...(row.source_ip ? { sourceIp: row.source_ip } : {}),
    ...(row.user_agent ? { userAgent: row.user_agent } : {}),
    submittedAt: row.submitted_at?.toISOString(),
    // created_at / updated_at / deleted_at：部分 RETURNING 子句不返回这些字段（如 insertEntry / insertEntriesBatch），
    // 用可选链避免 undefined.toISOString 报 TypeError；列表查询走的 ENTRY_COLUMNS 会显式 SELECT 这三列。
    ...(row.created_at ? { createdAt: row.created_at.toISOString() } : {}),
    ...(row.updated_at ? { updatedAt: row.updated_at.toISOString() } : {}),
    ...(row.deleted_at ? { deletedAt: row.deleted_at.toISOString() } : {}),
    ...(row.deleted_by ? { deletedBy: row.deleted_by } : {}),
    ...(row.is_child ? { isChild: true } : {}),
    ...(row.parent_record_id ? { parentRecordId: row.parent_record_id } : {}),
    ...(row.marketing_activity_id ? { marketingActivityId: String(row.marketing_activity_id) } : {}),
    ...(row.marketing_user_id ? { marketingUserId: String(row.marketing_user_id) } : {}),
    // 联表得到的名称字段（活动名称、合作企业、营销人员名称）
    ...(row.activity_name ? { activityName: row.activity_name } : {}),
    ...(row.company_name ? { enterpriseName: row.company_name } : {}),
    ...(row.marketer_name ? { marketerName: row.marketer_name } : {})
  }
}

/** 转义 LIKE 通配符，避免用户输入的 % / _ 变成通配 */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (matched) => `\\${matched}`)
}

// ===========================================================================
// 筛选条件构造
// ===========================================================================

interface WhereFragment {
  text: string
  params: unknown[]
  /**
   * WHERE 中是否引用了 marketing_activities 的别名 act。
   * COUNT 查询用最小 FROM，只有需要按活动名称 / 合作企业筛选时才 JOIN，
   * 否则会报 `missing FROM-clause entry for table "act"`。
   */
  needsActivityJoin: boolean
}

/**
 * 构造列表/导出共用的筛选条件
 *
 * 可见范围（scope）与筛选条件是两层独立的约束：
 *   - scope 由服务端按登录角色推导，营销人员恒定被限定为自己名下；
 *   - filter 是用户在界面上主动选择的条件，管理员才有多维度筛选能力。
 *
 * @param filter 筛选条件
 * @param scope  数据可见范围
 * @param timeZone 业务时区，用于把 submitted_at 换算成自然日
 */
function buildFilterWhere(
  filter: SubmissionFilter,
  scope: DataScope,
  timeZone: string
): WhereFragment {
  const conditions: string[] = ['e.deleted_at IS NULL']
  const params: unknown[] = []
  const placeholder = (value: unknown): string => {
    params.push(value)
    return `$${params.length}`
  }

  if (filter.keyword) {
    const pattern = placeholder(`%${escapeLike(filter.keyword)}%`)
    conditions.push(
      `(e.name ILIKE ${pattern} ESCAPE '\\' OR e.mobile LIKE ${pattern} ESCAPE '\\')`
    )
  }

  if (typeof filter.gender === 'number') {
    conditions.push(`e.gender = ${placeholder(filter.gender)}`)
  }

  // 按营销活动 ID 精确筛选
  if (filter.activityId) {
    const numericId = Number(filter.activityId)
    if (!Number.isNaN(numericId)) {
      conditions.push(`e.marketing_activity_id = ${placeholder(numericId)}`)
    }
  }

  // 按营销人员 ID 精确筛选（仅管理员会走到这里，营销人员由 scope 强制）
  if (filter.marketerId) {
    const numericId = Number(filter.marketerId)
    if (!Number.isNaN(numericId)) {
      conditions.push(`e.marketing_user_id = ${placeholder(numericId)}`)
    }
  }

  // 按合作企业名称模糊筛选（关联 marketing_activities.company_name）
  if (filter.companyKeyword) {
    conditions.push(
      `act.company_name ILIKE ${placeholder(`%${escapeLike(filter.companyKeyword)}%`)} ESCAPE '\\'`
    )
  }

  // 按活动名称模糊筛选（关联 marketing_activities.name）
  if (filter.activityName) {
    conditions.push(
      `act.name ILIKE ${placeholder(`%${escapeLike(filter.activityName)}%`)} ESCAPE '\\'`
    )
  }

  // 时区占位符按需创建，避免传入未被引用的参数
  let timeZonePlaceholder: string | null = null
  const timeZoneParam = (): string => {
    if (!timeZonePlaceholder) timeZonePlaceholder = placeholder(timeZone)
    return timeZonePlaceholder
  }

  if (filter.startDate) {
    conditions.push(
      `(e.submitted_at AT TIME ZONE ${timeZoneParam()})::date >= ${placeholder(filter.startDate)}::date`
    )
  }

  if (filter.endDate) {
    conditions.push(
      `(e.submitted_at AT TIME ZONE ${timeZoneParam()})::date <= ${placeholder(filter.endDate)}::date`
    )
  }

  // 数据可见范围：营销人员只能看到自己名下的记录
  applyScope(conditions, scope, 'e.marketing_user_id', placeholder)

  return {
    text: `WHERE ${conditions.join(' AND ')}`,
    params,
    needsActivityJoin: Boolean(filter.companyKeyword || filter.activityName)
  }
}

/**
 * COUNT 查询用的最小 FROM 子句
 *
 * 列表查询用 ENTRY_FROM（3 个 LEFT JOIN），但统计总数时只需要 entries 主表；
 * 仅当筛选条件引用了活动别名 act 时才补上 marketing_activities 的 JOIN。
 * 三个 JOIN 都是 1:1（主键关联），补 JOIN 不会放大行数。
 */
function buildCountFrom(where: WhereFragment): string {
  if (!where.needsActivityJoin) return 'entries e'
  return `
    entries e
    LEFT JOIN marketing_activities act ON act.id = e.marketing_activity_id AND act.deleted_at IS NULL
  `
}

// ===========================================================================
// 原有单条提交（保留给旧接口用）
// ===========================================================================

/** 新增一条提交记录，返回落库后的记录（含服务端生成的 record_id） */
export async function insertEntry(input: NewEntryInput): Promise<SubmissionRecord> {
  const { rows } = await pool.query<EntryRow>(
    `INSERT INTO entries
       (name, mobile, gender, age, channel, scene, request_id, agree_policy, source_ip, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING id, record_id, name, mobile, gender, age, channel, scene, request_id, access_token,
       submitted_at, is_child, parent_entry_id, marketing_activity_id, marketing_user_id`,
    [
      input.name,
      input.mobile,
      input.gender,
      input.age ?? null,
      input.channel,
      input.scene,
      input.requestId,
      input.agreePolicy,
      input.sourceIp,
      input.userAgent
    ]
  )
  const row = rows[0]
  if (!row) throw new Error('写入提交记录失败：数据库未返回记录')
  return { ...mapEntry({ ...row, parent_record_id: null }), accessToken: row.access_token }
}

// ===========================================================================
// 批量提交：家长 + 多条孩子（事务写入）
// ===========================================================================

/**
 * 批量写入人员列表
 * - 家长：直接写入 entries，拿到数据库行 id；
 * - 孩子：在家长落库后写入并设置 parent_entry_id；
 * - 每个人员使用独立 requestId（由 service 层在批次级幂等时自动生成）；
 * - 全部操作包在事务里，避免部分成功部分失败。
 */
export async function insertEntriesBatch(input: {
  activityId?: number
  marketingUserId?: number
  channel: string
  scene: string
  // 批次级 requestId（仅用于日志/幂等判断，不直接写入）
  requestId: string
  agreePolicy: boolean
  sourceIp: string
  userAgent: string
  persons: PersonRowInput[]
}): Promise<SubmissionRecord[]> {
  return withTransaction(async (client: PoolClient) => {
    const results: SubmissionRecord[] = []
    // 家长记录的两个关键 id：数据库行 id 用于写入 parent_entry_id，
    // record_id 用于返回给前端的 parentRecordId 字段。
    let parentDbId: number | null = null
    let parentRecordId: string | null = null

    for (const person of input.persons) {
      const insertSql = `
        INSERT INTO entries
          (name, mobile, gender, age, channel, scene, request_id, agree_policy,
           source_ip, user_agent, is_child, parent_entry_id, marketing_activity_id, marketing_user_id)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
        RETURNING id, record_id, name, mobile, gender, age, channel, scene, request_id, access_token,
          submitted_at, is_child, parent_entry_id, marketing_activity_id, marketing_user_id
      `
      const values: unknown[] = [
        person.name,
        person.mobile,
        person.gender,
        person.age ?? null,
        input.channel,
        input.scene,
        person.requestId, // 每个人员独立的 requestId
        input.agreePolicy,
        input.sourceIp,
        input.userAgent,
        person.isChild,
        person.isChild ? parentDbId : null,
        input.activityId ?? null,
        input.marketingUserId ?? null
      ]
      const { rows }: { rows: EntryRow[] } = await client.query(insertSql, values)
      const row: EntryRow | undefined = rows[0]

      // 家长记录保存 db id + record_id，供后续孩子绑定和返回字段使用
      if (!person.isChild && row) {
        parentDbId = row.id
        parentRecordId = row.record_id
      }

      if (row) {
        // 孩子记录补入 parent_record_id，让前端能直接拿到家长的 recordId
        const enrichedRow: EntryRow = person.isChild && parentRecordId
          ? { ...row, parent_record_id: parentRecordId }
          : { ...row, parent_record_id: null }
        results.push({ ...mapEntry(enrichedRow), accessToken: row.access_token })
      }
    }

    return results
  })
}

// ===========================================================================
// 查询 / 校验
// ===========================================================================

/**
 * 按幂等键查询记录（仅未删除记录）
 * 软删除后同一 requestId 不再命中幂等，允许重新提交。
 */
export async function findEntryByRequestId(requestId: string): Promise<SubmissionRecord | null> {
  const { rows } = await pool.query<EntryRow>(
    `SELECT ${ENTRY_COLUMNS} FROM ${ENTRY_FROM}
      WHERE e.request_id = $1 AND e.deleted_at IS NULL
      LIMIT 1`,
    [requestId]
  )
  const row = rows[0]
  return row ? mapEntry(row) : null
}

/**
 * 按不可猜测的用户访问凭证查询未删除记录（验光单识别接口唯一身份依据）
 * 仅取内部所需字段，不经过 mapEntry，避免把 access_token 下发到任何公开响应。
 */
export async function findActiveEntryByAccessToken(
  accessToken: string
): Promise<{ id: number; recordId: string } | null> {
  if (!/^[0-9a-f]{64}$/.test(accessToken)) return null
  const { rows } = await pool.query<{ id: number; record_id: string }>(
    `SELECT id, record_id FROM entries
      WHERE access_token = $1 AND deleted_at IS NULL
      LIMIT 1`,
    [accessToken]
  )
  const row = rows[0]
  return row ? { id: row.id, recordId: row.record_id } : null
}

/**
 * 按用户访问凭证查询其所属营销人员的微信二维码（H5 咨询弹窗用）
 * 仅返回展示所需的姓名与二维码地址，不泄露其它用户信息或访问凭证。
 * 优先取记录关联的营销人员，缺失时兜底取活动所属营销人员。
 */
export async function findMarketerQrcodeByAccessToken(
  accessToken: string
): Promise<{ marketerName: string; wechatQrcodeUrl: string } | null> {
  if (!/^[0-9a-f]{64}$/.test(accessToken)) return null
  const { rows } = await pool.query<{
    marketer_name: string | null
    wechat_qrcode_url: string | null
  }>(
    `SELECT
       COALESCE(u.name, au.name, '') AS marketer_name,
       COALESCE(u.wechat_qrcode_url, au.wechat_qrcode_url, '') AS wechat_qrcode_url
     FROM entries e
     LEFT JOIN users u
       ON u.id = e.marketing_user_id AND u.is_active = TRUE AND u.deleted_at IS NULL
     LEFT JOIN marketing_activities act
       ON act.id = e.marketing_activity_id AND act.deleted_at IS NULL
     LEFT JOIN users au
       ON au.id = act.user_id AND au.is_active = TRUE AND au.deleted_at IS NULL
     WHERE e.access_token = $1 AND e.deleted_at IS NULL
     LIMIT 1`,
    [accessToken]
  )
  const row = rows[0]
  if (!row) return null
  return {
    marketerName: row.marketer_name ?? '',
    wechatQrcodeUrl: row.wechat_qrcode_url ?? ''
  }
}

/** 按幂等键补查用户访问凭证（仅提交接口命中幂等时返回给 H5 自己） */
export async function findAccessTokenByRequestId(requestId: string): Promise<string | null> {
  const { rows } = await pool.query<{ access_token: string }>(
    `SELECT access_token FROM entries
      WHERE request_id = $1 AND deleted_at IS NULL
      LIMIT 1`,
    [requestId]
  )
  return rows[0]?.access_token ?? null
}

/** 判断手机号是否已存在（仅未删除记录参与唯一校验） */
export async function existsActiveMobile(mobile: string): Promise<boolean> {
  const { rows } = await pool.query<{ exists: boolean }>(
    'SELECT EXISTS (SELECT 1 FROM entries WHERE mobile = $1 AND deleted_at IS NULL) AS exists',
    [mobile]
  )
  return rows[0]?.exists === true
}

/**
 * 分页查询提交记录，默认按提交时间倒序
 * @param scope 数据可见范围（营销人员只能看到自己的记录）
 */
export async function listEntries(
  filter: SubmissionFilter,
  page: number,
  pageSize: number,
  timeZone: string,
  scope: DataScope
): Promise<PageResult<SubmissionRecord>> {
  const where = buildFilterWhere(filter, scope, timeZone)
  const offset = (page - 1) * pageSize
  const limitPlaceholder = `$${where.params.length + 1}`
  const offsetPlaceholder = `$${where.params.length + 2}`

  const [listResult, countResult] = await Promise.all([
    pool.query<EntryRow>(
      `SELECT ${ENTRY_COLUMNS} FROM ${ENTRY_FROM}
        ${where.text}
        ORDER BY e.submitted_at DESC, e.id DESC
        LIMIT ${limitPlaceholder} OFFSET ${offsetPlaceholder}`,
      [...where.params, pageSize, offset]
    ),
    pool.query<{ total: number }>(
      `SELECT count(*)::bigint AS total FROM ${buildCountFrom(where)} ${where.text}`,
      where.params
    )
  ])

  return {
    list: listResult.rows.map(mapEntry),
    total: Number(countResult.rows[0]?.total ?? 0),
    page,
    pageSize
  }
}

/** 按记录编号查询未删除记录 */
export async function findActiveEntryByRecordId(recordId: string): Promise<SubmissionRecord | null> {
  const { rows } = await pool.query<EntryRow>(
    `SELECT ${ENTRY_COLUMNS} FROM ${ENTRY_FROM}
      WHERE e.record_id = $1 AND e.deleted_at IS NULL
      LIMIT 1`,
    [recordId]
  )
  const row = rows[0]
  return row ? mapEntry(row) : null
}

/**
 * 软删除单条记录（后台管理员操作，deleted_by 记录操作账号）
 * 只允许删除未删除记录，返回是否命中，避免重复删除造成误判。
 */
export async function softDeleteEntry(recordId: string, deletedBy: string): Promise<boolean> {
  const result = await pool.query(
    `UPDATE entries
        SET deleted_at = now(), deleted_by = $2, updated_at = now()
      WHERE record_id = $1 AND deleted_at IS NULL`,
    [recordId, deletedBy]
  )
  return (result.rowCount ?? 0) > 0
}

/** 判断活动下是否还有未删除的提交记录（供 H5 首次进来判断是否已提交过） */
export async function hasActiveEntryInActivity(activityId: string): Promise<boolean> {
  const numericId = Number(activityId)
  if (Number.isNaN(numericId)) return false
  const { rows } = await pool.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM entries
        WHERE marketing_activity_id = $1 AND deleted_at IS NULL
     ) AS exists`,
    [numericId]
  )
  return rows[0]?.exists === true
}

/**
 * 按筛选条件查询全量记录（CSV 导出用）
 * @param scope 数据可见范围（营销人员只能导出自己的记录）
 */
export async function listEntriesForExport(
  filter: SubmissionFilter,
  timeZone: string,
  scope: DataScope
): Promise<SubmissionRecord[]> {
  const where = buildFilterWhere(filter, scope, timeZone)
  const { rows } = await pool.query<EntryRow>(
    `SELECT ${ENTRY_COLUMNS} FROM ${ENTRY_FROM}
      ${where.text} ORDER BY e.submitted_at DESC, e.id DESC`,
    where.params
  )
  return rows.map(mapEntry)
}
