import { appConfig } from '@/config'
import type {
  BatchSubmitPayload,
  BatchSubmitResult,
  MarketingActivity
} from '@/types/entry'
import { request } from './http'
import { buildMockActivity, mockBatchSubmit, mockSingleSubmit } from './mock'

/**
 * H5 侧营销活动 + 批量提交接口
 *
 * 契约见 doc/营销码管理接口契约.md §5.3 / §6.1。
 * VITE_USE_MOCK=true 时全部走 mock，便于在后端未就绪时跑通链路。
 */

/** 获取营销活动详情 + 表单配置（H5 无需登录） */
export async function getActivity(activityId: string): Promise<MarketingActivity> {
  if (appConfig.useMock) return buildMockActivity(activityId)
  return request<MarketingActivity>({
    url: `/entry/activity/${encodeURIComponent(activityId)}`,
    method: 'GET'
  })
}

/** 批量提交：家长 + 多条孩子（见契约 §6.1） */
export async function submitBatch(payload: BatchSubmitPayload): Promise<BatchSubmitResult> {
  if (appConfig.useMock) return mockBatchSubmit(payload)
  return request<BatchSubmitResult>({
    url: '/entry/submit-batch',
    method: 'POST',
    data: payload
  })
}

/**
 * 单条提交（保留旧接口，兼容未迁移的 H5）
 * 本项目的新流程全部走 submitBatch；此函数留给旧单字段场景，暂未调用。
 */
export async function submitSingle(payload: {
  name: string
  mobile: string
  gender?: number
  age?: number | null
  requestId: string
  agreePolicy: boolean
  channel?: string
  scene?: string
  activityId?: string
}): Promise<{ recordId: string; submittedAt: string }> {
  if (appConfig.useMock) return mockSingleSubmit(payload)
  return request<{ recordId: string; submittedAt: string }>({
    url: '/entry/submit',
    method: 'POST',
    data: payload
  })
}
