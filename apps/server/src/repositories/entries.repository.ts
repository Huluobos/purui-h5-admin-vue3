import { pool } from '../db/pool'
import type {
  GenderCode,
  PageResult,
  SubmissionFilter,
  SubmissionRecord
} from '../types/domain'

/**
 * 提交记录数据访问层
 * 所有 SQL 集中在此，服务层只关心业务规则，不拼接 SQL。
 */

/** 新增提交记录的入参 */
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

/** 数据库行结构（PostgreSQL 下划线命名） */
type EntryRow = {
  record_id: string
  name: string
  mobile: string
  gender: number
  age: number | null
  channel: string
  scene: string
  request_id: string
  submitted_at: Date
}

/** 查询列，与 mapEntry 一一对应 */
const ENTRY_COLUMNS = 'record_id, name, mobile, gender, age, channel, scene, request_id, submitted_at'

/** 数据库行 → 接口返回结构（驼峰，age 未填写时不下发字段） */
function mapEntry(row: EntryRow): SubmissionRecord {
  return {
    recordId: row.record_id,
    name: row.name,
    mobile: row.mobile,
    gender: row.gender as GenderCode,
    ...(row.age === null ? {} : { age: row.age }),
    channel: row.channel,
    scene: row.scene,
    requestId: row.request_id,
    submittedAt: row.submitted_at.toISOString()
  }
}

/** 转义 LIKE 通配符，避免用户输入的 % / _ 变成通配 */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (matched) => `\\${matched}`)
}

interface WhereFragment {
  text: string
  params: unknown[]
}

/**
 * 构造列表/导出共用的筛选条件
 * @param filter 筛选条件
 * @param timeZone 业务时区，用于把 submitted_at 换算成自然日
 */
function buildFilterWhere(filter: SubmissionFilter, timeZone: string): WhereFragment {
  const conditions: string[] = ['deleted_at IS NULL']
  const params: unknown[] = []
  // 统一占位符生成器，保证参数顺序与 SQL 一致
  const placeholder = (value: unknown): string => {
    params.push(value)
    return `$${params.length}`
  }

  if (filter.keyword) {
    const pattern = placeholder(`%${escapeLike(filter.keyword)}%`)
    conditions.push(`(name ILIKE ${pattern} ESCAPE '\\' OR mobile LIKE ${pattern} ESCAPE '\\')`)
  }

  if (typeof filter.gender === 'number') {
    conditions.push(`gender = ${placeholder(filter.gender)}`)
  }

  if (filter.channel) {
    conditions.push(`channel = ${placeholder(filter.channel)}`)
  }

  // 时区占位符按需创建，避免传入未被引用的参数
  let timeZonePlaceholder: string | null = null
  const timeZoneParam = (): string => {
    if (!timeZonePlaceholder) timeZonePlaceholder = placeholder(timeZone)
    return timeZonePlaceholder
  }

  if (filter.startDate) {
    conditions.push(
      `(submitted_at AT TIME ZONE ${timeZoneParam()})::date >= ${placeholder(filter.startDate)}::date`
    )
  }

  if (filter.endDate) {
    conditions.push(
      `(submitted_at AT TIME ZONE ${timeZoneParam()})::date <= ${placeholder(filter.endDate)}::date`
    )
  }

  return { text: `WHERE ${conditions.join(' AND ')}`, params }
}

/** 新增一条提交记录，返回落库后的记录（含服务端生成的 record_id） */
export async function insertEntry(input: NewEntryInput): Promise<SubmissionRecord> {
  const { rows } = await pool.query<EntryRow>(
    `INSERT INTO entries (name, mobile, gender, age, channel, scene, request_id, agree_policy, source_ip, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING ${ENTRY_COLUMNS}`,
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
  return mapEntry(row)
}

/**
 * 按幂等键查询记录（包含已软删除记录）
 * 同一 requestId 的重复请求直接返回首次落库结果，不新增记录。
 */
export async function findEntryByRequestId(requestId: string): Promise<SubmissionRecord | null> {
  const { rows } = await pool.query<EntryRow>(
    `SELECT ${ENTRY_COLUMNS} FROM entries WHERE request_id = $1 LIMIT 1`,
    [requestId]
  )
  const row = rows[0]
  return row ? mapEntry(row) : null
}

/** 判断手机号是否已存在（仅未删除记录参与唯一校验） */
export async function existsActiveMobile(mobile: string): Promise<boolean> {
  const { rows } = await pool.query<{ exists: boolean }>(
    'SELECT EXISTS (SELECT 1 FROM entries WHERE mobile = $1 AND deleted_at IS NULL) AS exists',
    [mobile]
  )
  return rows[0]?.exists === true
}

/** 分页查询提交记录，默认按提交时间倒序 */
export async function listEntries(
  filter: SubmissionFilter,
  page: number,
  pageSize: number,
  timeZone: string
): Promise<PageResult<SubmissionRecord>> {
  const where = buildFilterWhere(filter, timeZone)
  const offset = (page - 1) * pageSize
  const limitPlaceholder = `$${where.params.length + 1}`
  const offsetPlaceholder = `$${where.params.length + 2}`

  const [listResult, countResult] = await Promise.all([
    pool.query<EntryRow>(
      `SELECT ${ENTRY_COLUMNS} FROM entries ${where.text}
       ORDER BY submitted_at DESC, id DESC
       LIMIT ${limitPlaceholder} OFFSET ${offsetPlaceholder}`,
      [...where.params, pageSize, offset]
    ),
    pool.query<{ total: number }>(
      `SELECT count(*)::bigint AS total FROM entries ${where.text}`,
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
    `SELECT ${ENTRY_COLUMNS} FROM entries WHERE record_id = $1 AND deleted_at IS NULL LIMIT 1`,
    [recordId]
  )
  const row = rows[0]
  return row ? mapEntry(row) : null
}

/**
 * 软删除单条记录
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

/** 按筛选条件查询全量记录（CSV 导出用） */
export async function listEntriesForExport(
  filter: SubmissionFilter,
  timeZone: string
): Promise<SubmissionRecord[]> {
  const where = buildFilterWhere(filter, timeZone)
  const { rows } = await pool.query<EntryRow>(
    `SELECT ${ENTRY_COLUMNS} FROM entries ${where.text} ORDER BY submitted_at DESC, id DESC`,
    where.params
  )
  return rows.map(mapEntry)
}
