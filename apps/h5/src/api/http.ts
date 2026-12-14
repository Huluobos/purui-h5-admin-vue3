import axios, { type AxiosError, type AxiosRequestConfig } from 'axios'
import { appConfig } from '@/config'
import type { ApiResponse } from '@/types/api'
import { ApiError } from './error'

/**
 * axios 实例
 * - 统一超时与 baseURL；
 * - 响应拦截统一解包 { code, message, data }，非 0 业务码以 ApiError 抛出。
 */
const http = axios.create({
  baseURL: appConfig.apiBase,
  timeout: 15000
})

http.interceptors.response.use(
  (response) => {
    const payload = response.data as ApiResponse<unknown>
    // 业务错误：保留错误码，交由页面按 code 做差异化提示
    if (payload && typeof payload.code === 'number' && payload.code !== 0) {
      throw new ApiError(payload.code, payload.message || '请求失败')
    }
    return response
  },
  (error: AxiosError<{ code?: number; message?: string }>) => {
    // 后端以非 2xx 状态码返回业务错误时，同样保留错误码
    if (error.response?.data?.code) {
      throw new ApiError(error.response.data.code, error.response.data.message || '请求失败')
    }
    const message =
      error.response?.data?.message ||
      (error.code === 'ECONNABORTED' ? '请求超时，请重试' : error.message)
    return Promise.reject(new Error(message || '网络异常'))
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
