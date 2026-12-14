import { env } from '../config/env'
import {
  findActiveEntryByRecordId,
  listEntries,
  listEntriesForExport,
  softDeleteEntry
} from '../repositories/entries.repository'
import { insertAuditLogSafely } from '../repositories/admins.repository'
import type {
  AdminUser,
  PageResult,
  SubmissionFilter,
  SubmissionRecord
} from '../types/domain'
import { formatChannelLabel, formatGenderLabel } from '../utils/channel'
import { buildCsv } from '../utils/csv'
import { formatCompactTimestamp, formatDateTime } from '../utils/date'
import { ApiError, ErrorCode } from '../utils/errors'
import { logger } from '../utils/logger'

/** 请求元信息（审计用） */
interface AuditContext {
  ip: string
  userAgent: string
}

/** 分页查询提交记录 */
export function listSubmissions(
  filter: SubmissionFilter,
  page: number,
  pageSize: number
): Promise<PageResult<SubmissionRecord>> {
  return listEntries(filter, page, pageSize, env.appTimezone)
}

/** 查询单条记录详情，不存在或已删除时返回 40401 */
export async function getSubmissionDetail(recordId: string): Promise<SubmissionRecord> {
  const record = await findActiveEntryByRecordId(recordId)
  if (!record) {
    throw new ApiError(ErrorCode.RECORD_NOT_FOUND, '记录不存在或已被删除')
  }
  return record
}

/**
 * 删除单条记录（仅管理员）
 * 采用软删除：保留提交内容与审计信息，删除记录不会再出现在列表与统计中。
 */
export async function deleteSubmission(
  recordId: string,
  admin: AdminUser,
  context: AuditContext
): Promise<void> {
  const deleted = await softDeleteEntry(recordId, admin.username)
  if (!deleted) {
    throw new ApiError(ErrorCode.RECORD_NOT_FOUND, '记录不存在或已被删除')
  }

  await insertAuditLogSafely({
    adminId: Number(admin.id),
    adminUsername: admin.username,
    action: 'delete_record',
    targetType: 'entry',
    targetId: recordId,
    ip: context.ip,
    userAgent: context.userAgent
  })
  logger.info({ recordId, operator: admin.username }, '提交记录已软删除')
}

/** CSV 导出结果 */
export interface CsvExportResult {
  filename: string
  content: string
}

/**
 * 按筛选条件导出全量数据（仅管理员）
 * 列顺序与需求文档一致：记录 ID、姓名、手机号、性别、来源渠道、场景值、提交时间。
 */
export async function exportSubmissions(
  filter: SubmissionFilter,
  admin: AdminUser,
  context: AuditContext
): Promise<CsvExportResult> {
  const records = await listEntriesForExport(filter, env.appTimezone)
  const headers = ['记录 ID', '姓名', '手机号', '性别', '来源渠道', '场景值', '提交时间']
  const rows = records.map((record) => [
    record.recordId,
    record.name,
    record.mobile,
    formatGenderLabel(record.gender),
    formatChannelLabel(record.channel),
    record.scene,
    formatDateTime(new Date(record.submittedAt), env.appTimezone)
  ])

  const filename = `提交记录_${formatCompactTimestamp(new Date(), env.appTimezone)}.csv`

  await insertAuditLogSafely({
    adminId: Number(admin.id),
    adminUsername: admin.username,
    action: 'export_records',
    targetType: 'entry',
    detail: { filters: filter, count: records.length },
    ip: context.ip,
    userAgent: context.userAgent
  })
  logger.info({ operator: admin.username, count: records.length }, '导出提交记录 CSV')

  return { filename, content: buildCsv(headers, rows) }
}
