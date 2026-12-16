<script setup lang="ts">
/**
 * 家长手机号组件（componentId=4）
 */
withDefaults(defineProps<{ modelValue: string; isRequired?: boolean }>(), {
  isRequired: true
})

const emit = defineEmits<{ (e: 'update:modelValue', v: string): void }>()
</script>

<template>
  <van-field
    label="家长手机号"
    type="tel"
    :required="isRequired"
    :model-value="modelValue"
    @update:model-value="(v: string) => emit('update:modelValue', v)"
    placeholder="请输入家长手机号"
    maxlength="11"
    clearable
  />
</template>
