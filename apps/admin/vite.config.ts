import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import { compression } from 'vite-plugin-compression2'

/**
 * Vite 构建配置（项目2：后台管理系统）
 *
 * 部署友好相关的取舍：
 * 1. 产物为纯静态文件，可放 Nginx / 对象存储 / CDN，无需 Node 服务；
 * 2. 路由使用 hash 模式（见 src/router），无需服务端配置 history 回退，刷新子页面不会 404；
 * 3. 生产构建同时输出 gzip / brotli 预压缩文件，Nginx 开启 gzip_static / brotli_static 可直接下发；
 * 4. 第三方库单独拆包，业务代码发版时用户可继续命中旧依赖的浏览器缓存。
 */
export default defineConfig(({ mode }) => {
  // 第三个参数传空字符串，表示加载所有变量（含 VITE_BASE 等构建期变量）
  const env = loadEnv(mode, process.cwd(), '')

  return {
    // 部署路径：部署在域名根目录填 /，部署在二级目录（如 /admin/）时在 .env 中调整 VITE_BASE
    base: env.VITE_BASE || '/',
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url))
      }
    },
    plugins: [
      vue(),
      // 预压缩产物，减少 Nginx 实时压缩的 CPU 开销
      compression({
        algorithms: ['gzip', 'brotliCompress'],
        threshold: 1024, // 小于 1KB 的文件不压缩，避免压缩后反而变大
        deleteOriginalAssets: false
      })
    ],
    server: {
      host: true,
      // 与项目1（5173）错开端口，方便两个子项目同时启动联调
      port: 5174,
      proxy: {
        // 本地联调把 /api 代理到后端，避免跨域
        '/api': {
          target: env.VITE_DEV_PROXY_TARGET || 'http://127.0.0.1:8080',
          changeOrigin: true
        }
      }
    },
    build: {
      // 后台系统面向 PC 浏览器，无需像 H5 一样降级到 es2015
      target: 'es2018',
      cssCodeSplit: true,
      sourcemap: false,
      chunkSizeWarningLimit: 1200,
      rollupOptions: {
        output: {
          // 按模块路径拆包：Vite 8（Rolldown）要求 manualChunks 使用函数形式
          manualChunks(id: string) {
            if (id.includes('node_modules/element-plus') || id.includes('node_modules/@element-plus')) {
              return 'element-plus'
            }
            if (id.includes('node_modules/vue') || id.includes('node_modules/pinia')) {
              return 'vue-vendor'
            }
            return undefined
          }
        }
      }
    },
    // -----------------------------------------------------------------------
    // 单元测试（Vitest）
    // 用于校验纯函数工具（二维码内容拼接、表单配置结构转换），
    // 避免改一处逻辑破坏另一处而无法第一时间发现。
    // -----------------------------------------------------------------------
    test: {
      environment: 'node',
      globals: false,
      include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
      // Vitest 需要 vitest/globals 的类型声明，但我们走显式 import，
      // 所以在 tsconfig 的 types 里添加 vitest/globals 即可
      css: false,
      server: { deps: { inline: ['qrcode'] } }
    }
  }
})
