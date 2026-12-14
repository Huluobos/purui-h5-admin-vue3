import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { closePool, pool } from '../src/db/pool'
import { logger } from '../src/utils/logger'

/**
 * 数据库迁移脚本
 * 按文件名顺序执行 sql 目录下未执行过的 .sql 文件，并写入 schema_migrations 记录。
 * 用法：npm run migrate
 */

const SQL_DIR = join(__dirname, '..', 'sql')

async function runMigrations(): Promise<void> {
  await pool.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       version    TEXT PRIMARY KEY,
       applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
     )`
  )

  const files = (await readdir(SQL_DIR)).filter((file) => file.endsWith('.sql')).sort()
  if (files.length === 0) {
    logger.warn({ dir: SQL_DIR }, '未找到任何迁移文件')
    return
  }

  const appliedResult = await pool.query<{ version: string }>('SELECT version FROM schema_migrations')
  const applied = new Set(appliedResult.rows.map((row) => row.version))

  for (const file of files) {
    if (applied.has(file)) {
      logger.info({ file }, '迁移已执行，跳过')
      continue
    }

    const sql = await readFile(join(SQL_DIR, file), 'utf8')
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      await client.query(sql)
      await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file])
      await client.query('COMMIT')
      logger.info({ file }, '迁移执行成功')
    } catch (error) {
      await client.query('ROLLBACK')
      logger.error({ file, err: error }, '迁移执行失败，已回滚')
      throw error
    } finally {
      client.release()
    }
  }
}

runMigrations()
  .then(async () => {
    await closePool()
    logger.info('数据库迁移全部完成')
  })
  .catch(async (error: unknown) => {
    logger.error({ err: error }, '数据库迁移中断')
    await closePool()
    process.exitCode = 1
  })
