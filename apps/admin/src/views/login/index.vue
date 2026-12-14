<script setup lang="ts">
import { reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { Lock, User } from '@element-plus/icons-vue'
import { appConfig } from '@/config'
import { useAuthStore } from '@/stores/auth'

/**
 * 登录页
 * 账号体系仅用于后台管理，与项目1的微信用户体系无关。
 */
interface LoginForm {
  username: string
  password: string
}

const router = useRouter()
const route = useRoute()
const authStore = useAuthStore()

const formRef = ref<FormInstance>()
const loading = ref(false)

// 模拟数据模式下预填演示账号，降低本地验证成本
const form = reactive<LoginForm>({
  username: appConfig.useMock ? 'admin' : '',
  password: appConfig.useMock ? 'admin123' : ''
})

const rules: FormRules<LoginForm> = {
  username: [{ required: true, message: '请输入账号', trigger: 'blur' }],
  password: [
    { required: true, message: '请输入密码', trigger: 'blur' },
    { min: 6, message: '密码至少 6 位', trigger: 'blur' }
  ]
}

/** 提交登录 */
async function handleSubmit(): Promise<void> {
  if (!formRef.value || loading.value) return

  // validate 校验失败会 reject，这里统一转成 false，避免控制台出现未捕获异常
  const valid = await formRef.value.validate().catch(() => false)
  if (!valid) return

  loading.value = true
  try {
    await authStore.login({ ...form })
    ElMessage.success('登录成功')

    // 只接受站内路径，防止 redirect 参数被用于跳转到外部地址
    const redirect =
      typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/')
        ? route.query.redirect
        : '/dashboard'
    await router.replace(redirect)
  } catch (error) {
    ElMessage.error((error as Error).message || '登录失败，请稍后重试')
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="login-page">
    <!-- 背景装饰：纯 CSS 光斑，不依赖图片资源 -->
    <span class="login-page__blob login-page__blob--one" />
    <span class="login-page__blob login-page__blob--two" />

    <div class="login-card">
      <div class="login-card__brand">
        <span class="login-card__logo">普</span>
        <div>
          <h1 class="login-card__title">{{ appConfig.title }}</h1>
          <p class="login-card__sub">项目2 · 用户信息数据管理</p>
        </div>
      </div>

      <el-alert
        v-if="appConfig.useMock"
        class="login-card__tip"
        type="info"
        :closable="false"
        show-icon
        title="当前为模拟数据模式，无需后端即可体验完整功能"
      />

      <el-form
        ref="formRef"
        :model="form"
        :rules="rules"
        label-position="top"
        size="large"
        @submit.prevent="handleSubmit"
      >
        <el-form-item label="账号" prop="username">
          <el-input
            v-model="form.username"
            placeholder="请输入账号"
            :prefix-icon="User"
            autocomplete="username"
            clearable
          />
        </el-form-item>

        <el-form-item label="密码" prop="password">
          <el-input
            v-model="form.password"
            type="password"
            placeholder="请输入密码"
            :prefix-icon="Lock"
            show-password
            autocomplete="current-password"
            @keyup.enter="handleSubmit"
          />
        </el-form-item>

        <el-button
          type="primary"
          native-type="submit"
          class="login-card__submit"
          :loading="loading"
        >
          登录
        </el-button>
      </el-form>

      <!-- 模拟账号说明：仅开发环境出现，生产环境 appConfig.useMock 为 false -->
      <div v-if="appConfig.useMock" class="login-card__accounts">
        <p class="login-card__accounts-title">演示账号</p>
        <p><span>管理员</span>admin / admin123（可导出数据）</p>
        <p><span>查看员</span>viewer / viewer123（仅查看）</p>
      </div>

      <p class="login-card__footer">数据来源：项目1 H5 表单</p>
    </div>
  </div>
</template>

<style scoped>
.login-page {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 100vh;
  padding: 24px;
  background: linear-gradient(135deg, #10203a 0%, #17375f 45%, #1b4f8a 100%);
  overflow: hidden;
}

/* 背景光斑 */
.login-page__blob {
  position: absolute;
  border-radius: 50%;
  filter: blur(80px);
  opacity: 0.45;
  pointer-events: none;
}

.login-page__blob--one {
  width: 420px;
  height: 420px;
  top: -120px;
  right: -80px;
  background: #1989fa;
}

.login-page__blob--two {
  width: 360px;
  height: 360px;
  bottom: -140px;
  left: -100px;
  background: #36cfc9;
}

.login-card {
  position: relative;
  z-index: 1;
  width: 100%;
  max-width: 420px;
  padding: 32px 32px 24px;
  background-color: #fff;
  border-radius: 16px;
  box-shadow: 0 24px 60px rgba(4, 18, 40, 0.35);
}

.login-card__brand {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 20px;
}

.login-card__logo {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: 12px;
  background: linear-gradient(135deg, #1989fa 0%, #4f7cff 100%);
  color: #fff;
  font-size: 20px;
  font-weight: 700;
  flex-shrink: 0;
}

.login-card__title {
  margin: 0;
  font-size: 19px;
  font-weight: 600;
  color: var(--app-text);
}

.login-card__sub {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--app-text-secondary);
}

.login-card__tip {
  margin-bottom: 16px;
}

.login-card__submit {
  width: 100%;
  margin-top: 4px;
}

.login-card__accounts {
  margin-top: 20px;
  padding: 12px 14px;
  background-color: #f7f9fc;
  border: 1px dashed #d7dee8;
  border-radius: 10px;
  font-size: 12px;
  color: var(--app-text-secondary);
  line-height: 1.8;
}

.login-card__accounts-title {
  margin: 0 0 4px;
  font-weight: 600;
  color: var(--app-text);
}

.login-card__accounts p {
  margin: 0;
}

.login-card__accounts span {
  display: inline-block;
  width: 52px;
  color: #1989fa;
}

.login-card__footer {
  margin: 20px 0 0;
  text-align: center;
  font-size: 12px;
  color: #98a2b3;
}

@media (max-width: 480px) {
  .login-card {
    padding: 24px 20px 18px;
  }
}
</style>
