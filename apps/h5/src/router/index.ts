import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router'

/**
 * 路由表（营销活动改造后）
 *
 * - `/` 首页：从 query 取 activityId（二维码约定 `/#/?activityId=1`），
 *            调接口拿营销活动配置与表单组件，动态渲染表单。
 * - `/activity/:activityId`：路径版入口，与 query 等价。
 * - `/success`：提交成功页（表单页提交后 / 再次扫码检测已提交时跳转）。
 * - `/data`：活动数据码页面（合作企业扫码查看本场活动获客数据，query 带 activityId）。
 * - 路由全部懒加载，首屏只加载当前页。
 */
const routes: RouteRecordRaw[] = [
  {
    path: '/',
    name: 'home',
    component: () => import('@/views/home/index.vue'),
    meta: { title: '营销活动' }
  },
  {
    path: '/activity/:activityId',
    name: 'activity',
    component: () => import('@/views/home/index.vue'),
    meta: { title: '营销活动' }
  },
  {
    path: '/success',
    name: 'success',
    component: () => import('@/views/home/success.vue'),
    meta: { title: '提交成功' }
  },
  {
    path: '/recognition',
    name: 'recognition',
    component: () => import('@/views/recognition/index.vue'),
    meta: { title: '验光报告解读' }
  },
  {
    path: '/data',
    name: 'activityData',
    component: () => import('@/views/data/index.vue'),
    meta: { title: '活动数据' }
  },
  {
    path: '/:pathMatch(.*)*',
    name: 'notFound',
    component: () => import('@/views/error/404.vue'),
    meta: { title: '页面不存在' }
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

router.afterEach((to) => {
  const title = to.meta.title as string | undefined
  if (title) document.title = title
})

export default router
