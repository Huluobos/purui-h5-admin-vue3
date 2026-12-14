import { API_ERROR_CODES } from '@/types/api'
import type { EntryFormPayload, EntrySubmitResult } from '@/types/entry'
import { ApiError } from './error'

/**
 * 本地模拟数据（VITE_USE_MOCK=true 时生效）
 * 目的：前端可在后端接口未就绪时跑通「填写 → 提交 → 成功 / 手机号重复」链路。
 * 注意：模拟数据只用于开发自测，不会进入生产环境。
 */

/** 模拟网络延迟 */
const delay = (ms = 300): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** 模拟数据库：记录已提交过的手机号，用于演示重复提交拦截 */
const submittedMobiles = new Set<string>()

export const mockApi = {
  /**
   * 模拟个人信息表单提交
   * 与后端一致的规则：手机号已存在时返回 MOBILE_DUPLICATED（40901）
   */
  async submitEntryForm(payload: EntryFormPayload): Promise<EntrySubmitResult> {
    await delay(400)
    if (!payload.name) {
      throw new ApiError(API_ERROR_CODES.INVALID_PARAM, '姓名不能为空')
    }
    if (submittedMobiles.has(payload.mobile)) {
      throw new ApiError(API_ERROR_CODES.MOBILE_DUPLICATED, '该手机号已提交过，请勿重复提交')
    }
    submittedMobiles.add(payload.mobile)
    return {
      recordId: `rec_${Date.now().toString(36)}`,
      submittedAt: new Date().toISOString()
    }
  }
}
