<script setup lang="ts">
/**
 * 家长年龄组件（componentId=6）
 * 选填，默认 null，家长没有年龄概念时允许留空。
 */
const props = defineProps<{ modelValue: number | null; isRequired?: boolean }>()
const emit = defineEmits<{ (e: 'update:modelValue', v: number | null): void }>()

const text = computed<string>({
  get: () => (props.modelValue === null || props.modelValue === undefined ? '' : String(props.modelValue)),
  set: (value: string) => {
    const num = value === '' ? null : Number(value)
    emit('update:modelValue', Number.isFinite(num) ? num : null)
  }
})

import { computed } from 'vue'
</script>

<template>
  <van-field
    label="家长年龄"
    type="digit"
    :required="isRequired"
    v-model="text"
    placeholder="请输入家长年龄（选填）"
    maxlength="3"
    clearable
  />
</template>
