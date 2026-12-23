<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Delete, Edit, Lock, Plus, Refresh, Search } from '@element-plus/icons-vue'
import { changePassword, createUser, deleteUser, fetchUsers, updateUserWechatQrcode } from '@/api/users'
import { UNAUTHORIZED_EVENT } from '@/api/http'
import { API_ERROR_CODES, ApiBusinessError } from '@/api/error'
import ImageUpload from '@/components/ImageUpload.vue'
import type { CreateUserPayload, UserListItem } from '@/types/user'
import { formatDateTime } from '@/utils/format'
import { useAuthStore } from '@/stores/auth'

/**
 * 用户管理页面（仅管理员可访问，路由守卫已拦截营销人员）
 *
 * 功能：用户列表、关键词搜索、新增用户（默认密码 123456）、
 *       删除用户、重置任意用户密码（管理员免原密码）、
 *       查看/编辑营销人员微信二维码（图片上传至自建 CDN）。
 * admin 账号禁止删除。
 */

interface FilterState {
  keyword: string
}

const filters = reactive<FilterState>({ keyword: '' })
const list = ref<UserListItem[]>([])
const loading = ref(false)
/** 正在删除的用户 ID：仅让当前行按钮显示 loading */
const deletingId = ref('')
/** 正在重置密码的用户 ID：仅让当前行按钮显示 loading */
const resettingId = ref('')
const authStore = useAuthStore()

// ---------- 编辑微信二维码弹窗 ----------
const editDialogVisible = ref(false)
const editLoading = ref(false)
/** 当前编辑的用户（弹窗标题与账号/姓名只读展示） */
const editingTarget = ref<UserListItem | null>(null)
/** 弹窗内绑定的微信二维码图片地址 */
const editQrcode = ref('')

// ---------- 微信二维码大图预览弹窗 ----------
const previewVisible = ref(false)
const previewTarget = ref<UserListItem | null>(null)

function openEdit(row: UserListItem): void {
  editingTarget.value = row
  editQrcode.value = row.wechatQrcodeUrl || ''
  editDialogVisible.value = true
}

async function handleEditSubmit(): Promise<void> {
  if (!editingTarget.value || editLoading.value) return
  editLoading.value = true
  try {
    const updated = await updateUserWechatQrcode(editingTarget.value.id, editQrcode.value.trim())
    const index = list.value.findIndex((u) => u.id === updated.id)
    if (index !== -1) list.value[index] = updated
    ElMessage.success('微信二维码已更新')
    editDialogVisible.value = false
  } catch (error) {
    ElMessage.error((error as Error).message || '保存微信二维码失败')
  } finally {
    editLoading.value = false
  }
}

function openQrPreview(row: UserListItem): void {
  if (!row.wechatQrcodeUrl) return
  previewTarget.value = row
  previewVisible.value = true
}

// ---------- 新增用户弹窗 ----------
const dialogVisible = ref(false)
const dialogLoading = ref(false)
interface FormState {
  username: string
  name: string
}
const form = reactive<FormState>({ username: '', name: '' })
const formRef = ref()
const formRules = {
  username: [
    { required: true, message: '请输入账号', trigger: 'blur' },
    { min: 3, max: 64, message: '账号长度 3–64 个字符', trigger: 'blur' }
  ],
  name: [{ required: true, message: '请输入姓名', trigger: 'blur' }]
}

// ---------- 重置密码弹窗（管理员重置任意用户密码，免原密码） ----------
const pwdDialogVisible = ref(false)
const pwdDialogLoading = ref(false)
/** 当前要重置密码的用户 ID */
const pwdTargetId = ref('')
/** 当前要重置密码的用户名（用于弹窗标题） */
const pwdTargetName = ref('')
interface PwdFormState {
  newPassword: string
  confirmPassword: string
}
const pwdForm = reactive<PwdFormState>({ newPassword: '', confirmPassword: '' })
const pwdFormRef = ref()
const pwdFormRules = {
  newPassword: [
    { required: true, message: '请输入新密码', trigger: 'blur' },
    { min: 6, max: 128, message: '密码长度 6–128 位', trigger: 'blur' }
  ],
  confirmPassword: [
    { required: true, message: '请再次输入新密码', trigger: 'blur' },
    {
      validator: (_rule: unknown, value: string, callback: (err?: Error) => void) => {
        if (!value) {
          callback(new Error('请再次输入新密码'))
        } else if (value !== pwdForm.newPassword) {
          callback(new Error('两次输入的密码不一致'))
        } else {
          callback()
        }
      },
      trigger: 'blur'
    }
  ]
}

/** 打开重置密码弹窗（管理员，免原密码） */
function openResetPassword(row: UserListItem): void {
  pwdTargetId.value = row.id
  pwdTargetName.value = `${row.name}（${row.username}）`
  pwdForm.newPassword = ''
  pwdForm.confirmPassword = ''
  pwdDialogVisible.value = true
  pwdFormRef.value?.clearValidate()
}

async function handleResetPasswordSubmit(): Promise<void> {
  if (!pwdFormRef.value) return
  try {
    await pwdFormRef.value.validate()
  } catch {
    return
  }
  resettingId.value = pwdTargetId.value
  pwdDialogLoading.value = true
  try {
    await changePassword(pwdTargetId.value, { newPassword: pwdForm.newPassword })
    ElMessage.success('密码重置成功')
    pwdDialogVisible.value = false
    // 如果重置的是管理员自己，也要强制重新登录
    if (pwdTargetId.value === authStore.user?.id) {
      authStore.clearSession()
      window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT))
    }
  } catch (error) {
    ElMessage.error((error as Error).message || '密码重置失败')
  } finally {
    pwdDialogLoading.value = false
    resettingId.value = ''
  }
}

/** 组装查询参数并加载 */
async function load(): Promise<void> {
  loading.value = true
  try {
    list.value = (await fetchUsers(filters.keyword.trim() || undefined)) as UserListItem[]
  } catch (error) {
    ElMessage.error((error as Error).message || '用户列表加载失败')
  } finally {
    loading.value = false
  }
}

onMounted(load)

function handleSearch(): void {
  load()
}

function handleReset(): void {
  filters.keyword = ''
  load()
}

function openCreate(): void {
  form.username = ''
  form.name = ''
  dialogVisible.value = true
  formRef.value?.clearValidate()
}

async function handleCreateSubmit(): Promise<void> {
  if (!formRef.value) return
  try {
    await formRef.value.validate()
  } catch {
    return
  }
  // 后端给默认密码 123456，前端不传 password
  const payload: CreateUserPayload = {
    username: form.username.trim(),
    name: form.name.trim()
  }
  dialogLoading.value = true
  try {
    await createUser(payload)
    ElMessage.success('新增用户成功，默认密码 123456')
    dialogVisible.value = false
    await load()
  } catch (error) {
    const message =
      error instanceof ApiBusinessError && error.code === API_ERROR_CODES.ACCOUNT_EXISTED
        ? '账号已存在，请更换后重试'
        : (error as Error).message || '新增失败'
    ElMessage.error(message)
  } finally {
    dialogLoading.value = false
  }
}

async function handleDelete(id: string, name: string, username: string): Promise<void> {
  if (deletingId.value) return
  if (username === 'admin') {
    ElMessage.warning('admin 账号禁止删除')
    return
  }
  try {
    await ElMessageBox.confirm(
      `确认删除用户「${name}（${username}）」吗？删除后不可恢复。`,
      '删除用户',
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
    await deleteUser(id)
    ElMessage.success('删除成功')
    await load()
  } catch (error) {
    const message =
      error instanceof ApiBusinessError && error.code === API_ERROR_CODES.FORBIDDEN
        ? (error as ApiBusinessError).message
        : (error as Error).message || '删除失败'
    ElMessage.error(message)
  } finally {
    deletingId.value = ''
  }
}
</script>

<template>
  <div class="page-wrap">
    <div class="page-head">
      <div>
        <h2 class="page-head__title">用户管理</h2>
        <p class="page-head__desc">管理后台登录账号与营销人员（仅管理员可新增/删除/重置密码）。</p>
      </div>
      <div class="page-head__actions">
        <el-button :icon="Refresh" :loading="loading" @click="load">刷新</el-button>
        <el-button type="primary" :icon="Plus" @click="openCreate">新增用户</el-button>
      </div>
    </div>

    <!-- 筛选 -->
    <section class="panel">
      <el-form class="filter-form" :inline="true" @submit.prevent>
        <el-form-item label="关键词">
          <el-input
            v-model="filters.keyword"
            placeholder="账号 / 姓名"
            clearable
            class="filter-form__keyword"
            :prefix-icon="Search"
            @keyup.enter="handleSearch"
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
        <el-table-column prop="id" label="用户 ID" width="90" />
        <el-table-column prop="username" label="账号" width="160" show-overflow-tooltip />
        <el-table-column prop="name" label="姓名" width="120" show-overflow-tooltip />
        <el-table-column label="角色" width="100">
          <template #default="{ row }">
            <el-tag
              size="small"
              effect="plain"
              :type="row.username === 'admin' ? 'success' : 'info'"
            >
              {{ row.username === 'admin' ? '管理员' : '营销人员' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="100">
          <template #default="{ row }">
            <el-tag size="small" effect="plain" :type="row.isActive ? 'success' : 'danger'">
              {{ row.isActive ? '启用' : '禁用' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="营销人员微信二维码" width="190">
          <template #default="{ row }">
            <div v-if="row.wechatQrcodeUrl" class="qr-cell">
              <img
                :src="row.wechatQrcodeUrl"
                class="qr-cell__thumb"
                alt="微信二维码"
                @click="openQrPreview(row as UserListItem)"
              />
              <el-button link type="primary" @click="openQrPreview(row as UserListItem)">
                查看二维码
              </el-button>
            </div>
            <span v-else class="muted">未设置</span>
          </template>
        </el-table-column>
        <el-table-column label="最近登录" width="180">
          <template #default="{ row }">
            {{ row.lastLoginAt ? formatDateTime(row.lastLoginAt) : '-' }}
          </template>
        </el-table-column>
        <el-table-column label="创建时间" width="180">
          <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="230" fixed="right">
          <template #default="{ row }">
            <el-button
              link
              type="primary"
              :icon="Edit"
              @click="openEdit(row as UserListItem)"
            >
              编辑
            </el-button>
            <el-button
              link
              type="primary"
              :icon="Lock"
              :loading="resettingId === row.id"
              @click="openResetPassword(row as UserListItem)"
            >
              重置密码
            </el-button>
            <el-button
              v-if="row.username !== 'admin'"
              link
              type="danger"
              :icon="Delete"
              :loading="deletingId === row.id"
              @click="handleDelete(row.id as string, row.name as string, row.username as string)"
            >
              删除
            </el-button>
          </template>
        </el-table-column>

        <template #empty>
          <el-empty :description="loading ? '加载中…' : '暂无用户'" :image-size="80" />
        </template>
      </el-table>
    </section>

    <!-- 新增用户弹窗 -->
    <el-dialog
      v-model="dialogVisible"
      title="新增用户"
      width="460px"
      :close-on-click-modal="false"
    >
      <el-alert
        type="info"
        show-icon
        :closable="false"
        title="新增用户默认密码为 123456，首次登录后可自行修改。"
        style="margin-bottom: 16px"
      />
      <el-form
        ref="formRef"
        :model="form"
        :rules="formRules"
        label-width="84px"
        @submit.prevent
      >
        <el-form-item label="账号" prop="username">
          <el-input v-model="form.username" placeholder="3–64 字符" maxlength="64" show-word-limit />
        </el-form-item>
        <el-form-item label="姓名" prop="name">
          <el-input v-model="form.name" placeholder="用户真实姓名" maxlength="64" show-word-limit />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="dialogLoading" @click="handleCreateSubmit">
          确定
        </el-button>
      </template>
    </el-dialog>

    <!-- 管理员重置任意用户密码弹窗（免原密码） -->
    <el-dialog
      v-model="pwdDialogVisible"
      :title="`重置密码：${pwdTargetName}`"
      width="420px"
      :close-on-click-modal="false"
    >
      <el-alert
        type="warning"
        show-icon
        :closable="false"
        :title="`重置后该用户当前及所有设备上的登录状态将失效，需使用新密码重新登录。${
          pwdTargetId === authStore.user?.id ? '（当前账号）' : ''
        }`"
        style="margin-bottom: 16px"
      />
      <el-form
        ref="pwdFormRef"
        :model="pwdForm"
        :rules="pwdFormRules"
        label-width="96px"
        @submit.prevent
      >
        <el-form-item label="新密码" prop="newPassword">
          <el-input
            v-model="pwdForm.newPassword"
            type="password"
            show-password
            placeholder="6–128 位"
            maxlength="128"
          />
        </el-form-item>
        <el-form-item label="确认密码" prop="confirmPassword">
          <el-input
            v-model="pwdForm.confirmPassword"
            type="password"
            show-password
            placeholder="再次输入新密码"
            maxlength="128"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="pwdDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="pwdDialogLoading" @click="handleResetPasswordSubmit">
          确认重置
        </el-button>
      </template>
    </el-dialog>

    <!-- 编辑用户：更换营销人员微信二维码（图片上传） -->
    <el-dialog
      v-model="editDialogVisible"
      :title="`编辑：${editingTarget?.name ?? ''}（${editingTarget?.username ?? ''}）`"
      width="540px"
      :close-on-click-modal="false"
    >
      <el-form label-width="110px" @submit.prevent>
        <el-form-item label="账号">
          <el-input :model-value="editingTarget?.username" disabled />
        </el-form-item>
        <el-form-item label="姓名">
          <el-input :model-value="editingTarget?.name" disabled />
        </el-form-item>
        <el-form-item label="微信二维码">
          <ImageUpload
            v-model="editQrcode"
            label="微信二维码"
            tip="上传营销人员微信二维码图片，支持 JPG / PNG / WEBP / GIF，不超过 2MB；点击「移除」可清空。"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="editDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="editLoading" @click="handleEditSubmit">
          保存
        </el-button>
      </template>
    </el-dialog>

    <!-- 微信二维码大图预览 -->
    <el-dialog
      v-model="previewVisible"
      :title="`${previewTarget?.name ?? ''} 的微信二维码`"
      width="400px"
      align-center
    >
      <div class="qr-preview">
        <img :src="previewTarget?.wechatQrcodeUrl" alt="微信二维码" />
      </div>
    </el-dialog>
  </div>
</template>

<style scoped>
.filter-form {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
}

.filter-form__keyword {
  width: 220px;
}

.muted {
  color: #9aa5b5;
}

.qr-cell {
  display: flex;
  align-items: center;
  gap: 8px;
}

.qr-cell__thumb {
  width: 36px;
  height: 36px;
  object-fit: cover;
  border: 1px solid var(--app-border);
  border-radius: 4px;
  cursor: zoom-in;
  background: #fff;
}

.qr-preview {
  display: flex;
  justify-content: center;
  align-items: center;
  min-height: 220px;
}

.qr-preview img {
  max-width: 100%;
  max-height: 60vh;
  object-fit: contain;
}
</style>
