<script setup lang="ts">
/**
 * 指标卡片
 * 只负责展示，数据与图标由父组件通过 props / 插槽传入。
 * clickable 为 true 时整卡可点击（例如点击「我的活动」数量卡片跳转对应列表）。
 */
const props = defineProps<{
  /** 指标名称 */
  label: string
  /** 指标值（已格式化好的展示文本） */
  value: string | number
  /** 底部补充说明 */
  hint?: string
  /** 强调色，用于左侧色条与图标底色 */
  accent?: string
  /** 是否可点击 */
  clickable?: boolean
}>()

const emit = defineEmits<{ click: [] }>()

/** 仅可点击卡片响应点击事件，避免普通指标卡误触 */
function handleClick(): void {
  if (props.clickable) {
    emit('click')
  }
}
</script>

<template>
  <div
    class="stat-card"
    :class="{ 'stat-card--clickable': clickable }"
    :style="{ '--accent': accent || '#1989fa' }"
    :role="clickable ? 'button' : undefined"
    :tabindex="clickable ? 0 : undefined"
    @click="handleClick"
    @keyup.enter="handleClick"
  >
    <div class="stat-card__head">
      <span class="stat-card__label">{{ label }}</span>
      <span class="stat-card__icon">
        <slot name="icon" />
      </span>
    </div>
    <p class="stat-card__value">{{ value }}</p>
    <p v-if="hint" class="stat-card__hint">{{ hint }}</p>
  </div>
</template>

<style scoped>
.stat-card {
  position: relative;
  padding: 16px 18px;
  background-color: #fff;
  border: 1px solid var(--app-border);
  border-radius: 12px;
  box-shadow: var(--app-shadow);
  overflow: hidden;
}

/* 左侧色条：用强调色区分不同指标，不依赖外部图标资源 */
.stat-card::before {
  content: '';
  position: absolute;
  top: 0;
  left: 0;
  width: 4px;
  height: 100%;
  background-color: var(--accent);
}

.stat-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.stat-card__label {
  font-size: 13px;
  color: var(--app-text-secondary);
}

.stat-card__icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border-radius: 8px;
  background-color: color-mix(in srgb, var(--accent) 12%, #fff);
  color: var(--accent);
  font-size: 16px;
}

.stat-card__value {
  margin: 10px 0 0;
  font-size: 26px;
  font-weight: 600;
  line-height: 1.2;
  color: var(--app-text);
  font-variant-numeric: tabular-nums;
}

.stat-card__hint {
  margin: 6px 0 0;
  font-size: 12px;
  color: #98a2b3;
}

/* 可点击卡片：悬停与键盘聚焦时给出明确反馈 */
.stat-card--clickable {
  cursor: pointer;
  transition: transform 0.16s ease, box-shadow 0.16s ease, border-color 0.16s ease;
}

.stat-card--clickable:hover,
.stat-card--clickable:focus-visible {
  transform: translateY(-2px);
  border-color: color-mix(in srgb, var(--accent) 40%, #fff);
  box-shadow: 0 8px 20px rgba(16, 24, 40, 0.1);
  outline: none;
}
</style>
