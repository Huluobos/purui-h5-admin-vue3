<script setup lang="ts">
import type { GenderCode } from '@/types/entry'

/**
 * 家长性别组件：与 FormFieldGender 内部实现相同，只改 label。
 * 家长性别最终会在 buildParentPerson 里一起抽到家长 PersonPayload.gender。
 */
defineProps<{ modelValue: GenderCode; isRequired?: boolean }>()
const emit = defineEmits<{ (e: 'update:modelValue', v: GenderCode): void }>()
</script>

<template>
  <van-field label="家长性别">
    <template #input>
      <van-radio-group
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
