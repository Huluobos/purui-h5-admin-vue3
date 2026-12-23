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
  buildMockMarketingQrcode,
  mockBatchSubmit,
  mockSingleSubmit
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
 * 合作企业扫码进入 /data 页面时调用，需同时携带数据码链接中的随机凭证 t；
 * 服务端按 activityId + t 双重校验，避免通过自增活动 ID 遍历客户数据。
 */
export async function getActivityData(
  activityId: string,
  dataToken: string
): Promise<ActivityDataAnalysis> {
  if (appConfig.useMock) return buildMockActivityData(activityId)
  return request<ActivityDataAnalysis>({
    url: `/entry/activity-data/${encodeURIComponent(activityId)}`,
    method: 'GET',
    params: { t: dataToken }
  })
}

/**
 * 按用户随机访问凭证查询所属营销人员的微信二维码（H5 咨询弹窗用）
 * 无需登录，服务端凭 accessToken 反查所属营销人员，不信任自增 userId。
 */
export async function getMarketingQrcode(
  accessToken: string
): Promise<{ marketerName: string; wechatQrcodeUrl: string }> {
  if (appConfig.useMock) return buildMockMarketingQrcode(accessToken)
  return request<{ marketerName: string; wechatQrcodeUrl: string }>({
    url: '/entry/marketing-qrcode',
    method: 'GET',
    params: { accessToken }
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
