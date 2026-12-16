<script setup lang="ts">
/**
 * 手机号组件（componentId=3），type=tel + maxlength=11
 */
withDefaults(defineProps<{ modelValue: string; isRequired?: boolean }>(), {
  isRequired: true
})

const emit = defineEmits<{ (e: 'update:modelValue', v: string): void }>()
</script>

<template>
  <van-field
    label="手机号"
    type="tel"
    :required="isRequired"
    :model-value="modelValue"
    @update:model-value="(v: string) => emit('update:modelValue', v)"
    placeholder="请输入手机号"
    maxlength="11"
    clearable
  />
</template>
