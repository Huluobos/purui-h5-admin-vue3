<script setup lang="ts">
import type { EyeResult, ReceiptResult } from '@/types/recognition'

/**
 * 验光识别结果展示（纯展示组件）
 * 供识别页主结果卡片与历史记录手风琴复用，字段为空时显示 '--'。
 */
defineProps<{ result: ReceiptResult | null }>()

/** 度数格式化：带 +/- 号与两位小数，空值显示 '--' */
function formatD(value: number | null): string {
  if (value === null || value === undefined) return '--'
  return `${value > 0 ? '+' : ''}${value.toFixed(2)}`
}

function formatAxis(value: number | null): string {
  if (value === null || value === undefined) return '--'
  return `${value}°`
}

function keratometryText(eye: EyeResult | null): string {
  const k = eye?.keratometry
  if (!k || (k.s === null && k.c === null)) return '--'
  return `${formatD(k.s)} / ${formatD(k.c)} × ${formatAxis(k.a)}`
}

function pupilText(value: number | null): string {
  if (value === null || value === undefined) return '--'
  return `${value} mm`
}
</script>

<template>
  <div class="rd">
    <div v-if="result?.date || result?.pd" class="rd__meta">
      <span v-if="result?.date">检查日期：{{ result.date }} {{ result.time || '' }}</span>
      <span v-if="result?.pd">瞳距 PD：{{ result.pd }} mm</span>
    </div>

    <div class="rd__table">
      <div class="rd__row rd__row--head">
        <span>眼别</span><span>球镜 S</span><span>柱镜 C</span><span>轴位 A</span>
      </div>
      <div class="rd__row">
        <span>右眼 R</span>
        <span>{{ formatD(result?.right?.s ?? null) }}</span>
        <span>{{ formatD(result?.right?.c ?? null) }}</span>
        <span>{{ formatAxis(result?.right?.a ?? null) }}</span>
      </div>
      <div class="rd__row">
        <span>左眼 L</span>
        <span>{{ formatD(result?.left?.s ?? null) }}</span>
        <span>{{ formatD(result?.left?.c ?? null) }}</span>
        <span>{{ formatAxis(result?.left?.a ?? null) }}</span>
      </div>
    </div>

    <div class="rd__list">
      <div class="rd__item">
        <span class="rd__label">等效球镜 SE</span>
        <span class="rd__value">
          右 {{ formatD(result?.right?.se ?? null) }} / 左 {{ formatD(result?.left?.se ?? null) }}
        </span>
      </div>
      <div class="rd__item">
        <span class="rd__label">角膜曲率(右)</span>
        <span class="rd__value">{{ keratometryText(result?.right ?? null) }}</span>
      </div>
      <div class="rd__item">
        <span class="rd__label">角膜曲率(左)</span>
        <span class="rd__value">{{ keratometryText(result?.left ?? null) }}</span>
      </div>
      <div class="rd__item">
        <span class="rd__label">瞳孔直径 PS</span>
        <span class="rd__value">
          右 {{ pupilText(result?.right?.pupilSize ?? null) }} / 左 {{ pupilText(result?.left?.pupilSize ?? null) }}
        </span>
      </div>
      <div v-if="result?.device" class="rd__item">
        <span class="rd__label">验光设备</span>
        <span class="rd__value">{{ result.device }}</span>
      </div>
    </div>

    <p class="rd__disclaimer">识别结果仅供参考，请以医生面诊与正式验光单为准。</p>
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
  grid-template-columns: 1fr repeat(3, 1fr);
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
</style>
