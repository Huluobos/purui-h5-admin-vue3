import { Router } from 'express'
import { z } from 'zod'
import { requireAdmin, requireAuth } from '../middleware/auth'
import {
  getActivityStatusList,
  getMarketerStats,
  getMyActivityCounts,
  getStatsOverview,
  getTodayScanStat
} from '../services/stats.service'
import { asyncHandler } from '../utils/async-handler'
import { sendSuccess } from '../utils/response'
import { parseInput } from '../utils/validation'

/**
 * 后台统计接口
 *   GET /admin/stats/overview      看板总览（累计、今日、趋势、性别分布、活动数指标）
 *   GET /admin/stats/today-scan    当日扫码数量
 *   GET /admin/stats/marketers     营销人员维度统计（仅管理员）
 *   GET /admin/stats/my-activities 「我的活动」数量统计（仅营销人员看板展示）
 *   GET /admin/stats/activity-list 待开始 / 正在进行活动分页列表（仅管理员）
 *
 * 数据隔离：overview、today-scan、my-activities 按登录角色限定可见范围，
 * 营销人员只统计自己名下的数据；marketers 与 activity-list 为全量统计，仅管理员可访问。
 */
const router = Router()

router.get(
  '/overview',
  requireAuth,
  asyncHandler(async (req, res) => {
    sendSuccess(res, await getStatsOverview(req.admin))
  })
)

router.get(
  '/today-scan',
  requireAuth,
  asyncHandler(async (req, res) => {
    sendSuccess(res, await getTodayScanStat(req.admin))
  })
)

/** 营销人员获客 / 活动数量统计（两个柱状图的数据源），仅管理员可见 */
router.get(
  '/marketers',
  requireAuth,
  requireAdmin,
  asyncHandler(async (_req, res) => {
    sendSuccess(res, await getMarketerStats())
  })
)

/** 看板「我的活动」数量统计（服务端按 DataScope 强制隔离，前端仅营销人员展示） */
router.get(
  '/my-activities',
  requireAuth,
  asyncHandler(async (req, res) => {
    sendSuccess(res, await getMyActivityCounts(req.admin))
  })
)

/** 看板活动列表查询参数：status=pending|ongoing + 分页 */
const activityListQuerySchema = z.object({
  status: z.enum(['pending', 'ongoing'], {
    required_error: '活动状态不能为空',
    invalid_type_error: '必须为 pending 或 ongoing'
  }),
  page: z.coerce
    .number({ invalid_type_error: '必须为数字' })
    .int('必须为整数')
    .min(1, '最小为 1')
    .default(1),
  pageSize: z.coerce
    .number({ invalid_type_error: '必须为数字' })
    .int('必须为整数')
    .min(1, '最小为 1')
    .max(100, '最大为 100')
    .default(10)
})

/** 看板管理员活动列表（待开始 / 正在进行，按开始时间距当前远近排序、分页） */
router.get(
  '/activity-list',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const q = parseInput(activityListQuerySchema, req.query)
    sendSuccess(res, await getActivityStatusList(q.status, q.page, q.pageSize))
  })
)

export default router
