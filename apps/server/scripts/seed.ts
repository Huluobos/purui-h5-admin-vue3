import { env } from '../src/config/env'
import { closePool, pool } from '../src/db/pool'
import { logger } from '../src/utils/logger'
import { hashPassword } from '../src/utils/password'

/**
 * 初始化后台账号
 *
 * admin 账号：硬编码默认密码 123456，首次 seed 时写入数据库，
 *            后续管理员可以在后台用户管理里修改自己的密码。
 *            不读 .env，不让部署脚本生成随机密码存文件。
 * viewer 账号：通过用户管理界面由 admin 手动创建，seed 脚本不再预置。
 *
 * 已存在同名账号时覆盖密码为默认值，方便重置。
 */

/** admin 默认密码（硬编码，不走 .env，部署脚本不生成） */
const ADMIN_DEFAULT_PASSWORD = '123456'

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
}

async function seed(): Promise<void> {
  await upsertAccount({
    username: env.seed.adminUsername,
    password: ADMIN_DEFAULT_PASSWORD,
    name: env.seed.adminName
  })
  // viewer 账号不再预置，由 admin 在用户管理界面手动创建（默认密码 123456）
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
