<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { getScanScore } from 'qrdx/core'
import { useQRCode } from 'qrdx/vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { DataLine, Delete, Download, Plus, Refresh, Search, View, Edit } from '@element-plus/icons-vue'
import { deleteActivity, fetchActivities, fetchActivityDetail } from '@/api/activities'
import { fetchUsers } from '@/api/users'
import { useAuthStore } from '@/stores/auth'
import type { ActivityDetail, ActivityListItem } from '@/types/marketing'
import type { UserListItem } from '@/types/user'
import { buildActivityQrContent, buildDataQrContent } from '@/utils/marketing'
import { formatDateTime } from '@/utils/format'
import { QR_SIZE, buildQrCodeProps } from '@/utils/qrcode'

/**
 * 营销活动列表
 * - 顶部筛选：活动名称、营销人员（仅管理员）、合作企业、创建时间区间；
 * - 「营销人员」筛选仅管理员可见：营销人员只能看到并管理自己创建的活动，
 *   可见范围由服务端强制（见后端 utils/scope.ts）；
 * - 列表展示合作企业与活动人数预估，操作列加「删除」（仅管理员可见）；
 * - 操作列提供「活动码」（报名表单）与「数据码」（H5 /data 获客数据页）两种二维码；
 * - 二维码弹窗仅生成纯二维码（800×800 高清），支持扫码评分与高清 PNG 下载；
 *   如需美化可点「去美化」跳转第三方工具站；数据码供合作企业扫码查看获客分析。
 */

const router = useRouter()
const authStore = useAuthStore()

/** 是否为管理员：决定「营销人员」筛选条件是否展示 */
const showMarketerFilter = computed(() => authStore.isAdmin)

// ---------- 筛选条件 ----------
interface FilterState {
  nameKeyword: string
  userId: string
  companyKeyword: string
  dateRange: [string, string] | null
}

/** 创建时间默认不筛选，进入页面展示全部活动 */
const filters = reactive<FilterState>({
  nameKeyword: '',
  userId: '',
  companyKeyword: '',
  dateRange: null
})

const list = ref<ActivityListItem[]>([])
const loading = ref(false)
const deletingId = ref('')

/** 营销人员下拉选项（仅管理员需要，登录时拉一次） */
const marketerOptions = ref<UserListItem[]>([])

async function loadMarketerOptions(): Promise<void> {
  if (!showMarketerFilter.value) return
  try {
    marketerOptions.value = await fetchUsers()
  } catch {
    // 下拉为空不阻塞列表加载
  }
}

/** 组装筛选参数 */
function buildQuery() {
  return {
    nameKeyword: filters.nameKeyword.trim() || undefined,
    userId: filters.userId || undefined,
    companyKeyword: filters.companyKeyword.trim() || undefined,
    startDate: filters.dateRange?.[0],
    endDate: filters.dateRange?.[1]
  }
}

async function load(): Promise<void> {
  loading.value = true
  try {
    list.value = await fetchActivities(buildQuery())
  } catch (error) {
    ElMessage.error((error as Error).message || '营销活动加载失败')
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  void loadMarketerOptions()
  load()
})

function handleSearch(): void {
  load()
}

function handleReset(): void {
  filters.nameKeyword = ''
  filters.userId = ''
  filters.companyKeyword = ''
  // 重置时清空创建时间区间，展示全部活动（不再限定为当天）
  filters.dateRange = null
  load()
}

function goCreate(): void {
  router.push({ name: 'activityCreate' })
}

/** 编辑 */
function goEdit(id: string): void {
  router.push({ name: 'activityEdit', params: { activityId: id } })
}

/**
 * 删除营销活动（软删除，仅管理员）
 * 删除成功后刷新当前列表。
 */
async function handleDelete(id: string, name: string): Promise<void> {
  if (deletingId.value) return
  try {
    await ElMessageBox.confirm(
      `确认删除营销活动「${name}」吗？删除后将从列表与投放侧消失（历史提交记录保留）。`,
      '删除营销活动',
      {
        type: 'warning',
        confirmButtonText: '删除',
        cancelButtonText: '取消',
        confirmButtonClass: 'el-button--danger'
      }
    )
  } catch {
    return
  }
  deletingId.value = id
  try {
    await deleteActivity(id)
    ElMessage.success('删除成功')
    await load()
  } catch (error) {
    ElMessage.error((error as Error).message || '删除失败')
  } finally {
    deletingId.value = ''
  }
}

// ---------- 二维码弹窗（活动码 / 数据码共用） ----------
/** 二维码类型：activity=报名活动码，data=获客数据码 */
type QrKind = 'activity' | 'data'

const qrDialogVisible = ref(false)
const qrActivity = ref<ActivityDetail | null>(null)
/** 弹窗内展示用 dataURL（800×800 原始高清，CSS 自适应缩放显示） */
const qrDataUrl = ref('')
const qrContent = ref('')
const qrKind = ref<QrKind>('activity')
/** 扫码评分结果与检测状态 */
const scanScore = ref<number | null>(null)
const scanGrade = ref('')
const scanChecking = ref(false)

/** 弹窗标题与按钮文案随二维码类型变化 */
const qrDialogTitle = computed(() => {
  const name = qrActivity.value?.name ?? ''
  return qrKind.value === 'data' ? `数据码 · ${name}` : `活动码 · ${name}`
})
/** 下载文件名（扩展名由 qrdx 按 format 自动追加） */
const qrDownloadName = computed(() => {
  const id = qrActivity.value?.id ?? ''
  return qrKind.value === 'data' ? `data-${id}` : `activity-${id}`
})

/** 交给 qrdx 的响应式二维码配置（纯二维码） */
const qrProps = computed(() => buildQrCodeProps(qrContent.value))

/** qrdx composable：svg 随 props 响应式更新，toDataURL / download 用于预览与下载 */
const qrApi = useQRCode(() => qrProps.value)

/**
 * 打开二维码弹窗：先拉取详情（展示活动元信息），
 * 再按类型生成扫码内容并渲染纯二维码。
 * - activity（活动码）：指向 H5 表单页 /#/?activityId=xxx；
 * - data（数据码）：指向 H5 数据页 /#/data?activityId=xxx，供合作企业扫码查看获客数据。
 */
async function openQrDialog(id: string, kind: QrKind = 'activity'): Promise<void> {
  try {
    const detail = await fetchActivityDetail(id)
    qrActivity.value = detail
    qrKind.value = kind
    qrContent.value = kind === 'data' ? buildDataQrContent(id) : buildActivityQrContent(id)
    qrDataUrl.value = ''
    scanScore.value = null
    scanGrade.value = ''
    qrDialogVisible.value = true
  } catch (error) {
    ElMessage.error((error as Error).message || '二维码加载失败')
  }
}

/** 把 qrdx 响应式 SVG 转成 PNG dataURL 供 <img> 预览 */
async function renderQrPreview(): Promise<void> {
  if (!qrDialogVisible.value) return
  try {
    qrDataUrl.value = await qrApi.toDataURL('png', { size: QR_SIZE })
  } catch {
    qrDataUrl.value = ''
  }
}

// 二维码内容变化后重绘预览
watch(qrApi.svg, () => {
  void renderQrPreview()
})

/** 使用 qrdx 的扫码评分，在下载前给出模拟手机摄像头的可扫性提示 */
async function checkScanScore(): Promise<void> {
  if (scanChecking.value) return
  scanChecking.value = true
  try {
    const result = await getScanScore(qrProps.value)
    scanScore.value = result.score
    scanGrade.value =
      result.grade === 'great'
        ? '很好'
        : result.grade === 'ok'
          ? '可扫'
          : result.grade === 'risky'
            ? '有风险'
            : '不可扫'
  } catch (error) {
    ElMessage.error((error as Error).message || '扫码检测失败')
  } finally {
    scanChecking.value = false
  }
}

/** 下载二维码图片（800×800 原始高清 PNG） */
async function downloadQrImage(): Promise<void> {
  if (!qrActivity.value) return
  try {
    await qrApi.download({
      format: 'png',
      size: QR_SIZE,
      filename: `${qrDownloadName.value}.png`
    })
  } catch (error) {
    ElMessage.error((error as Error).message || '二维码下载失败')
  }
}

/** 打开第三方美化工具站（新标签页） */
function goBeautify(): void {
  window.open('https://mh.cli.im/', '_blank', 'noopener,noreferrer')
}
</script>

<template>
  <div class="page-wrap">
    <div class="page-head">
      <div>
        <h2 class="page-head__title">营销活动</h2>
        <p class="page-head__desc">
          创建营销活动并配置 H5 表单字段，生成对应活动的扫码二维码供线下投放。
        </p>
      </div>
      <div class="page-head__actions">
        <el-button :icon="Refresh" :loading="loading" @click="load">刷新</el-button>
        <el-button type="primary" :icon="Plus" @click="goCreate">创建活动</el-button>
      </div>
    </div>

    <!-- 筛选区 -->
    <section class="panel">
      <el-form class="filter-form" :inline="true" @submit.prevent>
        <el-form-item label="活动名称">
          <el-input
            v-model="filters.nameKeyword"
            placeholder="模糊搜索"
            clearable
            class="filter-form__input"
            :prefix-icon="Search"
            @keyup.enter="handleSearch"
          />
        </el-form-item>

        <!-- 营销人员筛选仅管理员可见：营销人员的可见范围由服务端强制 -->
        <el-form-item v-if="showMarketerFilter" label="营销人员">
          <el-select
            v-model="filters.userId"
            placeholder="全部"
            clearable
            class="filter-form__select"
          >
            <el-option
              v-for="u in marketerOptions"
              :key="u.id"
              :label="u.name"
              :value="u.id"
            />
          </el-select>
        </el-form-item>

        <el-form-item label="合作企业">
          <el-input
            v-model="filters.companyKeyword"
            placeholder="模糊搜索"
            clearable
            class="filter-form__input"
            @keyup.enter="handleSearch"
          />
        </el-form-item>

        <el-form-item label="创建时间">
          <el-date-picker
            v-model="filters.dateRange"
            type="daterange"
            value-format="YYYY-MM-DD"
            range-separator="至"
            start-placeholder="开始日期"
            end-placeholder="结束日期"
            class="filter-form__date"
          />
        </el-form-item>

        <el-form-item>
          <el-button type="primary" :icon="Search" @click="handleSearch">查询</el-button>
          <el-button :icon="Refresh" @click="handleReset">重置</el-button>
        </el-form-item>
      </el-form>
    </section>

    <!-- 列表 -->
    <section class="panel">
      <el-table v-loading="loading" :data="list" row-key="id" stripe>
        <el-table-column prop="id" label="活动 ID" width="90" />
        <el-table-column prop="name" label="活动名称" min-width="180" show-overflow-tooltip />
        <el-table-column prop="userName" label="营销人员" width="120" show-overflow-tooltip />
        <el-table-column prop="companyName" label="合作企业" min-width="160" show-overflow-tooltip />
        <el-table-column label="人数预估" width="100" align="center">
          <template #default="{ row }">{{ row.expectedAudience ?? '--' }}</template>
        </el-table-column>
        <el-table-column label="创建时间" width="170">
          <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column label="更新时间" width="170">
          <template #default="{ row }">{{ formatDateTime(row.updatedAt) }}</template>
        </el-table-column>
        <!-- 操作列：三个按钮（编辑 / 活动码 / 数据码）+ 管理员删除，宽度 350px 保证不换行 -->
        <el-table-column label="操作" width="350" fixed="right" class-name="actions-cell">
          <template #default="{ row }">
            <el-button link type="primary" :icon="Edit" @click="goEdit(row.id)">
              编辑
            </el-button>
            <el-button link type="primary" :icon="View" @click="openQrDialog(row.id, 'activity')">
              活动码
            </el-button>
            <el-button link type="primary" :icon="DataLine" @click="openQrDialog(row.id, 'data')">
              数据码
            </el-button>
            <!-- 删除按钮仅管理员可见 -->
            <el-button
              v-if="authStore.isAdmin"
              link
              type="danger"
              :icon="Delete"
              :loading="deletingId === row.id"
              @click="handleDelete(row.id, row.name)"
            >
              删除
            </el-button>
          </template>
        </el-table-column>

        <template #empty>
          <el-empty
            :description="loading ? '加载中…' : '暂无营销活动'"
            :image-size="80"
          />
        </template>
      </el-table>
    </section>

    <!-- 二维码弹窗：纯二维码展示 → 扫码检测 / 下载 / 去美化 / 关闭 -->
    <el-dialog
      v-model="qrDialogVisible"
      v-if="qrActivity"
      :title="qrDialogTitle"
      width="min(520px, 96vw)"
      destroy-on-close
      align-center
    >
      <div class="qr-editor">
        <!-- 二维码展示区：800×800 原始高清，按弹窗宽度自适应 -->
        <div class="qr-editor__stage">
          <div class="qr-editor__img">
            <img :src="qrDataUrl" alt="二维码预览" />
          </div>
          <p class="qr-editor__hint">
            {{ qrKind === 'data' ? '合作企业扫码查看本场活动获客数据' : '用户扫码填写报名表单' }}
          </p>
          <p class="qr-editor__size">高清 {{ QR_SIZE }} × {{ QR_SIZE }} · 下载为原始尺寸</p>
          <p v-if="scanScore !== null" class="qr-editor__scan">
            扫码评分：{{ scanScore }} / 100（{{ scanGrade }}）
          </p>
        </div>

        <!-- 扫码内容信息 -->
        <div class="qr-editor__meta">
          <p class="qr-meta__label">扫码内容</p>
          <p class="qr-meta__text mono" :title="qrContent">{{ qrContent }}</p>
          <p class="qr-meta__label">
            活动 ID：<span class="mono">{{ qrActivity.id }}</span>
            · 营销人员：{{ qrActivity.userName }}
          </p>
        </div>
      </div>
      <template #footer">
        <el-button :loading="scanChecking" @click="checkScanScore">扫码检测</el-button>
        <el-button @click="goBeautify">去美化</el-button>
        <el-button type="primary" :icon="Download" @click="downloadQrImage">下载二维码</el-button>
        <el-button @click="qrDialogVisible = false">关闭</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.filter-form {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
}

.filter-form__input {
  width: 200px;
}

.filter-form__select {
  width: 160px;
}

.filter-form__date {
  width: 260px;
}

/* ---------- 二维码弹窗 ---------- */
.qr-editor__stage {
  width: 100%;
  max-width: 440px;
  margin: 0 auto;
  text-align: center;
}

/* 800×800 原始高清图，按容器宽度自适应显示 */
.qr-editor__img {
  width: 100%;
  aspect-ratio: 1;
  border: 1px solid var(--app-border);
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 8px;
  background: #fff;
}

.qr-editor__img img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.qr-editor__hint {
  margin: 10px 0 0;
  font-size: 12px;
  color: var(--el-color-primary);
  line-height: 1.5;
}

.qr-editor__size {
  margin: 4px 0 0;
  font-size: 11px;
  color: var(--app-text-secondary);
  line-height: 1.5;
}

.qr-editor__scan {
  margin: 6px 0 0;
  font-size: 12px;
  color: var(--el-color-primary);
  line-height: 1.5;
}

.qr-editor__meta {
  margin-top: 18px;
  padding-top: 14px;
  border-top: 1px solid var(--app-border);
  text-align: left;
}

.qr-meta__label {
  margin: 0 0 4px;
  font-size: 12px;
  color: var(--app-text-secondary);
}

.qr-meta__text {
  margin: 0 0 10px;
  font-size: 12px;
  word-break: break-all;
  line-height: 1.5;
}

.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

/* 操作列按钮不换行（.cell 为 el-table 内部元素，需 :deep 穿透 scoped） */
:deep(.actions-cell .cell) {
  white-space: nowrap;
}

@media (max-width: 900px) {
  .filter-form__input,
  .filter-form__select,
  .filter-form__date {
    width: 100%;
  }
}
</style>
