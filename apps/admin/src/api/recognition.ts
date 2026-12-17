import { appConfig } from '@/config'
import type { ReceiptResult } from '@/types/recognition'
import { request } from './http'

/**
 * 后台验光识别结果接口
 * 用于提交记录列表"视力"列：批量查询哪些用户已测 + Popover 展示完整结果。
 */

export interface VisionInfo {
  measured: boolean
  status: 'success' | 'need_review'
  result: ReceiptResult
  createdAt: string
}

/** 批量查询：recordId → 视力识别信息（未测的不在 map 中） */
export async function fetchVisionMap(recordIds: string[]): Promise<Record<string, VisionInfo>> {
  if (appConfig.useMock || recordIds.length === 0) return {}
  return request<Record<string, VisionInfo>>({
    url: '/admin/recognition/vision',
    method: 'get',
    params: { recordIds: recordIds.join(',') }
  })
}
