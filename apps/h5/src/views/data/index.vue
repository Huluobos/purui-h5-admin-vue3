<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { getActivityData } from '@/api/entry'
import type { ActivityDataAnalysis } from '@/types/entry'
import { formatGenderLabel } from '@/types/entry'
import { buildActivityDataCsv, defaultDataFilename, downloadCsv } from '@/utils/csv'

/**
 * 活动数据码页面（/data?activityId=xxx&t=<随机凭证>）
 *
 * 面向合作企业：扫码进入后展示本场活动的签到获客数据分析，无需登录，
 * 但必须持有数据码链接里的随机访问凭证 t，防止遍历活动 ID 获取客户名单。
 * 分析项：
 *   1. 获客总数（提交人员总数）；
 *   2. 活动配置了孩子列表时，额外展示家长人数、孩子人数；
 *   3. 性别分布数（男 / 女 / 未知）。
 * 页面头部只展示合作企业 logo（若有）、合作企业名称、活动名称与活动时间，
 * 不再展示宣发 logo / 宣发企业名称；获客列表仅显示最近 10 条并提示导出，
 * 一键导出 CSV 仍导出全部记录（字段仅含用户填写信息，不含内部 ID / 营销人员）。
 */

/** 列表最多展示的近期记录数（导出不受此限制） */
const VISIBLE_RECORD_LIMIT = 10
const route = useRoute()

/** 从 query 读取活动 ID（同时兼容大小写 activityid） */
const activityId = computed(() => {
  const raw = (route.query.activityId ?? route.query.activityid) as string | undefined
  return (raw ?? '').trim()
})

/** 从 query 读取数据码访问凭证（不可猜测，随数据码二维码下发） */
const dataToken = computed(() => {
  const raw = route.query.t as string | undefined
  return (raw ?? '').trim()
})

const loading = ref(true)
const errorTip = ref('')
const data = ref<ActivityDataAnalysis | null>(null)

/** 性别分布最大值：用于柱状条宽度比例，避免除零 */
const maxGenderValue = computed(() => {
  const values = data.value?.genderDistribution.map((item) => item.value) ?? [0]
  return Math.max(1, ...values)
})

/** 性别分布颜色（男 / 女 / 未知） */
const genderColors: Record<string, string> = {
  男: '#1989fa',
  女: '#f5658c',
  未知: '#c8c9cc'
}

async function loadData(): Promise<void> {
  if (!activityId.value || !dataToken.value) {
    errorTip.value = '缺少活动参数或数据码已失效，请重新扫描数据码'
    loading.value = false
    return
  }
  loading.value = true
  errorTip.value = ''
  try {
    data.value = await getActivityData(activityId.value, dataToken.value)
  } catch (err) {
    errorTip.value = err instanceof Error ? err.message : '数据加载失败，请稍后重试'
  } finally {
    loading.value = false
  }
}

/** 一键导出本场活动数据 */
function handleExport(): void {
  if (!data.value || data.value.records.length === 0) return
  const blob = buildActivityDataCsv(data.value.records, data.value.hasChildren)
  downloadCsv(blob, defaultDataFilename(data.value.activityId))
}

/** 提交时间显示：截取到分钟 */
function formatTime(iso: string): string {
  return iso.replace('T', ' ').slice(0, 16)
}

/** 活动时间显示：只取日期部分（YYYY-MM-DD），无数据时兜底为空 */
function formatActivityDate(iso: string): string {
  return iso ? iso.slice(0, 10) : ''
}

/**
 * 页面可见记录：后端已按提交时间倒序，这里取最近 10 条展示。
 * 导出仍使用 data.records 全量，二者刻意分离。
 */
const visibleRecords = computed(() => (data.value?.records ?? []).slice(0, VISIBLE_RECORD_LIMIT))

/** 是否有更多记录未展示（决定是否显示「如想查看更多请导出」提示） */
const hasMoreRecords = computed(() => (data.value?.records.length ?? 0) > VISIBLE_RECORD_LIMIT)

// 监听 query 变化：同一页面从旧数据码切换到新数据码（仅 hash 参数不同）时
// Vue 会复用组件实例，onMounted 只执行一次，必须靠 watch 重新加载数据。
watch([activityId, dataToken], () => void loadData(), { immediate: true })
</script>

<template>
  <div class="data-page">
    <div class="page">
      <!-- 加载中 -->
      <section v-if="loading" class="card state-card">
        <van-loading size="24px">数据加载中…</van-loading>
      </section>

      <!-- 加载失败 -->
      <section v-else-if="errorTip" class="card state-card">
        <van-icon name="warning-o" class="state-card__icon" />
        <p class="state-card__tip">{{ errorTip }}</p>
        <van-button plain type="primary" size="small" @click="loadData">重新加载</van-button>
      </section>

      <template v-else-if="data">
        <!-- 头部信息：合作企业名称优先 → 合作企业 logo → 均无则隐藏；活动名称 + 活动时间 -->
        <section class="card activity-card">
          <p v-if="data.companyName" class="activity-card__company">{{ data.companyName }}</p>
          <img
            v-else-if="data.companyLogoUrl"
            class="activity-card__logo"
            :src="data.companyLogoUrl"
            alt="合作企业 Logo"
          />
          <h1 class="activity-card__name">{{ data.activityName }}</h1>
          <p class="activity-card__time">
            活动时间：{{ formatActivityDate(data.activityTime) }}
          </p>
        </section>

        <!-- 核心指标：总数 + 家长/孩子 -->
        <section class="card">
          <h2 class="section-title">获客概览</h2>
          <div class="stat-grid" :class="{ 'stat-grid--three': data.hasChildren }">
            <div class="stat stat--primary">
              <span class="stat__value">{{ data.total }}</span>
              <span class="stat__label">获客总数</span>
            </div>
            <template v-if="data.hasChildren">
              <div class="stat">
                <span class="stat__value">{{ data.parentCount }}</span>
                <span class="stat__label">家长人数</span>
              </div>
              <div class="stat">
                <span class="stat__value">{{ data.childCount }}</span>
                <span class="stat__label">孩子人数</span>
              </div>
            </template>
          </div>
        </section>

        <!-- 性别分布 -->
        <section class="card">
          <h2 class="section-title">性别分布</h2>
          <div class="gender-list">
            <div v-for="item in data.genderDistribution" :key="item.label" class="gender-row">
              <span class="gender-row__label">{{ item.label }}</span>
              <div class="gender-row__bar">
                <div
                  class="gender-row__fill"
                  :style="{
                    width: `${(item.value / maxGenderValue) * 100}%`,
                    backgroundColor: genderColors[item.label] || '#c8c9cc'
                  }"
                />
              </div>
              <span class="gender-row__value">{{ item.value }}</span>
            </div>
          </div>
        </section>

        <!-- 获客列表（仅最近 10 条）+ 导出全部 -->
        <section class="card">
          <div class="list-head">
            <h2 class="section-title">获客列表（{{ data.records.length }}）</h2>
            <van-button
              v-if="data.records.length"
              type="primary"
              size="small"
              icon="down-arrow"
              @click="handleExport"
            >
              导出
            </van-button>
          </div>

          <p v-if="data.records.length === 0" class="text-secondary list-empty">暂无获客数据</p>

          <template v-else>
            <div class="record-list">
              <div v-for="(record, index) in visibleRecords" :key="index" class="record">
                <div class="record__top">
                  <span class="record__name">{{ record.name }}</span>
                  <van-tag v-if="data.hasChildren" :type="record.isChild ? 'warning' : 'primary'" plain>
                    {{ record.isChild ? '孩子' : '家长' }}
                  </van-tag>
                </div>
                <div class="record__meta">
                  <span>{{ record.mobile }}</span>
                  <span>{{ formatGenderLabel(record.gender) }}<template v-if="record.age !== null"> · {{ record.age }}岁</template></span>
                </div>
                <div class="record__time">{{ formatTime(record.submittedAt) }}</div>
              </div>
            </div>
            <!-- 超过 10 条时提示导出查看全部 -->
            <p v-if="hasMoreRecords" class="list-more-tip">
              仅展示最近 {{ VISIBLE_RECORD_LIMIT }} 条，如想查看更多请导出
            </p>
          </template>
        </section>

        <p class="footer-tip">数据统计仅含本场活动有效提交，如有疑问请联系活动工作人员。</p>
      </template>
    </div>
  </div>
</template>

<style scoped>
.data-page {
  min-height: calc(var(--vh, 1vh) * 100);
  min-height: 100dvh;
  background-color: var(--color-bg);
}
.card {
  margin: 12px;
  padding: 16px;
  background: #fff;
  border-radius: 12px;
}
.section-title { margin: 0 0 12px; font-size: 15px; font-weight: 600; }

.state-card { text-align: center; padding: 30px 16px; }
.state-card__icon { font-size: 40px; color: var(--color-text-secondary); }
.state-card__tip { font-size: 13px; color: var(--color-text-secondary); margin: 12px 0 16px; }

/* 头部信息：合作企业 logo + 合作企业名 + 活动名 + 活动时间 */
.activity-card { text-align: center; padding: 20px 16px; }
.activity-card__logo {
  display: block;
  max-width: 180px;
  max-height: 90px;
  margin: 0 auto 12px;
  object-fit: contain;
}
.activity-card__company { margin: 0 0 8px; font-size: 13px; color: var(--color-text-secondary); }
.activity-card__name { margin: 0 0 10px; font-size: 18px; font-weight: 600; }
.activity-card__time {
  margin: 0;
  display: inline-block;
  font-size: 12px;
  color: var(--color-text-secondary);
  background: var(--color-bg);
  padding: 4px 10px;
  border-radius: 12px;
}

/* 指标卡：2 列（无孩子）或 3 列（有孩子） */
.stat-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
.stat-grid--three { grid-template-columns: repeat(3, 1fr); }
.stat {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 14px 6px;
  background: var(--color-bg);
  border-radius: 10px;
}
.stat--primary { background: #eaf4ff; }
.stat__value { font-size: 24px; font-weight: 700; color: var(--color-text); line-height: 1.2; }
.stat--primary .stat__value { color: var(--color-primary); }
.stat__label { margin-top: 6px; font-size: 12px; color: var(--color-text-secondary); }

/* 性别分布横向条 */
.gender-list { display: flex; flex-direction: column; gap: 10px; }
.gender-row { display: flex; align-items: center; gap: 10px; }
.gender-row__label { width: 32px; font-size: 12px; color: var(--color-text-secondary); flex-shrink: 0; }
.gender-row__bar { flex: 1; height: 10px; background: var(--color-bg); border-radius: 5px; overflow: hidden; }
.gender-row__fill { height: 100%; border-radius: 5px; transition: width 0.3s ease; }
.gender-row__value { width: 28px; text-align: right; font-size: 13px; font-weight: 500; flex-shrink: 0; }

/* 获客列表 */
.list-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
.list-head .section-title { margin: 0; }
.list-empty { text-align: center; padding: 16px 0; }
.record-list { display: flex; flex-direction: column; gap: 10px; }
.record { padding: 12px; background: var(--color-bg); border-radius: 10px; }
.record__top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; }
.record__name { font-size: 14px; font-weight: 600; }
.record__meta { display: flex; align-items: center; justify-content: space-between; font-size: 12px; color: var(--color-text-secondary); }
.record__time { margin-top: 6px; font-size: 11px; color: var(--color-text-placeholder); }
.list-more-tip {
  margin: 14px 0 2px;
  text-align: center;
  font-size: 12px;
  color: var(--color-primary);
  line-height: 1.5;
}

.footer-tip { margin: 16px 12px; text-align: center; font-size: 11px; color: var(--color-text-placeholder); line-height: 1.5; }
</style>
