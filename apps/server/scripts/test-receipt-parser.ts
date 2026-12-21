import { parseReceipt } from '../src/services/receipt-parser'
import type { OcrResult, OcrWord } from '../src/services/ocr.service'

/**
 * 验光小票解析回归测试
 *
 * 词条内容抄自 资源/验光机小票 下的真实样张（百度 OCR 行级输出形态）。
 * 覆盖：最终版式、远视票、首行与最终行不一致的票。
 */

function linesToOcr(lines: string[]): OcrResult {
  const words: OcrWord[] = lines.map((text, i) => ({
    words: text,
    location: { left: 100, top: i * 30, width: 500, height: 20 },
    probability: 0.95
  }))
  return { words, direction: 0 }
}

const cases: Array<{
  name: string
  lines: string[]
  expect: {
    date: string
    time: string
    receiptNo: string
    deviceSerial: string
    pd: number
    right: { s: number; c: number; a: number; se: number; combined: number | null }
    left: { s: number; c: number; a: number; se: number; combined: number | null }
  }
}> = [
  {
    name: '最终版式 crop.png（2026-12-18 NO.0254）',
    lines: [
      'NAME',
      '2026_12_18     AM 10:01',
      'NO.0254',
      'SN:4796961',
      'REF.DATA',
      'VD: 12.00        CYL: (-)',
      '<R>     S     C     A',
      '- 5.50 - 0.50 55',
      '- 5.50 - 0.50 54',
      '- 5.50 - 0.50 54',
      '- 5.50 - 0.50 54',
      'S.E. - 5.75',
      '<L>     S     C     A',
      '- 5.25 - 1.00 152',
      '- 5.25 - 1.00 152',
      '- 5.25 - 1.00 152',
      '- 5.25 - 1.00 152',
      'S.E. - 5.75',
      'PD: 60.0',
      'KRT.DATA',
      '<R>     D     MM     A',
      'R1  43.75  7.71  174',
      'AVE 44.00  7.68  174',
      'CYL: -0.50 174'
    ],
    expect: {
      date: '2026-12-18',
      time: '10:01',
      receiptNo: '0254',
      deviceSerial: '4796961',
      pd: 60,
      right: { s: -5.5, c: -0.5, a: 54, se: -5.75, combined: 600 },
      left: { s: -5.25, c: -1, a: 152, se: -5.75, combined: 625 }
    }
  },
  {
    name: '远视票（2026-06-03 NO.4218）',
    lines: [
      'NAME',
      '2026_06_03   AM 08:49',
      'NO.4218',
      'SN:4796961',
      'REF.DATA',
      'VD: 12.00   CYL: (-)',
      '<R>  S    C    A',
      '+ 0.25 + 0.25 155',
      '+ 0.25 + 0.25 155',
      '+ 0.25 + 0.25 155',
      '+ 0.25 + 0.25 155',
      'S.E. + 0.25',
      '<L>  S    C    A',
      '+ 0.50 - 0.25 156',
      '+ 0.50 - 0.25 156',
      '+ 0.50 - 0.25 156',
      '+ 0.50 - 0.25 156',
      'S.E. + 0.50',
      'PD: 61.0'
    ],
    expect: {
      date: '2026-06-03',
      time: '08:49',
      receiptNo: '4218',
      deviceSerial: '4796961',
      pd: 61,
      // 远视票不计算联合度数（业务规则：仅近视 S<0 时计算）
      right: { s: 0.25, c: 0.25, a: 155, se: 0.25, combined: null },
      left: { s: 0.5, c: -0.25, a: 156, se: 0.5, combined: null }
    }
  },
  {
    name: '首行测量值与最终行不同（2026-12-21 NO.0543）',
    lines: [
      'NAME',
      '2026_12_21   PM 02:00',
      'NO.0543',
      'SN:4796961',
      'REF.DATA',
      'VD: 12.00   CYL: (-)',
      '<R>  S    C    A',
      '- 3.25 - 2.25 5',
      '- 3.00 - 2.50 4',
      '- 3.00 - 2.50 4',
      '- 3.00 - 2.50 4',
      'S.E. - 4.25',
      '<L>  S    C    A',
      '- 2.00 - 2.75 174',
      '- 2.00 - 2.75 174',
      '- 2.00 - 2.75 174',
      '- 2.00 - 2.75 174',
      'S.E. - 3.50',
      'PD: 65.5'
    ],
    expect: {
      date: '2026-12-21',
      time: '14:00',
      receiptNo: '0543',
      deviceSerial: '4796961',
      pd: 65.5,
      right: { s: -3, c: -2.5, a: 4, se: -4.25, combined: 550 },
      left: { s: -2, c: -2.75, a: 174, se: -3.5, combined: 475 }
    }
  }
]

let failed = 0
for (const item of cases) {
  const outcome = parseReceipt(linesToOcr(item.lines))
  const r = outcome.result
  const checks: Array<[string, unknown, unknown]> = [
    ['date', r.date, item.expect.date],
    ['time', r.time, item.expect.time],
    ['receiptNo', r.receiptNo, item.expect.receiptNo],
    ['deviceSerial', r.deviceSerial, item.expect.deviceSerial],
    ['pd', r.pd, item.expect.pd],
    ['right.s', r.right.s, item.expect.right.s],
    ['right.c', r.right.c, item.expect.right.c],
    ['right.a', r.right.a, item.expect.right.a],
    ['right.se', r.right.se, item.expect.right.se],
    ['right.combinedDegree', r.right.combinedDegree, item.expect.right.combined],
    ['left.s', r.left.s, item.expect.left.s],
    ['left.c', r.left.c, item.expect.left.c],
    ['left.a', r.left.a, item.expect.left.a],
    ['left.se', r.left.se, item.expect.left.se],
    ['left.combinedDegree', r.left.combinedDegree, item.expect.left.combined]
  ]
  const bad = checks.filter(([, actual, expected]) => actual !== expected)
  if (bad.length) {
    failed++
    console.error(`FAIL ${item.name}`)
    for (const [key, actual, expected] of bad) {
      console.error(`  ${key}: got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`)
    }
    console.error(`  missing=${JSON.stringify(outcome.missing)}`)
  } else {
    console.log(`PASS ${item.name}`)
  }
}

if (failed > 0) {
  console.error(`${failed}/${cases.length} cases failed`)
  process.exit(1)
}
console.log(`All ${cases.length} cases passed`)
