<script setup lang="ts">
import type { ChildDraft } from '@/types/entry'

/**
 * 孩子列表里的一条（componentId=10 的子单元）
 * 内部字段：姓名 / 手机号 / 性别 / 年龄
 */
const props = defineProps<{ modelValue: ChildDraft; index: number }>()
const emit = defineEmits<{ (e: 'update:modelValue', v: ChildDraft): void; (e: 'remove'): void }>()

function patch<K extends keyof ChildDraft>(key: K, value: ChildDraft[K]): void {
  emit('update:modelValue', { ...props.modelValue, [key]: value })
}
</script>

<template>
  <div class="child-item">
    <header class="child-item__header">
      <span class="child-item__title">第 {{ index + 1 }} 位孩子</span>
      <van-button size="mini" plain type="danger" icon="cross" @click="emit('remove')">删除</van-button>
    </header>

    <!-- 缩小 inset 左边距，避免"手机号(可选)"换行 -->
    <van-cell-group class="compact-inset">
      <van-field
        label="姓名"
        placeholder="请输入孩子姓名"
        maxlength="20"
        clearable
        :model-value="modelValue.name"
        @update:model-value="(v: string) => patch('name', v)"
      />
      <van-field
        label="手机号"
        type="tel"
        placeholder="请输入孩子手机号"
        maxlength="11"
        clearable
        :model-value="modelValue.mobile ?? ''"
        @update:model-value="(v: string) => patch('mobile', v)"
      />
      <van-field label="性别">
        <template #input>
          <van-radio-group
            direction="horizontal"
            class="inline-group"
            :model-value="modelValue.gender ?? 0"
            @update:model-value="(v) => patch('gender', v as ChildDraft['gender'])"
          >
            <!-- 默认值 0 仍表示保密，但 UI 不展示该选项 -->
            <van-radio :name="1">男</van-radio>
            <van-radio :name="2">女</van-radio>
          </van-radio-group>
        </template>
      </van-field>
      <van-field
        label="年龄"
        type="digit"
        placeholder="请输入年龄"
        maxlength="3"
        clearable
        :model-value="modelValue.age === undefined || modelValue.age === null ? '' : String(modelValue.age)"
        @update:model-value="(v: string) => patch('age', v === '' ? undefined : Number(v))"
      />
    </van-cell-group>
  </div>
</template>

<style scoped>
.child-item { margin-bottom: 12px; }
.child-item__header {
  display: flex; justify-content: space-between; align-items: center; padding: 8px 4px 4px;
}
.child-item__title { font-size: 13px; font-weight: 600; color: var(--color-text); }
.inline-group { display: flex; justify-content: flex-end; gap: 12px; }

/* 覆盖 Vant 默认 inset 的左右 padding，缩紧左缩进避免换行 */
.compact-inset {
  margin-left: 4px !important;
  margin-right: 4px !important;
  border-radius: 8px;
  overflow: hidden;
}
</style>
