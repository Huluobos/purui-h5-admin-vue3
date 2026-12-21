/**
 * 验光单识别相关类型（与后端 receipt-parser.ts / ocr.repository.ts 对齐）
 */

/** 一眼的屈光度结果 */
export interface EyeResult {
  /** 球镜 S（D） */
  s: number | null
  /** 柱镜 C（D） */
  c: number | null
  /** 轴位 A（度） */
  a: number | null
  /** 等效球镜 SE（D） */
  se: number | null
  /** 三行原始测量值 */
  measurements: Array<{ s: number; c: number; a: number }>
  /** 角膜曲率 L.DATA */
  keratometry: { s: number | null; c: number | null; a: number | null } | null
  /** 瞳孔直径 PS（mm） */
  pupilSize: number | null
  /**
   * 联合度数（仅近视时）：近视度数 + 散光度数，单位“度”。
   * 例：S=-5.50 / C=-1.00 → 650。
   */
  combinedDegree: number | null
}

/** 结构化验光结果 */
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

/** 识别接口返回（成功或部分识别都返回，失败字段以 missing 标记） */
export interface RecognizeResult {
  id: number
  entryId: number
  recordId: string
  status: 'success' | 'need_review'
  result: ReceiptResult
  /** 未识别出的关键字段列表，仅 need_review 时有 */
  missing?: string[]
  confidence: number | null
  imageName: string
  createdAt: string
}

/** 历史/最新一条记录（后端 OcrResultRecord） */
export interface OcrResultRecord extends RecognizeResult {}
