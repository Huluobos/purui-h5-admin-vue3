import { env } from '../src/config/env'
import { closePool, pool } from '../src/db/pool'
import type { AdminRole } from '../src/types/domain'
import { logger } from '../src/utils/logger'
import { hashPassword } from '../src/utils/password'

/**
 * 初始化后台账号
 * 账号与密码来自环境变量（SEED_ADMIN_* / SEED_VIEWER_*），默认与前端模拟账号一致：
 *   admin / admin123（管理员）  viewer / viewer123（查看员）
 * 已存在同名账号时覆盖密码与角色，方便重置；生产环境务必修改默认密码。
 */

/** 演示默认密码，用于启动时提示风险 */
const DEMO_PASSWORDS = new Set(['admin123', 'viewer123'])

async function upsertAccount(input: {
  username: string
  password: string
  name: string
  role: AdminRole
}): Promise<void> {
  const passwordHash = await hashPassword(input.password)
  await pool.query(
    `INSERT INTO admin_users (username, password_hash, name, role, is_active)
     VALUES ($1, $2, $3, $4, TRUE)
     ON CONFLICT (username) DO UPDATE
       SET password_hash = EXCLUDED.password_hash,
           name = EXCLUDED.name,
           role = EXCLUDED.role,
           is_active = TRUE,
           updated_at = now()`,
    [input.username, passwordHash, input.name, input.role]
  )

  logger.info({ username: input.username, role: input.role }, '后台账号已初始化')
  if (DEMO_PASSWORDS.has(input.password)) {
    logger.warn({ username: input.username }, '当前使用演示密码，生产环境请通过环境变量修改')
  }
}

async function seed(): Promise<void> {
  await upsertAccount({
    username: env.seed.adminUsername,
    password: env.seed.adminPassword,
    name: env.seed.adminName,
    role: 'admin'
  })
  await upsertAccount({
    username: env.seed.viewerUsername,
    password: env.seed.viewerPassword,
    name: env.seed.viewerName,
    role: 'viewer'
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
