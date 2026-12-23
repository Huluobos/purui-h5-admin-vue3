<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  compressImageToBase64,
  fetchRecognitionHistory,
  recognizeReceipt
} from '@/api/recognition'
import type { EyeResult, OcrResultRecord, ReceiptResult } from '@/types/recognition'
import { getSubmitted, getLatestSubmitted } from '@/utils/submissionStore'
import BrandHeader from '@/components/BrandHeader.vue'
import RecognitionDetail from '@/components/RecognitionDetail.vue'
import WechatQrcodeDialog from '@/components/WechatQrcodeDialog.vue'

/**
 * 验光单识别页（从成功页"报告解读"按钮进入）
 * - 路由 query 带 accessToken（用户访问凭证）与可选 activityId
 * - 支持拍照/相册上传、重拍、查看历史识别记录
 * - 上传后同步等待结果（约 1-3 秒），低置信度提示重拍
 */
const route = useRoute()
const router = useRouter()

/** 从路由 query 取用户访问凭证（64 位十六进制随机串） */
const queryAccessToken = computed<string>(() => {
  const raw = (route.query.accessToken ?? route.query.accesstoken) as string | undefined
  return raw && /^[0-9a-f]{64}$/.test(raw.trim()) ? raw.trim() : ''
})
const activityId = computed(() => (route.query.activityId as string) || '')

/** 最终用户凭证：query 优先，其次从 localStorage 按活动 / 最近一条恢复 */
const accessToken = ref<string>(queryAccessToken.value)

const brandName = ref('')
const brandLogo = ref('')

const fileInput = ref<HTMLInputElement | null>(null)
const recognizing = ref(false)
const tip = ref('')
/** 是否已经发起过识别：用于决定结果卡片是否展开（即使全部字段为空也展开） */
const hasRecognized = ref(false)
const result = ref<ReceiptResult | null>(null)
const currentRecord = ref<OcrResultRecord | null>(null)
const history = ref<OcrResultRecord[]>([])
const loadingHistory = ref(false)
const showHistory = ref(false)
/** 手风琴：当前展开的历史记录 id（null 表示全部收起） */
const expandedHistoryId = ref<number | null>(null)
/** 咨询医生二维码弹窗 */
const qrDialogVisible = ref(false)

/**
 * 恢复用户凭证与品牌信息：
 *   ① 路由 query.accessToken
 *   ② localStorage 按 activityId
 *   ③ localStorage 最近一条
 * 这样即使页面刷新导致 query 丢失，也能拿到凭证继续上传识别。
 */
onMounted(() => {
  const stored = (activityId.value ? getSubmitted(activityId.value) : null) || getLatestSubmitted()
  if (!accessToken.value && stored?.accessToken && /^[0-9a-f]{64}$/.test(stored.accessToken)) {
    accessToken.value = stored.accessToken
  }
  // 品牌信息：优先 sessionStorage，其次 localStorage
  let brand: { companyName?: string; activityName?: string; logoUrl?: string } | null = null
  try {
    const raw = sessionStorage.getItem('entry_success_summary')
    if (raw) brand = JSON.parse(raw) as typeof brand
  } catch {
    // 忽略
  }
  brand = brand || stored
  brandName.value = brand?.companyName || brand?.activityName || '验光报告解读'
  brandLogo.value = brand?.logoUrl || ''
  if (accessToken.value) void loadHistory()
})

async function loadHistory(): Promise<void> {
  if (!accessToken.value) return
  loadingHistory.value = true
  try {
    history.value = await fetchRecognitionHistory(accessToken.value)
  } catch {
    history.value = []
  } finally {
    loadingHistory.value = false
  }
}

function openPicker(): void {
  fileInput.value?.click()
}

async function handleFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = '' // 允许同一文件重复选择
  if (!file) return
  await runRecognize(file)
}

async function runRecognize(file: File): Promise<void> {
  tip.value = ''
  if (!accessToken.value) {
    tip.value = '用户凭证已失效，请重新扫码报名后再试'
    return
  }
  recognizing.value = true
  try {
    const base64 = await compressImageToBase64(file)
    const res = await recognizeReceipt({
      accessToken: accessToken.value,
      image: base64,
      imageName: file.name
    })
    // 成功或部分识别都展开结果卡片；未识别出的字段由组件显示 '--'
    hasRecognized.value = true
    currentRecord.value = res
    result.value = res.result
    if (res.status === 'need_review' && res.missing?.length) {
      tip.value = `部分字段未识别（${res.missing.join('、')}），可对照原单核对或重拍`
    }
    expandedHistoryId.value = null
    void loadHistory()
  } catch (err) {
    tip.value = err instanceof Error ? err.message : '识别失败，请重试或联系工作人员'
  } finally {
    recognizing.value = false
  }
}

/** 历史项手风琴展开/收起，不影响当前识别结果 */
function toggleHistory(id: number): void {
  expandedHistoryId.value = expandedHistoryId.value === id ? null : id
}

function goBack(): void {
  if (activityId.value) {
    router.push({ name: 'success', query: { activityId: activityId.value } })
  } else {
    router.push({ name: 'success' })
  }
}

/** 历史摘要：近视/远视 + 度数（D × 100） */
function resultSummary(eye: EyeResult | null): string {
  const s = eye?.s ?? null
  if (s === null || s === undefined) return '--'
  const status = s < 0 ? '近视' : s > 0 ? '远视' : '平光'
  return `${status} ${Math.round(Math.abs(s) * 100)} 度`
}
</script>

<template>
  <div class="recognition-page">
    <div class="page">
      <div class="card header">
        <BrandHeader :subtitle="brandName || '验光报告解读'" :logo="brandLogo" />
      </div>

      <!-- 未携带有效用户凭证 -->
      <template v-if="!accessToken">
        <section class="card empty">
          <van-icon name="warning-o" class="empty__icon" />
          <h2 class="empty__title">无法识别用户</h2>
          <p class="text-secondary">请重新扫码提交后，从成功页的"报告解读"按钮进入。</p>
        </section>
      </template>

      <template v-else>
        <!-- 上传区 -->
        <section class="card upload">
          <h2 class="section-title">上传验光小票</h2>
          <p class="section-tip">请拍摄电脑验光仪打印的小票，确保文字清晰、完整入镜。</p>

          <input
            ref="fileInput"
            type="file"
            accept="image/*"
            capture="environment"
            class="hidden-input"
            @change="handleFileChange"
          />

          <div class="upload__actions">
            <van-button
              type="primary"
              class="upload__btn"
              :loading="recognizing"
              @click="openPicker"
            >
              {{ recognizing ? '正在识别…' : (hasRecognized ? '重新上传' : '拍照 / 从相册选择') }}
            </van-button>
            <van-button
              type="primary"
              plain
              class="upload__btn"
              @click="qrDialogVisible = true"
            >
              咨询医生
            </van-button>
          </div>

          <p v-if="tip" class="tip-error">{{ tip }}</p>
        </section>

        <!-- 识别结果：发起过识别就展开，未识别出的字段留空显示 '--' -->
        <section v-if="hasRecognized && result" class="card result">
          <div class="result__head">
            <h2 class="section-title">识别结果</h2>
            <van-tag :type="currentRecord?.status === 'need_review' ? 'warning' : 'success'" plain>
              {{ currentRecord?.status === 'need_review' ? '部分识别' : '识别成功' }}
            </van-tag>
          </div>
          <RecognitionDetail :result="result" />
        </section>

        <!-- 历史记录：手风琴展开明细，不切换上方识别结果 -->
        <section class="card history">
          <div class="history__head" @click="showHistory = !showHistory">
            <span>历史识别记录（{{ history.length }}）</span>
            <van-icon :name="showHistory ? 'arrow-up' : 'arrow-down'" />
          </div>
          <div v-if="showHistory" class="history__list">
            <van-loading v-if="loadingHistory" size="20px">加载中…</van-loading>
            <template v-else-if="history.length">
              <div v-for="item in history" :key="item.id" class="history__item">
                <div class="history__row" @click="toggleHistory(item.id)">
                  <div class="history__meta">
                    <span>{{ item.createdAt.replace('T', ' ').slice(0, 16) }}</span>
                    <van-tag :type="item.status === 'need_review' ? 'warning' : 'success'" plain>
                      {{ item.status === 'need_review' ? '部分识别' : '已测' }}
                    </van-tag>
                  </div>
                  <div class="history__row-bottom">
                    <span class="history__summary">
                      右 {{ resultSummary(item.result?.right ?? null) }} / 左 {{ resultSummary(item.result?.left ?? null) }}
                    </span>
                    <van-icon :name="expandedHistoryId === item.id ? 'arrow-up' : 'arrow-down'" />
                  </div>
                </div>
                <div v-if="expandedHistoryId === item.id" class="history__detail">
                  <RecognitionDetail :result="item.result" />
                </div>
              </div>
            </template>
            <p v-else class="text-secondary history__empty">暂无历史记录</p>
          </div>
        </section>

        <section class="card back">
          <van-button plain block @click="goBack">返回</van-button>
        </section>
      </template>
    </div>

    <WechatQrcodeDialog
      v-model:show="qrDialogVisible"
      :access-token="accessToken"
      consult-type="咨询医生"
    />
  </div>
</template>

<style scoped>
.recognition-page {
  min-height: 100vh;
  min-height: 100dvh;
  background-color: var(--color-bg);
}
.header { padding: 12px 16px; }
.card {
  margin: 12px;
  padding: 16px;
  background: #fff;
  border-radius: 12px;
}
.section-title { margin: 0 0 8px; font-size: 15px; font-weight: 600; }
.section-tip { margin: 0 0 14px; font-size: 12px; color: var(--color-text-secondary); line-height: 1.5; }
.hidden-input { display: none; }
.upload__actions { display: flex; gap: 10px; margin-top: 4px; }
.upload__btn { flex: 1; min-width: 0; padding: 0 8px; }
.tip-error { margin: 12px 0 0; color: #ee0a24; font-size: 12px; line-height: 1.5; }
.result__head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
.result__head .section-title { margin: 0; }
.history__head { display: flex; align-items: center; justify-content: space-between; font-size: 14px; font-weight: 500; }
.history__list { margin-top: 12px; }
.history__item { border-radius: 8px; background: var(--color-bg, #f7f8fa); margin-bottom: 8px; overflow: hidden; }
.history__row { padding: 10px; cursor: pointer; }
.history__meta { display: flex; align-items: center; justify-content: space-between; font-size: 11px; color: var(--color-text-secondary); }
.history__row-bottom { display: flex; align-items: center; justify-content: space-between; margin-top: 6px; }
.history__summary { font-size: 12px; font-weight: 500; }
.history__detail { padding: 0 10px 12px; border-top: 1px solid var(--color-border, #ebedf0); }
.history__empty { text-align: center; padding: 16px 0; font-size: 12px; }
.empty { text-align: center; padding: 30px 16px; }
.empty__icon { font-size: 40px; color: var(--color-text-secondary); }
.empty__title { font-size: 16px; margin: 12px 0 6px; }
.back { padding: 12px; }
</style>
