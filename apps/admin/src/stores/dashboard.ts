import { ref } from 'vue'
import { defineStore } from 'pinia'
import {
  fetchMarketerStats,
  fetchStatsOverview,
  fetchTodayScanStat
} from '@/api/submissions'
import { useAuthStore } from '@/stores/auth'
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
      // 营销人员统计仅管理员可见，非管理员跳过该请求
      if (authStore.isAdmin) {
        requests.push(fetchMarketerStats())
      }

      const [stats, scan, marketers] = await Promise.all(requests)
      overview.value = stats as StatsOverview
      todayScan.value = scan as TodayScanStat
      marketerStats.value = (marketers as MarketerStats | undefined) ?? null
    } finally {
      loading.value = false
    }
  }

  return {
    overview,
    todayScan,
    marketerStats,
    loading,
    load
  }
})
