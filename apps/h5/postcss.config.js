/**
 * PostCSS 配置：px -> rem 自动换算
 *
 * 设计规范：设计稿宽度 375px，1rem = 37.5px（= 设计稿宽度 / 10）。
 * 运行时由 src/utils/flexible.ts 动态设置根字号，实现等比缩放；
 * 单个超过 1px 的值自动转 rem，1px 边框保持不变（minPixelValue: 1），避免变细/消失。
 */
export default {
  plugins: {
    'postcss-pxtorem': {
      rootValue: 37.5,
      unitPrecision: 5,
      propList: ['*'],
      // 媒体查询里的 px 不转换：横屏/折叠屏断点需要保持物理像素语义
      mediaQuery: false,
      // 1px 及以下不转换，保证细线在低端安卓机上仍可见
      minPixelValue: 1,
      // 类名包含 ignore-px 的元素不参与换算（个别需要固定像素的场景）
      selectorBlackList: ['ignore-px']
    }
  }
}
