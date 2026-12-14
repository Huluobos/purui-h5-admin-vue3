<script setup lang="ts">
import { appConfig } from '@/config'

/**
 * 页面头部：品牌 logo + 标题
 * logo 使用外链地址（见 src/config），不打包进产物，减少首屏体积。
 */
interface Props {
  /** 副标题，默认展示应用标题 */
  subtitle?: string
}

withDefaults(defineProps<Props>(), {
  subtitle: ''
})
</script>

<template>
  <div class="brand">
    <img class="brand__logo" :src="appConfig.logo" :alt="appConfig.title" />
    <div class="brand__text">
      <p class="brand__title">{{ appConfig.title }}</p>
      <p v-if="subtitle" class="brand__subtitle">{{ subtitle }}</p>
    </div>
  </div>
</template>

<style scoped>
.brand {
  display: flex;
  align-items: center;
  gap: 10px;
}

.brand__logo {
  width: 36px;
  height: 36px;
  border-radius: 8px;
  object-fit: contain;
  flex-shrink: 0;
  background-color: #fff;
}

.brand__title {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
  color: var(--color-text);
  line-height: 1.3;
}

.brand__subtitle {
  margin: 2px 0 0;
  font-size: 12px;
  color: var(--color-text-secondary);
  line-height: 1.4;
}
</style>
