import axios, { type AxiosError, type AxiosRequestConfig } from 'axios'
import { appConfig, STORAGE_KEYS } from '@/config'
import type { ApiResponse } from '@/types/api'
import { read, remove } from '@/utils/storage'
import { API_ERROR_CODES, ApiBusinessError } from './error'

/**
 * axios 实例
 * - 统一超时与 baseURL；
 * - 请求拦截自动携带后台登录令牌；
 * - 响应拦截统一解包 { code, message, data }，与项目1保持一致。
 */
const http = axios.create({
  baseURL: appConfig.apiBase,
  timeout: 20000
})

/** 登录态失效事件：由 App.vue 监听后跳转登录页，避免接口层直接依赖路由 */
export const UNAUTHORIZED_EVENT = 'admin:unauthorized'

/** 统一处理登录失效：清理令牌并通知应用层跳转，HTTP 401 与业务码 40101 共用 */
function notifyUnauthorized(): void {
  remove(STORAGE_KEYS.token)
  window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT))
}

http.interceptors.request.use((config) => {
  const token = read(STORAGE_KEYS.token)
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

http.interceptors.response.use(
  (response) => {
    // 二进制响应（如 CSV 导出）不参与业务码解包
    if (response.config.responseType === 'blob') {
      return response
    }
    const payload = response.data as ApiResponse<unknown>
    // 兼容后端直接返回裸数据的场景
    if (payload && typeof payload.code === 'number' && payload.code !== API_ERROR_CODES.SUCCESS) {
      // 业务层返回未登录错误码时，与 HTTP 401 走同一套清理逻辑
      if (payload.code === API_ERROR_CODES.UNAUTHORIZED) {
        notifyUnauthorized()
      }
      return Promise.reject(new ApiBusinessError(payload.code, payload.message || '请求失败'))
    }
    return response
  },
  (error: AxiosError<{ code?: number; message?: string }>) => {
    const responseCode = error.response?.data?.code
    if (error.response?.status === 401 || responseCode === API_ERROR_CODES.UNAUTHORIZED) {
      notifyUnauthorized()
    }
    const message =
      error.response?.data?.message ||
      (error.code === 'ECONNABORTED' ? '请求超时，请重试' : error.message)
    // 抛出带业务码的异常，页面可按错误码做差异化提示
    return Promise.reject(
      new ApiBusinessError(responseCode ?? API_ERROR_CODES.SERVER_ERROR, message || '网络异常')
    )
  }
)

/**
 * 发起请求并返回业务数据
 * @param config axios 配置
 */
export async function request<T>(config: AxiosRequestConfig): Promise<T> {
  const response = await http.request<ApiResponse<T>>(config)
  return response.data.data
}

/** 去掉空筛选值，避免把空字符串传给后端导致误判 */
export function cleanParams(params: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== '')
  )
}

/** 从 Content-Disposition 中解析文件名（兼容 filename 与 filename* 两种写法） */
function parseFilename(disposition?: string): string {
  if (!disposition) return ''
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition)
  const raw = match?.[1]
  if (!raw) return ''
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

/**
 * 下载文件（CSV 导出等）
 * 后端返回二进制流时，业务码不在响应体中，因此直接返回 Blob 与文件名。
 */
export async function requestBlob(
  config: AxiosRequestConfig
): Promise<{ blob: Blob; filename: string }> {
  const response = await http.request<Blob>({ ...config, responseType: 'blob' })
  return {
    blob: response.data,
    filename: parseFilename(String(response.headers['content-disposition'] ?? ''))
  }
}

export default http
