import { env } from '../config/env'
import {
  findActiveEntryByRecordId,
  listEntries,
  listEntriesForExport,
  softDeleteEntry
} from '../repositories/entries.repository'
import { insertAuditLogSafely } from '../repositories/users.repository'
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
import { resolveScope } from '../utils/scope'

/** 请求元信息（审计用） */
interface AuditContext {
  ip: string
  userAgent: string
}

/**
 * 分页查询提交记录
 *
 * 数据可见范围由登录角色强制：营销人员只能看到自己名下的记录，
 * 即使前端传入他人的 marketerId 也会被覆盖为自身。
 */
export function listSubmissions(
  filter: SubmissionFilter,
  page: number,
  pageSize: number,
  admin: AdminUser | undefined
): Promise<PageResult<SubmissionRecord>> {
  const scope = resolveScope(admin)
  // 营销人员的可见范围恒定为自己，前端传入的 marketerId 忽略
  const effectiveFilter: SubmissionFilter =
    scope.marketerId === undefined ? filter : { ...filter, marketerId: undefined }
  return listEntries(effectiveFilter, page, pageSize, env.appTimezone, scope)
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
    userId: Number(admin.id),
    username: admin.username,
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
 *
 * 数据可见范围同样由登录角色强制，导出不会绕过隔离规则。
 */
export async function exportSubmissions(
  filter: SubmissionFilter,
  admin: AdminUser,
  context: AuditContext
): Promise<CsvExportResult> {
  const scope = resolveScope(admin)
  const effectiveFilter: SubmissionFilter =
    scope.marketerId === undefined ? filter : { ...filter, marketerId: undefined }
  const records = await listEntriesForExport(effectiveFilter, env.appTimezone, scope)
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
    userId: Number(admin.id),
    username: admin.username,
    action: 'export_records',
    targetType: 'entry',
    detail: { filters: filter, count: records.length },
    ip: context.ip,
    userAgent: context.userAgent
  })
  logger.info({ operator: admin.username, count: records.length }, '导出提交记录 CSV')

  return { filename, content: buildCsv(headers, rows) }
}
