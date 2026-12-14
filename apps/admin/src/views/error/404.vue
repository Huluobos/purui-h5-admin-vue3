<script setup lang="ts">
import { useRouter } from 'vue-router'

/**
 * 404 页面
 * hash 路由下刷新不存在的地址会走到这里，提供返回看板的入口。
 */
const router = useRouter()

function goHome(): void {
  router.replace({ name: 'dashboard' })
}
</script>

<template>
  <div class="not-found">
    <el-result
      icon="warning"
      title="页面不存在"
      sub-title="访问的地址不存在，或已被移动到其他位置。"
    >
      <template #extra>
        <el-button type="primary" @click="goHome">返回数据看板</el-button>
      </template>
    </el-result>
  </div>
</template>

<style scoped>
.not-found {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 100vh;
  background-color: var(--app-content-bg);
}
</style>
