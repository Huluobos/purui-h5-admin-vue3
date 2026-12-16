<script setup lang="ts">
import type { ChildDraft } from '@/types/entry'

/**
 * 孩子列表组件（componentId=10）
 * 内部是 ChildDraft[]，支持增删行；每个子行由 ChildItem 组件承载。
 */
const props = defineProps<{ modelValue: ChildDraft[]; isRequired?: boolean }>()
const emit = defineEmits<{ (e: 'update:modelValue', v: ChildDraft[]): void }>()

/** 新增一条空孩子记录；默认姓名留空、手机号空、性别保密、年龄未填 */
function addChild(): void {
  emit('update:modelValue', [
    ...props.modelValue,
    { name: '', gender: 0 }
  ])
}

/** 删除第 idx 条 */
function removeChild(idx: number): void {
  const next = props.modelValue.slice()
  next.splice(idx, 1)
  emit('update:modelValue', next)
}

/** 替换第 idx 条（ChildItem update 时触发） */
function updateChild(idx: number, value: ChildDraft): void {
  const next = props.modelValue.slice()
  next[idx] = value
  emit('update:modelValue', next)
}
</script>

<template>
  <div class="children-list">
    <header class="children-list__header">
      <strong>孩子列表</strong>
      <span v-if="isRequired" class="required-mark">* 至少 1 位</span>
    </header>

    <div v-if="modelValue.length === 0" class="empty">
      <p>暂无孩子信息，点击下方按钮添加</p>
    </div>

    <ChildItem
      v-for="(child, idx) in modelValue"
      :key="idx"
      :index="idx"
      :model-value="child"
      @update:model-value="(v: ChildDraft) => updateChild(idx, v)"
      @remove="removeChild(idx)"
    />

    <van-button block plain type="primary" icon="plus" @click="addChild">
      添加孩子
    </van-button>
  </div>
</template>

<style scoped>
.children-list {
  padding: 4px 0 0;
}

.children-list__header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 4px 10px;
}

.required-mark {
  color: var(--color-danger);
  font-size: 12px;
}

.empty {
  padding: 10px 0 14px;
  text-align: center;
  font-size: 13px;
  color: var(--color-text-secondary);
}
</style>
