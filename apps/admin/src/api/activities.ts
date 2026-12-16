import { appConfig } from '@/config'
import type {
  ActivityDetail,
  ActivityListItem,
  CreateActivityPayload
} from '@/types/marketing'
import { request } from './http'
import { mockApi } from './mock'

/**
 * 营销活动接口（与 apps/server/src/routes/admin-activities.routes.ts 对齐）
 *
 * - GET  /admin/activities                活动列表
 * - POST /admin/activities                 创建活动（主表 + 副表同事务）
 * - GET  /admin/activities/:activityId    活动详情（含组件配置）
 */

/** 营销活动列表 */
export function fetchActivities(): Promise<ActivityListItem[]> {
  if (appConfig.useMock) {
    return mockApi.listActivities()
  }
  return request<ActivityListItem[]>({
    url: '/admin/activities',
    method: 'get'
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
