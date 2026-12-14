import { createApp } from './app'
import { env } from './config/env'
import { closePool } from './db/pool'
import { logger } from './utils/logger'

/**
 * 接口服务入口
 * - 启动后监听 HOST:PORT（默认 127.0.0.1:8080），由 Nginx 反向代理 /api 前缀的请求；
 * - 收到 SIGTERM / SIGINT 时先停止接收新请求，再关闭数据库连接池。
 */
const app = createApp()

const server = app.listen(env.port, env.host, () => {
  logger.info(
    {
      host: env.host,
      port: env.port,
      nodeEnv: env.nodeEnv,
      timezone: env.appTimezone,
      trendDays: env.trendDays,
      corsOrigins: env.corsOrigins.length > 0 ? env.corsOrigins : '未限制'
    },
    '接口服务已启动'
  )
})

/** 优雅关闭：拒绝新请求 → 等待进行中的请求结束 → 关闭连接池 */
function shutdown(signal: string): void {
  logger.info({ signal }, '收到退出信号，开始优雅关闭')
  server.close((error) => {
    if (error) {
      logger.error({ err: error }, '关闭 HTTP 服务失败')
    }
    closePool()
      .then(() => {
        logger.info('数据库连接池已关闭，进程退出')
        process.exit(error ? 1 : 0)
      })
      .catch((poolError: unknown) => {
        logger.error({ err: poolError }, '关闭数据库连接池失败')
        process.exit(1)
      })
  })

  // 兜底：10 秒内未能正常关闭则强制退出，避免部署时卡住
  setTimeout(() => {
    logger.error('优雅关闭超时，强制退出')
    process.exit(1)
  }, 10_000).unref()
}

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))

// 未捕获异常只记录日志，避免进程静默退出后无法定位
process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, '未处理的 Promise 拒绝')
})
process.on('uncaughtException', (error) => {
  logger.fatal({ err: error }, '未捕获的异常')
  shutdown('uncaughtException')
})
