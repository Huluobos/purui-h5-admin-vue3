/** 后台展示用：验光识别结构化结果（与后端 receipt-parser / H5 对齐） */

export interface EyeResult {
  s: number | null
  c: number | null
  a: number | null
  se: number | null
  measurements: Array<{ s: number; c: number; a: number }>
  keratometry: { s: number | null; c: number | null; a: number | null } | null
  pupilSize: number | null
  /** 联合度数（仅近视时），单位“度” */
  combinedDegree: number | null
}

export interface ReceiptResult {
  name: string | null
  date: string | null
  time: string | null
  vd: string | null
  /** 机器检查流水号（NO.0254） */
  receiptNo: string | null
  /** 验光仪序列号（SN:4796961） */
  deviceSerial: string | null
  right: EyeResult
  left: EyeResult
  pd: number | null
  device: string | null
  confidence: number
}
