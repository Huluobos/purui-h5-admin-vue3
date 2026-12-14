<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { UNAUTHORIZED_EVENT } from '@/api/http'
import { useAuthStore } from '@/stores/auth'

/**
 * 应用根组件
 * 只做两件事：渲染路由页面 + 统一处理登录态失效（401）后的跳转。
 */
const authStore = useAuthStore()
const router = useRouter()
const route = useRoute()

/** 令牌失效：清理本地登录态并跳转登录页，同时记录来源路径 */
function handleUnauthorized(): void {
  authStore.clearSession()
  if (route.name !== 'login') {
    router.replace({ name: 'login', query: { redirect: route.fullPath } })
  }
}

onMounted(() => {
  window.addEventListener(UNAUTHORIZED_EVENT, handleUnauthorized)
})

onUnmounted(() => {
  window.removeEventListener(UNAUTHORIZED_EVENT, handleUnauthorized)
})
</script>

<template>
  <router-view />
</template>
