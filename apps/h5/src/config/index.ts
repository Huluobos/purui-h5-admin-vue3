/**
 * 全局应用配置
 * 所有可变参数统一从环境变量读取，避免在业务代码中出现硬编码。
 */

const env = import.meta.env

export const appConfig = {
  /** 应用标题 */
  title: env.VITE_APP_TITLE || '普瑞 H5',
  /** 品牌 logo（外链，直接引用，无需打包进产物） */
  logo: 'https://cloud-1251007531.bcdn8.com/hfpryk0423/uploads/20260604/c1d04cb28857b683271e424adacfff9b.png',
  /** 接口基础路径 */
  apiBase: env.VITE_API_BASE || '/api',
  /** 是否启用本地模拟数据（无后端时可跑通提交流程） */
  useMock: env.VITE_USE_MOCK === 'true'
} as const
