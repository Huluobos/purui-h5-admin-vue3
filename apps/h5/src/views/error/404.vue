<script setup lang="ts">
import { useRouter } from 'vue-router'

/** 404 页：hash 路由下访问了不存在的路径时展示 */
const router = useRouter()
</script>

<template>
  <div class="page not-found">
    <van-empty description="页面不存在或已下线" />
    <van-button type="primary" block @click="router.replace('/')">返回首页</van-button>
  </div>
</template>

<style scoped>
.not-found {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 12px;
}
</style>
