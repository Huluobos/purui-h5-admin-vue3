import { Router } from 'express'
import { requireAuth } from '../middleware/auth'
import { getStatsOverview, getTodayScanStat } from '../services/stats.service'
import { asyncHandler } from '../utils/async-handler'
import { sendSuccess } from '../utils/response'

/**
 * 后台统计接口
 *   GET /admin/stats/overview    看板总览（累计、今日、近 7 天、趋势、性别与渠道分布）
 *   GET /admin/stats/today-scan  当日扫码数量
 * 管理员与查看员均可查看。
 */
const router = Router()

router.get(
  '/overview',
  requireAuth,
  asyncHandler(async (_req, res) => {
    sendSuccess(res, await getStatsOverview())
  })
)

router.get(
  '/today-scan',
  requireAuth,
  asyncHandler(async (_req, res) => {
    sendSuccess(res, await getTodayScanStat())
  })
)

export default router
