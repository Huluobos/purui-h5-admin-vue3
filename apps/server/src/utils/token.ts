import { createHash, randomBytes } from 'node:crypto'

/**
 * 后台会话令牌工具
 * 服务端只保存令牌的 SHA-256 哈希：
 * - 数据库泄露也无法直接复用令牌；
 * - 退出登录时按哈希吊销会话。
 */

/** 生成 64 位十六进制令牌（32 字节随机数） */
export function createSessionToken(): string {
  return randomBytes(32).toString('hex')
}

/** 计算令牌哈希，作为 admin_sessions.token_hash 的存储值 */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}
