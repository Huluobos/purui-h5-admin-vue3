<script setup lang="ts">
import { computed } from 'vue'
import type { DistributionItem } from '@/types/submission'

/**
 * 纵向柱状图
 *
 * 用于「营销人员获客统计」「营销人员活动数量统计」两个图表：
 *   - x 轴：营销人员名称；
 *   - y 轴：数量（提交数量 / 活动数量）。
 *
 * 与 TrendChart 一致采用原生 SVG 绘制，不引入图表库：
 * 后台只需要这几种简单图形，原生 SVG 体积更小、构建更稳定。
 */
const props = withDefaults(
  defineProps<{
    /** 数据项：label 为 x 轴分类名，value 为 y 轴数量 */
    items: DistributionItem[]
    /** 柱子的颜色（默认主题蓝） */
    color?: string
    /** y 轴单位提示，展示在左上角（如「提交数量」） */
    unit?: string
  }>(),
  {
    color: '#1989fa',
    unit: ''
  }
)

/** SVG 内部坐标系（等比缩放，保证图表不变形） */
const VIEW_WIDTH = 720
const VIEW_HEIGHT = 260
const PADDING = { top: 24, right: 16, bottom: 44, left: 48 }

/**
 * 柱状图布局计算
 * 预先算好每根柱子的坐标与刻度，模板只负责渲染。
 */
const chart = computed(() => {
  const innerWidth = VIEW_WIDTH - PADDING.left - PADDING.right
  const innerHeight = VIEW_HEIGHT - PADDING.top - PADDING.bottom
  const items = props.items

  // 最大值为 0 时按 1 计算，避免除以 0
  const max = Math.max(1, ...items.map((item) => item.value))
  // 每个分类占用的槽位宽度；柱宽取槽位的 60%，留出左右间隙
  const slotWidth = items.length ? innerWidth / items.length : innerWidth
  const barWidth = Math.min(48, slotWidth * 0.6)

  const bars = items.map((item, index) => {
    // 柱高按最大值等比缩放
    const height = (item.value / max) * innerHeight
    const x = PADDING.left + slotWidth * index + (slotWidth - barWidth) / 2
    const y = PADDING.top + innerHeight - height
    return {
      key: `${item.label}-${index}`,
      label: item.label,
      value: item.value,
      x,
      y,
      width: barWidth,
      height,
      // 标签锚点：柱子中心
      labelX: x + barWidth / 2,
      // 数值文字放在柱子顶部
      valueY: y - 6
    }
  })

  // 纵轴刻度：0 / 50% / 100% 三条参考线，避免网格过密
  const ticks = [0, 0.5, 1].map((ratio) => ({
    key: `tick-${ratio}`,
    value: Math.round(max * ratio),
    y: PADDING.top + innerHeight - innerHeight * ratio
  }))

  const baseline = PADDING.top + innerHeight

  return { bars, ticks, baseline, innerWidth, innerHeight }
})

/** 分类名过长时截断，避免 x 轴标签互相重叠 */
function truncateLabel(label: string): string {
  return label.length > 6 ? `${label.slice(0, 6)}…` : label
}
</script>

<template>
  <div class="bar-chart">
    <p v-if="unit" class="bar-chart__unit">{{ unit }}</p>
    <svg
      v-if="items.length"
      class="bar-chart__svg"
      :viewBox="`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`"
      role="img"
      :aria-label="`柱状图：${unit || '数量'}`"
    >
      <!-- 横向参考线与纵轴刻度 -->
      <g v-for="tick in chart.ticks" :key="tick.key">
        <line
          :x1="PADDING.left"
          :x2="VIEW_WIDTH - PADDING.right"
          :y1="tick.y"
          :y2="tick.y"
          class="bar-chart__grid"
        />
        <text
          :x="PADDING.left - 8"
          :y="tick.y + 4"
          class="bar-chart__axis-label"
          text-anchor="end"
        >
          {{ tick.value }}
        </text>
      </g>

      <!-- 柱子 -->
      <g v-for="bar in chart.bars" :key="bar.key">
        <rect
          :x="bar.x"
          :y="bar.y"
          :width="bar.width"
          :height="bar.height"
          :fill="color"
          rx="4"
          class="bar-chart__bar"
        >
          <title>{{ bar.label }}：{{ bar.value }}</title>
        </rect>
        <!-- 柱顶数值 -->
        <text
          :x="bar.labelX"
          :y="bar.valueY"
          class="bar-chart__value"
          text-anchor="middle"
        >
          {{ bar.value }}
        </text>
        <!-- x 轴分类名 -->
        <text
          :x="bar.labelX"
          :y="chart.baseline + 18"
          class="bar-chart__axis-label"
          text-anchor="middle"
        >
          {{ truncateLabel(bar.label) }}
        </text>
      </g>

      <!-- 基线 -->
      <line
        :x1="PADDING.left"
        :x2="VIEW_WIDTH - PADDING.right"
        :y1="chart.baseline"
        :y2="chart.baseline"
        class="bar-chart__axis"
      />
    </svg>

    <el-empty v-else description="暂无数据" :image-size="72" />
  </div>
</template>

<style scoped>
.bar-chart {
  position: relative;
}

.bar-chart__unit {
  margin: 0 0 4px;
  font-size: 12px;
  color: var(--app-text-secondary);
}

.bar-chart__svg {
  width: 100%;
  height: auto;
  display: block;
}

.bar-chart__grid {
  stroke: var(--app-border);
  stroke-width: 1;
  stroke-dasharray: 3 3;
}

.bar-chart__axis {
  stroke: var(--app-border);
  stroke-width: 1;
}

.bar-chart__bar {
  transition: opacity 0.15s ease;
}

.bar-chart__bar:hover {
  opacity: 0.75;
}

.bar-chart__axis-label {
  font-size: 11px;
  fill: var(--app-text-secondary);
}

.bar-chart__value {
  font-size: 11px;
  font-weight: 600;
  fill: var(--app-text);
}
</style>
