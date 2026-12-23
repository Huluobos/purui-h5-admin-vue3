import 'dotenv/config'
import { z } from 'zod'

/**
 * 环境变量解析与校验
 * - 所有可变配置集中在此，业务代码不直接读取 process.env；
 * - 启动期校验失败立即退出，避免带着错误配置运行。
 */

/** 把 "true" / "false" 字符串转成布尔值 */
const booleanFromString = z.enum(['true', 'false']).transform((value) => value === 'true')

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  // 监听地址：默认仅本机，生产由 Nginx 反向代理对外，避免接口端口直接暴露公网
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  TRUST_PROXY: z.string().default('1'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL 未配置'),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  DB_SSL: booleanFromString.default('false'),
  CORS_ORIGINS: z.string().default(''),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(12),
  APP_TIMEZONE: z.string().default('Asia/Shanghai'),
  TREND_DAYS: z.coerce.number().int().min(1).max(90).default(14),
  LOG_LEVEL: z
    .enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent'])
    .default('info'),
  SEED_ADMIN_USERNAME: z.string().default('admin'),
  SEED_ADMIN_NAME: z.string().default('系统管理员'),
  // 百度智能云 OCR：通用文字识别（标准含位置版）
  // 不设为必填：避免未使用 OCR 的环境（如本地 seed/verify）启动即失败；
  // 真正调用 OCR 时在 ocr.service 里校验并给出明确错误。
  BAIDU_OCR_API_KEY: z.string().default(''),
  BAIDU_OCR_SECRET_KEY: z.string().default(''),
  // 自建图片 CDN：本地存储目录（相对路径按工作目录解析）与单张体积上限
  UPLOAD_DIR: z.string().default('uploads'),
  UPLOAD_MAX_BYTES: z.coerce.number().int().min(1024).max(10 * 1024 * 1024).default(2 * 1024 * 1024)
})

const parsed = envSchema.safeParse(process.env)

if (!parsed.success) {
  // logger 尚未初始化，直接用 console 输出，保证配置错误一定能被看到
  const details = parsed.error.issues
    .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
    .join('; ')
  console.error(`[env] 环境变量校验失败：${details}`)
  process.exit(1)
}

/**
 * 解析 Express 的 trust proxy 配置
 * - 数字：信任前 N 层代理；
 * - true / false：完全信任或完全不信任；
 * - 其他字符串：按 IP 网段列表处理。
 */
function parseTrustProxy(value: string): boolean | number | string {
  if (value === 'true') return true
  if (value === 'false' || value === '') return false
  const proxyHops = Number(value)
  return Number.isInteger(proxyHops) ? proxyHops : value
}

const raw = parsed.data

// 校验时区名称合法，避免启动后统计 SQL 才报错
try {
  new Intl.DateTimeFormat('en-US', { timeZone: raw.APP_TIMEZONE })
} catch {
  console.error(`[env] APP_TIMEZONE 不是合法时区：${raw.APP_TIMEZONE}`)
  process.exit(1)
}

/** 跨域来源白名单（为空表示不限制来源，适合同域反向代理部署） */
function parseCorsOrigins(value: string): string[] {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

export const env = {
  nodeEnv: raw.NODE_ENV,
  host: raw.HOST,
  port: raw.PORT,
  trustProxy: parseTrustProxy(raw.TRUST_PROXY),
  databaseUrl: raw.DATABASE_URL,
  dbPoolMax: raw.DB_POOL_MAX,
  dbSsl: raw.DB_SSL,
  corsOrigins: parseCorsOrigins(raw.CORS_ORIGINS),
  sessionTtlHours: raw.SESSION_TTL_HOURS,
  appTimezone: raw.APP_TIMEZONE,
  trendDays: raw.TREND_DAYS,
  logLevel: raw.LOG_LEVEL,
  /** 初始化后台 admin 账号使用，仅在 npm run seed 时读取（密码硬编码为 123456） */
  seed: {
    adminUsername: raw.SEED_ADMIN_USERNAME,
    adminName: raw.SEED_ADMIN_NAME
  },
  /** 百度智能云 OCR 凭证 */
  baiduOcr: {
    apiKey: raw.BAIDU_OCR_API_KEY,
    secretKey: raw.BAIDU_OCR_SECRET_KEY
  },
  /** 自建图片 CDN 本地目录与单张上限 */
  uploadDir: raw.UPLOAD_DIR,
  uploadMaxBytes: raw.UPLOAD_MAX_BYTES
} as const
