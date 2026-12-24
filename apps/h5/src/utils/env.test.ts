import { describe, expect, it } from 'vitest'
import { isLimitedDownloadEnv } from './env'

describe('isLimitedDownloadEnv（下载能力判定）', () => {
  it('微信内置浏览器（含鸿蒙版微信）走长按保存', () => {
    expect(
      isLimitedDownloadEnv(
        'Mozilla/5.0 (Linux; OpenHarmony 5.0; ArkWeb) AppleWebKit/537.36 MicroMessenger/8.0.14'
      )
    ).toBe(true)
  })

  it('鸿蒙 NEXT / ArkWeb / 华为设备走长按保存', () => {
    expect(
      isLimitedDownloadEnv(
        'Mozilla/5.0 (Linux; OpenHarmony 5.0; HarmonyOS 5.0; ArkWeb) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36'
      )
    ).toBe(true)
    expect(
      isLimitedDownloadEnv('Mozilla/5.0 (Linux; Android 12; HUAWEI ALN-AL00; HarmonyOS) Chrome/110.0.0.0')
    ).toBe(true)
  })

  it('iOS / iPadOS 走长按保存', () => {
    expect(isLimitedDownloadEnv('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)')).toBe(true)
    expect(isLimitedDownloadEnv('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe(true)
  })

  it('普通 Android 与桌面浏览器允许使用 a.download', () => {
    expect(
      isLimitedDownloadEnv('Mozilla/5.0 (Linux; Android 13; Pixel 7) Chrome/120.0.0.0 Mobile Safari/537.36')
    ).toBe(false)
    expect(
      isLimitedDownloadEnv('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)
    ).toBe(false)
  })
})
