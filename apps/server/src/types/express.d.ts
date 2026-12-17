import type { UserRole } from './domain'

/**
 * Express Request 扩展
 * 通过 requireAuth 中间件之后，后续处理函数可直接读取登录账号信息。
 */
declare global {
  namespace Express {
    interface Request {
      /** 请求链路 ID，同时写入响应头 X-Request-Id，便于日志排查 */
      requestId?: string
      /** 当前登录的后台账号（来自 users 表） */
      admin?: {
        id: string
        username: string
        name: string
        /** admin 账号为管理员（系统管理员），其余为营销人员 */
        role: UserRole
      }
      /** 当前请求使用的会话令牌哈希（退出登录时用于吊销会话） */
      sessionTokenHash?: string
    }
  }
}

export {}
