import type { Request } from 'express'

/** 请求元信息（来源 IP 与 UA，用于审计与风控） */
export interface RequestMeta {
  ip: string
  userAgent: string
}

/** IPv4 映射地址（::ffff:127.0.0.1）统一转成普通 IPv4，便于日志阅读与统计 */
function normalizeIp(ip: string): string {
  if (ip.startsWith('::ffff:')) return ip.slice('::ffff:'.length)
  return ip
}

/** 从请求中提取来源 IP 与 UA（UA 截断到 512 字符，与建表字段一致） */
export function getRequestMeta(req: Request): RequestMeta {
  return {
    ip: normalizeIp(req.ip ?? ''),
    userAgent: String(req.headers['user-agent'] ?? '').slice(0, 512)
  }
}
