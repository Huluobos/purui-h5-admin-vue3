<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Back, Refresh } from '@element-plus/icons-vue'
import { fetchSubmissionDetail } from '@/api/submissions'
import type { SubmissionRecord } from '@/types/submission'
import { formatChannel, formatDateTime, formatGender } from '@/utils/format'

/**
 * 提交记录详情
 * 展示单条记录的用户手填信息（姓名 / 手机号 / 性别）与提交元数据，便于客服核对与问题排查。
 */
const route = useRoute()
const router = useRouter()

const recordId = computed(() => String(route.params.recordId ?? ''))
const record = ref<SubmissionRecord | null>(null)
const loading = ref(false)
const errorMessage = ref('')

/** 加载详情 */
async function load(): Promise<void> {
  if (!recordId.value) {
    errorMessage.value = '缺少记录 ID'
    return
  }

  loading.value = true
  errorMessage.value = ''
  try {
    record.value = await fetchSubmissionDetail(recordId.value)
  } catch (error) {
    record.value = null
    errorMessage.value = (error as Error).message || '记录加载失败'
  } finally {
    loading.value = false
  }
}

onMounted(load)

/** 返回列表 */
function goBack(): void {
  router.push({ name: 'submissions' })
}
</script>

<template>
  <div class="page-wrap">
    <div class="page-head">
      <div class="page-head__left">
        <el-button :icon="Back" @click="goBack">返回列表</el-button>
        <div>
          <h2 class="page-head__title">记录详情</h2>
          <p class="page-head__desc">记录 ID：{{ recordId || '-' }}</p>
        </div>
      </div>
      <el-button :icon="Refresh" :loading="loading" @click="load">刷新</el-button>
    </div>

    <!-- 加载失败 -->
    <el-result
      v-if="errorMessage"
      icon="warning"
      title="记录加载失败"
      :sub-title="errorMessage"
    >
      <template #extra>
        <el-button type="primary" @click="goBack">返回列表</el-button>
      </template>
    </el-result>

    <div v-else v-loading="loading" class="detail-wrap">
      <template v-if="record">
        <!-- 用户填写信息：项目1 仅采集姓名、手机号、性别 -->
        <section class="panel">
          <header class="panel__header">
            <h2 class="panel__title">用户填写信息</h2>
          </header>

          <el-descriptions :column="2" border>
            <el-descriptions-item label="姓名">{{ record.name }}</el-descriptions-item>
            <el-descriptions-item label="手机号">
              <span class="mono">{{ record.mobile }}</span>
            </el-descriptions-item>
            <el-descriptions-item label="性别">
              {{ formatGender(record.gender) }}
            </el-descriptions-item>
            <el-descriptions-item label="年龄">
              {{ record.age ?? '未填写' }}
            </el-descriptions-item>
          </el-descriptions>
        </section>

        <!-- 提交元数据：用于核对投放点位与幂等记录 -->
        <section class="panel">
          <header class="panel__header">
            <h2 class="panel__title">来源与提交信息</h2>
          </header>

          <el-descriptions :column="2" border>
            <el-descriptions-item label="来源渠道">
              {{ formatChannel(record.channel) }}
            </el-descriptions-item>
            <el-descriptions-item label="场景值">{{ record.scene || '-' }}</el-descriptions-item>

            <el-descriptions-item label="记录 ID">
              <span class="mono">{{ record.recordId }}</span>
            </el-descriptions-item>
            <el-descriptions-item label="幂等键">
              <span class="mono">{{ record.requestId }}</span>
            </el-descriptions-item>

            <el-descriptions-item label="提交时间" :span="2">
              {{ formatDateTime(record.submittedAt) }}
            </el-descriptions-item>
          </el-descriptions>
        </section>

        <!-- 字段口径提示，方便与项目1、后端对齐 -->
        <el-alert
          type="info"
          :closable="false"
          show-icon
          title="字段口径与项目1 H5 表单、后端提交记录一致：姓名、手机号、性别、年龄（选填）及提交元数据，不包含微信授权字段。"
        />
      </template>

      <el-empty v-else-if="!loading" description="暂无记录数据" />
    </div>
  </div>
</template>

<style scoped>
.detail-wrap {
  min-height: 240px;
}
</style>
