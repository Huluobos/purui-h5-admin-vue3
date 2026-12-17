<script setup lang="ts">
import { computed } from 'vue'
import { appConfig } from '@/config'

/**
 * 页面头部：品牌 logo + 合作企业名称
 * logo 使用外链地址（见 src/config），不打包进产物，减少首屏体积。
 */
interface Props {
  /** 合作企业名称（副标题） */
  subtitle?: string
  /** 宣发活动专属 logo URL，优先级高于 appConfig.logo */
  logo?: string
}

const props = withDefaults(defineProps<Props>(), {
  subtitle: '',
  logo: ''
})

/** logo 取值：活动专属 logo → 全局 appConfig.logo 兜底 */
const displayLogo = computed(() => props.logo || appConfig.logo)
</script>

<template>
  <div class="brand">
    <!-- logo 独占一行、居中、高度自适应 -->
    <img class="brand__logo" :src="displayLogo" :alt="appConfig.title" />
    <!-- 仅保留合作企业名称（原项目名称已移除） -->
    <p v-if="subtitle" class="brand__subtitle">{{ subtitle }}</p>
  </div>
</template>

<style scoped>
.brand {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

.brand__logo {
  width: auto;
  height: auto;
  max-width: 200px;
  max-height: 100px;
  object-fit: contain;
  background-color: #fff;
}

.brand__subtitle {
  margin: 0;
  font-size: 15px;
  font-weight: 500;
  color: var(--color-text);
  line-height: 1.4;
  text-align: center;
}
</style>
