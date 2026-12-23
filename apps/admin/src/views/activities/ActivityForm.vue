<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { ArrowLeft } from '@element-plus/icons-vue'
import { createActivity, fetchActivityDetail, updateActivity } from '@/api/activities'
import { COMPONENT_OPTIONS, DEFAULT_LOGO_URL, LAST_SELECTED_USER_KEY } from '@/config'
import { API_ERROR_CODES, ApiBusinessError } from '@/api/error'
import { fetchUsers, searchUsers } from '@/api/users'
import ImageUpload from '@/components/ImageUpload.vue'
import { write } from '@/utils/storage'
import { buildActivityFields } from '@/utils/marketing'
import { toDateTimeInput, toIsoDateTime } from '@/utils/activity'
import { useAuthStore } from '@/stores/auth'
import type { ComponentId, CreateActivityPayload } from '@/types/marketing'
import type { UserListItem } from '@/types/user'

/**
 * 营销活动表单（创建 / 编辑双模式复用）
 *
 * 通过路由参数 activityId 判断模式：
 *   - 有参数 → 编辑模式：onMounted 拉取详情预填表单，提交调 updateActivity
 *   - 无参数 → 创建模式：默认回填上次营销人员，提交调 createActivity
 *
 * 表单字段：活动名称 / 营销人员 / 活动人数预估 / 活动开始时间 / 活动结束时间 /
 *           宣发 logo / 合作企业名称 / 合作企业 logo / 组件配置（勾选 + 必填）
 * 合作企业名称与合作企业 logo 二选一，名称优先级高于 logo；两者均未填时 H5 隐藏该展示位。
 *
 * 权限说明：营销人员（管理员以外的后台账号）只能为自己创建/编辑活动，
 * 服务端会强制覆盖 userId；此处也隐藏选择器并固定为当前登录人。
 */

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()

/** 是否编辑模式（路由带 :activityId 参数） */
const isEdit = computed(() => Boolean(route.params.activityId))
/** 当前正在编辑的活动 ID（编辑模式下存在） */
const editingActivityId = computed(() =>
  typeof route.params.activityId === 'string' ? route.params.activityId : ''
)
/** 是否为管理员：营销人员不需要选择营销人员（固定为自己） */
const isAdmin = computed(() => authStore.isAdmin)
/** 当前登录账号的用户 ID（营销人员创建活动时固定为自己） */
const currentUserId = computed(() => authStore.user?.id ?? '')

// ---------- 营销人员选择器 ----------
const selectedUserId = ref<string>('')
const userKeyword = ref('')
const userOptions = ref<UserListItem[]>([])
const userLoading = ref(false)
/** 最近一次搜索的节流定时器（el-select remote 防抖） */
let userSearchTimer: ReturnType<typeof setTimeout> | null = null

/** 从 localStorage 读取的上次营销人员用户 ID */
function readLastSelectedUserId(): string {
  try {
    return localStorage.getItem(LAST_SELECTED_USER_KEY) || ''
  } catch {
    return ''
  }
}

async function loadUsers(keyword = ''): Promise<void> {
  userLoading.value = true
  try {
    // 空关键字拿全量（用于初始加载），非空走 search 接口（限制 20 条）
    userOptions.value = keyword ? await searchUsers(keyword) : await fetchUsers()
  } catch {
    ElMessage.error('营销人员列表加载失败')
  } finally {
    userLoading.value = false
  }
}

/** el-select remote 事件：防抖 250ms 后触发模糊搜索 */
function handleUserRemoteSearch(query: string): void {
  userKeyword.value = query
  if (userSearchTimer) clearTimeout(userSearchTimer)
  userSearchTimer = setTimeout(() => {
    loadUsers(query.trim())
  }, 250)
}

// ---------- 活动表单 ----------
interface FormState {
  name: string
  logoUrl: string
  companyName: string
  /** 合作企业 logo（选填，图片 URL） */
  companyLogoUrl: string
  /** 活动人数预估（必填，非负整数） */
  expectedAudience: number | null
  /** 活动开始时间（YYYY-MM-DD HH:mm:ss，必填） */
  startTime: string
  /** 活动结束时间（YYYY-MM-DD HH:mm:ss，必填） */
  endTime: string
}
const form = reactive<FormState>({
  name: '',
  logoUrl: DEFAULT_LOGO_URL,
  companyName: '',
  companyLogoUrl: '',
  expectedAudience: null,
  startTime: '',
  endTime: ''
})
const selectedComponentIds = ref<ComponentId[]>([])
const requiredMap = reactive<Partial<Record<ComponentId, boolean>>>({})

/** 选中的组件数量 */
const selectedCount = computed(() => selectedComponentIds.value.length)

/** 表单校验规则 */
const formRules = {
  name: [
    { required: true, message: '请输入活动名称', trigger: 'blur' },
    { max: 100, message: '活动名称最多 100 个字符', trigger: 'blur' }
  ],
  expectedAudience: [
    { required: true, message: '请填写活动人数预估', trigger: 'blur' },
    {
      type: 'number',
      min: 0,
      max: 1000000,
      message: '人数预估需为 0–1000000 的整数',
      trigger: 'blur'
    }
  ],
  startTime: [{ required: true, message: '请选择活动开始时间', trigger: 'change' }],
  endTime: [{ required: true, message: '请选择活动结束时间', trigger: 'change' }]
}
const formRef = ref()

/**
 * 是否可以提交：
 * 活动名 + 营销人员 + 人数预估 + 开始/结束时间 + 至少 1 个组件，全部填写后才可提交。
 */
const canSubmit = computed(() =>
  Boolean(form.name.trim()) &&
  Boolean(selectedUserId.value) &&
  form.expectedAudience !== null &&
  Boolean(form.startTime) &&
  Boolean(form.endTime) &&
  selectedComponentIds.value.length >= 1
)

/** 页面初始加载状态（编辑模式下需要先拉详情再展示表单） */
const pageLoading = ref(false)

onMounted(async () => {
  // 营销人员不需要拉取营销人员列表（固定为自己），仅管理员需要
  if (isAdmin.value) {
    await loadUsers()
  }

  if (isEdit.value && editingActivityId.value) {
    // ----- 编辑模式：拉详情预填 -----
    pageLoading.value = true
    try {
      const detail = await fetchActivityDetail(editingActivityId.value)
      // 主表字段预填
      form.name = detail.name
      form.logoUrl = detail.logoUrl || DEFAULT_LOGO_URL
      form.companyName = detail.companyName || ''
      form.companyLogoUrl = detail.companyLogoUrl || ''
      form.expectedAudience = detail.expectedAudience ?? null
      form.startTime = toDateTimeInput(detail.startTime)
      form.endTime = toDateTimeInput(detail.endTime)
      selectedUserId.value = detail.userId

      // 确保所选营销人员在下拉选项中（后端返回的 userId 未必在全量列表里）
      const userExists = userOptions.value.some((u) => u.id === detail.userId)
      if (!userExists && isAdmin.value) {
        // 追加一条占位选项，label 用详情里的 userName
        userOptions.value.unshift({
          id: detail.userId,
          username: detail.userName,
          name: detail.userName,
          role: 'user',
          isActive: true,
          wechatQrcodeUrl: '',
          createdAt: detail.createdAt
        })
      }

      // 组件配置预填：按后端 fields 数组顺序回填勾选 + 必填
      selectedComponentIds.value = detail.fields.map((f) => f.componentId) as ComponentId[]
      // 先整体重置再赋值，避免脏数据残留
      for (const k of Object.keys(requiredMap) as unknown as ComponentId[]) {
        delete requiredMap[k]
      }
      for (const field of detail.fields) {
        requiredMap[field.componentId] = field.isRequired
      }
    } catch (error) {
      ElMessage.error((error as Error).message || '活动详情加载失败')
      router.push({ name: 'activities' })
    } finally {
      pageLoading.value = false
    }
  } else if (!isAdmin.value) {
    // ----- 创建模式：营销人员固定为自己 -----
    selectedUserId.value = currentUserId.value
  } else {
    // ----- 创建模式：管理员默认回填上次营销人员 -----
    const lastUserId = readLastSelectedUserId()
    if (lastUserId) {
      const match = userOptions.value.find((u) => u.id === lastUserId)
      if (match) {
        selectedUserId.value = lastUserId
      }
    }
  }
})

/** 提交（创建 / 编辑共用） */
const submitting = ref(false)
async function handleSubmit(): Promise<void> {
  if (!canSubmit.value || submitting.value) return
  submitting.value = true
  try {
    if (!formRef.value) return
    await formRef.value.validate()
    if (!selectedUserId.value) {
      ElMessage.warning('请选择营销人员')
      return
    }
    if (selectedComponentIds.value.length < 1) {
      ElMessage.warning('至少配置 1 个表单组件')
      return
    }

    if (form.expectedAudience === null) {
      ElMessage.warning('请填写活动人数预估')
      return
    }
    const startTime = toIsoDateTime(form.startTime)
    const endTime = toIsoDateTime(form.endTime)
    if (!startTime) {
      ElMessage.warning(form.startTime ? '活动开始时间格式不正确' : '请选择活动开始时间')
      return
    }
    if (!endTime) {
      ElMessage.warning(form.endTime ? '活动结束时间格式不正确' : '请选择活动结束时间')
      return
    }
    if (Date.parse(endTime) < Date.parse(startTime)) {
      ElMessage.warning('活动结束时间不能早于开始时间')
      return
    }

    // 用纯函数把 UI 状态转换成后端需要的结构（顺便校验 componentId 不重复）
    const fields = buildActivityFields(selectedComponentIds.value as number[], requiredMap)

    const payload: CreateActivityPayload = {
      name: form.name.trim(),
      userId: selectedUserId.value,
      logoUrl: form.logoUrl.trim(),
      companyName: form.companyName.trim(),
      companyLogoUrl: form.companyLogoUrl.trim(),
      expectedAudience: form.expectedAudience,
      startTime,
      endTime,
      fields
    }

    if (isEdit.value) {
      await updateActivity(editingActivityId.value, payload)
      ElMessage.success('营销活动更新成功')
    } else {
      await createActivity(payload)
      // 创建成功后持久化当前营销人员，下次创建默认回填
      write(LAST_SELECTED_USER_KEY, selectedUserId.value)
      ElMessage.success('营销活动创建成功')
    }

    await router.push({ name: 'activities' })
  } catch (error) {
    const message =
      error instanceof ApiBusinessError && error.code === API_ERROR_CODES.INVALID_PARAMS
        ? error.message
        : (error as Error).message || (isEdit.value ? '更新活动失败' : '创建活动失败')
    ElMessage.error(message)
  } finally {
    submitting.value = false
  }
}

function handleBack(): void {
  router.push({ name: 'activities' })
}
</script>

<template>
  <div class="page-wrap page-wrap--single" v-loading="pageLoading">
    <!-- 返回区 -->
    <div class="page-head page-head--compact">
      <el-button text :icon="ArrowLeft" @click="handleBack">返回活动列表</el-button>
      <div class="page-head__actions">
        <el-button @click="handleBack">取消</el-button>
        <el-button
          type="primary"
          :loading="submitting"
          :disabled="!canSubmit"
          @click="handleSubmit"
        >
          {{ isEdit ? '保存修改' : '创建活动' }}
        </el-button>
      </div>
    </div>

    <!-- 表单主体 -->
    <section class="panel">
      <h3 class="panel-title">活动基本信息</h3>
      <el-form ref="formRef" :model="form" :rules="formRules" label-width="120px" @submit.prevent>
        <el-form-item label="活动名称" prop="name">
          <el-input
            v-model="form.name"
            placeholder="如 2026 冬季招生活动"
            maxlength="100"
            show-word-limit
          />
        </el-form-item>

        <!-- 营销人员：仅管理员可选择；营销人员固定为自己（服务端同样强制） -->
        <el-form-item v-if="isAdmin" label="营销人员" required>
          <el-select
            v-model="selectedUserId"
            filterable
            remote
            :remote-method="handleUserRemoteSearch"
            :loading="userLoading"
            :loading-text="'搜索中…'"
            placeholder="输入账号或姓名搜索，留空显示全部"
            clearable
            style="width: 100%"
          >
            <el-option
              v-for="u in userOptions"
              :key="u.id"
              :label="`${u.name}（${u.username}）`"
              :value="u.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item v-else label="营销人员">
          <el-input :model-value="authStore.displayName" disabled />
        </el-form-item>

        <el-form-item label="活动人数预估" prop="expectedAudience" required>
          <el-input-number
            v-model="form.expectedAudience"
            :min="0"
            :max="1000000"
            :step="10"
            :controls="false"
            placeholder="必填，如 200"
            style="width: 200px"
          />
          <p class="form-hint">用于活动列表展示与投放预期参考，不影响实际提交量。</p>
        </el-form-item>

        <el-form-item label="活动开始时间" prop="startTime" required>
          <el-date-picker
            v-model="form.startTime"
            type="datetime"
            value-format="YYYY-MM-DD HH:mm:ss"
            format="YYYY-MM-DD HH:mm:ss"
            placeholder="如 2026-12-23 12:00:00"
            clearable
            style="width: 260px"
          />
          <p class="form-hint">未到开始时间时，H5 扫码将展示活动待开始提示。</p>
        </el-form-item>

        <el-form-item label="活动结束时间" prop="endTime" required>
          <el-date-picker
            v-model="form.endTime"
            type="datetime"
            value-format="YYYY-MM-DD HH:mm:ss"
            format="YYYY-MM-DD HH:mm:ss"
            placeholder="如 2026-12-31 18:00:00"
            clearable
            style="width: 260px"
          />
          <p class="form-hint">结束时间不能早于开始时间；到期后 H5 扫码将展示活动已结束提示。</p>
        </el-form-item>

        <el-form-item label="宣发 Logo">
          <ImageUpload
            v-model="form.logoUrl"
            label="宣发 Logo"
            tip="已预填默认 Logo，可上传更换；H5 端活动未设置时会回退到该默认图。"
          />
        </el-form-item>

        <el-form-item label="合作企业名称">
          <el-input
            v-model="form.companyName"
            placeholder="如 普瑞教育（与下方合作企业 Logo 二选一）"
            maxlength="200"
            show-word-limit
          />
          <p class="form-hint">
            与「合作企业 Logo」只能填一个；若两者都填，H5 仅展示名称（名称优先级高于 Logo）。
          </p>
        </el-form-item>

        <el-form-item label="合作企业 Logo">
          <ImageUpload
            v-model="form.companyLogoUrl"
            label="合作企业 Logo"
            tip="与「合作企业名称」只能填一个；未填名称时 H5 展示此处 Logo，两者均未填时 H5 隐藏合作企业展示位。"
          />
        </el-form-item>
      </el-form>
    </section>

    <!-- 组件配置区 -->
    <section class="panel">
      <h3 class="panel-title">
        表单组件配置
        <el-tag size="small" type="primary" effect="plain">
          已选 {{ selectedCount }} / {{ COMPONENT_OPTIONS.length }}
        </el-tag>
      </h3>
      <p class="panel-sub">勾选 H5 表单需要展示的字段，每项可单独切换是否必填。</p>

      <el-checkbox-group v-model="selectedComponentIds">
        <div class="component-grid">
          <div
            v-for="item in COMPONENT_OPTIONS"
            :key="item.id"
            class="component-item"
            :class="{ 'component-item--active': selectedComponentIds.includes(item.id) }"
          >
            <el-checkbox :value="item.id" :label="item.id">
              <span class="component-name">{{ item.label }}</span>
            </el-checkbox>
            <div class="component-required">
              <span class="component-required__label">必填</span>
              <el-switch
                :model-value="Boolean(requiredMap[item.id])"
                :disabled="!selectedComponentIds.includes(item.id)"
                @update:model-value="(v) => (requiredMap[item.id] = Boolean(v))"
              />
            </div>
          </div>
        </div>
      </el-checkbox-group>

      <p class="form-tip" :class="{ 'form-tip--warn': selectedCount === 0 }">
        {{
          selectedCount === 0
            ? '⚠️ 至少勾选 1 个表单组件'
            : selectedCount < COMPONENT_OPTIONS.length
              ? '可以勾选多个，H5 会按勾选顺序渲染'
              : '所有组件已选中'
        }}
      </p>
    </section>
  </div>
</template>

<style scoped>
.page-wrap--single {
  max-width: 820px;
  margin: 0 auto;
}

.page-head--compact {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 4px 12px;
}

.page-head--compact .page-head__actions {
  display: flex;
  gap: 8px;
}

.panel-title {
  margin: 0 0 4px;
  font-size: 15px;
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 10px;
}

.panel-sub {
  margin: 0 0 16px;
  font-size: 12px;
  color: var(--app-text-secondary);
}

.component-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 12px;
}

.component-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border: 1px solid var(--app-border);
  border-radius: 8px;
  transition: border-color 0.15s ease, background 0.15s ease;
}

.component-item--active {
  border-color: #409eff;
  background: #ecf5ff;
}

.component-name {
  font-size: 13px;
}

.component-required {
  display: flex;
  align-items: center;
  gap: 6px;
}

.component-required__label {
  font-size: 12px;
  color: var(--app-text-secondary);
}

.form-tip {
  margin: 16px 0 0;
  font-size: 12px;
  color: var(--app-text-secondary);
}

.form-tip--warn {
  color: #f56c6c;
}

/* 表单项下的补充说明 */
.form-hint {
  margin: 4px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--app-text-secondary);
}
</style>
