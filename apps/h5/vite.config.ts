import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import Components from 'unplugin-vue-components/vite'
import { VantResolver } from 'unplugin-vue-components/resolvers'
import { compression } from 'vite-plugin-compression2'

/**
 * Vite 构建配置（项目1：手机端 H5）
 *
 * 首屏速度相关的关键取舍：
 * 1. 组件按需引入（unplugin-vue-components + VantResolver），只打包实际用到的 Vant 组件与样式；
 * 2. 业务页面全部走路由懒加载（见 src/router），首屏只加载首页 chunk；
 * 3. 生产产物同时输出 gzip / brotli 预压缩文件，Nginx 开启 gzip_static / brotli_static 即可直接下发；
 * 4. 不使用外部 CDN：避免第三方域名解析与证书问题，本地打包首屏请求更少、更稳。
 */
export default defineConfig(({ mode }) => {
  // 第三个参数传空字符串，表示加载所有 VITE_ 前缀无关的变量（含 VITE_BASE 等构建期变量）
  const env = loadEnv(mode, process.cwd(), '')

  return {
    // 部署路径：默认部署在域名根目录；若部署在二级目录（如 /h5/），在 .env 中配置 VITE_BASE
    base: env.VITE_BASE || '/',
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url))
      }
    },
    plugins: [
      vue(),
      // Vant 组件与样式按需自动引入，同时生成 TS 类型声明到 src/components.d.ts
      Components({
        resolvers: [VantResolver()],
        dirs: ['src/components'],
        dts: 'src/components.d.ts'
      }),
      // 生成 .gz / .br 预压缩文件，减少 Nginx 实时压缩的 CPU 开销，提升首屏 TTFB
      compression({
        algorithms: ['gzip', 'brotliCompress'],
        threshold: 1024, // 小于 1KB 的文件不压缩，避免压缩后反而变大
        deleteOriginalAssets: false
      })
    ],
    server: {
      host: true, // 允许手机同一局域网访问，方便真机调试
      port: 5173,
      proxy: {
        // 本地联调时把 /api 代理到后端，避免跨域
        '/api': {
          target: env.VITE_DEV_PROXY_TARGET || 'http://127.0.0.1:8080',
          changeOrigin: true
        }
      }
    },
    build: {
      // 语法降级目标：覆盖 iOS 12+ / Android 7+ 的移动端浏览器
      target: 'es2015',
      cssTarget: 'chrome61',
      // 小于 4KB 的静态资源内联为 base64，减少首屏请求数
      assetsInlineLimit: 4096,
      cssCodeSplit: true,
      sourcemap: false,
      // 单 chunk 体积告警阈值（单位 KB）
      chunkSizeWarningLimit: 800
    },
    // 单元测试：纯 TS 工具函数测试，无需 DOM
    test: {
      environment: 'node',
      include: ['src/**/*.test.ts'],
      globals: true,
      typecheck: false
    }
  }
})
