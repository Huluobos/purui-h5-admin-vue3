<script setup lang="ts">
import type { EyeResult, ReceiptResult } from '@/types/recognition'

/**
 * 验光识别结果展示（纯展示组件）
 * 供识别页主结果卡片与历史记录手风琴复用，字段为空时显示 '--'。
 *
 * 展示字段（按需求）：检查时间、左眼、右眼（近视/远视 + 度数 + 散光度数）、
 * 瞳距、联合度数（仅近视时展示，近视度数 + 散光度数）。
 */
defineProps<{ result: ReceiptResult | null }>()

/** D → 度：0.01D = 1 度，四舍五入取整 */
function toDegrees(value: number | null): number | null {
  if (value === null || value === undefined) return null
  return Math.round(Math.abs(value) * 100)
}

/** 屈光度（S）转“近视 / 远视 / 平光” */
function refractionLabel(s: number | null): string {
  if (s === null || s === undefined) return '--'
  if (s < 0) return '近视'
  if (s > 0) return '远视'
  return '平光'
}

/** 度数文本：已换算为“度” */
function degreeText(value: number | null): string {
  const degrees = toDegrees(value)
  return degrees === null ? '--' : `${degrees} 度`
}

/** 散光度数文本：柱镜 C 取绝对值换算 */
function astigmatismText(eye: EyeResult | null): string {
  return degreeText(eye?.c ?? null)
}

/** 联合度数：优先用后端字段，兼容历史记录无该字段时本地计算 */
function combinedText(eye: EyeResult | null): string {
  const s = eye?.s ?? null
  if (s === null || s >= 0) return '--'
  const stored = eye?.combinedDegree
  const degrees = stored !== null && stored !== undefined
    ? stored
    : Math.round((Math.abs(s) + Math.abs(eye?.c ?? 0)) * 100)
  return `${degrees} 度`
}

function hasCombined(eye: EyeResult | null): boolean {
  return eye?.s !== null && eye?.s !== undefined && eye.s < 0
}
</script>

<template>
  <div class="rd">
    <div v-if="result?.date || result?.time" class="rd__meta">
      <span>检查时间：{{ result?.date || '--' }} {{ result?.time || '' }}</span>
    </div>

    <div class="rd__table">
      <div class="rd__row rd__row--head">
        <span>眼别</span><span>屈光状态</span><span>度数</span><span>散光度数</span>
      </div>
      <div class="rd__row">
        <span>左眼 L</span>
        <span>{{ refractionLabel(result?.left?.s ?? null) }}</span>
        <span>{{ degreeText(result?.left?.s ?? null) }}</span>
        <span>{{ astigmatismText(result?.left ?? null) }}</span>
      </div>
      <div class="rd__row">
        <span>右眼 R</span>
        <span>{{ refractionLabel(result?.right?.s ?? null) }}</span>
        <span>{{ degreeText(result?.right?.s ?? null) }}</span>
        <span>{{ astigmatismText(result?.right ?? null) }}</span>
      </div>
    </div>

    <div class="rd__list">
      <div class="rd__item">
        <span class="rd__label">瞳距</span>
        <span class="rd__value">{{ result?.pd ? `${result.pd} mm` : '--' }}</span>
      </div>
      <div v-if="hasCombined(result?.left ?? null) || hasCombined(result?.right ?? null)" class="rd__item">
        <span class="rd__label">联合度数（近视）</span>
        <span class="rd__value">
          左 {{ combinedText(result?.left ?? null) }} / 右 {{ combinedText(result?.right ?? null) }}
        </span>
      </div>
    </div>

    <p class="rd__disclaimer">识别结果仅供参考，请以医生面诊与正式验光单为准。</p>
    <p class="rd__disclaimer">如需详细咨询，请咨询医务人员。</p>
  </div>
</template>

<style scoped>
.rd__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  font-size: 12px;
  color: var(--color-text-secondary);
  margin-bottom: 12px;
}
.rd__table {
  border: 1px solid var(--color-border, #ebedf0);
  border-radius: 8px;
  overflow: hidden;
}
.rd__row {
  display: grid;
  grid-template-columns: 0.9fr 1fr 1fr 1fr;
  padding: 10px 8px;
  font-size: 13px;
  text-align: center;
}
.rd__row + .rd__row {
  border-top: 1px solid var(--color-border, #ebedf0);
}
.rd__row--head {
  background: var(--color-bg, #f7f8fa);
  color: var(--color-text-secondary);
  font-size: 12px;
}
.rd__row span:first-child {
  text-align: left;
  font-weight: 500;
}
.rd__list {
  margin-top: 14px;
}
.rd__item {
  display: flex;
  justify-content: space-between;
  padding: 8px 0;
  font-size: 13px;
  border-bottom: 1px solid var(--color-border, #ebedf0);
}
.rd__label {
  color: var(--color-text-secondary);
}
.rd__value {
  font-weight: 500;
  text-align: right;
}
.rd__disclaimer {
  margin: 14px 0 0;
  font-size: 11px;
  color: var(--color-text-secondary);
  line-height: 1.5;
}
.rd__disclaimer + .rd__disclaimer {
  margin-top: 6px;
}
</style>
