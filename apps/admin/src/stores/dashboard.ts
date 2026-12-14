import { ref } from 'vue'
import { defineStore } from 'pinia'
import { fetchStatsOverview, fetchSubmissions, fetchTodayScanStat } from '@/api/submissions'
import type { StatsOverview, SubmissionRecord, TodayScanStat } from '@/types/submission'

/**
 * 数据看板状态
 * 把看板数据放进 Pinia，列表页删除记录后可以主动调用 load()，
 * 保证「累计提交、今日扫码、趋势、分布」等统计与列表操作同步刷新。
 */
export const useDashboardStore = defineStore('dashboard', () => {
  /** 看板聚合统计 */
  const overview = ref<StatsOverview | null>(null)
  /** 当日扫码数量 */
  const todayScan = ref<TodayScanStat | null>(null)
  /** 最新提交记录 */
  const recent = ref<SubmissionRecord[]>([])
  /** 加载状态 */
  const loading = ref(false)

  /** 并行加载看板所需的全部数据 */
  async function load(): Promise<void> {
    loading.value = true
    try {
      const [stats, scan, latest] = await Promise.all([
        fetchStatsOverview(),
        fetchTodayScanStat(),
        fetchSubmissions({ page: 1, pageSize: 6 })
      ])
      overview.value = stats
      todayScan.value = scan
      recent.value = latest.list
    } finally {
      loading.value = false
    }
  }

  return {
    overview,
    todayScan,
    recent,
    loading,
    load
  }
})
