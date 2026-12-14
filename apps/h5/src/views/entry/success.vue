<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BrandHeader from '@/components/BrandHeader.vue'

/**
 * 提交成功页
 * 表单提交成功后跳转到此独立页面，只展示结果信息，避免用户重复点击提交。
 */
const route = useRoute()
const router = useRouter()

/** 提交结果来自路由 query（由表单页提交成功后写入） */
const recordId = computed(() => (route.query.recordId as string) || '')
const submittedAt = computed(() => {
  const raw = (route.query.submittedAt as string) || ''
  if (!raw) return ''
  const date = new Date(raw)
  if (Number.isNaN(date.getTime())) return raw
  // 展示为本地时间，便于用户核对
  return date.toLocaleString('zh-CN', { hour12: false })
})
</script>

<template>
  <div class="success-page">
    <div class="page">
      <div class="card header-card">
        <BrandHeader subtitle="信息提交结果" />
      </div>

      <section class="card body">
        <van-icon name="passed" class="body__icon" />
        <h1 class="body__title">提交成功</h1>
        <p class="text-secondary">我们已收到你填写的信息，工作人员将尽快核验。</p>

        <van-cell-group inset class="result-group">
          <van-cell title="记录编号" :value="recordId || '—'" />
          <van-cell title="提交时间" :value="submittedAt || '—'" />
        </van-cell-group>

        <van-button type="primary" block class="mt-12" @click="router.replace('/')">
          返回首页
        </van-button>
        <van-button plain block class="mt-12" @click="router.replace('/entry')">
          继续为他人填写
        </van-button>
      </section>
    </div>
  </div>
</template>

<style scoped>
.success-page {
  min-height: 100vh;
  min-height: 100dvh;
  background-color: var(--color-bg);
}

.header-card {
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
  color: var(--color-text);
}

.result-group {
  margin-top: 16px;
  text-align: left;
}

.mt-12 {
  margin-top: 12px;
}
</style>
