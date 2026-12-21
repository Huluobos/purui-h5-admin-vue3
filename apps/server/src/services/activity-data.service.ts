import { loadActivityData } from '../repositories/activity-data.repository'
import type { ActivityDataAnalysis } from '../types/domain'
import { ApiError, ErrorCode } from '../utils/errors'

/**
 * 活动数据码服务
 *
 * H5 合作企业扫码进入 /data 页面，按 activityId 读取本场活动的获客数据分析。
 * 数据码为公开二维码，无需登录；活动不存在或已删除时抛 40402。
 */

/** 读取活动获客数据分析 */
export async function getActivityData(activityId: string): Promise<ActivityDataAnalysis> {
  const id = Number(activityId)
  if (!Number.isInteger(id) || id <= 0) {
    throw new ApiError(ErrorCode.INVALID_PARAMS, '活动 ID 格式不正确')
  }
  const data = await loadActivityData(id)
  if (!data) {
    throw new ApiError(ErrorCode.ACTIVITY_NOT_FOUND, '活动不存在或已删除')
  }
  return data
}
