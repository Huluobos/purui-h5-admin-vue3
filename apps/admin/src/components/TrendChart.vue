<script setup lang="ts">
import { computed } from 'vue'
import type { TrendPoint } from '@/types/submission'

/**
 * 提交趋势折线图
 * 使用原生 SVG 绘制，不引入 ECharts 等图表库：
 * 后台只需要一条趋势线，原生 SVG 体积更小、构建更稳定，也不影响后续替换。
 */
const props = defineProps<{
  /** 按日期升序排列的趋势数据 */
  points: TrendPoint[]
}>()

/** SVG 内部坐标系（与容器像素无关，等比缩放保证图表不变形） */
const VIEW_WIDTH = 720
const VIEW_HEIGHT = 240
const PADDING = { top: 20, right: 16, bottom: 34, left: 44 }

/** 预先计算好坐标、路径与刻度，模板只负责渲染 */
const chart = computed(() => {
  const innerWidth = VIEW_WIDTH - PADDING.left - PADDING.right
  const innerHeight = VIEW_HEIGHT - PADDING.top - PADDING.bottom
  // 最大值为 0 时按 1 计算，避免除以 0
  const max = Math.max(1, ...props.points.map((point) => point.count))
  const stepX = props.points.length > 1 ? innerWidth / (props.points.length - 1) : 0

  const coords = props.points.map((point, index) => ({
    date: point.date,
    count: point.count,
    x: PADDING.left + stepX * index,
    y: PADDING.top + innerHeight - (point.count / max) * innerHeight
  }))

  const baseline = PADDING.top + innerHeight
  const line = coords.map((coord) => `${coord.x},${coord.y}`).join(' ')
  const firstX = coords.length ? coords[0].x : PADDING.left
  const lastX = coords.length ? coords[coords.length - 1].x : VIEW_WIDTH - PADDING.right
  const area = coords.length
    ? `M ${firstX} ${baseline} L ${coords.map((coord) => `${coord.x} ${coord.y}`).join(' L ')} L ${lastX} ${baseline} Z`
    : ''

  // 纵轴只画 0 / 50% / 100% 三条参考线，避免网格过密干扰趋势判断
  const ticks = [0, 0.5, 1].map((ratio) => ({
    key: `tick-${ratio}`,
    value: Math.round(max * ratio),
    y: PADDING.top + innerHeight - innerHeight * ratio
  }))

  // 横轴标签最多 7 个，天数多时自动降采样
  const labelStep = Math.max(1, Math.ceil(props.points.length / 7))
  const xLabels = coords
    .filter((_, index) => index % labelStep === 0 || index === coords.length - 1)
    .map((coord) => ({ key: coord.date, x: coord.x, text: coord.date.slice(5), y: VIEW_HEIGHT - 12 }))

  return { coords, line, area, ticks, xLabels }
})
</script>

<template>
  <div class="trend-chart">
    <svg
      v-if="points.length"
      class="trend-chart__svg"
      :viewBox="`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`"
      role="img"
      aria-label="提交趋势图"
    >
      <defs>
        <!-- 面积渐变：从折线向下逐渐透明，突出趋势线本身 -->
        <linearGradient id="trend-area" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#1989fa" stop-opacity="0.26" />
          <stop offset="100%" stop-color="#1989fa" stop-opacity="0.02" />
        </linearGradient>
      </defs>

      <!-- 横向参考线与纵轴刻度 -->
      <g v-for="tick in chart.ticks" :key="tick.key">
        <line
          :x1="PADDING.left"
          :x2="VIEW_WIDTH - PADDING.right"
          :y1="tick.y"
          :y2="tick.y"
          stroke="#eef0f4"
          stroke-width="1"
        />
        <text :x="PADDING.left - 10" :y="tick.y + 4" text-anchor="end" class="trend-chart__axis">
          {{ tick.value }}
        </text>
      </g>

      <path :d="chart.area" fill="url(#trend-area)" />
      <polyline
        :points="chart.line"
        fill="none"
        stroke="#1989fa"
        stroke-width="2.5"
        stroke-linecap="round"
        stroke-linejoin="round"
      />

      <!-- 数据点：悬浮显示当天日期与数量 -->
      <circle
        v-for="coord in chart.coords"
        :key="coord.date"
        :cx="coord.x"
        :cy="coord.y"
        r="3.5"
        fill="#fff"
        stroke="#1989fa"
        stroke-width="2"
      >
        <title>{{ coord.date }}：{{ coord.count }} 条</title>
      </circle>

      <!-- 横轴日期标签 -->
      <text
        v-for="label in chart.xLabels"
        :key="label.key"
        :x="label.x"
        :y="label.y"
        text-anchor="middle"
        class="trend-chart__axis"
      >
        {{ label.text }}
      </text>
    </svg>

    <el-empty v-else description="暂无趋势数据" :image-size="72" />
  </div>
</template>

<style scoped>
.trend-chart {
  width: 100%;
}

.trend-chart__svg {
  display: block;
  width: 100%;
  height: auto;
  overflow: visible;
}

.trend-chart__axis {
  font-size: 11px;
  fill: #98a2b3;
}
</style>
