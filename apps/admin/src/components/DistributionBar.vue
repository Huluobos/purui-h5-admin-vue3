<script setup lang="ts">
import { computed } from 'vue'
import type { DistributionItem } from '@/types/submission'

/**
 * 分布条形图
 * 用于性别、渠道等分类占比展示；纯 CSS 实现，无需图表库。
 */
const props = defineProps<{
  /** 分布数据 */
  items: DistributionItem[]
  /** 自定义配色，不传则使用默认色板 */
  colors?: string[]
}>()

/** 默认色板：与主题色同色系，保证多个图表视觉统一 */
const DEFAULT_COLORS = ['#1989fa', '#36cfc9', '#ffa940', '#f759ab', '#9254de']

const palette = computed(() => props.colors ?? DEFAULT_COLORS)

/** 总数：用于计算百分比 */
const total = computed(() => props.items.reduce((sum, item) => sum + item.value, 0))

/** 最大值：用于计算条形宽度，保证条形长度相对可比 */
const maxValue = computed(() => Math.max(1, ...props.items.map((item) => item.value)))

/** 百分比文本（保留 1 位小数） */
function percentText(value: number): string {
  return total.value ? `${((value / total.value) * 100).toFixed(1)}%` : '0%'
}

/** 条形宽度 */
function barWidth(value: number): string {
  return `${(value / maxValue.value) * 100}%`
}
</script>

<template>
  <div class="distribution">
    <div v-for="(item, index) in items" :key="item.label" class="distribution__row">
      <div class="distribution__meta">
        <span class="distribution__label">{{ item.label }}</span>
        <span class="distribution__value">
          {{ item.value }} 条
          <em>{{ percentText(item.value) }}</em>
        </span>
      </div>
      <div class="distribution__track">
        <span
          class="distribution__bar"
          :style="{
            width: barWidth(item.value),
            backgroundColor: palette[index % palette.length]
          }"
        />
      </div>
    </div>
    <el-empty v-if="!items.length" description="暂无分布数据" :image-size="72" />
  </div>
</template>

<style scoped>
.distribution {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.distribution__meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
  font-size: 13px;
}

.distribution__label {
  color: var(--app-text);
}

.distribution__value {
  color: var(--app-text-secondary);
  font-variant-numeric: tabular-nums;
}

.distribution__value em {
  margin-left: 6px;
  font-style: normal;
  color: #98a2b3;
}

.distribution__track {
  height: 8px;
  border-radius: 4px;
  background-color: #f2f4f7;
  overflow: hidden;
}

.distribution__bar {
  display: block;
  height: 100%;
  border-radius: 4px;
  transition: width 0.3s ease;
}
</style>
