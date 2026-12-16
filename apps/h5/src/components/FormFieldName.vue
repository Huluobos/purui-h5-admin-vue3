<script setup lang="ts">
/**
 * 姓名组件（componentId=1）
 * 文本输入，非家长侧，必填由外层 isRequired prop 控制。
 */
withDefaults(defineProps<{ modelValue: string; isRequired?: boolean; label?: string }>(), {
  isRequired: true,
  label: '姓名'
})

const emit = defineEmits<{ (e: 'update:modelValue', v: string): void }>()
</script>

<template>
  <van-field
    :label="label"
    :required="isRequired"
    :model-value="modelValue"
    @update:model-value="(v: string) => emit('update:modelValue', v)"
    placeholder="请输入姓名"
    maxlength="20"
    clearable
  />
</template>
