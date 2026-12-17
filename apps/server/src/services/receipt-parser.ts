import type { OcrResult, OcrWord } from './ocr.service'

/**
 * NIDEK ARK-1 电脑验光单解析器
 *
 * 版式（见资源/机打票.webp）：
 *   <R>     S      C      A
 *       + 1.75 - 0.00   0   8      ← 三行测量
 *       + 2.00 - 0.25  67   8
 *       + 2.00 - 0.50  73   9
 *       <+ 2.00 - 0.25 73>         ← 代表值（中位）
 *       <+ 1.75 SE>                 ← 等效球镜
 *   L.DATA
 *       + 1.75 - 0.25 134          ← 角膜曲率
 *   PS  6.0                         ← 瞳孔直径
 *   <L> ... 同上
 *   PD 61                           ← 瞳距
 *
 * 策略：先用 y 坐标把词条聚成"行"，再对每行文本用正则提取数值。
 * 相比纯 x 列对齐，对轻微倾斜/拍摄角度更稳；x 坐标仅在同行数值歧义时兜底。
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
}

/** 验光单结构化结果 */
export interface ReceiptResult {
  name: string | null
  date: string | null
  time: string | null
  vd: string | null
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
 * 解析一行屈光度数值：匹配 "+ 1.75 - 0.00 0 8" / "<+ 2.00 - 0.25 73>"
 * 返回 s / c / a；轴位是 0-180 的整数，行尾的 8/9 是置信度标记，会被忽略。
 */
function parsePowerLine(text: string): { s: number; c: number; a: number } | null {
  const t = normalize(text)
  // S 与 C 必带符号与两位小数；A 是 0-180 整数；行尾可有 1 位置信度数字
  const m = t.match(/([+-])\s*(\d+\.\d{1,2})\s+([+-])\s*(\d+\.\d{1,2})\s+(\d{1,3})(?:\s+\d)?/)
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
    pupilSize: null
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
  /** 代表值（<+ ...> 行）：仪器给出的中位结果，优先级最高 */
  let representative: { s: number; c: number; a: number } | null = null

  for (const line of segment) {
    const t = normalize(line.text)

    // 代表值行：<+ 2.00 - 0.25 73> —— 仪器中位结果，最终取值优先用它
    if (/^<\s*[+-]/.test(t)) {
      // SE 行：<+ 1.75 SE>
      if (/\bSE\b/i.test(t)) {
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

    // L.DATA 之后的第一个数值行是角膜曲率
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

  // 最终取值：优先代表值（仪器中位），否则退回第一行测量值
  const final = representative ?? eye.measurements[0] ?? null
  if (final) {
    eye.s = final.s
    eye.c = final.c
    eye.a = final.a
  }

  return eye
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
    right: emptyEye(),
    left: emptyEye(),
    pd: null,
    device: null,
    confidence: 1
  }

  // 置信度：只统计"关键数值词条"（含数字且长度≥2），忽略 S/C/A/<R> 等单字母表头/标记，
  // 否则一个模糊的字母表头（如本票 c=0.52）会把整单置信度拖垮导致误判重拍。
  const keyProbs = ocr.words
    .filter((w) => /\d/.test(w.words) && w.words.replace(/\D/g, '').length >= 1)
    .map((w) => w.probability)
    .filter((p): p is number => typeof p === 'number')
  result.confidence = keyProbs.length ? Math.min(...keyProbs) : 1

  // 定位 <R> / <L> / PD / 日期 / 设备
  let rightIdx = -1
  let leftIdx = -1
  for (let i = 0; i < lines.length; i++) {
    const t = normalize(lines[i].text)
    if (rightIdx < 0 && /^<\s*R\s*>/i.test(t)) rightIdx = i
    if (leftIdx < 0 && /^<\s*L\s*>/i.test(t)) leftIdx = i

    if (!result.pd) {
      const pdm = t.match(/\bPD\b\s*[:=]?\s*(\d{1,3})/i)
      if (pdm) result.pd = Number(pdm[1])
    }
    if (!result.date) {
      const dm = t.match(/(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})/)
      if (dm) result.date = `${dm[1]}-${dm[2].padStart(2, '0')}-${dm[3].padStart(2, '0')}`
    }
    if (!result.time) {
      const tm = t.match(/\b(\d{1,2}):(\d{2})\b/)
      if (tm) result.time = `${tm[1].padStart(2, '0')}:${tm[2]}`
    }
    if (!result.vd) {
      const vm = t.match(/VD\s*=\s*(\d+(?:\.\d+)?)\s*mm/i)
      if (vm) result.vd = `${vm[1]}mm`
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
