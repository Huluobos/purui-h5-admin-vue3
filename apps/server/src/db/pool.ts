import { Pool, types, type PoolClient } from 'pg'
import { env } from '../config/env'
import { logger } from '../utils/logger'

/**
 * PostgreSQL 连接池
 * - 生产环境数据库只监听 127.0.0.1，应用与 PG 在同一台 ECS 上；
 * - BIGINT（OID 20）默认会被解析成字符串，这里统一转成 number，
 *   保证统计接口的 total / count 与前端约定的 number 类型一致。
 */
types.setTypeParser(20, (value: string) => Number(value))

export const pool = new Pool({
  connectionString: env.databaseUrl,
  max: env.dbPoolMax,
  // 本机访问默认关闭 SSL；使用云数据库时按需开启
  ssl: env.dbSsl ? { rejectUnauthorized: false } : undefined,
  // 连接超时，避免数据库不可用时请求长时间挂起
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 30000
})

pool.on('error', (error) => {
  logger.error({ err: error }, 'PostgreSQL 连接池发生错误')
})

/** 在事务中执行一组数据库操作，异常自动回滚 */
export async function withTransaction<T>(handler: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await handler(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

/** 关闭连接池（进程退出前调用） */
export async function closePool(): Promise<void> {
  await pool.end()
}
