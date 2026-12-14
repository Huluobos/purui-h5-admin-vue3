<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { isApiErrorWithCode } from '@/api/error'
import { submitEntryForm } from '@/api/entry'
import BrandHeader from '@/components/BrandHeader.vue'
import { API_ERROR_CODES } from '@/types/api'
import type { EntryFormModel, EntryFormPayload } from '@/types/entry'
import { createRequestId, isValidMobile, readEntrySource } from '@/utils/entry'

/**
 * 扫码填写个人信息页
 * 用户扫码进入后手动填写姓名、年龄（选填）、性别、手机号，提交到 /entry/submit，
 * 提交成功后跳转到独立的提交成功页。
 */
const route = useRoute()
const router = useRouter()

/** 来源渠道与二维码场景值，随提交一起上报，后台可按渠道统计 */
const source = readEntrySource(route.query as unknown as Record<string, unknown>)

/** 幂等键：一次表单会话一个，防止重复提交产生重复记录 */
const requestId = ref(createRequestId())

/** 表单数据 */
const form = reactive<EntryFormModel>({
  name: '',
  age: null,
  gender: 0,
  mobile: ''
})

/**
 * 年龄输入框与表单模型的桥接：
 * van-field 的 v-model 是字符串，这里转成 number | null，空串视为未填写
 */
const ageText = computed({
  get: () => (form.age === null ? '' : String(form.age)),
  set: (value: string) => {
    form.age = value === '' ? null : Number(value)
  }
})

/** 是否同意个人信息处理规则 */
const agreed = ref(false)
/** 提交中 */
const submitting = ref(false)
/** 校验/提交提示 */
const tip = ref('')

/** 提交表单 */
async function handleSubmit(): Promise<void> {
  tip.value = ''

  if (!form.name.trim()) {
    tip.value = '请填写姓名'
    return
  }
  // 年龄为选填项，填写时必须是 1-120 的整数
  if (form.age !== null && (!Number.isInteger(form.age) || form.age < 1 || form.age > 120)) {
    tip.value = '年龄需填写 1-120 之间的整数'
    return
  }
  if (!isValidMobile(form.mobile)) {
    tip.value = '请填写正确的手机号'
    return
  }
  if (!agreed.value) {
    tip.value = '请先阅读并同意个人信息处理规则'
    return
  }

  submitting.value = true
  try {
    // 组装提交载荷：表单字段 + 系统字段（渠道、场景、幂等键）
    const payload: EntryFormPayload = {
      ...form,
      channel: source.channel,
      scene: source.scene,
      requestId: requestId.value,
      agreePolicy: agreed.value
    }
    const result = await submitEntryForm(payload)
    // 提交成功后进入独立成功页，不在表单页停留
    await router.replace({
      name: 'entrySuccess',
      query: { recordId: result.recordId, submittedAt: result.submittedAt }
    })
  } catch (error) {
    // 手机号重复是明确的业务分支，单独给出可操作的提示
    if (isApiErrorWithCode(error, API_ERROR_CODES.MOBILE_DUPLICATED)) {
      tip.value = '该手机号已提交过，请勿重复提交；如需修改信息请联系工作人员'
    } else {
      tip.value = error instanceof Error ? error.message : '提交失败，请重试'
    }
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="entry-page">
    <van-nav-bar title="填写个人信息" left-arrow @click-left="router.replace('/')" />

    <div class="page">
      <!-- 页面头部：品牌 logo -->
      <div class="card header-card">
        <BrandHeader subtitle="请如实填写以下信息，提交后将由工作人员核验" />
      </div>

      <!-- 填写表单 -->
      <section class="card">
        <h2 class="card__title">基本信息</h2>
        <p class="text-secondary">
          渠道：{{ source.channel }}<span v-if="source.scene"> · 场景：{{ source.scene }}</span>
        </p>

        <van-cell-group inset class="form-group">
          <van-field
            v-model="form.name"
            label="姓名"
            placeholder="请输入姓名"
            maxlength="20"
            required
            clearable
          />
          <van-field
            v-model="ageText"
            type="digit"
            label="年龄"
            placeholder="请输入年龄（选填）"
            maxlength="3"
            clearable
          />
          <van-field label="性别">
            <template #input>
              <van-radio-group v-model="form.gender" direction="horizontal">
                <van-radio :name="0">保密</van-radio>
                <van-radio :name="1">男</van-radio>
                <van-radio :name="2">女</van-radio>
              </van-radio-group>
            </template>
          </van-field>
          <van-field
            v-model="form.mobile"
            type="tel"
            label="手机号"
            placeholder="请输入手机号"
            maxlength="11"
            required
            clearable
          />
        </van-cell-group>

        <van-checkbox v-model="agreed" shape="square" class="agreement">
          我已阅读并同意《个人信息处理规则》，同意将以上信息用于本次登记
        </van-checkbox>

        <p v-if="tip" class="tip-error">{{ tip }}</p>

        <van-button type="primary" block :loading="submitting" @click="handleSubmit">
          提交
        </van-button>
      </section>
    </div>
  </div>
</template>

<style scoped>
.entry-page {
  min-height: 100vh;
  min-height: 100dvh;
  background-color: var(--color-bg);
}

.header-card {
  padding: 12px 16px;
}

.form-group {
  margin-top: 12px;
  margin-bottom: 12px;
}

.agreement {
  margin-bottom: 12px;
  font-size: 12px;
  color: var(--color-text-secondary);
}

.tip-error {
  margin: 0 0 12px;
  font-size: 13px;
  line-height: 1.6;
  color: var(--color-danger);
}
</style>
