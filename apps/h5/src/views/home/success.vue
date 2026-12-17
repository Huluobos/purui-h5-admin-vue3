<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { revokeBatch } from '@/api/entry'
import BrandHeader from '@/components/BrandHeader.vue'
import { clearSubmitted, getLatestSubmitted, getSubmitted } from '@/utils/submissionStore'

/**
 * 批量提交成功页
 *
 * 两条进入路径：
 *   ① 用户首次提交 → home/index.vue 跳本页 → canResubmit=0（默认）→ 不显示"再次提交"
 *   ② 用户再次扫码 → home/index.vue 检测 alreadySubmitted → 跳本页 → canResubmit=1 → 显示"再次提交"按钮
 */
const route = useRoute()
const router = useRouter()

interface SuccessSummary {
  /** 当前活动 ID（用于「再次提交」带回同个活动） */
  activityId?: string
  /** 用户 id（entries 表行 id），报告解读页凭此关联验光单 */
  userId?: number
  recordId: string
  submittedAt: string
  personCount: number
  companyName: string
  activityName: string
  /** 宣发活动专属 logo URL（供 BrandHeader 使用） */
  logoUrl?: string
  /** 批次幂等键，再次提交时带回去 revoke */
  batchRequestId?: string
}

const summary = ref<SuccessSummary | null>(null)
/** 再次提交请求中：防重复点击 */
const revoking = ref(false)

/** 是否显示"再次提交"按钮：仅重新扫码进来时 = 1 */
const canResubmit = computed(() => route.query.canResubmit === '1')

/**
 * 恢复成功页数据（多来源兜底）：
 *   ① sessionStorage（首次提交直达写入）
 *   ② localStorage 按 activityId（重新扫码进入）
 *   ③ localStorage 最近一条（浏览器刷新 / 识别页返回）
 * 恢复后回写 sessionStorage，保证后续识别页返回仍可用。
 */
function restoreSummary(): SuccessSummary | null {
  // ① sessionStorage
  try {
    const raw = sessionStorage.getItem('entry_success_summary')
    if (raw) {
      const parsed = JSON.parse(raw) as SuccessSummary
      if (parsed && parsed.recordId) return parsed
    }
  } catch {
    // 忽略损坏数据，继续兜底
  }
  // ② localStorage 按 activityId
  const routeActivityId = (route.query.activityId as string) ||
    (route.params.activityId as string) || ''
  const byActivity = routeActivityId ? getSubmitted(routeActivityId) : null
  if (byActivity && byActivity.recordId) return byActivity as SuccessSummary
  // ③ localStorage 最近一条
  const latest = getLatestSubmitted()
  return latest ? (latest as SuccessSummary) : null
}

onMounted(() => {
  const restored = restoreSummary()
  summary.value = restored
  if (restored) {
    // 回写，保证从识别页返回、刷新等场景仍可读到
    try {
      sessionStorage.setItem('entry_success_summary', JSON.stringify(restored))
    } catch {
      // 忽略
    }
  }
})

/** 格式化提交时间，仅显示日期（YYYY/M/D） */
const submittedAtText = computed(() => {
  if (!summary.value?.submittedAt) return '—'
  const d = new Date(summary.value.submittedAt)
  if (Number.isNaN(d.getTime())) return summary.value.submittedAt
  const y = d.getFullYear()
  const m = d.getMonth() + 1
  const day = d.getDate()
  return `${y}/${m}/${day}`
})

/**
 * 再次提交：
 * 1. 先调 revoke 接口让后端软删本批次记录（deleted_by=NULL 表示用户自删）；
 * 2. 清掉 localStorage 本地记录；
 * 3. 跳回同活动首页，用户可重新填写（手机号唯一约束不再命中已软删记录）。
 */
/** 进入验光报告解读页，带上用户 id、记录编号与活动 id */
function goRecognition(): void {
  router.push({
    name: 'recognition',
    query: {
      userId: String(summary.value?.userId ?? ''),
      recordId: summary.value?.recordId ?? '',
      activityId: summary.value?.activityId ?? ''
    }
  })
}

async function handleResubmit(): Promise<void> {
  const activityId = summary.value?.activityId
  const batchRequestId = summary.value?.batchRequestId
  if (!activityId) {
    router.replace('/')
    return
  }

  revoking.value = true
  try {
    // 优先带 batchRequestId 调 revoke；如果老 summary 没存（历史遗留），忽略失败直接清本地
    if (batchRequestId) {
      await revokeBatch({ activityId, requestId: batchRequestId })
    }
  } catch {
    // revoke 失败：可能已经撤过 / 网络问题，不阻断用户重试
  } finally {
    revoking.value = false
  }

  clearSubmitted(activityId)
  router.replace({ path: '/', query: { activityId } })
}
</script>

<template>
  <div class="success-page">
    <div class="page">
      <div class="card header">
        <BrandHeader
          :subtitle="summary?.companyName || summary?.activityName || '信息提交'"
          :logo="summary?.logoUrl || ''"
        />
      </div>

      <!-- 无 summary 时提示 -->
      <template v-if="!summary">
        <section class="card empty">
          <h2 class="card__title">页面已过期</h2>
          <p class="text-secondary">请回到活动首页重新填写。</p>
        </section>
      </template>

      <!-- 成功内容 -->
      <template v-else>
        <section class="card body">
          <van-icon name="passed" class="body__icon" />
          <h1 class="body__title">
            {{ canResubmit ? '您已提交过' : '提交成功' }}
          </h1>
          <p class="body__desc">
            {{ canResubmit
              ? '检测到您已在本活动提交过信息，如需修改可点击下方按钮再次提交。'
              : '我们已收到您填写的信息，工作人员将尽快与您联系' }}
          </p>

          <!-- 登记时间 + 登记人数紧凑横排 -->
          <div class="meta-row">
            <div class="meta-item">
              <span class="meta-item__label">登记时间</span>
              <span class="meta-item__value">{{ submittedAtText }}</span>
            </div>
            <div class="meta-divider" />
            <div class="meta-item">
              <span class="meta-item__label">登记人数</span>
              <span class="meta-item__value highlight">
                {{ summary.personCount }}<span class="highlight-unit">位</span>
              </span>
            </div>
          </div>
        </section>

        <!-- 仅重新扫码进来时显示"再次提交"按钮；首次提交后隐藏 -->
        <section v-if="canResubmit" class="card resubmit">
          <van-button plain block @click="handleResubmit">再次提交</van-button>
        </section>

        <!-- 四个咨询按钮占位：暂不绑定事件，待后端对接后接入 -->
        <section class="card actions">
          <h2 class="actions__title">后续咨询</h2>
          <p class="text-secondary mb-12">如需进一步咨询，可点击下方按钮：</p>

          <div class="actions__grid">
            <van-button type="primary" block class="mb-12" @click="goRecognition">
              报告解读
            </van-button>
            <van-button type="primary" block plain class="mb-12" disabled>
              近视手术咨询
            </van-button>
            <van-button type="primary" block plain class="mb-12" disabled>
              眼病咨询
            </van-button>
            <van-button type="primary" block plain disabled>
              军警院校体检咨询
            </van-button>
          </div>
          <p class="actions__tip text-secondary mt-12">功能上线中，敬请期待。</p>
        </section>
      </template>
    </div>
  </div>
</template>

<style scoped>
.success-page {
  min-height: 100vh;
  min-height: 100dvh;
  background-color: var(--color-bg);
}

.header {
  padding: 12px 16px;
}

/* ---- 成功卡片：紧凑化高度 ---- */
.body {
  text-align: center;
  padding: 16px 16px 14px;
}

.body__icon {
  font-size: 38px;
  color: var(--color-success);
  margin-bottom: 4px;
}

.body__title {
  margin: 0 0 4px;
  font-size: 18px;
  font-weight: 700;
}

.body__desc {
  margin: 0 auto;
  font-size: 12px;
  color: var(--color-text-secondary);
  line-height: 1.5;
  max-width: 280px;
}

/* ---- 登记时间 + 登记人数 横排元信息 ---- */
.meta-row {
  display: flex;
  align-items: stretch;
  justify-content: space-around;
  margin-top: 14px;
  padding: 10px 12px;
  background-color: var(--color-bg, #f7f8fa);
  border-radius: 10px;
}

.meta-item {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}

.meta-item__label {
  font-size: 11px;
  color: var(--color-text-secondary);
}

.meta-item__value {
  font-size: 14px;
  font-weight: 500;
  color: var(--color-text);
}

.meta-item__value.highlight {
  color: var(--color-primary);
  font-size: 18px;
  font-weight: 700;
  letter-spacing: 0.5px;
}

.highlight-unit {
  font-size: 12px;
  font-weight: 500;
  margin-left: 2px;
}

.meta-divider {
  width: 1px;
  background-color: var(--color-border, #ebedf0);
  align-self: center;
  height: 24px;
}

/* ---- 再次提交（仅重新扫码时显示） ---- */
.resubmit {
  padding: 12px;
}

/* ---- 后续咨询 ---- */
.actions {
  padding: 12px;
}

.actions__title {
  margin: 0 0 4px;
  font-size: 15px;
  font-weight: 600;
}

.mb-12 {
  margin-bottom: 12px;
}

.mt-12 {
  margin-top: 12px;
}

.empty {
  padding: 20px 16px;
  text-align: center;
}
</style>
