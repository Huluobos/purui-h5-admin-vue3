import 'vue-router'

/**
 * 路由元信息类型扩展
 * 为自定义 meta 字段提供类型提示，避免模板与守卫中出现隐式 any。
 */
declare module 'vue-router' {
  interface RouteMeta {
    /** 页面标题（同步到浏览器标签与页头） */
    title?: string
    /** 是否无需登录即可访问 */
    public?: boolean
    /** 详情页等子页面需要高亮的父级菜单路径 */
    activeMenu?: string
    /** 仅 admin 账号可访问（router beforeEach 里拦截，非 admin 跳回看板） */
    requiresAdmin?: boolean
  }
}
