/**
 * rem 适配
 *
 * 方案说明：
 * - 以设计稿宽度 375px 为基准，根字号 = 布局宽度 / 10，即 1rem = 37.5px；
 * 配合 postcss-pxtorem（rootValue: 37.5）实现「写 px、跑 rem」。
 * - 布局宽度取 min(视口宽度, 640)：手机竖屏正常等比放大；
 *   横屏、折叠屏展开、平板等大宽度场景下内容不会被拉伸到失真，超出部分由 #app 居中留白。
 * - 单独维护 --vh 变量，替代 100vh 规避 iOS 地址栏收缩导致的高度跳动。
 */

/** 设计稿宽度 */
const DESIGN_WIDTH = 375
/** 最大布局宽度（超过后不再放大，保证横屏/折叠屏可读性） */
const MAX_LAYOUT_WIDTH = 640

let lastWidth = 0
let frameId = 0

/** 更新 --vh，供需要满屏的容器使用 */
function updateViewportUnit(): void {
  document.documentElement.style.setProperty('--vh', `${window.innerHeight / 100}px`)
}

/**
 * 计算并应用根字号
 * @param force 强制重算（首次初始化时使用）
 */
function applyRootFontSize(force = false): void {
  const docEl = document.documentElement
  const width = docEl.clientWidth || window.innerWidth || DESIGN_WIDTH

  // 宽度未变化时只更新 --vh：iOS 弹出键盘也会触发 resize，
  // 若此时重算根字号会导致页面整体缩放抖动
  if (!force && width === lastWidth) {
    updateViewportUnit()
    return
  }
  lastWidth = width

  const layoutWidth = Math.min(width, MAX_LAYOUT_WIDTH)
  docEl.style.fontSize = `${layoutWidth / 10}px`
  // 记录当前朝向，方便样式做横屏/竖屏差异化处理
  docEl.dataset.orientation = width >= window.innerHeight ? 'landscape' : 'portrait'
  updateViewportUnit()
}

/** 用 rAF 合并高频 resize 回调，避免折叠屏展开过程中反复重排 */
function scheduleUpdate(): void {
  if (frameId) return
  frameId = requestAnimationFrame(() => {
    frameId = 0
    applyRootFontSize()
  })
}

/**
 * 启动 rem 适配，返回清理函数
 * 监听 resize / orientationchange 以覆盖：横竖屏切换、安卓分屏、折叠屏展开与折叠
 */
export function setupRemAdapter(): () => void {
  applyRootFontSize(true)

  window.addEventListener('resize', scheduleUpdate)
  window.addEventListener('orientationchange', scheduleUpdate)
  // visualViewport 能捕获部分安卓机型的地址栏变化，缺失时自动跳过
  window.visualViewport?.addEventListener('resize', scheduleUpdate)

  return () => {
    window.removeEventListener('resize', scheduleUpdate)
    window.removeEventListener('orientationchange', scheduleUpdate)
    window.visualViewport?.removeEventListener('resize', scheduleUpdate)
  }
}

/** 获取当前 1rem 对应的像素值，用于自适应自检展示 */
export function getRootFontSize(): number {
  return parseFloat(getComputedStyle(document.documentElement).fontSize) || DESIGN_WIDTH / 10
}
