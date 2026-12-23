/**
 * 全局应用配置
 * 所有可变参数统一从环境变量读取，避免在业务代码中出现硬编码。
 */

const env = import.meta.env

export const appConfig = {
  /** 应用标题 */
  title: env.VITE_APP_TITLE || '普瑞 H5',
  /** 品牌 logo（自建图片 CDN，后台上传接口写入 /opt/purui/uploads） */
  logo: '/cdn/2026/12/default-logo-ccprykyy.webp',
  /** 接口基础路径 */
  apiBase: env.VITE_API_BASE || '/api',
  /** 是否启用本地模拟数据（无后端时可跑通提交流程） */
  useMock: env.VITE_USE_MOCK === 'true'
} as const
