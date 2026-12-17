<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import QRCode from 'qrcode'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Delete, Plus, Refresh, Search, View, Edit } from '@element-plus/icons-vue'
import { deleteActivity, fetchActivities, fetchActivityDetail } from '@/api/activities'
import { fetchUsers } from '@/api/users'
import { useAuthStore } from '@/stores/auth'
import type { ActivityDetail, ActivityListItem } from '@/types/marketing'
import type { UserListItem } from '@/types/user'
import { buildActivityQrContent } from '@/utils/marketing'
import { formatDateTime } from '@/utils/format'

/**
 * 营销活动列表
 * - 顶部筛选：活动名称、营销人员、宣发企业、创建时间区间；
 * - 列表去掉组件配置列，操作列加「删除」（仅管理员可见）；
 * - 「查看二维码」弹窗支持下载、复制。
 */

const router = useRouter()
const authStore = useAuthStore()

// ---------- 筛选条件 ----------
interface FilterState {
  nameKeyword: string
  userId: string
  companyKeyword: string
  dateRange: [string, string] | null
}
const filters = reactive<FilterState>({
  nameKeyword: '',
  userId: '',
  companyKeyword: '',
  dateRange: null
})

const list = ref<ActivityListItem[]>([])
const loading = ref(false)
const deletingId = ref('')

/** 营销人员下拉选项（登录时拉一次） */
const userOptions = ref<UserListItem[]>([])

async function loadUserOptions(): Promise<void> {
  try {
    userOptions.value = await fetchUsers()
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
  loadUserOptions()
  load()
})

function handleSearch(): void {
  load()
}

function handleReset(): void {
  filters.nameKeyword = ''
  filters.userId = ''
  filters.companyKeyword = ''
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

// ---------- 二维码弹窗 ----------
const qrDialogVisible = ref(false)
const qrActivity = ref<ActivityDetail | null>(null)
const qrDataUrl = ref('')
const qrContent = ref('')

/**
 * 查看二维码：先拉取详情（展示活动元信息），
 * 再用活动 ID 生成 H5 扫码内容并渲染二维码。
 */
async function openQrDialog(id: string): Promise<void> {
  try {
    const detail = await fetchActivityDetail(id)
    qrActivity.value = detail

    const text = buildActivityQrContent(id)
    qrContent.value = text
    qrDataUrl.value = await QRCode.toDataURL(text, {
      margin: 1,
      errorCorrectionLevel: 'M',
      width: 240,
      color: { dark: '#1f2937', light: '#ffffff' }
    })
    qrDialogVisible.value = true
  } catch (error) {
    ElMessage.error((error as Error).message || '活动二维码加载失败')
  }
}

/** 下载二维码图片 */
function downloadQrImage(): void {
  if (!qrDataUrl.value || !qrActivity.value) return
  const a = document.createElement('a')
  a.href = qrDataUrl.value
  a.download = `activity-${qrActivity.value.id}.png`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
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

        <el-form-item label="营销人员">
          <el-select
            v-model="filters.userId"
            placeholder="全部"
            clearable
            class="filter-form__select"
          >
            <el-option
              v-for="u in userOptions"
              :key="u.id"
              :label="u.name"
              :value="u.id"
            />
          </el-select>
        </el-form-item>

        <el-form-item label="宣发企业">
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
        <el-table-column prop="companyName" label="宣发企业" min-width="160" show-overflow-tooltip />
        <el-table-column label="创建时间" width="170">
          <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column label="更新时间" width="170">
          <template #default="{ row }">{{ formatDateTime(row.updatedAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="220" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" :icon="Edit" @click="goEdit(row.id)">
              编辑
            </el-button>
            <el-button link type="primary" :icon="View" @click="openQrDialog(row.id)">
              查看二维码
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

    <!-- 二维码弹窗 -->
    <el-dialog
      v-model="qrDialogVisible"
      v-if="qrActivity"
      :title="`活动二维码 · ${qrActivity.name}`"
      width="460px"
      destroy-on-close
    >
      <div class="qr-wrap">
        <div class="qr-img">
          <img :src="qrDataUrl" :alt="`活动 ${qrActivity.id} 扫码二维码`" />
        </div>
        <div class="qr-meta">
          <p class="qr-meta__label">扫码内容</p>
          <p class="qr-meta__text mono" :title="qrContent">{{ qrContent }}</p>
          <p class="qr-meta__label">
            活动 ID：<span class="mono">{{ qrActivity.id }}</span>
          </p>
          <p class="qr-meta__label">
            营销人员：{{ qrActivity.userName }} · 组件：{{ qrActivity.fields.length }} 项
          </p>
        </div>
      </div>
      <template #footer>
        <el-button type="primary" @click="downloadQrImage">下载二维码</el-button>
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

.qr-wrap {
  display: flex;
  gap: 16px;
  align-items: flex-start;
}

.qr-img {
  flex-shrink: 0;
  width: 240px;
  height: 240px;
  border: 1px solid var(--app-border);
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 8px;
  background: #fff;
}

.qr-img img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.qr-meta {
  flex: 1;
  min-width: 0;
}

.qr-meta__label {
  margin: 0 0 4px;
  font-size: 12px;
  color: var(--app-text-secondary);
}

.qr-meta__text {
  margin: 0 0 12px;
  font-size: 12px;
  word-break: break-all;
  line-height: 1.5;
}

.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

@media (max-width: 900px) {
  .filter-form__input,
  .filter-form__select,
  .filter-form__date {
    width: 100%;
  }
}
</style>
