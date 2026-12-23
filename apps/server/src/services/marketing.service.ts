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
  AdminUser,
  CreateActivityInput
} from '../types/domain'
import { formatActivityTime, resolveActivityStatus } from '../utils/activity-status'
import { ApiError, ErrorCode } from '../utils/errors'
import { logger } from '../utils/logger'
import { resolveScope } from '../utils/scope'

/** 请求元信息（审计用，当前创建活动暂不需要审计，预留接口） */
interface Context {
  operator?: string
}

// ===========================================================================
// 活动列表 / 详情
// ===========================================================================

/**
 * 营销活动列表（后台管理使用，支持筛选）
 *
 * 数据可见范围由登录角色强制：营销人员只能看到自己创建的活动。
 */
export async function getActivityList(
  filter: ActivityListFilter = {},
  admin?: AdminUser
): Promise<ActivityListItem[]> {
  const scope = resolveScope(admin)
  // 营销人员恒定只查自己的活动，前端传入的 userId 忽略
  const effectiveFilter: ActivityListFilter =
    scope.marketerId === undefined ? filter : { ...filter, userId: undefined }
  return listActivities(effectiveFilter, scope)
}

/**
 * 软删除营销活动
 * - 所有登录用户均可删除，但服务端按 DataScope 强制限定：营销人员只能删除自己创建的活动。
 * - 活动下还有未删除的提交记录时也允许删除（软删只是让活动从投放侧消失，
 *   历史 entries 记录保留作为审计证据）。
 * - 已删除、不存在或不在可见范围内时抛 ACTIVITY_NOT_FOUND (40402)。
 */
export async function deleteActivity(
  activityId: string,
  context?: Context,
  admin?: AdminUser
): Promise<void> {
  if (!/^\d+$/.test(activityId)) {
    throw new ApiError(ErrorCode.ACTIVITY_NOT_FOUND, '活动不存在')
  }
  const ok = await softDeleteActivity(Number(activityId), resolveScope(admin))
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
 *
 * @param admin 传入登录账号时按角色限定可见范围（营销人员看不到他人活动）；
 *               不传则不做限制（H5 公开接口场景）。
 */
export async function getActivityDetail(
  activityId: string,
  admin?: AdminUser
): Promise<ActivityDetail> {
  if (!/^\d+$/.test(activityId)) {
    throw new ApiError(ErrorCode.ACTIVITY_NOT_FOUND, '活动不存在')
  }
  const detail = await findActivityWithFields(Number(activityId), resolveScope(admin))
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
 * - **营销人员只能为自己创建活动**：服务端强制把 userId 覆盖为自身账号，
 *   前端传入他人 userId 也不会生效；
 * - 创建后返回完整活动详情（含配置列表）。
 */
export async function addActivity(
  input: CreateActivityInput,
  context?: Context,
  admin?: AdminUser
): Promise<ActivityDetail> {
  const scope = resolveScope(admin)
  const effectiveInput: CreateActivityInput =
    scope.marketerId === undefined
      ? input
      : { ...input, userId: String(scope.marketerId) }

  const detail = await createActivity(effectiveInput)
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
 * - 营销人员只能编辑自己创建的活动，且不能把活动转给其他人；
 * - service 层负责参数合法性校验（activityId 格式）+ 审计日志。
 */
export async function updateActivity(
  activityId: string,
  input: CreateActivityInput,
  context?: Context,
  admin?: AdminUser
): Promise<ActivityDetail> {
  if (!/^\d+$/.test(activityId)) {
    throw new ApiError(ErrorCode.ACTIVITY_NOT_FOUND, '活动不存在')
  }
  const scope = resolveScope(admin)
  const effectiveInput: CreateActivityInput =
    scope.marketerId === undefined
      ? input
      : { ...input, userId: String(scope.marketerId) }

  const detail = await updateActivityRepo(Number(activityId), effectiveInput, scope)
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
 * H5 批量提交时校验活动是否存在、是否在有效时间范围内，
 * 并返回活动的 user_id（营销人员）供 entries 表写入 marketing_user_id。
 * 未开始 / 已过期均直接拒绝，防止绕过 H5 页面时间判断提交数据。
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
  const status = resolveActivityStatus(activity.startTime, activity.endTime)
  if (status === 'pending') {
    throw new ApiError(
      ErrorCode.ACTIVITY_NOT_STARTED,
      `活动尚未开始，开始时间：${formatActivityTime(new Date(activity.startTime!))}`
    )
  }
  if (status === 'expired') {
    throw new ApiError(
      ErrorCode.ACTIVITY_EXPIRED,
      `活动已结束，结束时间：${formatActivityTime(new Date(activity.endTime!))}`
    )
  }
  return { id: activity.id, userId: activity.userId }
}
