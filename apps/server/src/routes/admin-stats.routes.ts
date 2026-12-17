import { Router } from 'express'
import { requireAdmin, requireAuth } from '../middleware/auth'
import {
  getMarketerStats,
  getStatsOverview,
  getTodayScanStat
} from '../services/stats.service'
import { asyncHandler } from '../utils/async-handler'
import { sendSuccess } from '../utils/response'

/**
 * 后台统计接口
 *   GET /admin/stats/overview    看板总览（累计、今日、趋势、性别分布、活动数指标）
 *   GET /admin/stats/today-scan  当日扫码数量
 *   GET /admin/stats/marketers   营销人员维度统计（仅管理员）
 *
 * 数据隔离：overview 与 today-scan 按登录角色限定可见范围，
 * 营销人员只统计自己名下的数据；marketers 为全量统计，仅管理员可访问。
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

export default router
