import { isConstraint } from '../db/pg-error'
import {
  existsActiveMobile,
  findAccessTokenByRequestId,
  findEntryByRequestId,
  insertEntriesBatch,
  insertEntry
} from '../repositories/entries.repository'
import { resolveActivityForSubmit } from './marketing.service'
import type { BatchSubmitInput, GenderCode, SubmissionRecord } from '../types/domain'
import { ApiError, ErrorCode } from '../utils/errors'
import { logger } from '../utils/logger'

/** 单条提交接口的入参（已通过参数校验） */
export interface SubmitEntryInput {
  name: string
  mobile: string
  gender: GenderCode
  age?: number
  channel: string
  scene: string
  requestId: string
  agreePolicy: boolean
}

/** 请求元信息（服务端补充，前端不可伪造） */
export interface RequestMeta {
  ip: string
  userAgent: string
}

/** 单条提交结果 */
export interface SubmitEntryResult {
  recordId: string
  submittedAt: string
  /** H5 用户访问凭证，供验光识别接口鉴权 */
  accessToken: string
}

// ===========================================================================
// 单条提交（保留旧接口，兼容未迁移的 H5）
// ===========================================================================

/**
 * 提交表单（单条）
 *
 * 处理顺序：
 *   1. requestId 已存在：直接返回首次落库结果（幂等，弱网重试不产生重复记录）；
 *   2. 手机号已存在（未删除记录）：返回 40901，前端给出「请勿重复提交」提示；
 *   3. 正常插入；并发下由唯一约束兜底，冲突时按冲突约束名分流。
 */
export async function submitEntry(
  input: SubmitEntryInput,
  meta: RequestMeta
): Promise<SubmitEntryResult> {
  const existing = await findEntryByRequestId(input.requestId)
  if (existing) {
    logger.info(
      { recordId: existing.recordId, requestId: input.requestId },
      '命中幂等键，返回已有提交记录'
    )
    const accessToken = (await findAccessTokenByRequestId(input.requestId)) ?? ''
    return { recordId: existing.recordId, submittedAt: existing.submittedAt, accessToken }
  }

  if (await existsActiveMobile(input.mobile)) {
    throw new ApiError(ErrorCode.MOBILE_DUPLICATED, '该手机号已提交过，请勿重复提交')
  }

  try {
    const record = await insertEntry({ ...input, sourceIp: meta.ip, userAgent: meta.userAgent })
    logger.info({ recordId: record.recordId, channel: record.channel }, 'H5 表单提交成功')
    return {
      recordId: record.recordId,
      submittedAt: record.submittedAt,
      accessToken: record.accessToken ?? ''
    }
  } catch (error) {
    // 并发重复提交：同一个 requestId 同时到达
    if (isConstraint(error, 'entries_request_id_key')) {
      const record = await findEntryByRequestId(input.requestId)
      if (record) {
        logger.info({ recordId: record.recordId }, '并发重复请求，返回已有提交记录')
        const accessToken = (await findAccessTokenByRequestId(input.requestId)) ?? ''
        return { recordId: record.recordId, submittedAt: record.submittedAt, accessToken }
      }
    }
    // 并发重复手机号：由「未删除记录手机号唯一」索引兜底
    if (isConstraint(error, 'entries_mobile_active_key')) {
      throw new ApiError(ErrorCode.MOBILE_DUPLICATED, '该手机号已提交过，请勿重复提交')
    }
    throw error
  }
}

// ===========================================================================
// 批量提交（家长 + 多条孩子）
// ===========================================================================

/**
 * 批量提交人员列表（家长 + 多条孩子）
 *
 * 幂等设计：
 * - entries.request_id 全局唯一（迁移 001 已定义），一个 requestId 只对应一条记录；
 * - 批量提交时，前端传入一个 batchRequestId（批次幂等键），后端为每个人员
 *   自动分配独立 requestId = `${batchRequestId}_p${index}`；
 * - 批次级幂等由「batchRequestId + 所有人员的 requestId」共同保证：
 *   如果所有人员的 requestId 均已存在，直接返回已有记录；
 *   否则正常写入（已存在的跳过、新的写入）。
 *
 * 处理顺序：
 *   1. activityId 存在且未软删除（marketing.service 校验）；
 *   2. 为每个人员生成独立 requestId，检查批次级幂等（是否全部已落库）；
 *   3. 手机号重复校验（已存在的未删除记录，以及本批次内部重复）；
 *   4. 事务中按顺序写入：家长先落库拿到数据库行 id，孩子随后写入并绑定 parent_entry_id；
 *   5. 并发下由唯一约束兜底。
 */
export async function submitBatch(
  input: BatchSubmitInput,
  meta: RequestMeta
): Promise<SubmissionRecord[]> {
  // 1. 校验活动存在且未关闭
  const activity = await resolveActivityForSubmit(input.activityId)

  // 2. 为每个人员生成独立 requestId
  //    格式：${batchRequestId}_p0（家长） / ${batchRequestId}_p1（孩子）
  const personsWithRequestId = input.persons.map((person, index) => ({
    ...person,
    requestId: `${input.requestId}_p${index}`
  }))

  // 3. 批次级幂等：检查所有人员的 requestId 是否已存在
  const allExistsResults = await Promise.all(
    personsWithRequestId.map((p) => findEntryByRequestId(p.requestId))
  )
  const allExists = allExistsResults.every((r) => r !== null)
  if (allExists) {
    logger.info(
      { batchRequestId: input.requestId, count: personsWithRequestId.length },
      '批量提交命中幂等键，返回已有记录'
    )
    const tokens = await Promise.all(
      personsWithRequestId.map((p) => findAccessTokenByRequestId(p.requestId))
    )
    return allExistsResults.map((record, index) => ({
      ...(record as SubmissionRecord),
      accessToken: tokens[index] ?? ''
    }))
  }

  // 4. 手机号重复校验（已落库 + 本批次内部）
  const seenMobiles = new Set<string>()
  for (const person of personsWithRequestId) {
    const trimmedMobile = person.mobile.trim()
    if (seenMobiles.has(trimmedMobile)) {
      throw new ApiError(ErrorCode.MOBILE_DUPLICATED, '本次提交中存在重复手机号')
    }
    seenMobiles.add(trimmedMobile)
    if (await existsActiveMobile(trimmedMobile)) {
      throw new ApiError(ErrorCode.MOBILE_DUPLICATED, `手机号 ${trimmedMobile} 已被使用`)
    }
  }

  // 5. 事务批量写入：跳过已存在的，只写新的
  try {
    const records = await insertEntriesBatch({
      activityId: activity.id,
      marketingUserId: activity.userId,
      channel: 'qr', // 批量提交渠道固定为扫码
      scene: input.requestId, // scene 存批次 id，便于后台按批次查
      requestId: input.requestId, // 此处仅用于日志，真正的 requestId 在 personsWithRequestId 里
      agreePolicy: input.agreePolicy,
      sourceIp: meta.ip,
      userAgent: meta.userAgent,
      persons: personsWithRequestId.map((p) => ({
        name: p.name,
        mobile: p.mobile,
        gender: p.gender,
        age: p.age,
        isChild: p.isChild,
        // 把独立 requestId 传给 repository
        requestId: p.requestId
      }))
    })
    logger.info(
      { batchRequestId: input.requestId, activityId: activity.id, count: records.length },
      '批量提交成功'
    )
    return records
  } catch (error) {
    // 并发重复：request_id 唯一约束
    if (isConstraint(error, 'entries_request_id_key')) {
      // 有些记录可能已经落库了，重新查批次中已存在的
      const results = await Promise.all(
        personsWithRequestId.map((p) => findEntryByRequestId(p.requestId))
      )
      const exists = results.filter((r): r is SubmissionRecord => r !== null)
      if (exists.length > 0) {
        logger.info({ batchRequestId: input.requestId }, '批量提交并发重复，返回已有记录')
        const tokens = await Promise.all(
          personsWithRequestId.map((p) => findAccessTokenByRequestId(p.requestId))
        )
        return results
          .map((record, index): SubmissionRecord | null =>
            record ? { ...record, accessToken: tokens[index] ?? '' } : null
          )
          .filter((r): r is SubmissionRecord => r !== null)
      }
    }
    // 并发重复手机号
    if (isConstraint(error, 'entries_mobile_active_key')) {
      throw new ApiError(ErrorCode.MOBILE_DUPLICATED, '提交的手机号中存在重复或冲突')
    }
    throw error
  }
}
