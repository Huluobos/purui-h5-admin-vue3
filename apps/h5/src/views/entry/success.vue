<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import BrandHeader from '@/components/BrandHeader.vue'

/**
 * 批量提交成功页
 * 从 sessionStorage 读 summary（由表单页提交成功后写入），
 * 展示记录编号 / 提交时间 / 人数，四个咨询按钮暂不绑定事件。
 */
const router = useRouter()

interface SuccessSummary {
  /** 当前活动 ID（用于「返回活动首页」带回同个活动） */
  activityId?: string
  recordId: string
  submittedAt: string
  personCount: number
  companyName: string
  activityName: string
}

const summary = ref<SuccessSummary | null>(null)

onMounted(() => {
  const raw = sessionStorage.getItem('entry_success_summary')
  if (raw) {
    try {
      summary.value = JSON.parse(raw) as SuccessSummary
    } catch {
      summary.value = null
    }
  }
  // 成功页只用来展示，清掉避免同一会话二次进入显示过期数据
  sessionStorage.removeItem('entry_success_summary')
})

/** 格式化提交时间 */
const submittedAtText = computed(() => {
  if (!summary.value?.submittedAt) return '—'
  const d = new Date(summary.value.submittedAt)
  if (Number.isNaN(d.getTime())) return summary.value.submittedAt
  return d.toLocaleString('zh-CN', { hour12: false })
})

/** 返回活动首页（带回当前 activityId，方便用户继续操作同个活动） */
function handleBackHome(): void {
  const activityId = summary.value?.activityId
  if (activityId) {
    router.replace({ path: '/', query: { activityId } })
  } else {
    router.replace('/')
  }
}
</script>

<template>
  <div class="success-page">
    <div class="page">
      <div class="card header">
        <BrandHeader :subtitle="summary?.companyName || summary?.activityName || '信息提交'" />
      </div>

      <!-- 无 summary 时回首页 -->
      <template v-if="summary">
        <section class="card body">
          <van-icon name="passed" class="body__icon" />
          <h1 class="body__title">提交成功</h1>
          <p class="text-secondary">
            我们已收到您填写的信息，工作人员将尽快核验并与您联系。
          </p>

          <van-cell-group inset class="result-group">
            <van-cell title="所属活动" :value="summary.activityName || '—'" />
            <van-cell title="记录编号" :value="summary.recordId || '—'" />
            <van-cell title="提交时间" :value="submittedAtText" />
            <van-cell title="登记人数" :value="`${summary.personCount} 位`" />
          </van-cell-group>
        </section>

        <!-- 四个咨询按钮占位：暂不绑定事件，待后端对接后接入 -->
        <section class="card actions">
          <h2 class="actions__title">后续咨询</h2>
          <p class="text-secondary mb-12">如需进一步咨询，可点击下方按钮：</p>

          <div class="actions__grid">
            <van-button type="primary" block class="mb-12" disabled>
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

        <section class="card return">
          <van-button plain block @click="handleBackHome">返回活动首页</van-button>
        </section>
      </template>
      <template v-else>
        <section class="card empty">
          <h2 class="card__title">页面已过期</h2>
          <p class="text-secondary">请回到活动首页重新填写。</p>
          <van-button type="primary" block @click="router.replace('/')">返回首页</van-button>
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

.body {
  text-align: center;
}

.body__icon {
  font-size: 44px;
  color: var(--color-success);
  margin-bottom: 8px;
}

.body__title {
  margin: 0 0 8px;
  font-size: 20px;
  font-weight: 600;
}

.result-group {
  margin-top: 16px;
  text-align: left;
}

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

.return {
  padding-bottom: 32px;
}
</style>
