<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Delete, Lock, Plus, Refresh, Search } from '@element-plus/icons-vue'
import { changePassword, createUser, deleteUser, fetchUsers } from '@/api/users'
import { UNAUTHORIZED_EVENT } from '@/api/http'
import { API_ERROR_CODES, ApiBusinessError } from '@/api/error'
import type { CreateUserPayload, UserListItem } from '@/types/user'
import { formatDateTime } from '@/utils/format'
import { useAuthStore } from '@/stores/auth'

/**
 * 用户管理页面（仅 admin 账号可访问）
 *
 * 功能：用户列表、关键词搜索、新增用户、删除用户、修改 admin 账号密码。
 * admin 账号禁止删除；非 admin 账号通过路由守卫已被拦截，无需前端二次判断。
 */

interface FilterState {
  keyword: string
}

const filters = reactive<FilterState>({ keyword: '' })
const list = ref<UserListItem[]>([])
const loading = ref(false)
/** 正在删除的用户 ID：仅让当前行按钮显示 loading */
const deletingId = ref('')
const authStore = useAuthStore()

// ---------- 新增用户弹窗 ----------
const dialogVisible = ref(false)
const dialogLoading = ref(false)
interface FormState {
  username: string
  password: string
  name: string
}
const form = reactive<FormState>({ username: '', password: '', name: '' })
const formRef = ref()
const formRules = {
  username: [
    { required: true, message: '请输入账号', trigger: 'blur' },
    { min: 3, max: 64, message: '账号长度 3–64 个字符', trigger: 'blur' }
  ],
  password: [
    { required: true, message: '请输入密码', trigger: 'blur' },
    { min: 6, message: '密码至少 6 位', trigger: 'blur' }
  ],
  name: [{ required: true, message: '请输入姓名', trigger: 'blur' }]
}

// ---------- 修改 admin 密码弹窗 ----------
const pwdDialogVisible = ref(false)
const pwdDialogLoading = ref(false)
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

function openChangePassword(): void {
  pwdForm.newPassword = ''
  pwdForm.confirmPassword = ''
  pwdDialogVisible.value = true
  pwdFormRef.value?.clearValidate()
}

async function handleChangePasswordSubmit(): Promise<void> {
  if (!pwdFormRef.value) return
  try {
    await pwdFormRef.value.validate()
  } catch {
    return
  }
  const adminId = authStore.user?.id
  if (!adminId) {
    ElMessage.error('登录态异常，请刷新后重试')
    return
  }
  pwdDialogLoading.value = true
  try {
    await changePassword(adminId, pwdForm.newPassword)
    ElMessage.success('密码修改成功，即将跳转登录页')
    pwdDialogVisible.value = false
    // 清理本地登录态并通知应用跳转登录页
    authStore.clearSession()
    window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT))
  } catch (error) {
    ElMessage.error((error as Error).message || '密码修改失败')
  } finally {
    pwdDialogLoading.value = false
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
  form.password = ''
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
  const payload: CreateUserPayload = {
    username: form.username.trim(),
    password: form.password,
    name: form.name.trim()
  }
  dialogLoading.value = true
  try {
    await createUser(payload)
    ElMessage.success('新增用户成功')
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
        <p class="page-head__desc">管理后台登录账号与营销人员（仅 admin 可新增/删除）。</p>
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
        <el-table-column prop="username" label="账号" width="160" show-overflow-tooltip />
        <el-table-column prop="name" label="姓名" width="120" show-overflow-tooltip />
        <el-table-column label="角色" width="100">
          <template #default="{ row }">
            <el-tag
              size="small"
              effect="plain"
              :type="row.username === 'admin' ? 'success' : 'info'"
            >
              {{ row.username === 'admin' ? '管理员' : '普通用户' }}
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
        <el-table-column label="最近登录" width="180">
          <template #default="{ row }">
            {{ row.lastLoginAt ? formatDateTime(row.lastLoginAt) : '-' }}
          </template>
        </el-table-column>
        <el-table-column label="创建时间" width="180">
          <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="160" fixed="right">
          <template #default="{ row }">
            <template v-if="row.username === 'admin'">
              <el-button link type="primary" :icon="Lock" @click="openChangePassword">
                修改密码
              </el-button>
            </template>
            <template v-else>
              <el-button
                link
                type="danger"
                :icon="Delete"
                :loading="deletingId === row.id"
                @click="handleDelete(row.id, row.name, row.username)"
              >
                删除
              </el-button>
            </template>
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
        <el-form-item label="密码" prop="password">
          <el-input
            v-model="form.password"
            type="password"
            show-password
            placeholder="至少 6 位"
            maxlength="128"
          />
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

    <!-- 修改 admin 密码弹窗 -->
    <el-dialog
      v-model="pwdDialogVisible"
      title="修改 admin 密码"
      width="420px"
      :close-on-click-modal="false"
    >
      <el-alert
        type="warning"
        show-icon
        :closable="false"
        title="修改后当前及所有设备上的 admin 登录状态将失效，请使用新密码重新登录。"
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
        <el-button type="primary" :loading="pwdDialogLoading" @click="handleChangePasswordSubmit">
          确认修改
        </el-button>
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

.filter-form__keyword {
  width: 220px;
}

.muted {
  color: #9aa5b5;
}
</style>
