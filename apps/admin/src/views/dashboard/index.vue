<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import {
  Calendar,
  Clock,
  Document,
  FullScreen,
  Promotion,
  Refresh,
  TrendCharts
} from '@element-plus/icons-vue'
import BarChart from '@/components/BarChart.vue'
import DistributionBar from '@/components/DistributionBar.vue'
import StatCard from '@/components/StatCard.vue'
import TrendChart from '@/components/TrendChart.vue'
import { appConfig } from '@/config'
import { useAuthStore } from '@/stores/auth'
import { useDashboardStore } from '@/stores/dashboard'
import type { ActivityStatus } from '@/types/marketing'
import { buildMyActivitiesQuery } from '@/utils/activity'
import { formatDateTime } from '@/utils/format'

/**
 * 数据看板
 *
 * 数据可见性：服务端按登录角色强制过滤——
 *   - 营销人员只能看到自己名下的提交记录与活动；
 *   - 管理员看到全量数据，并额外可见两个营销人员维度柱状图。
 *
 * 展示内容：累计/今日/今日扫码/活动数等指标卡 + 活动分析模块 + 提交趋势 + 性别分布，
 * 加上（仅管理员）营销人员获客统计与营销人员活动数量统计两个柱状图。
 *
 * 活动分析模块按角色分流：
 *   - 营销人员：「我的活动」总数量 / 待开始 / 已过期 / 正在进行，点击数量跳转到营销活动页并带上对应状态筛选；
 *   - 管理员：待开始活动、正在进行活动两个总数卡片，点击数量跳转到营销活动页并带上对应状态筛选。
 */
const router = useRouter()
const authStore = useAuthStore()
const dashboardStore = useDashboardStore()
const {
  overview: stats,
  todayScan,
  marketerStats,
  myActivityCounts,
  adminActivityTotals,
  loading
} = storeToRefs(dashboardStore)

const updatedAt = ref('')

/** 趋势区间内的总提交数 */
const trendTotal = computed(() => stats.value?.trend.reduce((sum, point) => sum + point.count, 0) ?? 0)

/** 最新提交时间：只展示「月-日 时:分」，完整时间在详情页查看 */
const latestText = computed(() => {
  const value = stats.value?.latestSubmittedAt
  return value ? formatDateTime(value).slice(5, 16) : '-'
})

/** 加载看板数据（统计与活动数量按角色并行请求） */
async function refresh(): Promise<void> {
  try {
    await dashboardStore.load()
    updatedAt.value = formatDateTime(new Date().toISOString())
  } catch (error) {
    ElMessage.error((error as Error).message || '看板数据加载失败')
  }
}

onMounted(refresh)

/**
 * 活动数量卡片点击：跳转营销活动页并按对应状态筛选。
 * status 为空表示点击「活动总数」，展示全部活动。
 */
function goActivitiesByStatus(status: ActivityStatus | ''): void {
  router.push({
    name: 'activities',
    query: buildMyActivitiesQuery(status)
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
          统计 H5 表单的提交情况<template v-if="updatedAt">，更新于 {{ updatedAt }}</template>
        </p>
      </div>
      <el-button :icon="Refresh" :loading="loading" @click="refresh">刷新</el-button>
    </div>

    <!-- 核心指标 -->
    <section class="stat-grid">
      <StatCard label="累计提交" :value="stats?.total ?? '-'" hint="H5 表单累计记录" accent="#1989fa">
        <template #icon><el-icon><Document /></el-icon></template>
      </StatCard>
      <StatCard label="今日新增" :value="stats?.today ?? '-'" hint="按自然日统计" accent="#36cfc9">
        <template #icon><el-icon><Calendar /></el-icon></template>
      </StatCard>
      <!-- 当日扫码：仅展示数量，不做路由跳转 -->
      <StatCard
        label="今日扫码"
        :value="todayScan?.count ?? '-'"
        hint="当日扫码提交数"
        accent="#409eff"
      >
        <template #icon><el-icon><FullScreen /></el-icon></template>
      </StatCard>
      <StatCard
        label="已创建活动"
        :value="stats?.activityCount ?? '-'"
        hint="当前可见范围内的活动数"
        accent="#9254de"
      >
        <template #icon><el-icon><Promotion /></el-icon></template>
      </StatCard>
      <StatCard
        label="最近活动新增"
        :value="stats?.latestActivitySubmissionCount ?? '-'"
        hint="最近一次创建的活动带来的提交数"
        accent="#ffa940"
      >
        <template #icon><el-icon><TrendCharts /></el-icon></template>
      </StatCard>
      <StatCard label="最新提交" :value="latestText" hint="最近一条记录的提交时间" accent="#eb2f96">
        <template #icon><el-icon><Clock /></el-icon></template>
      </StatCard>
    </section>

    <!-- 活动分析：营销人员看「我的活动」，管理员看待开始 / 正在进行总数卡片 -->
    <section v-if="!authStore.isAdmin" class="panel my-activities">
      <header class="panel__header">
        <div>
          <h2 class="panel__title">我的活动</h2>
          <p class="panel__desc">仅统计您名下的活动，点击数量可查看对应状态的活动列表</p>
        </div>
        <el-tag effect="plain" size="small">活动分析</el-tag>
      </header>
      <div class="my-activities__grid">
        <StatCard
          label="活动总数"
          :value="myActivityCounts?.total ?? '-'"
          hint="点击查看全部活动"
          accent="#1989fa"
          clickable
          @click="goActivitiesByStatus('')"
        >
          <template #icon><el-icon><Promotion /></el-icon></template>
        </StatCard>
        <StatCard
          label="待开始"
          :value="myActivityCounts?.pending ?? '-'"
          hint="点击查看待开始活动"
          accent="#faad14"
          clickable
          @click="goActivitiesByStatus('pending')"
        >
          <template #icon><el-icon><Clock /></el-icon></template>
        </StatCard>
        <StatCard
          label="已过期"
          :value="myActivityCounts?.expired ?? '-'"
          hint="点击查看已过期活动"
          accent="#8c8c8c"
          clickable
          @click="goActivitiesByStatus('expired')"
        >
          <template #icon><el-icon><Calendar /></el-icon></template>
        </StatCard>
        <StatCard
          label="正在进行"
          :value="myActivityCounts?.ongoing ?? '-'"
          hint="点击查看正在进行活动"
          accent="#52c41a"
          clickable
          @click="goActivitiesByStatus('ongoing')"
        >
          <template #icon><el-icon><TrendCharts /></el-icon></template>
        </StatCard>
      </div>
    </section>

    <section v-else class="panel my-activities">
      <header class="panel__header">
        <div>
          <h2 class="panel__title">活动分析</h2>
          <p class="panel__desc">仅展示活动总数，点击数量可查看对应状态的活动列表</p>
        </div>
        <el-tag effect="plain" size="small">管理员</el-tag>
      </header>
      <div class="my-activities__grid">
        <StatCard
          label="待开始活动"
          :value="adminActivityTotals?.pending ?? '-'"
          hint="点击查看待开始活动"
          accent="#faad14"
          clickable
          @click="goActivitiesByStatus('pending')"
        >
          <template #icon><el-icon><Clock /></el-icon></template>
        </StatCard>
        <StatCard
          label="正在进行活动"
          :value="adminActivityTotals?.ongoing ?? '-'"
          hint="点击查看正在进行活动"
          accent="#52c41a"
          clickable
          @click="goActivitiesByStatus('ongoing')"
        >
          <template #icon><el-icon><TrendCharts /></el-icon></template>
        </StatCard>
      </div>
    </section>

    <!-- 趋势 + 性别分布 -->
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
      </div>
    </section>

    <!-- 营销人员维度统计：仅管理员可见 -->
    <section v-if="authStore.isAdmin" class="chart-grid chart-grid--two">
      <div class="panel">
        <header class="panel__header">
          <div>
            <h2 class="panel__title">营销人员获客统计</h2>
            <p class="panel__desc">按提交数量排列，横向对比各营销人员的获客能力</p>
          </div>
        </header>
        <BarChart :items="marketerStats?.acquisition ?? []" unit="提交数量" color="#1989fa" />
      </div>

      <div class="panel">
        <header class="panel__header">
          <div>
            <h2 class="panel__title">营销人员活动数量统计</h2>
            <p class="panel__desc">按创建的活动数量排列，横向对比各营销人员的投放力度</p>
          </div>
        </header>
        <BarChart :items="marketerStats?.activityCount ?? []" unit="活动数量" color="#36cfc9" />
      </div>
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

/* 两个营销人员柱状图等宽并排 */
.chart-grid--two {
  grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
}

/* 图表网格内的面板由网格控制外边距 */
.chart-grid .panel {
  margin-bottom: 0;
}

.my-activities__grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: 16px;
}

@media (max-width: 1100px) {
  .chart-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
