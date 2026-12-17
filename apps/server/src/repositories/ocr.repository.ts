import { pool } from '../db/pool'
import type { ReceiptResult } from '../services/receipt-parser'

/**
 * 验光单识别结果数据访问层（ocr_results 子表）
 * 一个用户（entries.id）可多次识别，保留历史，查询按 id 倒序取最新。
 */

/** 数据库行结构 */
type OcrRow = {
  id: number
  entry_id: number
  record_id: string
  status: string
  result_json: ReceiptResult
  raw_json: unknown
  confidence: number | string | null
  image_name: string
  created_at: Date
}

/** 对外返回结构（驼峰） */
export interface OcrResultRecord {
  id: number
  entryId: number
  recordId: string
  status: 'success' | 'need_review'
  result: ReceiptResult
  confidence: number | null
  imageName: string
  createdAt: string
}

function mapRow(row: OcrRow): OcrResultRecord {
  return {
    id: row.id,
    entryId: row.entry_id,
    recordId: row.record_id,
    status: row.status as OcrResultRecord['status'],
    result: row.result_json,
    confidence: row.confidence === null ? null : Number(row.confidence),
    imageName: row.image_name,
    createdAt: row.created_at.toISOString()
  }
}

/** 新增一条识别结果 */
export async function insertOcrResult(input: {
  entryId: number
  recordId: string
  status: 'success' | 'need_review'
  result: ReceiptResult
  raw: unknown
  confidence: number | null
  imageName: string
}): Promise<OcrResultRecord> {
  const { rows } = await pool.query<OcrRow>(
    `INSERT INTO ocr_results
       (entry_id, record_id, status, result_json, raw_json, confidence, image_name)
     VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7)
     RETURNING id, entry_id, record_id, status, result_json, raw_json, confidence, image_name, created_at`,
    [
      input.entryId,
      input.recordId,
      input.status,
      JSON.stringify(input.result),
      JSON.stringify(input.raw ?? null),
      input.confidence,
      input.imageName
    ]
  )
  const row = rows[0]
  if (!row) throw new Error('写入识别结果失败：数据库未返回记录')
  return mapRow(row)
}

/** 按用户 id 取最新一条识别结果 */
export async function findLatestByEntryId(entryId: number): Promise<OcrResultRecord | null> {
  const { rows } = await pool.query<OcrRow>(
    `SELECT id, entry_id, record_id, status, result_json, raw_json, confidence, image_name, created_at
       FROM ocr_results
      WHERE entry_id = $1
      ORDER BY id DESC
      LIMIT 1`,
    [entryId]
  )
  const row = rows[0]
  return row ? mapRow(row) : null
}

/** 按用户 id 取全部历史（倒序） */
export async function listByEntryId(entryId: number): Promise<OcrResultRecord[]> {
  const { rows } = await pool.query<OcrRow>(
    `SELECT id, entry_id, record_id, status, result_json, raw_json, confidence, image_name, created_at
       FROM ocr_results
      WHERE entry_id = $1
      ORDER BY id DESC`,
    [entryId]
  )
  return rows.map(mapRow)
}

/**
 * 批量查询：给定 record_id 列表，返回哪些用户已有识别结果（后台"视力"列用）
 * 返回 Map<record_id, OcrResultRecord>，取每个用户最新一条。
 */
export async function findLatestByRecordIds(recordIds: string[]): Promise<Map<string, OcrResultRecord>> {
  const map = new Map<string, OcrResultRecord>()
  if (recordIds.length === 0) return map

  const { rows } = await pool.query<OcrRow>(
    `SELECT DISTINCT ON (record_id)
            id, entry_id, record_id, status, result_json, raw_json, confidence, image_name, created_at
       FROM ocr_results
      WHERE record_id = ANY($1::varchar[])
      ORDER BY record_id, id DESC`,
    [recordIds]
  )
  for (const row of rows) map.set(row.record_id, mapRow(row))
  return map
}

/** 按 record_id 取最新一条识别结果（后台详情 Popover 用） */
export async function findLatestByRecordId(recordId: string): Promise<OcrResultRecord | null> {
  const { rows } = await pool.query<OcrRow>(
    `SELECT id, entry_id, record_id, status, result_json, raw_json, confidence, image_name, created_at
       FROM ocr_results
      WHERE record_id = $1
      ORDER BY id DESC
      LIMIT 1`,
    [recordId]
  )
  const row = rows[0]
  return row ? mapRow(row) : null
}
