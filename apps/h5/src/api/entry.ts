import { appConfig } from '@/config'
import type {
  ActivityDataAnalysis,
  BatchSubmitPayload,
  BatchSubmitResult,
  MarketingActivity
} from '@/types/entry'
import { request } from './http'
import {
  buildMockActivity,
  buildMockActivityData,
  mockBatchSubmit,
  mockSingleSubmit,
  mockRevokeBatch
} from './mock'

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

/**
 * 获取数据码页面的活动获客数据分析（H5 无需登录）
 * 合作企业扫码进入 /data 页面时调用，按活动 ID 读取本场活动的获客统计与列表。
 */
export async function getActivityData(activityId: string): Promise<ActivityDataAnalysis> {
  if (appConfig.useMock) return buildMockActivityData(activityId)
  return request<ActivityDataAnalysis>({
    url: `/entry/activity-data/${encodeURIComponent(activityId)}`,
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
 * 用户撤销整批提交（点击"再次提交"按钮触发）
 * - 按批次幂等键软删后端记录（deleted_at 非空，deleted_by 留空表示用户自删）；
 * - 撤销后同手机号可以重新提交。
 */
export async function revokeBatch(payload: {
  activityId: string
  requestId: string
}): Promise<{ deletedCount: number }> {
  if (appConfig.useMock) return mockRevokeBatch(payload)
  return request<{ deletedCount: number }>({
    url: '/entry/revoke-batch',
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
