<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Back, Refresh } from '@element-plus/icons-vue'
import { fetchSubmissionDetail } from '@/api/submissions'
import type { SubmissionRecord } from '@/types/submission'
import { formatChannel, formatDateTime, formatGender } from '@/utils/format'

/**
 * 提交记录详情
 * 三个卡片分区展示：
 *   1. 用户信息       — 姓名、手机号、性别、年龄、类型（孩子/成人）、家长关联
 *   2. 来源归属       — 活动名称、宣发企业、营销人员、活动 ID、营销人员 ID
 *   3. 来源与提交信息 — 渠道、场景值、幂等键、记录 ID、提交时间、IP、UA、合规
 *                      以及软删除状态
 */
const route = useRoute()
const router = useRouter()

const recordId = computed(() => String(route.params.recordId ?? ''))
const record = ref<SubmissionRecord | null>(null)
const loading = ref(false)
const errorMessage = ref('')

/** 类型标签：孩子 / 成人（后台将「家长」换为「成人」） */
const typeLabel = computed(() => (record.value?.isChild ? '孩子' : '成人'))
const typeTagType = computed(() => (record.value?.isChild ? 'warning' : 'primary'))

/** 是否已被软删除 */
const isDeleted = computed(() => Boolean(record.value?.deletedAt))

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
        <!-- 已软删除警示条 -->
        <el-alert
          v-if="isDeleted"
          type="error"
          :closable="false"
          show-icon
          :title="`该记录已于 ${formatDateTime(record.deletedAt!)} 被「${record.deletedBy || '未知'}」删除`"
          style="margin-bottom: 16px"
        />

        <!-- ============ 卡片 1：用户信息 ============ -->
        <section class="panel">
          <header class="panel__header">
            <h2 class="panel__title">用户信息</h2>
            <span class="panel__hint">用户填写的基本资料</span>
          </header>

          <el-descriptions :column="3" border>
            <el-descriptions-item label="姓名">{{ record.name }}</el-descriptions-item>
            <el-descriptions-item label="手机号">
              <span class="mono">{{ record.mobile }}</span>
            </el-descriptions-item>
            <el-descriptions-item label="类型">
              <el-tag size="small" effect="plain" :type="typeTagType">
                {{ typeLabel }}
              </el-tag>
            </el-descriptions-item>

            <el-descriptions-item label="性别">
              {{ formatGender(record.gender) }}
            </el-descriptions-item>
            <el-descriptions-item label="年龄">
              {{ record.age ?? '未填写' }}
            </el-descriptions-item>
            <el-descriptions-item label="关联家长记录">
              <template v-if="record.parentRecordId">
                <span class="mono">{{ record.parentRecordId }}</span>
              </template>
              <template v-else>-</template>
            </el-descriptions-item>
          </el-descriptions>
        </section>

        <!-- ============ 卡片 2：来源归属（营销活动 + 营销人员） ============ -->
        <section class="panel">
          <header class="panel__header">
            <h2 class="panel__title">来源归属</h2>
            <span class="panel__hint">该记录关联的营销活动、宣发企业与营销人员</span>
          </header>

          <el-descriptions :column="3" border>
            <el-descriptions-item label="活动名称">
              {{ record.activityName || '未关联活动' }}
            </el-descriptions-item>
            <el-descriptions-item label="宣发企业">
              {{ record.enterpriseName || '-' }}
            </el-descriptions-item>
            <el-descriptions-item label="营销人员">
              {{ record.marketerName || '-' }}
            </el-descriptions-item>

            <el-descriptions-item label="活动 ID">
              <template v-if="record.marketingActivityId">
                <span class="mono">{{ record.marketingActivityId }}</span>
              </template>
              <template v-else>-</template>
            </el-descriptions-item>
            <el-descriptions-item label="营销人员 ID">
              <template v-if="record.marketingUserId">
                <span class="mono">{{ record.marketingUserId }}</span>
              </template>
              <template v-else>-</template>
            </el-descriptions-item>
            <el-descriptions-item label="—">
              <!-- 占位保持 3 列对齐 -->
            </el-descriptions-item>
          </el-descriptions>
        </section>

        <!-- ============ 卡片 3：来源与提交信息 ============ -->
        <section class="panel">
          <header class="panel__header">
            <h2 class="panel__title">来源与提交信息</h2>
            <span class="panel__hint">用于投放分析与问题排查的技术元数据</span>
          </header>

          <el-descriptions :column="2" border>
            <el-descriptions-item label="记录 ID">
              <span class="mono">{{ record.recordId }}</span>
            </el-descriptions-item>
            <el-descriptions-item label="幂等键">
              <span class="mono">{{ record.requestId }}</span>
            </el-descriptions-item>

            <el-descriptions-item label="来源渠道">
              {{ formatChannel(record.channel) }}
            </el-descriptions-item>
            <el-descriptions-item label="场景值">
              <span class="mono">{{ record.scene || '-' }}</span>
            </el-descriptions-item>

            <el-descriptions-item label="提交时间">
              {{ formatDateTime(record.submittedAt) }}
            </el-descriptions-item>
            <el-descriptions-item label="数据库创建时间">
              {{ record.createdAt ? formatDateTime(record.createdAt) : '-' }}
            </el-descriptions-item>

            <el-descriptions-item label="来源 IP">
              <span class="mono">{{ record.sourceIp || '-' }}</span>
            </el-descriptions-item>
            <el-descriptions-item label="同意隐私协议">
              <el-tag
                v-if="record.agreePolicy"
                size="small"
                effect="plain"
                type="success"
              >已同意</el-tag>
              <span v-else class="muted">未记录</span>
            </el-descriptions-item>

            <el-descriptions-item label="浏览器 UA" :span="2">
              <span class="mono mono--ua">{{ record.userAgent || '-' }}</span>
            </el-descriptions-item>

            <!-- 软删除信息（非空才展示） -->
            <template v-if="isDeleted">
              <el-descriptions-item label="删除时间">
                {{ formatDateTime(record.deletedAt!) }}
              </el-descriptions-item>
              <el-descriptions-item label="删除账号">
                {{ record.deletedBy || '-' }}
              </el-descriptions-item>
            </template>
          </el-descriptions>
        </section>
      </template>

      <el-empty v-else-if="!loading" description="暂无记录数据" />
    </div>
  </div>
</template>

<style scoped>
.detail-wrap {
  min-height: 240px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.panel__hint {
  color: var(--app-text-secondary, #8a94a6);
  font-size: 13px;
}

.mono {
  font-family: var(--app-mono-font, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
  font-size: 12.5px;
  word-break: break-all;
}

/* UA 通常很长，限定单行省略 */
.mono--ua {
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.muted {
  color: #9aa5b5;
}
</style>
