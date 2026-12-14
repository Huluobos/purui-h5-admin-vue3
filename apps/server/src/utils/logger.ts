import pino from 'pino'
import { env } from '../config/env'

/**
 * 应用日志
 * - 统一输出 JSON 行，便于 ECS 上接入 journald / 日志服务检索；
 * - 业务代码禁止在日志中输出完整手机号等敏感信息，只记录记录编号与统计值。
 */
export const logger = pino({
  level: env.logLevel,
  base: { service: 'purui-admin-api', env: env.nodeEnv },
  timestamp: pino.stdTimeFunctions.isoTime,
  formatters: {
    level: (label) => ({ level: label })
  }
})
