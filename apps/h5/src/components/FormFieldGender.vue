<script setup lang="ts">
import type { GenderCode } from '@/types/entry'

/**
 * 性别组件（componentId=7），家长与本人共用同一套值（家长性别取 selfGender）。
 */
withDefaults(defineProps<{ modelValue: GenderCode; label?: string }>(), {
  label: '性别'
})

const emit = defineEmits<{ (e: 'update:modelValue', v: GenderCode): void }>()
</script>

<template>
  <van-field :label="label">
    <template #input>
      <van-radio-group
        :model-value="modelValue"
        direction="horizontal"
        class="gender-group"
        @update:model-value="emit('update:modelValue', $event as GenderCode)"
      >
        <van-radio :name="0">保密</van-radio>
        <van-radio :name="1">男</van-radio>
        <van-radio :name="2">女</van-radio>
      </van-radio-group>
    </template>
  </van-field>
</template>

<style scoped>
.gender-group {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
}
</style>
