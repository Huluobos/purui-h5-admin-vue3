/** 后台展示用：验光识别结构化结果（与后端 receipt-parser / H5 对齐） */

export interface EyeResult {
  s: number | null
  c: number | null
  a: number | null
  se: number | null
  measurements: Array<{ s: number; c: number; a: number }>
  keratometry: { s: number | null; c: number | null; a: number | null } | null
  pupilSize: number | null
}

export interface ReceiptResult {
  name: string | null
  date: string | null
  time: string | null
  vd: string | null
  right: EyeResult
  left: EyeResult
  pd: number | null
  device: string | null
  confidence: number
}
