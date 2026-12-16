import { Pool, types, type PoolClient } from 'pg'
import { env } from '../config/env'
import { logger } from '../utils/logger'

/**
 * PostgreSQL 连接池
 * - 生产环境数据库只监听 127.0.0.1，应用与 PG 在同一台 ECS 上；
 * - BIGINT（OID 20）默认会被解析成字符串，这里统一转成 number，
 *   保证统计接口的 total / count 与前端约定的 number 类型一致。
 * - 测试模式（PGLITE_MODE=1）：使用 PGlite（PostgreSQL WASM）包装，
 *   让测试脚本直接用内存数据库跑完整链路，无需启动真实 PostgreSQL。
 */
types.setTypeParser(20, (value: string) => Number(value))

// ===========================================================================
// PGlite 测试模式：process.env.PGLITE_MODE=1 时启用
// ===========================================================================

type QueryResult = {
  rows: unknown[]
  rowCount: number
  command: string
  fields: unknown[]
  oid: number | null
}

interface LiteClient {
  query(sql: string, params?: unknown[]): Promise<QueryResult>
  release(): void
}

/** 统一的 query 接口（兼容真实 pg Pool 与 PGlite 包装），确保 `pool.query<T>(...)` 泛型调用在 strict 模式下合法 */
interface QueryablePool {
  query<T = any>(sql: string, params?: unknown[]): Promise<{ rows: T[]; rowCount: number; command: string; fields: unknown[]; oid: number | null }>
  connect(): Promise<PoolClient> | Promise<LiteClient>
  end(): Promise<void>
  on(event: string, handler: (...args: unknown[]) => void): void
  max: number
}

/** 把 PGlite.query 包装成 pg Pool/PoolClient 的 API 形状 */
function wrapPGlite(pglite: {
  query(sql: string, params?: unknown[]): Promise<unknown[]>
}): QueryablePool {
  async function query(sql: string, params?: unknown[]): Promise<QueryResult> {
    // PGlite 的 query 返回 { rows, fields, command, rowCount, affectedRows }
    const result: any = await pglite.query(sql, params)
    const rows = (result?.rows ?? []) as unknown[]
    const trimmed = sql.trim()
    const command = trimmed.split(/\s+/)[0].toUpperCase()
    return {
      rows,
      rowCount: result?.rowCount ?? rows.length,
      command,
      fields: result?.fields ?? [],
      oid: null
    }
  }
  return {
    query,
    async connect(): Promise<LiteClient> {
      return { query, release() {} }
    },
    async end() {},
    async kill() {},
    async close() {},
    on() {},
    max: 1
  } as QueryablePool
}

// 测试模式下从全局对象取 PGlite 实例（由 scripts/e2e-pglite.mjs 注入）
const isPGliteMode = process.env.PGLITE_MODE === '1' || (globalThis as any).__PGLITE__

const pgliteInstance = (globalThis as any).__PGLITE__
const pool: QueryablePool = (isPGliteMode && pgliteInstance
  ? wrapPGlite(pgliteInstance)
  : new Pool({
      connectionString: env.databaseUrl,
      max: env.dbPoolMax,
      ssl: env.dbSsl ? { rejectUnauthorized: false } : undefined,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30000
    })) as QueryablePool

// 真实 Pool 才需要挂 error 监听
if (pool instanceof Pool) {
  pool.on('error', (error) => {
    logger.error({ err: error }, 'PostgreSQL 连接池发生错误')
  })
}

/** 事务内 handler 可用的最小 client 接口（只暴露 repository 真正用到的方法） */
interface MinimalClient {
  query(sql: string, params?: unknown[]): Promise<{ rows: any[]; rowCount: number }>
  release?(): void
}

/** 在事务中执行一组数据库操作，异常自动回滚
 *  handler 的参数类型由调用方决定（PoolClient / 自定义类型均可），运行时只要求 client 具备 query 方法 */
export async function withTransaction<T>(handler: (client: any) => Promise<T>): Promise<T> {
  if (isPGliteMode) {
    // PGlite 不支持 BEGIN/COMMIT/ROLLBACK，但事务逻辑在单连接内可以串行执行
    try {
      const liteClient: MinimalClient = {
        query: (sql: string, params?: unknown[]) => pool.query(sql, params),
        release: () => {}
      }
      const result = await handler(liteClient)
      return result
    } catch (error) {
      throw error
    }
  }
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await handler(client as MinimalClient)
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
  if (pool && typeof pool.end === 'function') {
    await pool.end()
  }
}

export { pool }
