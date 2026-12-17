<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Delete, Download, Refresh, Search } from '@element-plus/icons-vue'
import { deleteSubmission, exportSubmissions, fetchSubmissions } from '@/api/submissions'
import { API_ERROR_CODES, ApiBusinessError } from '@/api/error'
import { appConfig, CHANNEL_OPTIONS, GENDER_OPTIONS } from '@/config'
import { useAuthStore } from '@/stores/auth'
import { useDashboardStore } from '@/stores/dashboard'
import type {
  GenderCode,
  SubmissionFilter,
  SubmissionQuery,
  SubmissionRecord
} from '@/types/submission'
import { defaultExportFilename, downloadBlob } from '@/utils/csv'
import { formatDateTime, formatGender } from '@/utils/format'

/**
 * 提交记录列表
 * 支持关键词、性别、渠道、提交日期组合筛选，分页浏览，管理员可导出当前筛选结果。
 */
interface FilterState {
  /** 关键词：姓名 / 手机号 */
  keyword: string
  /** 性别，'' 表示全部 */
  gender: GenderCode | ''
  /** 来源渠道，'' 表示全部 */
  channel: string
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
  channel: '',
  dateRange: null
})

const list = ref<SubmissionRecord[]>([])
const total = ref(0)
const page = ref(1)
// 显式声明 number，避免 appConfig 的 as const 让 ref 被推断成字面量类型 20
const pageSize = ref<number>(appConfig.defaultPageSize)
const loading = ref(false)
const exporting = ref(false)
/** 正在删除的记录 ID：用于只让当前行按钮显示 loading，防止重复点击 */
const deletingId = ref('')

/** 组装筛选条件（导出接口复用，不含分页） */
function buildFilter(): SubmissionFilter {
  return {
    keyword: filters.keyword.trim() || undefined,
    gender: filters.gender === '' ? undefined : filters.gender,
    channel: filters.channel || undefined,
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
  } catch (error) {
    ElMessage.error((error as Error).message || '提交记录加载失败')
  } finally {
    loading.value = false
  }
}

/**
 * 从路由 query 初始化筛选条件
 * 看板「今日扫码」指标卡会带上 channel=qr 与当天日期跳转过来，
 * 保证列表 total 与指标卡使用完全相同的统计口径。
 */
function applyQueryFilters(): void {
  const { channel, startDate, endDate, keyword, gender } = route.query

  if (typeof channel === 'string' && channel) filters.channel = channel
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
  filters.channel = ''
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
          展示项目1 H5 表单提交的用户信息，支持按姓名 / 手机号搜索、删除与导出。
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

        <el-form-item label="渠道">
          <el-select v-model="filters.channel" placeholder="全部" clearable class="filter-form__select">
            <el-option
              v-for="item in CHANNEL_OPTIONS"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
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
        <el-table-column label="活动" min-width="140" show-overflow-tooltip>
          <template #default="{ row }">{{ row.activityName || '-' }}</template>
        </el-table-column>
        <el-table-column label="营销人员" width="100" show-overflow-tooltip>
          <template #default="{ row }">{{ row.marketerName || '-' }}</template>
        </el-table-column>
        <el-table-column label="宣发企业" min-width="140" show-overflow-tooltip>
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

.filter-form__date {
  width: 250px;
}

.pagination {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
}

@media (max-width: 900px) {
  .filter-form__keyword,
  .filter-form__date {
    width: 100%;
  }

  .pagination {
    justify-content: center;
  }
}
</style>
