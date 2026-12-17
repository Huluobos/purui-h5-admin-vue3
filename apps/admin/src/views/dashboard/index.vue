<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { Calendar, Clock, Document, FullScreen, Refresh, TrendCharts } from '@element-plus/icons-vue'
import DistributionBar from '@/components/DistributionBar.vue'
import StatCard from '@/components/StatCard.vue'
import TrendChart from '@/components/TrendChart.vue'
import { appConfig } from '@/config'
import { useDashboardStore } from '@/stores/dashboard'
import { formatDateTime, formatGender, toDateKey } from '@/utils/format'

/**
 * 数据看板
 * 展示项目1 H5 表单的提交总量、当日扫码数量、趋势、分布与最新记录。
 * 数据统一放在 dashboard store 中，列表页删除记录后可同步刷新。
 */
const router = useRouter()
const dashboardStore = useDashboardStore()
const { overview: stats, todayScan, recent, loading } = storeToRefs(dashboardStore)

const updatedAt = ref('')

/** 趋势区间内的总提交数 */
const trendTotal = computed(() => stats.value?.trend.reduce((sum, point) => sum + point.count, 0) ?? 0)

/** 最新提交时间：只展示「月-日 时:分」，完整时间在详情页查看 */
const latestText = computed(() => {
  const value = stats.value?.latestSubmittedAt
  return value ? formatDateTime(value).slice(5, 16) : '-'
})

/** 加载看板数据（统计、当日扫码、最新记录并行请求） */
async function refresh(): Promise<void> {
  try {
    await dashboardStore.load()
    updatedAt.value = formatDateTime(new Date().toISOString())
  } catch (error) {
    ElMessage.error((error as Error).message || '看板数据加载失败')
  }
}

onMounted(refresh)

/** 跳转记录详情 */
function goDetail(recordId: string): void {
  router.push({ name: 'submissionDetail', params: { recordId } })
}

/** 跳转提交记录列表 */
function goSubmissions(): void {
  router.push({ name: 'submissions' })
}

/**
 * 查看今日扫码明细
 * 直接把「渠道=扫码、提交日期=今天」带到列表页，
 * 列表的 total 与指标卡数量使用同一口径，点击后可以直接核对。
 */
function goTodayScan(): void {
  const date = todayScan.value?.date ?? toDateKey(new Date())
  router.push({
    name: 'submissions',
    query: { channel: 'qr', startDate: date, endDate: date }
  })
}
</script>

<template>
  <!-- 不使用整页 loading 遮罩：避免遮挡指标卡点击，未加载完成时指标显示 '-' -->
  <div class="page-wrap dashboard">
    <div class="page-head">
      <div>
        <h2 class="page-head__title">数据看板</h2>
        <p class="page-head__desc">
          统计项目1 H5 表单的提交情况<template v-if="updatedAt">，更新于 {{ updatedAt }}</template>
        </p>
      </div>
      <el-button :icon="Refresh" :loading="loading" @click="refresh">刷新</el-button>
    </div>

    <!-- 核心指标 -->
    <section class="stat-grid">
      <StatCard label="累计提交" :value="stats?.total ?? '-'" hint="项目1 H5 表单累计记录" accent="#1989fa">
        <template #icon><el-icon><Document /></el-icon></template>
      </StatCard>
      <StatCard label="今日新增" :value="stats?.today ?? '-'" hint="按自然日统计" accent="#36cfc9">
        <template #icon><el-icon><Calendar /></el-icon></template>
      </StatCard>
      <!-- 当日扫码：点击后跳转列表，并按相同口径（渠道=扫码 + 今天）筛选 -->
      <StatCard
        label="今日扫码"
        :value="todayScan?.count ?? '-'"
        hint="点击查看今日扫码明细"
        accent="#409eff"
        clickable
        @click="goTodayScan"
      >
        <template #icon><el-icon><FullScreen /></el-icon></template>
      </StatCard>
      <StatCard label="近 7 天新增" :value="stats?.last7Days ?? '-'" hint="含今天" accent="#ffa940">
        <template #icon><el-icon><TrendCharts /></el-icon></template>
      </StatCard>
      <StatCard label="最新提交" :value="latestText" hint="最近一条记录的提交时间" accent="#9254de">
        <template #icon><el-icon><Clock /></el-icon></template>
      </StatCard>
    </section>

    <!-- 趋势 + 分布 -->
    <section class="chart-grid">
      <div class="panel">
        <header class="panel__header">
          <div>
            <h2 class="panel__title">近 {{ appConfig.trendDays }} 天提交趋势</h2>
            <p class="panel__desc">按提交日期统计，可观察投放与活动节奏</p>
          </div>
          <el-tag effect="plain" size="small">区间合计 {{ trendTotal }} 条</el-tag>
        </header>
        <TrendChart :points="stats?.trend ?? []" />
      </div>

      <div class="panel">
        <header class="panel__header">
          <h2 class="panel__title">性别分布</h2>
        </header>
        <DistributionBar
          :items="stats?.genderDistribution ?? []"
          :colors="['#1989fa', '#f759ab', '#98a2b3']"
        />

        <el-divider class="chart-divider" />

        <header class="panel__header">
          <h2 class="panel__title">来源渠道分布</h2>
        </header>
        <DistributionBar :items="stats?.channelDistribution ?? []" />
      </div>
    </section>

    <!-- 最新提交 -->
    <section class="panel">
      <header class="panel__header">
        <div>
          <h2 class="panel__title">最新提交</h2>
          <p class="panel__desc">仅展示最近 6 条，完整数据请前往提交记录</p>
        </div>
        <el-button link type="primary" @click="goSubmissions">查看全部</el-button>
      </header>

      <el-table :data="recent" size="small" stripe :empty-text="loading ? '加载中…' : '暂无提交记录'">
        <el-table-column prop="name" label="姓名" width="80" show-overflow-tooltip />
        <el-table-column label="类型" width="70">
          <template #default="{ row }">
            <el-tag
              size="small"
              effect="plain"
              :type="row.isChild ? 'warning' : 'primary'"
            >
              {{ row.isChild ? '孩子' : '成人' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="手机号" width="110">
          <template #default="{ row }">
            <span class="mono">{{ row.mobile }}</span>
          </template>
        </el-table-column>
        <el-table-column label="性别" width="70">
          <template #default="{ row }">
            <el-tag
              size="small"
              effect="plain"
              :type="row.gender === 1 ? 'primary' : row.gender === 2 ? 'danger' : 'info'"
            >
              {{ formatGender(row.gender) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="年龄" width="60">
          <template #default="{ row }">{{ row.age ?? '-' }}</template>
        </el-table-column>
        <el-table-column label="活动" min-width="130" show-overflow-tooltip>
          <template #default="{ row }">{{ row.activityName || '-' }}</template>
        </el-table-column>
        <el-table-column label="营销人员" width="100" show-overflow-tooltip>
          <template #default="{ row }">{{ row.marketerName || '-' }}</template>
        </el-table-column>
        <el-table-column label="宣发企业" min-width="130" show-overflow-tooltip>
          <template #default="{ row }">{{ row.enterpriseName || '-' }}</template>
        </el-table-column>
        <el-table-column label="提交时间" width="160">
          <template #default="{ row }">{{ formatDateTime(row.submittedAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="140" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="goDetail(row.recordId)">查看</el-button>
          </template>
        </el-table-column>
      </el-table>
    </section>
  </div>
</template>

<style scoped>
.dashboard {
  /* 骨架占位：首屏加载时保持布局稳定 */
  min-height: 60vh;
}

.stat-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: 16px;
  margin-bottom: 16px;
}

.chart-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr);
  gap: 16px;
  margin-bottom: 16px;
}

/* 图表网格内的面板由网格控制外边距 */
.chart-grid .panel {
  margin-bottom: 0;
}

.chart-divider {
  margin: 18px 0;
}

@media (max-width: 1100px) {
  .chart-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
