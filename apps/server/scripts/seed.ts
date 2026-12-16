import { env } from '../src/config/env'
import { closePool, pool } from '../src/db/pool'
import { logger } from '../src/utils/logger'
import { hashPassword } from '../src/utils/password'

/**
 * 初始化后台账号
 * 账号与密码来自环境变量（SEED_ADMIN_* / SEED_VIEWER_*），默认与前端模拟账号一致：
 *   admin / admin123（管理员）  viewer / viewer123（普通用户）
 * 已存在同名账号时覆盖密码与名称，方便重置；生产环境务必修改默认密码。
 *
 * 注意：迁移 002 已把 admin_users 改名为 users，本脚本按 users 表写入。
 */

/** 演示默认密码，用于启动时提示风险 */
const DEMO_PASSWORDS = new Set(['admin123', 'viewer123'])

async function upsertAccount(input: {
  username: string
  password: string
  name: string
}): Promise<void> {
  const passwordHash = await hashPassword(input.password)
  await pool.query(
    `INSERT INTO users (username, password_hash, name, is_active)
     VALUES ($1, $2, $3, TRUE)
     ON CONFLICT (username) DO UPDATE
       SET password_hash = EXCLUDED.password_hash,
           name = EXCLUDED.name,
           is_active = TRUE,
           deleted_at = NULL,
           updated_at = now()`,
    [input.username, passwordHash, input.name]
  )

  logger.info({ username: input.username }, '后台账号已初始化')
  if (DEMO_PASSWORDS.has(input.password)) {
    logger.warn({ username: input.username }, '当前使用演示密码，生产环境请通过环境变量修改')
  }
}

async function seed(): Promise<void> {
  await upsertAccount({
    username: env.seed.adminUsername,
    password: env.seed.adminPassword,
    name: env.seed.adminName
  })
  await upsertAccount({
    username: env.seed.viewerUsername,
    password: env.seed.viewerPassword,
    name: env.seed.viewerName
  })
}

seed()
  .then(async () => {
    await closePool()
    logger.info('后台账号初始化完成')
  })
  .catch(async (error: unknown) => {
    logger.error({ err: error }, '后台账号初始化失败')
    await closePool()
    process.exitCode = 1
  })
