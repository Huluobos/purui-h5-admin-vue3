<script setup lang="ts">
/**
 * 家长姓名组件（componentId=2）
 */
withDefaults(defineProps<{ modelValue: string; isRequired?: boolean }>(), {
  isRequired: true
})

const emit = defineEmits<{ (e: 'update:modelValue', v: string): void }>()
</script>

<template>
  <van-field
    label="家长姓名"
    :required="isRequired"
    :model-value="modelValue"
    @update:model-value="(v: string) => emit('update:modelValue', v)"
    placeholder="请输入家长姓名"
    maxlength="20"
    clearable
  />
</template>
