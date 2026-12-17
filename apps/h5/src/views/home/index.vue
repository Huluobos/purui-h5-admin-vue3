<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { getActivity, submitBatch } from '@/api/entry'
import { isApiErrorWithCode } from '@/api/error'
import BrandHeader from '@/components/BrandHeader.vue'
import { API_ERROR_CODES } from '@/types/api'
import {
  createEmptyDraft,
  type ComponentId,
  type FormDraft,
  type MarketingActivity
} from '@/types/entry'
import { getSubmitted, saveSubmitted } from '@/utils/submissionStore'
import {
  buildPersons,
  createRequestId,
  type ValidationIssue
} from '@/utils/entry'

/**
 * 营销活动首页（二维码入口）
 * - 从 query/params 取 activityId，调 GET /entry/activity/:activityId 拿活动与表单配置
 * - 按后端返回的 fields[] 动态渲染组件，未返回的字段不渲染
 * - 提交时组装家长 + 孩子 → BatchSubmitPayload，调 POST /entry/submit-batch
 * - 成功后跳 /success?summary=...
 */
const route = useRoute()
const router = useRouter()

/** 从 query 或 params 取 activityId（契约约定 query：/#/?activityId=1；同时兼容路径版 /activity/1） */
const activityId = computed<string>(() => {
  const fromParams = (route.params.activityId as string | undefined)
  if (fromParams) return fromParams
  const fromQuery = route.query.activityId
  return typeof fromQuery === 'string' ? fromQuery : ''
})

/** 活动数据 */
const activity = ref<MarketingActivity | null>(null)
/** 页面状态 */
const loading = ref(false)
const loadError = ref('')
const noActivity = computed(() => activityId.value === '')

/** 表单草稿 */
const draft = ref<FormDraft>(createEmptyDraft())

/** 批次幂等键（一次活动会话一个） */
const batchRequestId = ref(createRequestId())
/** 提交中 */
const submitting = ref(false)
/** 提交提示 */
const tip = ref('')
/** 校验问题列表（用于高亮/提示） */
const issues = ref<ValidationIssue[]>([])

/** 加载活动数据 */
async function loadActivity(): Promise<void> {
  if (!activityId.value) return
  loading.value = true
  loadError.value = ''
  try {
    const act = await getActivity(activityId.value)

    // 如果后端返回 alreadySubmitted=true（或 mock 从 localStorage 判断出已提交），
    // 且本地能拿到上次提交的 summary，直接跳成功页（带 canResubmit 标记，成功页显示"再次提交"按钮）。
    // 这样既不会渲染表单让用户看到"闪一下"，也让重复扫码的用户获得正确引导。
    const submitted = act.alreadySubmitted
      ? getSubmitted(act.id) // 后端说已提交，再拿 summary 用于展示
      : null
    if (submitted) {
      // 写入 sessionStorage 供成功页读取（同首次提交流程一致）
      sessionStorage.setItem('entry_success_summary', JSON.stringify(submitted))
      await router.replace({
        name: 'success',
        query: { summary: '1', canResubmit: '1' }
      })
      return
    }

    // 首次进入：正常渲染表单
    activity.value = act
  } catch (err) {
    if (isApiErrorWithCode(err, API_ERROR_CODES.ACTIVITY_NOT_FOUND)) {
      loadError.value = '活动不存在或已关闭'
    } else {
      loadError.value = err instanceof Error ? err.message : '活动加载失败'
    }
  } finally {
    loading.value = false
  }
}

onMounted(loadActivity)
watch(activityId, loadActivity)

/** 按后端返回的 fields 顺序遍历组件，避免活动配置变更后组件顺序错乱 */
function componentConfig(id: ComponentId) {
  return activity.value?.fields.find((f) => f.componentId === id)
}


/** 提交 */
async function handleSubmit(): Promise<void> {
  tip.value = ''
  issues.value = []

  if (!activity.value) return

  // 整理表单：同时拿到 persons 与校验问题
  const { persons, issues: validateIssues } = buildPersons(draft.value, activity.value.fields)
  if (validateIssues.length > 0) {
    issues.value = validateIssues
    tip.value = validateIssues[0].message
    return
  }

  submitting.value = true
  try {
    const batch = await submitBatch({
      activityId: activity.value.id,
      requestId: batchRequestId.value,
      agreePolicy: true,
      persons
    })
    // 把 summary 存 sessionStorage，成功页从 query 读 summary
    const summary = {
      activityId: activity.value.id,
      // 用户 id：取家长记录的 entries.id，供验光报告解读页关联
      userId: batch.find((p) => !p.isChild)?.id ?? batch[0]?.id ?? 0,
      recordId: batch[0]?.recordId ?? '',
      submittedAt: batch[0]?.submittedAt ?? new Date().toISOString(),
      personCount: batch.length,
      companyName: activity.value.companyName || activity.value.name,
      activityName: activity.value.name,
      logoUrl: activity.value.logoUrl,
      /** 批次幂等键，success 页"再次提交"时带回去 revoke */
      batchRequestId: batchRequestId.value
    }
    sessionStorage.setItem('entry_success_summary', JSON.stringify(summary))
    // 同时存 localStorage，支持下次扫码进来直接跳成功页
    saveSubmitted(summary.activityId, summary)
    await router.replace({
      name: 'success',
      query: { summary: '1' }
    })
  } catch (err) {
    if (isApiErrorWithCode(err, API_ERROR_CODES.MOBILE_DUPLICATED)) {
      tip.value = '本次填写的手机号中已有提交过的记录，请检查；如需修改信息请联系工作人员'
    } else if (isApiErrorWithCode(err, API_ERROR_CODES.INVALID_PARAM)) {
      tip.value = err instanceof Error ? err.message : '提交参数不合法'
    } else {
      tip.value = err instanceof Error ? err.message : '提交失败，请重试'
    }
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="home-page">
    <div class="page page--activity">
      <!-- 无 activityId -->
      <template v-if="noActivity">
        <section class="card">
          <BrandHeader subtitle="活动入口" />
          <div class="empty-state">
            <van-icon name="search" class="empty-state__icon" />
            <h2 class="empty-state__title">活动不存在</h2>
            <p class="text-secondary">
              当前链接或二维码的活动不存在或已关闭，请联系工作人员。
            </p>
          </div>
        </section>
      </template>

      <!-- 加载中 -->
      <template v-else-if="loading">
        <section class="card">
          <van-loading vertical>正在加载活动信息…</van-loading>
        </section>
      </template>

      <!-- 加载错误 -->
      <template v-else-if="loadError">
        <section class="card">
          <BrandHeader subtitle="营销活动" />
          <div class="empty-state">
            <van-icon name="warning" class="empty-state__icon" />
            <h2 class="empty-state__title">无法进入活动</h2>
            <p class="text-secondary">{{ loadError }}</p>
          </div>
        </section>
      </template>

      <!-- 活动内容 -->
      <template v-else-if="activity">
        <section class="card header">
          <BrandHeader :subtitle="activity.companyName || activity.name" :logo="activity.logoUrl" />
          <h1 class="header__title">{{ activity.name }}</h1>
        </section>

        <section class="card form">
          <h2 class="form__title">填写信息</h2>
          <p class="form__tip">请按下方字段如实填写，带 <span class="required-inline">*</span> 的为必填项。</p>

          <van-cell-group inset>
            <!-- 1 姓名 -->
            <FormFieldName
              v-if="componentConfig(1)"
              v-model="draft.selfName"
              :is-required="componentConfig(1)?.isRequired ?? false"
            />
            <!-- 2 家长姓名 -->
            <FormFieldParentName
              v-if="componentConfig(2)"
              v-model="draft.parentName"
              :is-required="componentConfig(2)?.isRequired ?? false"
            />
            <!-- 3 手机号 -->
            <FormFieldMobile
              v-if="componentConfig(3)"
              v-model="draft.selfMobile"
              :is-required="componentConfig(3)?.isRequired ?? false"
            />
            <!-- 4 家长手机号 -->
            <FormFieldParentMobile
              v-if="componentConfig(4)"
              v-model="draft.parentMobile"
              :is-required="componentConfig(4)?.isRequired ?? false"
            />
            <!-- 5 年龄（默认 18） -->
            <FormFieldAge
              v-if="componentConfig(5)"
              v-model="draft.selfAge"
              :is-required="componentConfig(5)?.isRequired ?? false"
            />
            <!-- 6 家长年龄 -->
            <FormFieldParentAge
              v-if="componentConfig(6)"
              v-model="draft.parentAge"
              :is-required="componentConfig(6)?.isRequired ?? false"
            />
            <!-- 7 性别（家长/本人共用 selfGender） -->
            <FormFieldGender
              v-if="componentConfig(7)"
              v-model="draft.selfGender"
            />
            <!-- 8 家长性别（独立于本人性别组件 id=7，活动单独配置时显示） -->
            <FormFieldParentGender
              v-if="componentConfig(8)"
              v-model="draft.parentGender"
              :is-required="componentConfig(8)?.isRequired ?? false"
            />
          </van-cell-group>

          <!-- 10 孩子列表（单独卡片，更突出） -->
          <section v-if="componentConfig(10)" class="card children-card">
            <FormFieldChildren
              v-model="draft.children"
              :is-required="componentConfig(10)?.isRequired ?? false"
            />
          </section>

          <!-- 提交 -->
          <p v-if="tip" class="tip-error">{{ tip }}</p>
          <ul v-else-if="issues.length" class="tip-list">
            <li v-for="(iss, idx) in issues" :key="idx">{{ iss.message }}</li>
          </ul>

          <van-button type="primary" block :loading="submitting" @click="handleSubmit">
            提交
          </van-button>

          <!-- 固定隐私提示文案 -->
          <p class="tip-note">
            以上信息仅用于本次登记，收集规则请联系 {{ activity.companyName || activity.name }}
          </p>
        </section>
      </template>
    </div>
  </div>
</template>

<style scoped>
.home-page {
  min-height: 100vh;
  min-height: 100dvh;
  background-color: var(--color-bg);
}

.header {
  padding: 16px 16px 12px;
  text-align: center;
}

.header__title {
  margin: 14px 0 8px;
  font-size: 18px;
  font-weight: 700;
  color: var(--color-text);
  letter-spacing: 0.5px;
}

.required-inline {
  color: var(--color-danger);
  font-weight: 600;
}

.form {
  padding: 12px 12px 16px;
}

.form__title {
  margin: 0 4px 2px;
  font-size: 15px;
  font-weight: 600;
}

.form__tip {
  margin: 0 4px 10px;
  font-size: 11px;
  color: var(--color-text-secondary);
  line-height: 1.5;
}

.children-card {
  margin-top: 12px;
  padding: 8px 12px 12px;
}

.tip-error {
  margin: 0 0 10px;
  font-size: 13px;
  line-height: 1.6;
  color: var(--color-danger);
}

.tip-list {
  margin: 0 0 10px;
  padding-left: 18px;
  font-size: 13px;
  color: var(--color-danger);
}

.tip-note {
  margin: 10px 2px 0;
  font-size: 11px;
  color: var(--color-text-muted, #969799);
  line-height: 1.6;
  text-align: center;
}

.empty-state {
  text-align: center;
  padding: 24px 8px;
}

.empty-state__icon {
  font-size: 44px;
  color: var(--color-text-muted, #969799);
}

.empty-state__title {
  margin: 10px 0 6px;
  font-size: 16px;
  font-weight: 600;
}
</style>
