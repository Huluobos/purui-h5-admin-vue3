/// <reference types="vite/client" />

/**
 * 环境变量类型声明：与 .env.* 文件中的键保持一致，
 * 便于在代码中通过 import.meta.env 获得类型提示与编译期校验。
 */
interface ImportMetaEnv {
  readonly VITE_APP_TITLE: string
  readonly VITE_BASE: string
  readonly VITE_API_BASE: string
  readonly VITE_USE_MOCK: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
