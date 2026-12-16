<script setup lang="ts">
/**
 * 年龄组件（componentId=5）
 * 模型为 number | null；未填写显示为空，默认值 18 由外层在初始化时塞入。
 */
const props = defineProps<{ modelValue: number | null; isRequired?: boolean }>()
const emit = defineEmits<{ (e: 'update:modelValue', v: number | null): void }>()

/** 与 van-field 双向绑定的字符串桥接，空串 → null */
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
    label="年龄"
    type="digit"
    :required="isRequired"
    v-model="text"
    placeholder="请输入年龄（默认 18）"
    maxlength="3"
    clearable
  />
</template>
