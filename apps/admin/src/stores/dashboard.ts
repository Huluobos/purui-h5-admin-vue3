import { ref } from 'vue'
import { defineStore } from 'pinia'
import {
  fetchActivityStatusList,
  fetchMarketerStats,
  fetchMyActivityCounts,
  fetchStatsOverview,
  fetchTodayScanStat
} from '@/api/submissions'
import { useAuthStore } from '@/stores/auth'
import type { ActivityListItem, MyActivityCounts } from '@/types/marketing'
import type { PageResult } from '@/types/api'
import type { MarketerStats, StatsOverview, TodayScanStat } from '@/types/submission'

/**
 * 数据看板状态
 * 把看板数据放进 Pinia，列表页删除记录后可以主动调用 load()，
 * 保证「累计提交、今日扫码、趋势、分布」等统计与列表操作同步刷新。
 *
 * 营销人员维度统计（两个柱状图）仅管理员有权限访问，
 * 非管理员账号不发起该请求，避免无意义的 403。
 */
export const useDashboardStore = defineStore('dashboard', () => {
  /** 看板聚合统计 */
  const overview = ref<StatsOverview | null>(null)
  /** 当日扫码数量 */
  const todayScan = ref<TodayScanStat | null>(null)
  /** 营销人员维度统计（仅管理员） */
  const marketerStats = ref<MarketerStats | null>(null)
  /** 「我的活动」数量统计（仅营销人员） */
  const myActivityCounts = ref<MyActivityCounts | null>(null)
  /** 待开始 / 正在进行活动总数（仅管理员） */
  const adminActivityTotals = ref<{ pending: number; ongoing: number } | null>(null)
  /** 加载状态 */
  const loading = ref(false)

  /** 并行加载看板所需的全部数据 */
  async function load(): Promise<void> {
    const authStore = useAuthStore()
    loading.value = true
    try {
      const requests: Promise<unknown>[] = [
        fetchStatsOverview(),
        fetchTodayScanStat()
      ]
      // 按角色只请求各自可见的统计，避免无意义的 403
      if (authStore.isAdmin) {
        requests.push(
          fetchMarketerStats(),
          fetchActivityStatusList('pending', 1, 1),
          fetchActivityStatusList('ongoing', 1, 1)
        )
      } else {
        requests.push(fetchMyActivityCounts())
      }

      const [stats, scan, extra, pendingResult, ongoingResult] = await Promise.all(requests)
      overview.value = stats as StatsOverview
      todayScan.value = scan as TodayScanStat
      if (authStore.isAdmin) {
        marketerStats.value = (extra as MarketerStats | undefined) ?? null
        adminActivityTotals.value = {
          pending: (pendingResult as PageResult<ActivityListItem> | undefined)?.total ?? 0,
          ongoing: (ongoingResult as PageResult<ActivityListItem> | undefined)?.total ?? 0
        }
        myActivityCounts.value = null
      } else {
        myActivityCounts.value = (extra as MyActivityCounts | undefined) ?? null
        marketerStats.value = null
        adminActivityTotals.value = null
      }
    } finally {
      loading.value = false
    }
  }

  return {
    overview,
    todayScan,
    marketerStats,
    myActivityCounts,
    adminActivityTotals,
    loading,
    load
  }
})
