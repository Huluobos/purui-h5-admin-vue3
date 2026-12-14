import { createApp } from 'vue'
import { createPinia } from 'pinia'
import ElementPlus from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import App from './App.vue'
import router from './router'
// Element Plus 全量样式在前，项目自定义样式在后，保证主题变量可以覆盖组件默认样式
import 'element-plus/dist/index.css'
import './styles/global.css'

/**
 * 应用入口
 * 顺序很重要：先注册状态与路由，再挂载，避免守卫中取不到 Pinia。
 */
const app = createApp(App)
app.use(createPinia())
app.use(router)
// 统一中文文案（分页、日期选择、空数据等组件的内置文本）
app.use(ElementPlus, { locale: zhCn })

// 全局异常兜底：避免单个组件报错导致整页白屏且无任何提示
app.config.errorHandler = (error, _instance, info) => {
  console.error('[全局异常]', info, error)
}

/** 移除 index.html 中的首屏骨架 */
function removeSkeleton(): void {
  document.getElementById('app-skeleton')?.remove()
}

// 等待首个路由解析完成再挂载，保证刷新深链接时直接渲染正确页面
router.isReady().then(() => {
  app.mount('#app')
  requestAnimationFrame(removeSkeleton)
})
