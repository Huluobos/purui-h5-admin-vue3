/**
 * 浏览器运行环境判定（与设备类型无关，纯函数便于单元测试）
 */

/**
 * 判断是否为无法可靠使用 a.download + blob URL 保存图片的移动端环境。
 * 这些环境统一改为「打开原图，引导长按识别/保存」，避免误报「已保存」。
 *
 * - 微信内置浏览器（含鸿蒙版微信）：通常拦截下载，长按识别二维码才是主路径
 * - iOS / iPadOS：Safari 对 a.download 支持不完整
 * - 鸿蒙 NEXT（ArkWeb）/ 华为设备：blob 下载行为与桌面 Chrome 不一致
 */
export function isLimitedDownloadEnv(
  ua: string = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  maxTouchPoints: number =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { maxTouchPoints?: number }).maxTouchPoints ?? 0
      : 0
): boolean {
  if (!ua) return false
  if (/MicroMessenger/i.test(ua) || /iP(hone|ad|od)/i.test(ua)) return true
  if (/HarmonyOS|OpenHarmony|ArkWeb|HUAWEI/i.test(ua)) return true
  // iPadOS 13+ 的 UA 伪装成 Macintosh，用触点数区分
  return /Macintosh/i.test(ua) && maxTouchPoints > 1
}
