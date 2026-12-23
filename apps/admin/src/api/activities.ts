import { appConfig } from '@/config'
import type {
  ActivityDetail,
  ActivityListItem,
  ActivityStatus,
  CreateActivityPayload
} from '@/types/marketing'
import { cleanParams, request } from './http'
import { mockApi } from './mock'

/**
 * 营销活动接口（与 apps/server/src/routes/admin-activities.routes.ts 对齐）
 *
 * - GET    /admin/activities?nameKeyword=&userId=&companyKeyword=&startDate=&endDate=&activityStatus=  活动列表（支持筛选）
 * - POST   /admin/activities                 创建活动（主表 + 副表同事务）
 * - GET    /admin/activities/:activityId    活动详情（含组件配置）
 * - GET    /admin/activities/:activityId/data-token  数据码访问凭证（仅后台鉴权后可读取）
 * - PUT    /admin/activities/:activityId    编辑活动
 * - DELETE /admin/activities/:activityId    软删除活动（所有登录用户，营销人员仅限自己名下）
 */

/** 活动列表查询参数（全部可选） */
export interface ActivityListQuery {
  /** 活动名称模糊匹配 */
  nameKeyword?: string
  /** 营销人员 ID 精确匹配 */
  userId?: string | number
  /** 合作企业名称模糊匹配 */
  companyKeyword?: string
  /** 创建时间起点（YYYY-MM-DD） */
  startDate?: string
  /** 创建时间终点（YYYY-MM-DD） */
  endDate?: string
  /** 活动状态：ongoing 正在进行 / pending 待开始 / expired 已过期 */
  activityStatus?: ActivityStatus
}

/** 营销活动列表（支持筛选） */
export function fetchActivities(query: ActivityListQuery = {}): Promise<ActivityListItem[]> {
  if (appConfig.useMock) {
    return mockApi.listActivities({ activityStatus: query.activityStatus })
  }
  return request<ActivityListItem[]>({
    url: '/admin/activities',
    method: 'get',
    params: cleanParams({ ...query })
  })
}

/** 创建营销活动 */
export function createActivity(payload: CreateActivityPayload): Promise<ActivityDetail> {
  if (appConfig.useMock) {
    return mockApi.createActivity(payload)
  }
  return request<ActivityDetail>({
    url: '/admin/activities',
    method: 'post',
    data: payload
  })
}

/** 活动详情（含组件配置） */
export function fetchActivityDetail(activityId: string): Promise<ActivityDetail> {
  if (appConfig.useMock) {
    return mockApi.getActivityDetail(activityId)
  }
  return request<ActivityDetail>({
    url: `/admin/activities/${activityId}`,
    method: 'get'
  })
}

/**
 * 获取数据码访问凭证（仅后台登录后可读取）
 * 凭证写入数据码二维码链接的 t 参数，客户扫码无需登录，但无法自行枚举得到。
 */
export function fetchActivityDataToken(activityId: string): Promise<{ dataToken: string }> {
  if (appConfig.useMock) {
    return Promise.resolve({ dataToken: 'mock-data-token-' + activityId })
  }
  return request<{ dataToken: string }>({
    url: `/admin/activities/${activityId}/data-token`,
    method: 'get'
  })
}

/** 更新营销活动（请求体与创建一致，PUT /admin/activities/:activityId） */
export function updateActivity(activityId: string, payload: CreateActivityPayload): Promise<ActivityDetail> {
  if (appConfig.useMock) {
    return mockApi.updateActivity(activityId, payload)
  }
  return request<ActivityDetail>({
    url: `/admin/activities/${activityId}`,
    method: 'put',
    data: payload
  })
}

/** 软删除营销活动（所有登录用户，营销人员仅限自己名下） */
export function deleteActivity(activityId: string): Promise<void> {
  if (appConfig.useMock) {
    return mockApi.deleteActivity(activityId)
  }
  return request<void>({
    url: `/admin/activities/${activityId}`,
    method: 'delete'
  })
}
