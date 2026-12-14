import { appConfig } from '@/config'
import type { EntryFormPayload, EntrySubmitResult } from '@/types/entry'
import { request } from './http'
import { mockApi } from './mock'

/**
 * 个人信息表单接口
 *
 * 提交契约（本项目实现）：
 *   POST /entry/submit
 *   body: EntryFormPayload（字段定义见 src/types/entry.ts）
 *   resp: { recordId, submittedAt }
 *
 * 后台管理系统读取契约（由后台项目实现，此处仅约定字段，避免两边定义漂移）：
 *   GET /admin/entry/records?channel=&scene=&page=&pageSize=
 *   → { total, list: EntryRecord[] }
 */
export async function submitEntryForm(payload: EntryFormPayload): Promise<EntrySubmitResult> {
  if (appConfig.useMock) return mockApi.submitEntryForm(payload)
  return request<EntrySubmitResult>({
    url: '/entry/submit',
    method: 'POST',
    data: payload
  })
}
