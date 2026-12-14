import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import { setupRemAdapter } from './utils/flexible'
import './styles/global.css'

/**
 * 应用入口
 * 顺序很重要：先启动 rem 适配，再进行挂载，避免首屏出现尺寸跳变。
 */
const stopRemAdapter = setupRemAdapter()

const app = createApp(App)
app.use(router)

// 全局异常兜底：避免单个组件报错导致整页白屏且无任何提示
app.config.errorHandler = (error, _instance, info) => {
  console.error('[全局异常]', info, error)
}

/** 移除 index.html 中的首屏骨架 */
function removeSkeleton(): void {
  document.getElementById('app-skeleton')?.remove()
}

// 等待首个路由解析完成再挂载，保证首屏渲染出正确页面而不是空白
router.isReady().then(() => {
  app.mount('#app')
  requestAnimationFrame(removeSkeleton)
})

// 热更新时清理事件监听，避免开发环境重复绑定
if (import.meta.hot) {
  import.meta.hot.dispose(() => stopRemAdapter())
}
