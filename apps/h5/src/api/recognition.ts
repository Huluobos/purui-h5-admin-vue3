import type {
  EyeResult,
  OcrResultRecord,
  RecognizeResult
} from '@/types/recognition'
import { request } from './http'

export type { EyeResult, OcrResultRecord, RecognizeResult }

/**
 * H5 验光单识别接口
 * VITE_USE_MOCK=true 时可在 mock.ts 里补 mock 数据，此处直连后端。
 */

/** 上传验光单图片（同步等待结果，服务端约 1-3 秒返回） */
export async function recognizeReceipt(payload: {
  accessToken: string
  image: string
  imageName?: string
}): Promise<RecognizeResult> {
  return request<RecognizeResult>({
    url: '/entry/recognition/recognize',
    method: 'POST',
    data: payload,
    timeout: 60000
  })
}

/** 查询最近一次识别结果 */
export async function fetchLatestRecognition(accessToken: string): Promise<OcrResultRecord | null> {
  return request<OcrResultRecord | null>({
    url: '/entry/recognition/latest',
    method: 'GET',
    params: { accessToken }
  })
}

/** 查询全部识别历史 */
export async function fetchRecognitionHistory(accessToken: string): Promise<OcrResultRecord[]> {
  return request<OcrResultRecord[]>({
    url: '/entry/recognition/history',
    method: 'GET',
    params: { accessToken }
  })
}

/**
 * 把用户选择的图片压缩到指定最长边以内并转成 base64（不含前缀）。
 * 验光单小票字小、行距密，且实物照片里小票只占画面一部分，
 * 因此最长边提到 2400px、JPEG 质量 0.9，给百度 OCR 留足细节；
 * 实测压缩后通常 500KB-1.5MB，仍在服务端 4MB 限制内。
 */
export function compressImageToBase64(file: File, maxEdge = 2400, quality = 0.9): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('图片读取失败'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('图片解析失败'))
      img.onload = () => {
        let { width, height } = img
        if (width > maxEdge || height > maxEdge) {
          const ratio = Math.min(maxEdge / width, maxEdge / height)
          width = Math.round(width * ratio)
          height = Math.round(height * ratio)
        }
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          reject(new Error('浏览器不支持图片处理'))
          return
        }
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, width, height)
        ctx.drawImage(img, 0, 0, width, height)
        try {
          // 老款 iOS / 低内存 Android 在 canvas 超限或内存不足时会返回 'data:,' 或直接抛异常
          const dataUrl = canvas.toDataURL('image/jpeg', quality)
          const comma = dataUrl.indexOf(',')
          if (comma <= 0 || dataUrl.length <= comma + 1) {
            reject(new Error('图片处理失败，请重新拍摄或选择较小的图片'))
            return
          }
          resolve(dataUrl.slice(comma + 1))
        } catch {
          reject(new Error('图片内存不足或格式不支持，请重新拍摄或选择图片'))
        }
      }
      img.src = reader.result as string
    }
    reader.readAsDataURL(file)
  })
}
