import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router'

/**
 * 路由表
 *
 * 采用 hash 模式（#/xxx）的原因：
 * H5 通常部署在静态托管/对象存储/CDN，hash 模式无需服务端配置 history 回退，
 * 刷新任意子页面都不会 404，部署成本最低。
 * 页面组件全部使用动态 import，实现按路由拆包，首屏只加载当前页。
 */
const routes: RouteRecordRaw[] = [
  {
    path: '/',
    name: 'home',
    component: () => import('@/views/home/index.vue'),
    meta: { title: '首页' }
  },
  {
    path: '/entry',
    name: 'entryForm',
    component: () => import('@/views/entry/index.vue'),
    meta: { title: '填写个人信息' }
  },
  {
    path: '/entry/success',
    name: 'entrySuccess',
    component: () => import('@/views/entry/success.vue'),
    meta: { title: '提交成功' }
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
  // 返回上一页时恢复滚动位置，其余情况回到顶部
  scrollBehavior(_to, _from, savedPosition) {
    return savedPosition ?? { top: 0 }
  }
})

// 路由切换后同步页面标题
router.afterEach((to) => {
  const title = to.meta.title as string | undefined
  if (title) {
    document.title = title
  }
})

export default router
