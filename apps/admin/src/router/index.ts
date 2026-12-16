import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router'
import { appConfig } from '@/config'
import { useAuthStore } from '@/stores/auth'

/**
 * 路由表
 *
 * 采用 hash 模式（#/dashboard）的原因：
 * 后台产物通常是纯静态文件（Nginx / OSS / CDN），hash 模式无需服务端配置 history 回退，
 * 刷新任意子页面都不会 404，部署成本最低。
 * 页面组件全部动态 import，按路由拆包，首屏只加载登录页或看板页。
 */
const routes: RouteRecordRaw[] = [
  {
    path: '/login',
    name: 'login',
    component: () => import('@/views/login/index.vue'),
    meta: { title: '登录', public: true }
  },
  {
    path: '/',
    component: () => import('@/layouts/AdminLayout.vue'),
    redirect: '/dashboard',
    children: [
      {
        path: 'dashboard',
        name: 'dashboard',
        component: () => import('@/views/dashboard/index.vue'),
        meta: { title: '数据看板' }
      },
      {
        path: 'submissions',
        name: 'submissions',
        component: () => import('@/views/submissions/index.vue'),
        meta: { title: '提交记录' }
      },
      {
        path: 'submissions/:recordId',
        name: 'submissionDetail',
        component: () => import('@/views/submissions/detail.vue'),
        // activeMenu：详情页仍然高亮「提交记录」菜单
        meta: { title: '记录详情', activeMenu: '/submissions' }
      },
      {
        path: 'activities',
        name: 'activities',
        component: () => import('@/views/activities/index.vue'),
        meta: { title: '营销活动' }
      },
      {
        path: 'activities/create',
        name: 'activityCreate',
        component: () => import('@/views/activities/ActivityForm.vue'),
        meta: { title: '创建营销活动', activeMenu: '/activities' }
      },
      {
        path: 'activities/:activityId/edit',
        name: 'activityEdit',
        component: () => import('@/views/activities/ActivityForm.vue'),
        meta: { title: '编辑营销活动', activeMenu: '/activities' }
      },
      {
        path: 'users',
        name: 'users',
        component: () => import('@/views/users/index.vue'),
        meta: { title: '用户管理', requiresAdmin: true }
      }
    ]
  },
  {
    path: '/:pathMatch(.*)*',
    name: 'notFound',
    component: () => import('@/views/error/404.vue'),
    meta: { title: '页面不存在', public: true }
  }
]

const router = createRouter({
  // BASE_URL 由 vite 根据 VITE_BASE 注入，支持部署到二级目录
  history: createWebHashHistory(import.meta.env.BASE_URL),
  routes,
  scrollBehavior(_to, _from, savedPosition) {
    return savedPosition ?? { top: 0 }
  }
})

/**
 * 全局登录 + 权限守卫
 * - 公开页面（登录、404）直接放行；
 * - 未登录访问受保护页面时带上 redirect，登录成功后可回到原页面；
 * - requiresAdmin：仅 admin 账号可访问，非 admin 自动跳回看板。
 */
router.beforeEach(async (to) => {
  const authStore = useAuthStore()

  if (to.meta.public) {
    // 已登录用户访问登录页直接进入看板
    if (to.name === 'login' && authStore.isLoggedIn) {
      return { name: 'dashboard' }
    }
    return true
  }

  if (!authStore.isLoggedIn) {
    return { name: 'login', query: { redirect: to.fullPath } }
  }

  if (!authStore.user) {
    try {
      await authStore.loadProfile()
    } catch {
      authStore.clearSession()
      return { name: 'login', query: { redirect: to.fullPath } }
    }
  }

  // 管理员专属页面（如用户管理）：非 admin 跳回看板
  if (to.meta.requiresAdmin && !authStore.isAdmin) {
    return { name: 'dashboard' }
  }

  return true
})

// 路由切换后同步浏览器标签标题
router.afterEach((to) => {
  const title = to.meta.title
  document.title = title ? `${title} · ${appConfig.title}` : appConfig.title
})

export default router
