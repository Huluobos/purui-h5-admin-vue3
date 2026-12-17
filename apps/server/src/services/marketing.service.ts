import {
  createActivity,
  findActivityForSubmit,
  findActivityWithFields,
  listActivities,
  softDeleteActivity,
  updateActivity as updateActivityRepo,
  type ActivityListFilter
} from '../repositories/activities.repository'
import { hasActiveEntryInActivity } from '../repositories/entries.repository'
import type {
  ActivityDetail,
  ActivityListItem,
  CreateActivityInput
} from '../types/domain'
import { ApiError, ErrorCode } from '../utils/errors'
import { logger } from '../utils/logger'

/** 请求元信息（审计用，当前创建活动暂不需要审计，预留接口） */
interface Context {
  operator?: string
}

// ===========================================================================
// 活动列表 / 详情
// ===========================================================================

/** 营销活动列表（后台管理使用，支持筛选） */
export async function getActivityList(filter: ActivityListFilter = {}): Promise<ActivityListItem[]> {
  return listActivities(filter)
}

/**
 * 软删除营销活动
 * - 活动下还有未删除的提交记录时也允许删除（软删只是让活动从投放侧消失，
 *   历史 entries 记录保留作为审计证据）。
 * - 已删除或不存在时抛 ACTIVITY_NOT_FOUND (40402)。
 */
export async function deleteActivity(activityId: string, context?: Context): Promise<void> {
  if (!/^\d+$/.test(activityId)) {
    throw new ApiError(ErrorCode.ACTIVITY_NOT_FOUND, '活动不存在')
  }
  const ok = await softDeleteActivity(Number(activityId))
  if (!ok) {
    throw new ApiError(ErrorCode.ACTIVITY_NOT_FOUND, '活动不存在或已删除')
  }
  logger.info({ activityId }, '营销活动已软删除')
  if (context?.operator) {
    logger.info({ operator: context.operator, activityId }, '操作营销活动删除')
  }
}

/**
 * 按 activityId 获取活动详情 + 表单组件配置
 * 同时供后台查看和 H5 渲染表单使用。
 * 未找到或已软删除返回 40402，H5 据此提示「活动不存在」。
 * 返回体附带 alreadySubmitted，H5 首次进来时用来判断是否直接跳成功页。
 */
export async function getActivityDetail(activityId: string): Promise<ActivityDetail> {
  if (!/^\d+$/.test(activityId)) {
    throw new ApiError(ErrorCode.ACTIVITY_NOT_FOUND, '活动不存在')
  }
  const detail = await findActivityWithFields(Number(activityId))
  if (!detail) {
    throw new ApiError(ErrorCode.ACTIVITY_NOT_FOUND, '活动不存在或已关闭')
  }
  // 活动下是否还有未删除的提交记录（H5 用来判断重复扫码）
  detail.alreadySubmitted = await hasActiveEntryInActivity(activityId)
  return detail
}

// ===========================================================================
// 创建活动
// ===========================================================================

/**
 * 创建营销活动：主表 + 组件配置同事务写入
 * - 组件配置至少 1 个，字段校验由上层路由完成；
 * - 营销人员 userId 必须是活跃用户，否则在查询时会被 JOIN 过滤掉；
 * - 创建后返回完整活动详情（含配置列表）。
 */
export async function addActivity(
  input: CreateActivityInput,
  context?: Context
): Promise<ActivityDetail> {
  const detail = await createActivity(input)
  logger.info(
    { activityId: detail.id, name: detail.name, userId: detail.userId, fieldCount: detail.fields.length },
    '营销活动已创建'
  )
  if (context?.operator) {
    logger.info({ operator: context.operator, activityId: detail.id }, '操作营销活动创建')
  }
  return detail
}

// ===========================================================================
// 编辑活动
// ===========================================================================

/**
 * 编辑营销活动：主表字段 + 组件配置整体替换
 * - 活动不存在抛 ACTIVITY_NOT_FOUND (40402)；
 * - service 层负责参数合法性校验（activityId 格式）+ 审计日志。
 */
export async function updateActivity(
  activityId: string,
  input: CreateActivityInput,
  context?: Context
): Promise<ActivityDetail> {
  if (!/^\d+$/.test(activityId)) {
    throw new ApiError(ErrorCode.ACTIVITY_NOT_FOUND, '活动不存在')
  }
  const detail = await updateActivityRepo(Number(activityId), input)
  if (!detail) {
    throw new ApiError(ErrorCode.ACTIVITY_NOT_FOUND, '活动不存在或已关闭')
  }
  logger.info(
    { activityId, fieldCount: detail.fields.length },
    '营销活动已更新'
  )
  if (context?.operator) {
    logger.info({ operator: context.operator, activityId }, '操作营销活动编辑')
  }
  return detail
}

// ===========================================================================
// H5 提交时的活动校验
// ===========================================================================

/**
 * H5 批量提交时校验 activityId 是否存在，并返回活动的 user_id（营销人员），
 * 供 entries 表写入 marketing_user_id。
 */
export async function resolveActivityForSubmit(
  activityId: string
): Promise<{ id: number; userId: number }> {
  if (!/^\d+$/.test(activityId)) {
    throw new ApiError(ErrorCode.ACTIVITY_NOT_FOUND, '活动不存在')
  }
  const activity = await findActivityForSubmit(Number(activityId))
  if (!activity) {
    throw new ApiError(ErrorCode.ACTIVITY_NOT_FOUND, '活动不存在或已关闭')
  }
  return activity
}
