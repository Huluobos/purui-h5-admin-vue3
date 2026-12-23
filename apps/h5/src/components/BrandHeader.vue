<script setup lang="ts">
import { computed } from 'vue'
import { appConfig } from '@/config'

/**
 * 页面头部：宣发 logo + 合作企业展示位
 * - 合作企业名称优先级高于合作企业 logo；
 * - 名称未填时展示合作企业 logo；两者都未填时整个展示位隐藏（display:none）。
 * logo 使用外链地址（见 src/config），不打包进产物，减少首屏体积。
 */
interface Props {
  /** 合作企业名称（优先级高于 companyLogo） */
  subtitle?: string
  /** 合作企业 Logo URL（仅当 subtitle 为空时展示） */
  companyLogo?: string
  /** 宣发活动专属 logo URL，优先级高于 appConfig.logo */
  logo?: string
}

const props = withDefaults(defineProps<Props>(), {
  subtitle: '',
  companyLogo: '',
  logo: ''
})

/** logo 取值：活动专属 logo → 全局 appConfig.logo 兜底 */
const displayLogo = computed(() => props.logo || appConfig.logo)
</script>

<template>
  <div class="brand">
    <!-- logo 独占一行、居中、高度自适应 -->
    <img class="brand__logo" :src="displayLogo" :alt="appConfig.title" />
    <!-- 合作企业展示位：名称优先 → 合作企业 logo → 两者均无则隐藏 -->
    <template v-if="subtitle || companyLogo">
      <img
        v-if="!subtitle && companyLogo"
        class="brand__company-logo"
        :src="companyLogo"
        alt="合作企业 Logo"
      />
      <p v-else class="brand__subtitle">{{ subtitle }}</p>
    </template>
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

.brand__company-logo {
  width: auto;
  height: auto;
  max-width: 180px;
  max-height: 64px;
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
