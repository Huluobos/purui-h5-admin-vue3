import type { OcrResult, OcrWord } from './ocr.service'

/**
 * 电脑验光单解析器
 *
 * 兼容两版式：
 * 1) NIDEK ARK-1（资源）
 *      <R>     S      C      A
 *          + 1.75 - 0.00   0 8
 *          <+ 2.00 - 0.25 73>   ← 代表值（中位）
 *          <+ 1.75 SE>
 *      L.DATA ...
 *      PD 61
 * 2) 本次最终使用版式（资源/验光机小票/…crop.png）
 *      NAME
 *      2026_12_18   AM 10:01
 *      NO.0254
 *      SN:4796961
 *      REF.DATA
 *      VD: 12.00        CYL: (-)
 *      <R>   S     C     A
 *          - 5.50 - 0.50 55
 *          - 5.50 - 0.50 54
 *          - 5.50 - 0.50 54
 *          - 5.50 - 0.50 54   ← 最后一行加粗，机器最终值
 *          S.E. - 5.75
 *      <L> ...
 *      PD: 60.0
 *      KRT.DATA ...
 *
 * 策略：先用 y 坐标把词条聚成“行”，再对每行文本用正则提取数值。
 * 代表值（<...>）优先级最高；无代表值时取最后一行测量值（新版式的加粗行）。
 */

/** 一眼的识别结果 */
export interface EyeResult {
  /** 球镜 S（正/负，单位 D） */
  s: number | null
  /** 柱镜 C（单位 D） */
  c: number | null
  /** 轴位 A（0-180 度） */
  a: number | null
  /** 等效球镜 SE（单位 D） */
  se: number | null
  /** 三行原始测量值 */
  measurements: Array<{ s: number; c: number; a: number }>
  /** 角膜曲率 L.DATA */
  keratometry: { s: number | null; c: number | null; a: number | null } | null
  /** 瞳孔直径 PS（mm） */
  pupilSize: number | null
  /**
   * 联合度数（仅近视时）：近视度数 + 散光度数，单位“度”（D × 100，取整）。
   * 例：S=-5.50 / C=-1.00 → 550 + 100 = 650。远视或无法判定近视时为 null。
   */
  combinedDegree: number | null
}

/** 验光单结构化结果 */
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
  /** 瞳距 PD（mm） */
  pd: number | null
  device: string | null
  /** 该单据所有词条的最低置信度 */
  confidence: number
}

/** 解析后是否满足入库门槛 */
export interface ParseOutcome {
  ok: boolean
  result: ReceiptResult
  /** 缺失的关键字段，用于提示用户重拍 */
  missing: string[]
}

/** 置信度阈值：低于此值前端提示重拍 */
export const CONFIDENCE_THRESHOLD = 0.85

/** 行结构：top 为行中心 y，words 按 x 排序 */
interface OcrLine {
  top: number
  words: OcrWord[]
  text: string
}

/** 把词条按 y 坐标聚成行（容差 14px，覆盖小票常见行距） */
function groupLines(words: OcrWord[]): OcrLine[] {
  const withPos = words.filter((w) => w.location !== undefined)
  if (withPos.length === 0) {
    // 无坐标时：每个词条当作一行（退化处理，仍能解析 PD/日期等）
    return words.map((w) => ({ top: 0, words: [w], text: w.words }))
  }

  const sorted = [...withPos].sort((a, b) => a.location!.top - b.location!.top)
  const lines: OcrLine[] = []
  for (const word of sorted) {
    const centerY = word.location!.top + word.location!.height / 2
    const line = lines.find((l) => Math.abs(l.top - centerY) <= 14)
    if (line) {
      line.words.push(word)
      line.top = (line.top * (line.words.length - 1) + centerY) / line.words.length
    } else {
      lines.push({ top: centerY, words: [word], text: '' })
    }
  }
  for (const line of lines) {
    line.words.sort((a, b) => a.location!.left - b.location!.left)
    line.text = line.words.map((w) => w.words).join(' ')
  }
  return lines.sort((a, b) => a.top - b.top)
}

/** 归一化：全角符号转半角，压缩空白 */
function normalize(text: string): string {
  return text
    .replace(/[＋]/g, '+')
    .replace(/[－—–]/g, '-')
    .replace(/[（）]/g, (m) => (m === '（' ? '(' : ')'))
    .replace(/：/g, ':')
    .replace(/\s+/g, ' ')
    .trim()
}

/** 从行文本里抓第一个数字（可带正负号和小数） */
function firstNumber(text: string): number | null {
  const m = text.match(/([+-]?)\s*(\d+(?:\.\d+)?)/)
  if (!m) return null
  const value = Number(`${m[1]}${m[2]}`)
  return Number.isFinite(value) ? value : null
}

/**
 * 解析一行屈光度数值：匹配
 *   "+ 1.75 - 0.00 0 8" / "<+ 2.00 - 0.25 73>" / "- 5.50 - 0.50 54"
 *   "-3.25-2.25 5" / "-2.00-2.75174"（高精度 OCR 常把三列连写）
 * 返回 s / c / a；轴位是 0-180 的整数，行尾的置信度数字会被忽略。
 */
function parsePowerLine(text: string): { s: number; c: number; a: number } | null {
  const t = normalize(text)
  // 列间空白可有可无：\s* 同时兼容分行词条、连写 "-3.25-2.25" 与轴位粘连 "-2.75174"
  const m = t.match(/([+-])\s*(\d+\.\d{1,2})\s*([+-])\s*(\d+\.\d{1,2})\s*(\d{1,3})(?:\s+\d)?/)
  if (!m) return null
  const s = Number(`${m[1]}${m[2]}`)
  const c = Number(`${m[3]}${m[4]}`)
  const a = Number(m[5])
  if (![s, c, a].every(Number.isFinite) || a > 180) return null
  return { s, c, a }
}

/** 空眼结果 */
function emptyEye(): EyeResult {
  return {
    s: null,
    c: null,
    a: null,
    se: null,
    measurements: [],
    keratometry: null,
    pupilSize: null,
    combinedDegree: null
  }
}

/**
 * 解析一眼区间内的行
 * @param lines 全部行
 * @param startIdx <R> 或 <L> 所在行下标
 * @param endIdx 区间结束下标（不含）
 */
function parseEye(lines: OcrLine[], startIdx: number, endIdx: number): EyeResult {
  const eye = emptyEye()
  const segment = lines.slice(startIdx + 1, endIdx)
  /** 代表值（<+ ...> 行）：旧版式仪器给出的中位结果，优先级最高 */
  let representative: { s: number; c: number; a: number } | null = null

  for (const line of segment) {
    const t = normalize(line.text)

    // 代表值行：<+ 2.00 - 0.25 73> —— 旧版式仪器中位结果
    if (/^<\s*[+-]/.test(t)) {
      // SE 行：<+ 1.75 SE>
      if (/\bS\.?\s*E\.?/i.test(t)) {
        const se = firstNumber(t)
        if (se !== null) eye.se = se
        continue
      }
      const power = parsePowerLine(t.replace(/[<>]/g, ''))
      if (power) {
        representative = power
        if (!eye.measurements.some((m) => m.s === power.s && m.c === power.c && m.a === power.a)) {
          eye.measurements.push(power)
        }
      }
      continue
    }

    // 新版式 S.E. 行："S.E. - 5.75"（不带尖括号）
    // 注意原文是 "S.E."，末尾的 "." 后接空格，不能用 \b 收尾，否则永远匹配不到
    if (/\bS\.?\s*E\.?/i.test(t) && !/^L\.?\s*DATA/i.test(t)) {
      const se = firstNumber(t.replace(/\bS\.?\s*E\.?/i, ''))
      if (se !== null) eye.se = se
      continue
    }

    // L.DATA 之后的第一个数值行是角膜曲率（旧版式）
    if (/^L\.?\s*DATA/i.test(t)) {
      const idx = segment.indexOf(line)
      for (let j = idx + 1; j < segment.length; j++) {
        const k = parsePowerLine(segment[j].text)
        if (k) {
          eye.keratometry = { s: k.s, c: k.c, a: k.a }
          break
        }
      }
      continue
    }

    // PS 瞳孔直径
    if (/^PS\b/i.test(t)) {
      const ps = firstNumber(t.replace(/^PS\b/i, ''))
      if (ps !== null) eye.pupilSize = ps
      continue
    }

    // 普通三行测量（L.DATA / PS 行已在上面 continue，不会走到这里）
    const power = parsePowerLine(t)
    if (power) {
      if (!eye.measurements.some((m) => m.s === power.s && m.c === power.c && m.a === power.a)) {
        eye.measurements.push(power)
      }
    }
  }

  // 最终取值：旧版式优先代表值；新版式无代表值，取最后一行（机器加粗行）
  const final = representative ?? eye.measurements[eye.measurements.length - 1] ?? null
  if (final) {
    eye.s = final.s
    eye.c = final.c
    eye.a = final.a
  }

  // 联合度数：仅近视（S < 0）时 = 近视度数 + 散光度数，单位“度”
  if (eye.s !== null && eye.s < 0) {
    const astigmatism = eye.c === null ? 0 : Math.abs(eye.c)
    eye.combinedDegree = Math.round((Math.abs(eye.s) + astigmatism) * 100)
  }

  return eye
}

/** 解析 AM/PM 时间，转成 24 小时制 HH:mm */
function parseTimeLine(text: string): string | null {
  const t = normalize(text)
  // 高精度 OCR 偶见 "PM 02： 00"（全角冒号由 normalize 转半角，冒号后带空格）
  const meridiem = t.match(/\b(AM|PM)\s*(\d{1,2})\s*:\s*(\d{2})\b/i)
  if (meridiem) {
    let hour = Number(meridiem[2])
    const minute = meridiem[3]
    if (/^PM$/i.test(meridiem[1]) && hour < 12) hour += 12
    if (/^AM$/i.test(meridiem[1]) && hour === 12) hour = 0
    return `${String(hour).padStart(2, '0')}:${minute}`
  }
  const plain = t.match(/\b(\d{1,2})\s*:\s*(\d{2})\b/)
  return plain ? `${plain[1].padStart(2, '0')}:${plain[2]}` : null
}

/**
 * 主解析入口
 */
export function parseReceipt(ocr: OcrResult): ParseOutcome {
  const lines = groupLines(ocr.words)
  const result: ReceiptResult = {
    name: null,
    date: null,
    time: null,
    vd: null,
    receiptNo: null,
    deviceSerial: null,
    right: emptyEye(),
    left: emptyEye(),
    pd: null,
    device: null,
    confidence: 1
  }

  // 置信度只统计“关键数值词条”：屈光度数值行、PD、日期、流水号、序列号。
  // 忽略 KRT/TONO 区数值、S/C/A 表头和手写签名，避免无关区域的模糊词条把整单拖垮。
  const isKeyWord = (word: OcrWord): boolean => {
    const t = normalize(word.words)
    return (
      /[+-]\s*\d+\.\d{1,2}\s+[+-]\s*\d+\.\d{1,2}/.test(t) ||
      /\bPD\b/i.test(t) ||
      /\bNO\s*\.?\s*\d/i.test(t) ||
      /\bSN\s*[:=]?\s*[A-Za-z0-9]{4,}/i.test(t) ||
      /\d{4}[-_/]\d{1,2}[-_/]\d{1,2}/.test(t)
    )
  }
  const pickProbs = (words: OcrWord[]): number[] =>
    words
      .map((w) => w.probability)
      .filter((p): p is number => typeof p === 'number')

  let keyProbs = pickProbs(ocr.words.filter(isKeyWord))
  if (keyProbs.length === 0) {
    // 极端情况：OCR 把字段拆成单字符词条，退化为“所有含数字的词条”
    keyProbs = pickProbs(ocr.words.filter((w) => /\d/.test(w.words)))
  }
  if (keyProbs.length > 0) {
    // 取 10% 分位数而非绝对最小值：单个模糊词条不应直接判定整单需重拍
    const sorted = [...keyProbs].sort((a, b) => a - b)
    const index = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.1))
    result.confidence = sorted[index]
  }

  // 定位 <R> / <L> / PD / 日期 / 设备 / 流水号 / 序列号
  let rightIdx = -1
  let leftIdx = -1
  for (let i = 0; i < lines.length; i++) {
    const t = normalize(lines[i].text)
    // 不要求 <R>/<L> 在行首：高精度 OCR 常把相邻列的字母并进同一行
    // （如 "A <L> C A"），行首锚定会漏掉左眼定位。
    if (rightIdx < 0 && /<\s*R\s*>/i.test(t)) rightIdx = i
    if (leftIdx < 0 && /<\s*L\s*>/i.test(t)) leftIdx = i

    if (!result.pd) {
      // 样张里 PD 常见 60.0 / 65.5 / 68.5，必须保留小数
      const pdm = t.match(/\bPD\b\s*[:=]?\s*(\d{1,3}(?:\.\d{1,2})?)/i)
      if (pdm) result.pd = Number(pdm[1])
    }
    if (!result.date) {
      const dm = t.match(/(\d{4})[-_/](\d{1,2})[-_/](\d{1,2})/)
      if (dm) result.date = `${dm[1]}-${dm[2].padStart(2, '0')}-${dm[3].padStart(2, '0')}`
    }
    if (!result.time) {
      const parsedTime = parseTimeLine(t)
      if (parsedTime) result.time = parsedTime
    }
    if (!result.vd) {
      // 兼容 "VD = 12.00 mm" 与新版 "VD: 12.00"
      const vm = t.match(/\bVD\b\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(mm)?/i)
      if (vm) result.vd = `${vm[1]}mm`
    }
    if (!result.receiptNo) {
      const nm = t.match(/\bNO\.?\s*[:=]?\s*(\d{1,8})\b/i)
      if (nm) result.receiptNo = nm[1]
    }
    if (!result.deviceSerial) {
      const sm = t.match(/\bSN\s*[:=]?\s*([A-Za-z0-9]{4,20})\b/i)
      if (sm) result.deviceSerial = sm[1]
    }
    if (!result.device && /NIDEK|ARK[-–]?\s*\d/i.test(t)) {
      result.device = t
    }
    if (!result.name && /NAME/i.test(t)) {
      const rest = t.replace(/NAME/i, '').replace(/\bM\s*\/\s*F\b/i, '').trim()
      if (rest && !/^\d/.test(rest)) result.name = rest
    }
  }

  if (rightIdx >= 0) {
    result.right = parseEye(lines, rightIdx, leftIdx > rightIdx ? leftIdx : lines.length)
  }
  if (leftIdx >= 0) {
    result.left = parseEye(lines, leftIdx, lines.length)
  }

  // 关键字段校验：左右眼 S 与 PD 至少要有，否则提示重拍
  const missing: string[] = []
  if (result.right.s === null) missing.push('右眼屈光度')
  if (result.left.s === null) missing.push('左眼屈光度')
  if (result.pd === null) missing.push('瞳距 PD')
  if (result.confidence < CONFIDENCE_THRESHOLD) missing.push('图像清晰度')

  return { ok: missing.length === 0, result, missing }
}
