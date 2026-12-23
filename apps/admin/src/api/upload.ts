import { appConfig } from '@/config'
import { request } from './http'
import { mockApi } from './mock'

/**
 * 自建图片 CDN 上传接口（与 apps/server/src/routes/admin-upload.routes.ts 对齐）
 *   POST /admin/upload/image  multipart/form-data，字段名 file
 * 返回站点内相对路径 /cdn/YYYY/MM/<随机名>.<ext>
 */
export interface UploadImageResult {
  url: string
  filename: string
  size: number
  mimeType: string
}

export function uploadImage(file: File): Promise<UploadImageResult> {
  if (appConfig.useMock) {
    return mockApi.uploadImage(file)
  }
  const formData = new FormData()
  formData.append('file', file)
  return request<UploadImageResult>({
    url: '/admin/upload/image',
    method: 'post',
    data: formData
  })
}
