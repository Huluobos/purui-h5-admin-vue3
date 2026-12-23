import { loadActivityData } from '../repositories/activity-data.repository'
import type { ActivityDataAnalysis } from '../types/domain'
import { ApiError, ErrorCode } from '../utils/errors'

/**
 * 活动数据码服务
 *
 * H5 合作企业扫码进入 /data 页面，按 activityId + 链接凭证 t 读取本场活动获客数据分析。
 * 客户无需登录，但 t 为 64 位随机十六进制串（不可猜测），
 * 与自增 activityId 双重校验，避免遍历活动读取全部客户姓名与手机号。
 * 凭证缺失、格式错误或不匹配统一返回 40301，不泄露活动是否存在。
 */

/** 64 位小写十六进制随机凭证 */
const DATA_TOKEN_PATTERN = /^[0-9a-f]{64}$/

/** 读取活动获客数据分析 */
export async function getActivityData(
  activityId: string,
  dataToken: string | undefined
): Promise<ActivityDataAnalysis> {
  const id = Number(activityId)
  if (!Number.isInteger(id) || id <= 0) {
    throw new ApiError(ErrorCode.INVALID_PARAMS, '活动 ID 格式不正确')
  }
  if (!dataToken || !DATA_TOKEN_PATTERN.test(dataToken)) {
    throw new ApiError(ErrorCode.FORBIDDEN, '数据码无效或已失效，请重新扫描活动数据码')
  }
  const data = await loadActivityData(id, dataToken)
  if (!data) {
    throw new ApiError(ErrorCode.FORBIDDEN, '数据码无效或已失效，请重新扫描活动数据码')
  }
  return data
}
