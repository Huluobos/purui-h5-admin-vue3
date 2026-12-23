import { appConfig } from '@/config'
import type { PageResult } from '@/types/api'
import type { ActivityListItem, MyActivityCounts } from '@/types/marketing'
import type {
  MarketerStats,
  StatsOverview,
  SubmissionFilter,
  SubmissionQuery,
  SubmissionRecord,
  TodayScanStat
} from '@/types/submission'
import { cleanParams, request, requestBlob } from './http'
import { mockApi } from './mock'

/**
 * 提交记录相关接口
 * 接口契约（与项目1、后端保持同一套响应结构与错误码，详见 doc/接口契约.md）：
 *   1. POST   /submissions                项目1 H5 提交表单（后台不调用，仅契约对齐）
 *   2. GET    /admin/submissions          分页查询提交记录
 *   3. DELETE /admin/submissions/:id      删除单条记录
 *   4. GET    /admin/stats/today-scan     当日扫码数量
 *   另：GET /admin/submissions/export 导出 CSV，GET /admin/stats/overview 看板聚合统计，
 *        GET /admin/stats/marketers 营销人员维度统计（仅管理员）。
 *
 * 数据可见性：营销人员只能看到自己名下的数据，由服务端强制。
 */

/** 分页查询提交记录 */
export function fetchSubmissions(query: SubmissionQuery): Promise<PageResult<SubmissionRecord>> {
  if (appConfig.useMock) {
    return mockApi.submissions(query)
  }
  return request<PageResult<SubmissionRecord>>({
    url: '/admin/submissions',
    method: 'get',
    params: cleanParams({ ...query })
  })
}

/** 查询单条记录详情 */
export function fetchSubmissionDetail(recordId: string): Promise<SubmissionRecord> {
  if (appConfig.useMock) {
    return mockApi.detail(recordId)
  }
  return request<SubmissionRecord>({
    url: `/admin/submissions/${encodeURIComponent(recordId)}`,
    method: 'get'
  })
}

/** 数据看板统计总览 */
export function fetchStatsOverview(): Promise<StatsOverview> {
  if (appConfig.useMock) {
    return mockApi.stats()
  }
  return request<StatsOverview>({
    url: '/admin/stats/overview',
    method: 'get'
  })
}

/**
 * 当日扫码数量
 * 口径：提交日期为今天且 channel === 'qr' 的记录数，
 * 与列表按「渠道=扫码 + 提交日期=今天」筛选后的 total 完全一致。
 */
export function fetchTodayScanStat(): Promise<TodayScanStat> {
  if (appConfig.useMock) {
    return mockApi.todayScan()
  }
  return request<TodayScanStat>({
    url: '/admin/stats/today-scan',
    method: 'get'
  })
}

/**
 * 营销人员维度统计（仅管理员可访问）
 *   - acquisition：获客统计（y 轴提交数量、x 轴营销人员名称）；
 *   - activityCount：活动数量统计（y 轴活动数量、x 轴营销人员名称）。
 */
export function fetchMarketerStats(): Promise<MarketerStats> {
  if (appConfig.useMock) {
    return mockApi.marketerStats()
  }
  return request<MarketerStats>({
    url: '/admin/stats/marketers',
    method: 'get'
  })
}

/**
 * 「我的活动」数量统计（仅营销人员看板展示）
 * 服务端按 DataScope 强制限定为当前登录营销人员名下的活动。
 */
export function fetchMyActivityCounts(): Promise<MyActivityCounts> {
  if (appConfig.useMock) {
    return mockApi.myActivityCounts()
  }
  return request<MyActivityCounts>({
    url: '/admin/stats/my-activities',
    method: 'get'
  })
}

/**
 * 看板活动分页列表（仅管理员：待开始 / 正在进行）
 * 服务端按开始时间距当前时间的远近排序，离得近的排在前面。
 */
export function fetchActivityStatusList(
  status: 'pending' | 'ongoing',
  page: number,
  pageSize: number
): Promise<PageResult<ActivityListItem>> {
  if (appConfig.useMock) {
    return mockApi.activityStatusList(status, page, pageSize)
  }
  return request<PageResult<ActivityListItem>>({
    url: '/admin/stats/activity-list',
    method: 'get',
    params: { status, page, pageSize }
  })
}

/**
 * 删除单条提交记录
 * 删除后由调用方刷新列表与看板统计；记录不存在时后端返回业务码 40401。
 */
export function deleteSubmission(recordId: string): Promise<void> {
  if (appConfig.useMock) {
    return mockApi.deleteRecord(recordId)
  }
  return request<void>({
    url: `/admin/submissions/${encodeURIComponent(recordId)}`,
    method: 'delete'
  })
}

/**
 * 导出 CSV
 * 说明：导出走独立接口，由后端按筛选条件生成全量文件，
 * 前端只负责触发下载，避免为了导出把全量数据拉到浏览器再拼装。
 */
export function exportSubmissions(
  filter: SubmissionFilter
): Promise<{ blob: Blob; filename: string }> {
  if (appConfig.useMock) {
    return mockApi.exportCsv(filter)
  }
  return requestBlob({
    url: '/admin/submissions/export',
    method: 'get',
    params: cleanParams({ ...filter })
  })
}
