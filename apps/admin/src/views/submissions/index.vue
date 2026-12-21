<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Delete, Download, Refresh, Search } from '@element-plus/icons-vue'
import { deleteSubmission, exportSubmissions, fetchSubmissions } from '@/api/submissions'
import { fetchVisionMap, type VisionInfo } from '@/api/recognition'
import { API_ERROR_CODES, ApiBusinessError } from '@/api/error'
import { fetchUsers } from '@/api/users'
import { appConfig, GENDER_OPTIONS } from '@/config'
import { useAuthStore } from '@/stores/auth'
import { useDashboardStore } from '@/stores/dashboard'
import type {
  GenderCode,
  SubmissionFilter,
  SubmissionQuery,
  SubmissionRecord
} from '@/types/submission'
import type { UserListItem } from '@/types/user'
import { defaultExportFilename, downloadBlob } from '@/utils/csv'
import { formatDateTime, formatGender } from '@/utils/format'

/**
 * 提交记录列表
 *
 * 筛选条件：关键词、性别、营销人员、合作企业、活动名称、提交日期。
 * 数据可见性由服务端按登录角色强制：
 *   - 营销人员只能看到自己名下的记录，此时「营销人员」筛选条件隐藏；
 *   - 管理员可见全量数据，可按营销人员进一步筛选。
 */
interface FilterState {
  /** 关键词：姓名 / 手机号 */
  keyword: string
  /** 性别，'' 表示全部 */
  gender: GenderCode | ''
  /** 营销人员 ID，'' 表示全部（仅管理员可用） */
  marketerId: string
  /** 合作企业名称，模糊搜索 */
  companyKeyword: string
  /** 活动名称，模糊搜索 */
  activityName: string
  /** 提交日期区间（开始、结束，格式 YYYY-MM-DD） */
  dateRange: [string, string] | null
}

const router = useRouter()
const route = useRoute()
const authStore = useAuthStore()
const dashboardStore = useDashboardStore()

const filters = reactive<FilterState>({
  keyword: '',
  gender: '',
  marketerId: '',
  companyKeyword: '',
  activityName: '',
  dateRange: null
})

const list = ref<SubmissionRecord[]>([])
/** 视力识别结果：recordId → VisionInfo，用于"视力"列展示 */
const visionMap = ref<Record<string, VisionInfo>>({})
const total = ref(0)
const page = ref(1)
// 显式声明 number，避免 appConfig 的 as const 让 ref 被推断成字面量类型 20
const pageSize = ref<number>(appConfig.defaultPageSize)
const loading = ref(false)
const exporting = ref(false)
/** 正在删除的记录 ID：用于只让当前行按钮显示 loading，防止重复点击 */
const deletingId = ref('')
/** 营销人员下拉选项（仅管理员需要，用于筛选） */
const marketerOptions = ref<UserListItem[]>([])

/** 是否为管理员：决定「营销人员」筛选条件是否展示 */
const showMarketerFilter = computed(() => authStore.isAdmin)

/** 加载营销人员下拉选项（仅管理员需要） */
async function loadMarketerOptions(): Promise<void> {
  if (!showMarketerFilter.value) return
  try {
    marketerOptions.value = await fetchUsers()
  } catch {
    // 下拉为空不阻塞列表加载
  }
}

/** 组装筛选条件（导出接口复用，不含分页） */
function buildFilter(): SubmissionFilter {
  return {
    keyword: filters.keyword.trim() || undefined,
    gender: filters.gender === '' ? undefined : filters.gender,
    marketerId: filters.marketerId || undefined,
    companyKeyword: filters.companyKeyword.trim() || undefined,
    activityName: filters.activityName.trim() || undefined,
    startDate: filters.dateRange?.[0],
    endDate: filters.dateRange?.[1]
  }
}

/** 组装分页查询参数 */
function buildQuery(): SubmissionQuery {
  return {
    ...buildFilter(),
    page: page.value,
    pageSize: pageSize.value
  }
}

/** 加载当前页数据 */
async function load(): Promise<void> {
  loading.value = true
  try {
    const result = await fetchSubmissions(buildQuery())
    list.value = result.list
    total.value = result.total
    // 批量拉取本页用户的视力识别结果（失败不影响列表主流程）
    void loadVisionMap(result.list.map((item) => item.recordId))
  } catch (error) {
    ElMessage.error((error as Error).message || '提交记录加载失败')
  } finally {
    loading.value = false
  }
}

/** 加载当前页记录的视力识别状态 */
async function loadVisionMap(recordIds: string[]): Promise<void> {
  try {
    visionMap.value = await fetchVisionMap(recordIds)
  } catch {
    visionMap.value = {}
  }
}

/** 视力列 Popover 展示的度数格式化 */
function formatD(value: number | null): string {
  if (value === null) return '--'
  return `${value > 0 ? '+' : ''}${value.toFixed(2)}`
}

/** 取某条记录的视力信息 */
function visionOf(recordId: string): VisionInfo | undefined {
  return visionMap.value[recordId]
}

/**
 * 从路由 query 初始化筛选条件
 * 看板「今日扫码」指标卡会带上当天日期跳转过来，
 * 保证列表 total 与指标卡使用完全相同的统计口径。
 */
function applyQueryFilters(): void {
  const { startDate, endDate, keyword, gender } = route.query

  if (typeof keyword === 'string') filters.keyword = keyword
  if (gender === '0' || gender === '1' || gender === '2') {
    filters.gender = Number(gender) as GenderCode
  }
  if (typeof startDate === 'string' && typeof endDate === 'string' && startDate && endDate) {
    filters.dateRange = [startDate, endDate]
  }
}

onMounted(() => {
  applyQueryFilters()
  void loadMarketerOptions()
  load()
})

/** 查询：重置到第一页 */
function handleSearch(): void {
  page.value = 1
  load()
}

/** 重置筛选条件 */
function handleReset(): void {
  filters.keyword = ''
  filters.gender = ''
  filters.marketerId = ''
  filters.companyKeyword = ''
  filters.activityName = ''
  filters.dateRange = null
  page.value = 1
  load()
}

/** 页码变化 */
function handlePageChange(value: number): void {
  page.value = value
  load()
}

/** 每页条数变化：回到第一页，避免出现空页 */
function handleSizeChange(value: number): void {
  pageSize.value = value
  page.value = 1
  load()
}

/** 导出 CSV：按当前筛选条件导出全量数据 */
async function handleExport(): Promise<void> {
  if (exporting.value) return
  exporting.value = true
  try {
    const { blob, filename } = await exportSubmissions(buildFilter())
    downloadBlob(blob, filename || defaultExportFilename())
    ElMessage.success('导出成功')
  } catch (error) {
    ElMessage.error((error as Error).message || '导出失败，请稍后重试')
  } finally {
    exporting.value = false
  }
}

/** 查看详情 */
function goDetail(recordId: string): void {
  router.push({ name: 'submissionDetail', params: { recordId } })
}

/**
 * 删除单条记录
 * 删除前二次确认；删除成功后刷新当前列表，并同步刷新看板统计。
 */
async function handleDelete(recordId: string, recordName: string): Promise<void> {
  if (deletingId.value) return

  try {
    await ElMessageBox.confirm(
      `确认删除「${recordName}」的提交记录吗？删除后不可恢复。`,
      '删除记录',
      {
        type: 'warning',
        confirmButtonText: '删除',
        cancelButtonText: '取消',
        confirmButtonClass: 'el-button--danger'
      }
    )
  } catch {
    // 用户取消，不做处理
    return
  }

  deletingId.value = recordId
  try {
    await deleteSubmission(recordId)
    ElMessage.success('删除成功')

    // 删除的是当前页最后一条时回退一页，避免停留在空页
    if (list.value.length === 1 && page.value > 1) {
      page.value -= 1
    }
    await load()

    // 看板统计同步刷新（累计、今日、今日扫码、趋势、分布）
    void dashboardStore.load().catch(() => {
      // 统计刷新失败不影响删除结果，重新进入看板时仍会加载最新数据
    })
  } catch (error) {
    // 记录已被其他端删除：提示后刷新列表，让界面回到真实状态
    if (error instanceof ApiBusinessError && error.code === API_ERROR_CODES.RECORD_NOT_FOUND) {
      ElMessage.warning(error.message)
      await load()
    } else {
      ElMessage.error((error as Error).message || '删除失败，请稍后重试')
    }
  } finally {
    deletingId.value = ''
  }
}
</script>

<template>
  <div class="page-wrap">
    <div class="page-head">
      <div>
        <h2 class="page-head__title">提交记录</h2>
        <p class="page-head__desc">
          展示 H5 表单提交的扫码用户信息，支持按姓名 / 手机号搜索、删除与导出。
        </p>
      </div>
      <div class="page-head__actions">
        <el-button :icon="Refresh" :loading="loading" @click="load">刷新</el-button>
        <!-- 导出包含用户敏感信息，仅管理员可见 -->
        <el-button
          v-if="authStore.canExport"
          type="primary"
          :icon="Download"
          :loading="exporting"
          @click="handleExport"
        >
          导出 CSV
        </el-button>
      </div>
    </div>

    <!-- 筛选区 -->
    <section class="panel">
      <el-form class="filter-form" :inline="true" @submit.prevent>
        <el-form-item label="关键词">
          <el-input
            v-model="filters.keyword"
            placeholder="姓名 / 手机号"
            clearable
            class="filter-form__keyword"
            :prefix-icon="Search"
            @keyup.enter="handleSearch"
          />
        </el-form-item>

        <el-form-item label="性别">
          <el-select v-model="filters.gender" placeholder="全部" clearable class="filter-form__select">
            <el-option
              v-for="item in GENDER_OPTIONS"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>

        <!-- 营销人员筛选仅管理员可见：营销人员只能看到自己的数据，服务端已强制 -->
        <el-form-item v-if="showMarketerFilter" label="营销人员">
          <el-select
            v-model="filters.marketerId"
            placeholder="全部"
            clearable
            class="filter-form__select"
          >
            <el-option
              v-for="item in marketerOptions"
              :key="item.id"
              :label="item.name"
              :value="item.id"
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

        <el-form-item label="活动名称">
          <el-input
            v-model="filters.activityName"
            placeholder="模糊搜索"
            clearable
            class="filter-form__input"
            @keyup.enter="handleSearch"
          />
        </el-form-item>

        <el-form-item label="提交日期">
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

    <!-- 列表区 -->
    <section class="panel">
      <el-table v-loading="loading" :data="list" row-key="recordId" stripe>
        <el-table-column prop="name" label="姓名" width="80" show-overflow-tooltip />
        <el-table-column label="类型" width="75">
          <template #default="{ row }">
            <el-tag
              size="small"
              effect="plain"
              :type="row.isChild ? 'warning' : 'primary'"
            >
              {{ row.isChild ? '孩子' : '成人' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="手机号" width="110">
          <template #default="{ row }">
            <span class="mono">{{ row.mobile }}</span>
          </template>
        </el-table-column>
        <el-table-column label="性别" width="80">
          <template #default="{ row }">
            <el-tag
              size="small"
              effect="plain"
              :type="row.gender === 1 ? 'primary' : row.gender === 2 ? 'danger' : 'info'"
            >
              {{ formatGender(row.gender) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="年龄" width="70">
          <template #default="{ row }">{{ row.age ?? '-' }}</template>
        </el-table-column>
        <el-table-column label="视力" width="80" align="center">
          <template #default="{ row }">
            <el-popover
              v-if="visionOf(row.recordId)"
              placement="top"
              :width="330"
              trigger="click"
            >
              <template #reference>
                <el-button link type="success" size="small">已测</el-button>
              </template>
              <div class="vision-detail">
                <div class="vision-detail__title">验光识别结果</div>
                <div
                  v-if="visionOf(row.recordId)?.result?.date"
                  class="vision-detail__meta"
                >
                  检查日期：{{ visionOf(row.recordId)?.result?.date }}
                  {{ visionOf(row.recordId)?.result?.time }}
                </div>
                <div
                  v-if="visionOf(row.recordId)?.result?.pd"
                  class="vision-detail__meta"
                >
                  瞳距 PD：{{ visionOf(row.recordId)?.result?.pd }} mm
                </div>
                <div class="vision-detail__meta">
                  机器流水号：{{ visionOf(row.recordId)?.result?.receiptNo || '--' }}
                  ／验光仪序列号：{{ visionOf(row.recordId)?.result?.deviceSerial || '--' }}
                </div>
                <table class="vision-table">
                  <thead>
                    <tr><th>眼别</th><th>球镜 S</th><th>柱镜 C</th><th>轴位 A</th><th>SE</th></tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>右眼</td>
                      <td>{{ formatD(visionOf(row.recordId)?.result?.right?.s ?? null) }}</td>
                      <td>{{ formatD(visionOf(row.recordId)?.result?.right?.c ?? null) }}</td>
                      <td>{{ visionOf(row.recordId)?.result?.right?.a ?? '--' }}°</td>
                      <td>{{ formatD(visionOf(row.recordId)?.result?.right?.se ?? null) }}</td>
                    </tr>
                    <tr>
                      <td>左眼</td>
                      <td>{{ formatD(visionOf(row.recordId)?.result?.left?.s ?? null) }}</td>
                      <td>{{ formatD(visionOf(row.recordId)?.result?.left?.c ?? null) }}</td>
                      <td>{{ visionOf(row.recordId)?.result?.left?.a ?? '--' }}°</td>
                      <td>{{ formatD(visionOf(row.recordId)?.result?.left?.se ?? null) }}</td>
                    </tr>
                  </tbody>
                </table>
                <div class="vision-detail__meta vision-detail__more">
                  角膜曲率(右)：{{ formatD(visionOf(row.recordId)?.result?.right?.keratometry?.s ?? null) }} /
                  {{ formatD(visionOf(row.recordId)?.result?.right?.keratometry?.c ?? null) }}
                </div>
                <div class="vision-detail__meta">
                  瞳孔直径(右/左)：{{ visionOf(row.recordId)?.result?.right?.pupilSize ?? '--' }} /
                  {{ visionOf(row.recordId)?.result?.left?.pupilSize ?? '--' }} mm
                </div>
                <div v-if="visionOf(row.recordId)?.result?.device" class="vision-detail__meta">
                  设备：{{ visionOf(row.recordId)?.result?.device }}
                </div>
                <div class="vision-detail__meta vision-detail__warning">
                  识别结果仅供参考，请以正式验光单为准
                </div>
              </div>
            </el-popover>
            <span v-else class="text-muted">--</span>
          </template>
        </el-table-column>
        <el-table-column label="活动" min-width="140" show-overflow-tooltip>
          <template #default="{ row }">{{ row.activityName || '-' }}</template>
        </el-table-column>
        <el-table-column label="营销人员" width="100" show-overflow-tooltip>
          <template #default="{ row }">{{ row.marketerName || '-' }}</template>
        </el-table-column>
        <el-table-column label="合作企业" min-width="140" show-overflow-tooltip>
          <template #default="{ row }">{{ row.enterpriseName || '-' }}</template>
        </el-table-column>
        <el-table-column label="提交时间" width="170">
          <template #default="{ row }">{{ formatDateTime(row.submittedAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="160" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="goDetail(row.recordId)">查看</el-button>
            <!-- 删除按钮仅管理员可见 -->
            <el-button
              v-if="authStore.isAdmin"
              link
              type="danger"
              :icon="Delete"
              :loading="deletingId === row.recordId"
              @click="handleDelete(row.recordId, row.name)"
            >
              删除
            </el-button>
          </template>
        </el-table-column>

        <template #empty>
          <el-empty :description="loading ? '加载中…' : '没有符合条件的记录'" :image-size="80" />
        </template>
      </el-table>

      <!-- 分页 -->
      <div class="pagination">
        <el-pagination
          :current-page="page"
          :page-size="pageSize"
          :page-sizes="[10, 20, 50, 100]"
          :total="total"
          background
          layout="total, sizes, prev, pager, next, jumper"
          @current-change="handlePageChange"
          @size-change="handleSizeChange"
        />
      </div>
    </section>
  </div>
</template>

<style scoped>
.filter-form {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
}

.filter-form :deep(.el-form-item) {
  margin-right: 8px;
  margin-bottom: 4px;
}

.filter-form__keyword {
  width: 210px;
}

.filter-form__select {
  width: 130px;
}

.filter-form__input {
  width: 170px;
}

.filter-form__date {
  width: 250px;
}

.pagination {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
}

/* ---- 视力列 Popover ---- */
.vision-detail {
  font-size: 13px;
  line-height: 1.6;
}
.vision-detail__title {
  font-weight: 600;
  font-size: 14px;
  margin-bottom: 6px;
}
.vision-detail__meta {
  color: var(--el-text-color-regular);
  font-size: 12px;
}
.vision-detail__more {
  margin-top: 8px;
}
.vision-detail__warning {
  margin-top: 8px;
  color: var(--el-color-warning);
  font-size: 11px;
}
.vision-table {
  width: 100%;
  border-collapse: collapse;
  margin-top: 8px;
  font-size: 12px;
}
.vision-table th,
.vision-table td {
  border: 1px solid var(--el-border-color-lighter);
  padding: 5px 6px;
  text-align: center;
}
.vision-table th {
  background: var(--el-fill-color-light);
  font-weight: 500;
}
.text-muted {
  color: var(--el-text-color-placeholder);
}

@media (max-width: 900px) {
  .filter-form__keyword,
  .filter-form__input,
  .filter-form__date {
    width: 100%;
  }

  .pagination {
    justify-content: center;
  }
}
</style>
