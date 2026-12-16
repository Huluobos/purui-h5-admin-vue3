<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import QRCode from 'qrcode'
import { ElMessage } from 'element-plus'
import { Plus, Refresh, View, Edit } from '@element-plus/icons-vue'
import { fetchActivities, fetchActivityDetail } from '@/api/activities'
import { COMPONENT_DICT } from '@/config'
import type { ActivityDetail, ComponentId } from '@/types/marketing'
import { buildActivityQrContent } from '@/utils/marketing'
import { formatDateTime } from '@/utils/format'

/**
 * 营销活动列表
 * - 展示所有已创建的营销活动主表字段；
 * - 操作列「查看二维码」：弹窗展示活动扫码二维码 + URL + 复制按钮；
 * - 创建新活动跳转到 ActivityForm 页面，营销人员选择会默认回填上次使用的用户。
 */

const router = useRouter()

const list = ref<any[]>([])
const loading = ref(false)

// ---------- 二维码弹窗 ----------
const qrDialogVisible = ref(false)
const qrActivity = ref<ActivityDetail | null>(null)
const qrDataUrl = ref('')
const qrContent = ref('')

/** 组装组件预览文本，一行最多 3 个后省略 */
function buildFieldPreview(fields: Array<{ componentId: number }>): string {
  const labels = fields
    .map((f) => COMPONENT_DICT[f.componentId as ComponentId]?.label ?? `未知(${f.componentId})`)
  if (labels.length <= 3) return labels.join(' / ')
  return `${labels.slice(0, 3).join(' / ')} 等 ${labels.length} 项`
}

async function load(): Promise<void> {
  loading.value = true
  try {
    // 把接口返回的数组直接赋给 list，避免 el-table 模板里 row 推断成精确类型时的冲突
    list.value = await fetchActivities() as unknown[]
  } catch (error) {
    ElMessage.error((error as Error).message || '营销活动加载失败')
  } finally {
    loading.value = false
  }
}

onMounted(load)

function goCreate(): void {
  router.push({ name: 'activityCreate' })
}

/** 编辑：跳转到 ActivityForm 编辑路由，表单会预填 */
function goEdit(id: string): void {
  router.push({ name: 'activityEdit', params: { activityId: id } })
}

/**
 * 查看二维码：先拉取详情（为了展示组件配置），
 * 再用活动 ID 生成 H5 扫码内容并渲染二维码。
 */
async function openQrDialog(id: string, _name: string): Promise<void> {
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

/** 复制二维码内容到剪贴板 */
async function copyQrContent(): Promise<void> {
  try {
    await navigator.clipboard.writeText(qrContent.value)
    ElMessage.success('已复制到剪贴板')
  } catch {
    ElMessage.error('复制失败，请手动选择文本复制')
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

    <!-- 列表 -->
    <section class="panel">
      <el-table v-loading="loading" :data="list" row-key="id" stripe>
        <el-table-column prop="name" label="活动名称" min-width="180" show-overflow-tooltip />
        <el-table-column prop="userName" label="营销人员" width="110" show-overflow-tooltip />
        <el-table-column prop="companyName" label="企业名称" width="160" show-overflow-tooltip />
        <el-table-column label="组件配置" min-width="200">
          <template #default>
            <el-tag size="small" effect="plain">点击「查看二维码」看详情</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="创建时间" width="170">
          <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column label="更新时间" width="170">
          <template #default="{ row }">{{ formatDateTime(row.updatedAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="190" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" :icon="Edit" @click="goEdit(row.id)">编辑</el-button>
            <el-button link type="primary" :icon="View" @click="openQrDialog(row.id, row.name)">
              查看二维码
            </el-button>
          </template>
        </el-table-column>

        <template #empty>
          <el-empty
            :description="loading ? '加载中…' : '暂无营销活动，点击右上角创建'"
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
          <p class="qr-meta__components">
            {{ buildFieldPreview(qrActivity.fields) }}
          </p>
        </div>
      </div>
      <template #footer>
        <el-button @click="copyQrContent">复制链接</el-button>
        <el-button type="primary" @click="downloadQrImage">下载二维码</el-button>
        <el-button @click="qrDialogVisible = false">关闭</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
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

.qr-meta__components {
  margin: 8px 0 0;
  padding: 8px 10px;
  background: #f5f7fa;
  border-radius: 4px;
  font-size: 12px;
  color: var(--app-text-secondary);
  line-height: 1.6;
}

.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}
</style>
