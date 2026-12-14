import { isConstraint } from '../db/pg-error'
import {
  existsActiveMobile,
  findEntryByRequestId,
  insertEntry
} from '../repositories/entries.repository'
import type { GenderCode } from '../types/domain'
import { ApiError, ErrorCode } from '../utils/errors'
import { logger } from '../utils/logger'

/** 提交接口的入参（已通过参数校验） */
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

/** 提交结果（与前端 EntrySubmitResult 一致） */
export interface SubmitEntryResult {
  recordId: string
  submittedAt: string
}

/**
 * 提交表单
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
    return { recordId: existing.recordId, submittedAt: existing.submittedAt }
  }

  if (await existsActiveMobile(input.mobile)) {
    throw new ApiError(ErrorCode.MOBILE_DUPLICATED, '该手机号已提交过，请勿重复提交')
  }

  try {
    const record = await insertEntry({ ...input, sourceIp: meta.ip, userAgent: meta.userAgent })
    logger.info({ recordId: record.recordId, channel: record.channel }, 'H5 表单提交成功')
    return { recordId: record.recordId, submittedAt: record.submittedAt }
  } catch (error) {
    // 并发重复提交：同一个 requestId 同时到达
    if (isConstraint(error, 'entries_request_id_key')) {
      const record = await findEntryByRequestId(input.requestId)
      if (record) {
        logger.info({ recordId: record.recordId }, '并发重复请求，返回已有提交记录')
        return { recordId: record.recordId, submittedAt: record.submittedAt }
      }
    }
    // 并发重复手机号：由「未删除记录手机号唯一」索引兜底
    if (isConstraint(error, 'entries_mobile_active_key')) {
      throw new ApiError(ErrorCode.MOBILE_DUPLICATED, '该手机号已提交过，请勿重复提交')
    }
    throw error
  }
}
