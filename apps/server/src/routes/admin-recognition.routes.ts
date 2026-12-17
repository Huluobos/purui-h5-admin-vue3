import { Router } from 'express'
import { z } from 'zod'
import { findLatestByRecordIds } from '../repositories/ocr.repository'
import { requireAuth } from '../middleware/auth'
import { asyncHandler } from '../utils/async-handler'
import { sendSuccess } from '../utils/response'
import { parseInput } from '../utils/validation'

/**
 * 后台验光识别结果接口
 *   GET /admin/recognition/vision?recordIds=R1,R2,...  批量查询哪些用户已测视力及结果
 *
 * 供提交记录列表的"视力"列使用：已测显示可点击标签，Popover 展示完整识别结果。
 */
const router = Router()

const visionQuerySchema = z.object({
  recordIds: z
    .string({ required_error: 'recordIds 不能为空' })
    .max(4000, 'recordIds 过长')
    .transform((value) => value.split(',').map((id) => id.trim()).filter(Boolean))
    .refine((ids) => ids.length > 0 && ids.length <= 200, 'recordIds 数量应在 1-200 之间')
})

router.get(
  '/vision',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { recordIds } = parseInput(visionQuerySchema, req.query)
    const map = await findLatestByRecordIds(recordIds)

    // 转成 { recordId: { measured, result, status, createdAt } }，未命中的不返回
    const out: Record<string, { measured: boolean; status: string; result: unknown; createdAt: string }> = {}
    for (const [recordId, row] of map) {
      out[recordId] = {
        measured: true,
        status: row.status,
        result: row.result,
        createdAt: row.createdAt
      }
    }
    sendSuccess(res, out)
  })
)

export default router
