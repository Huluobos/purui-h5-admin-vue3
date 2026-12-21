/**
 * 二维码生成工具（基于 qrdx，生成纯二维码）
 *
 * 管理端只生成基础的二维码（活动码 / 数据码），不再提供中心 Logo / 文字美化。
 * 如需美化，可在二维码弹窗中点击「去美化」前往第三方工具站。
 */

import type { QRCodeProps } from 'qrdx/core'

/** 二维码渲染边长（高清原始尺寸，下载使用该尺寸） */
export const QR_SIZE = 800

/** 二维码深色，与项目 Element Plus 主题一致 */
const QR_DARK_COLOR = '#1f2937'

/**
 * 组装 qrdx 二维码 props（纯二维码，无中心内容）。
 * 纠错级别固定 H，保证打印/张贴后仍可正常扫码。
 */
export function buildQrCodeProps(data: string): QRCodeProps {
  return {
    value: data,
    size: QR_SIZE,
    level: 'H',
    margin: 2,
    bgColor: '#ffffff',
    fgColor: QR_DARK_COLOR,
    bodyPattern: 'rounded',
    cornerEyePattern: 'extra-rounded',
    cornerEyeDotPattern: 'rounded'
  }
}
