/**
 * 使用 PGlite（PostgreSQL WASM）执行完整端到端链路。
 *
 * 步骤：
 *   1. 启动 PGlite（临时目录持久化）
 *   2. 用 PGlite 直接执行 001 + 002 迁移 SQL
 *   3. seed admin / viewer 账号
 *   4. 把 PGlite 实例挂到 globalThis.__PGLITE__
 *   5. 设置 PGLITE_MODE=1，让 apps/server/src/db/pool.ts 走 PGlite 包装
 *   6. import createApp() 启动 express（8080）
 *   7. 用 HTTP fetch 跑完整 verify 逻辑
 *
 * 运行：
 *   npx tsx scripts/e2e-pglite.ts
 */

import { mkdtempSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

async function main() {
  // ============================================================
  // 1. 启动 PGlite
  // ============================================================
  const { PGlite } = require('@electric-sql/pglite')
  const dataDir = mkdtempSync(join(tmpdir(), 'purui-pglite-'))
  console.log(`[pglite] 临时数据目录: ${dataDir}`)
  const pg: any = new PGlite(dataDir, { loadDataDir: false })
  await pg.waitReady
  console.log('[pglite] ready')

  // 2. 注入全局对象 + 环境变量
  ;(globalThis as any).__PGLITE__ = pg
  process.env.PGLITE_MODE = '1'
  process.env.PORT = '8080'

  // ============================================================
  // 3. 判断错误是否属于可安全跳过
  // ============================================================
  function isSkippableError(err: any, sql: string): boolean {
    const msg = (err?.message || '') + ' ' + (err?.hint || '') + ' ' + JSON.stringify(err)
    if (msg.includes('already exists') || msg.includes('duplicate key') ||
        msg.includes('42710') || msg.includes('42P07') || msg.includes('duplicate')) {
      return true
    }
    if ((msg.includes('does not exist') || msg.includes('42P01')) &&
        (sql.startsWith('COMMENT ON') || sql.startsWith('CREATE INDEX') ||
         sql.startsWith('CREATE UNIQUE INDEX') || sql.startsWith('DROP INDEX') ||
         sql.startsWith('DROP TABLE') || sql.startsWith('DROP COLUMN'))) {
      return true
    }
    return false
  }

  /** 智能分割 SQL：保留 DO $$ ... $$ 匿名块完整，其他按分号分割（分号包含在语句里） */
  function splitSql(sql: string): string[] {
    const result: string[] = []
    let current = ''
    let inAnonBlock = false
    for (let i = 0; i < sql.length; i++) {
      const c = sql[i]
      const next2 = sql.slice(i, i + 2)
      if (next2 === '$$') {
        inAnonBlock = !inAnonBlock
        current += c
        continue
      }
      current += c  // 先把当前字符（包括分号）加进 current
      if (c === ';' && !inAnonBlock) {
        if (current.trim()) result.push(current.trim())
        current = ''
      }
    }
    if (current.trim()) result.push(current.trim())
    return result
  }

  async function runMigration(path: string): Promise<void> {
    console.log(`[migrate] ${path.split('/').pop()} ...`)
    const sql = readFileSync(path, 'utf8')
    const statements = splitSql(sql)
    let ok = 0, skipped = 0
    for (const stmt of statements) {
      const trimmed = stmt.trim()
      // 跳过空语句 或 全是 SQL 注释的语句块（每行以 -- 开头）
      if (!trimmed) continue
      const lines = trimmed.split('\n').filter((l) => l.trim())
      const allComments = lines.length > 0 && lines.every((l) => l.trim().startsWith('--'))
      if (allComments) continue

      try {
        await pg.query(trimmed)
        ok++
      } catch (err: any) {
        if (isSkippableError(err, trimmed)) {
          skipped++
          continue
        }
        console.error(`  [FAIL] ${trimmed.split('\n')[0].slice(0, 100)}`)
        console.error(`         msg=${err?.message ?? JSON.stringify(err)}`)
        throw err
      }
    }
    // schema_migrations 记录（ignore error）
    try {
      await pg.query(
        `CREATE TABLE IF NOT EXISTS schema_migrations (
           version VARCHAR(128) PRIMARY KEY,
           applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`)
      const version = path.split('/').pop()
      if (version) {
        await pg.query(
          'INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING',
          [version])
      }
    } catch {}
    console.log(`         成功=${ok} 跳过=${skipped}`)
  }

  // ============================================================
  // 4. 执行迁移 + seed
  // ============================================================
  const sqlDir = join(import.meta.dirname || __dirname, '..', 'sql')
  if (existsSync(join(sqlDir, '001_schema.sql'))) {
    await runMigration(join(sqlDir, '001_schema.sql'))
  }
  if (existsSync(join(sqlDir, '002_marketing_and_users.sql'))) {
    await runMigration(join(sqlDir, '002_marketing_and_users.sql'))
  }

  // seed
  const { hashPassword } = await import('../src/utils/password.ts')
  const adminHash = await hashPassword('admin123')
  const viewerHash = await hashPassword('viewer123')

  await pg.query(
    `INSERT INTO users (username, password_hash, name, is_active)
     VALUES ($1, $2, $3, TRUE)
     ON CONFLICT (username) DO UPDATE
       SET password_hash = EXCLUDED.password_hash,
           name = EXCLUDED.name,
           deleted_at = NULL,
           updated_at = now()`,
    ['admin', adminHash, '系统管理员']
  )
  await pg.query(
    `INSERT INTO users (username, password_hash, name, is_active)
     VALUES ($1, $2, $3, TRUE)
     ON CONFLICT (username) DO UPDATE
       SET password_hash = EXCLUDED.password_hash,
           name = EXCLUDED.name,
           deleted_at = NULL,
           updated_at = now()`,
    ['viewer', viewerHash, '数据查看员']
  )
  const users: any = await pg.query('SELECT username FROM users ORDER BY id')
  console.log('[seed] 已创建用户:', (users.rows || users).map((u: any) => u.username).join(', '))

  // ============================================================
  // 5. 启动 express
  // ============================================================
  const { createApp } = await import('../src/app.ts')
  const app = createApp()

  const server = app.listen(8080, '127.0.0.1', () => {
    console.log('[express] http://127.0.0.1:8080\n')
  })
  await sleep(500)

  // ============================================================
  // 6. 跑端到端测试
  // ============================================================
  const failures: string[] = []
  let passedCount = 0
  const check = (name: string, cond: unknown, detail?: unknown) => {
    if (cond) { passedCount++; console.log(`PASS  ${name}`); return }
    failures.push(name); console.error(`FAIL  ${name}`, detail === undefined ? '' : detail)
  }

  const call = async (path: string, opts: any = {}) => {
    const headers: Record<string, string> = {}
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`
    const resp = await fetch(`http://127.0.0.1:8080${path}`, {
      method: opts.method ?? 'GET', headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body)
    })
    const text = await resp.text()
    let body: any
    try { body = JSON.parse(text) } catch { body = { code: -1, message: text, data: null } }
    return { status: resp.status, body, text }
  }
  const mobile = () => `139${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`
  const rid = () => `e2e_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`

  try {
    // 健康检查
    const h = await call('/health')
    check('健康检查 code=0', h.body.code === 0 && h.body.data.status === 'ok')

    // 登录
    const login = await call('/admin/auth/login', { method: 'POST', body: { username: 'admin', password: 'admin123' } })
    const token: string = login.body.data?.token
    check('admin 登录成功 role=admin', login.body.code === 0 && login.body.data?.user.role === 'admin')

    const wrong = await call('/admin/auth/login', { method: 'POST', body: { username: 'admin', password: 'wrong' } })
    check('密码错误 40102', wrong.body.code === 40102)

    const anon = await call('/admin/auth/profile')
    check('无 token 返回 401', anon.status === 401)

    // 用户管理
    const ul = await call('/admin/users', { token })
    check('用户列表', ul.body.code === 0)
    check('admin 在列表且 role=admin', ul.body.data?.find((u: any) => u.username === 'admin')?.role === 'admin')

    const su = await call('/admin/users/search?keyword=a', { token })
    check('用户搜索', su.body.code === 0)

    const newU = await call('/admin/users', {
      method: 'POST', token,
      body: { username: `e2e_${Date.now().toString().slice(-6)}`, password: 'testpwd123', name: 'E2E测试' }
    })
    check('新增用户', newU.body.code === 0)
    const newUserId = newU.body.data?.id

    const dupU = await call('/admin/users', {
      method: 'POST', token,
      body: { username: newU.body.data?.username, password: 'xxxxxx', name: '重复' }
    })
    check('重复账号 40902', dupU.body.code === 40902)

    const du = await call(`/admin/users/${newUserId}`, { method: 'DELETE', token })
    check('删除新用户', du.body.code === 0)

    const da = await call('/admin/users/1', { method: 'DELETE', token })
    check('admin 账号不可删 40301', da.body.code === 40301)

    // 营销活动
    const acts = await call('/admin/activities', { token })
    check('活动列表', acts.body.code === 0)

    const act = await call('/admin/activities', {
      method: 'POST', token,
      body: {
        name: `E2E活动_${Date.now().toString().slice(-6)}`,
        userId: '1',
        companyName: 'E2E公司',
        fields: [
          { componentId: 1, isRequired: true },
          { componentId: 3, isRequired: true },
          { componentId: 5, isRequired: false },
          { componentId: 10, isRequired: true }
        ]
      }
    })
    check('创建活动', act.body.code === 0 && act.body.data?.fields?.length === 4, act.body)
    const activityId: string = act.body.data?.id
    const originalUpdatedAt: string = act.body.data?.updatedAt

    // 编辑活动：主表字段替换 + 组件配置整体替换
    const updated = await call(`/admin/activities/${activityId}`, {
      method: 'PUT', token,
      body: {
        name: `E2E活动_已更新`,
        userId: '1',
        companyName: '更新后的公司',
        logoUrl: 'https://xxx.com/new-logo.png',
        fields: [
          { componentId: 2, isRequired: true },
          { componentId: 8, isRequired: true },
          { componentId: 10, isRequired: false }
        ]
      }
    })
    check('编辑活动 code=0', updated.body.code === 0)
    check('编辑后 id 不变', updated.body.data?.id === activityId)
    check('编辑后 name 更新', updated.body.data?.name === 'E2E活动_已更新')
    check('编辑后 companyName 更新', updated.body.data?.companyName === '更新后的公司')
    check('编辑后组件配置替换为 3 项', updated.body.data?.fields?.length === 3)
    check('编辑后组件 2 在首位', updated.body.data?.fields?.[0]?.componentId === 2)
    check('编辑后组件 8 家长性别存在',
      updated.body.data?.fields?.some((f: any) => f.componentId === 8) === true)

    // 再次 GET 详情，确认持久化生效
    const reGet = await call(`/admin/activities/${activityId}`, { token })
    check('GET 详情确认编辑生效', reGet.body.data?.name === 'E2E活动_已更新'
      && reGet.body.data?.fields?.length === 3)

    // 不存在活动编辑返回 40402
    const badEdit = await call('/admin/activities/99999', {
      method: 'PUT', token,
      body: { name: 'x', userId: '1', fields: [{ componentId: 1, isRequired: true }] }
    })
    check('编辑不存在活动 40402', badEdit.body.code === 40402)

    const h5Act = await call(`/entry/activity/${activityId}`)
    check('H5 取活动配置（无登录）', h5Act.body.code === 0 && h5Act.body.data?.id === activityId)
    check('H5 配置与编辑后一致（3 组件）', h5Act.body.data?.fields?.length === 3)
    check('H5 配置含组件 8 家长性别',
      h5Act.body.data?.fields?.some((f: any) => f.componentId === 8) === true)

    const badAct = await call('/entry/activity/99999')
    check('不存在活动 40402', badAct.body.code === 40402)

    // 批量提交
    const pm = mobile(), cm = mobile(), br = rid()
    const batch = await call('/entry/submit-batch', {
      method: 'POST',
      body: {
        activityId: String(activityId), requestId: br, agreePolicy: true,
        persons: [
          { name: '家长E2E', mobile: pm, gender: 1, age: 35, isChild: false },
          { name: '孩子E2E', mobile: cm, gender: 2, age: 8, isChild: true }
        ]
      }
    })
    check('批量提交 2 条', batch.body.code === 0 && batch.body.data?.length === 2, batch.body)
    const pRec = batch.body.data?.find((r: any) => !r.isChild)
    const cRec = batch.body.data?.find((r: any) => r.isChild)
    check('孩子 isChild=true', cRec?.isChild === true)
    check('孩子绑定 parentRecordId', cRec?.parentRecordId === pRec?.recordId)
    check('关联营销活动', pRec?.marketingActivityId === String(activityId))
    check('渠道 qr', pRec?.channel === 'qr')

    // 批次幂等
    const batch2 = await call('/entry/submit-batch', {
      method: 'POST',
      body: {
        activityId: String(activityId), requestId: br, agreePolicy: true,
        persons: [
          { name: '家长E2E', mobile: pm, gender: 1, age: 35, isChild: false },
          { name: '孩子E2E', mobile: cm, gender: 2, age: 8, isChild: true }
        ]
      }
    })
    check('批次幂等返回同记录', batch2.body.data?.[0]?.recordId === pRec?.recordId)

    // 手机号重复
    const dUp = await call('/entry/submit-batch', {
      method: 'POST',
      body: {
        activityId: String(activityId), requestId: rid(), agreePolicy: true,
        persons: [{ name: '重复', mobile: pm, gender: 1, isChild: false }]
      }
    })
    check('批量手机号重复 40901', dUp.body.code === 40901)

    // 无家长
    const nop = await call('/entry/submit-batch', {
      method: 'POST',
      body: {
        activityId: String(activityId), requestId: rid(), agreePolicy: true,
        persons: [{ name: '仅孩子', mobile: mobile(), gender: 1, isChild: true }]
      }
    })
    check('无家长 40001', nop.body.code === 40001)

    // 不存在活动
    const ba = await call('/entry/submit-batch', {
      method: 'POST',
      body: {
        activityId: '99999', requestId: rid(), agreePolicy: true,
        persons: [{ name: '张三', mobile: mobile(), gender: 1, isChild: false }]
      }
    })
    check('不存在活动 40402', ba.body.code === 40402)

    // 单条提交
    const singleM = mobile(), singleR = rid()
    const sub = await call('/entry/submit', {
      method: 'POST',
      body: { name: '单条测试', mobile: singleM, gender: 1, age: 25, channel: 'qr', requestId: singleR, agreePolicy: true }
    })
    const recordId: string = sub.body.data?.recordId
    check('单条提交', sub.body.code === 0 && recordId?.startsWith('REC'))

    const retry = await call('/entry/submit', {
      method: 'POST',
      body: { name: '单条测试', mobile: singleM, gender: 1, channel: 'qr', requestId: singleR, agreePolicy: true }
    })
    check('单条幂等', retry.body.data?.recordId === recordId)

    const dup = await call('/entry/submit', {
      method: 'POST',
      body: { name: '重复', mobile: singleM, gender: 1, channel: 'qr', requestId: rid(), agreePolicy: true }
    })
    check('单条手机号重复 40901', dup.body.code === 40901)

    // 后台列表/详情
    const list = await call('/admin/submissions?page=1&pageSize=5', { token })
    check('提交列表', list.body.code === 0 && list.body.data?.list !== undefined)

    const detail = await call(`/admin/submissions/${recordId}`, { token })
    check('详情', detail.body.code === 0 && detail.body.data?.recordId === recordId)

    const listByAct = await call(`/admin/submissions?activityId=${activityId}&page=1&pageSize=20`, { token })
    check('按活动筛选', listByAct.body.code === 0)
    check('筛选命中批量记录',
      listByAct.body.data?.list?.find((r: any) => r.marketingActivityId === String(activityId)) !== undefined
    )

    const ov = await call('/admin/stats/overview', { token })
    check('看板统计', ov.body.code === 0 && ov.body.data?.total >= 1)

    const ts = await call('/admin/stats/today-scan', { token })
    check('当日扫码', ts.body.code === 0 && ts.body.data?.count >= 1)

    // 删除 + 导出
    const dRec = await call(`/admin/submissions/${recordId}`, { method: 'DELETE', token })
    check('删除记录', dRec.body.code === 0)

    const afterDel = await call(`/admin/submissions/${recordId}`, { token })
    check('删除后详情 40401', afterDel.body.code === 40401)

    const expResp = await fetch('http://127.0.0.1:8080/admin/submissions/export', { headers: { Authorization: `Bearer ${token}` } })
    check('导出 CSV 200', expResp.status === 200)

    // 退出
    const lo = await call('/admin/auth/logout', { method: 'POST', token })
    check('退出登录', lo.body.code === 0)

    const after = await call('/admin/auth/profile', { token })
    check('退出后 token 失效', after.status === 401)

    // 收尾
    server.close()
    await pg.close()

    console.log('\n' + '='.repeat(60))
    if (failures.length > 0) {
      console.error(`未通过: ${failures.length} / ${passedCount}`)
      failures.forEach(n => console.error(` - ${n}`))
      process.exitCode = 1
    } else {
      console.log(`全部通过: ${passedCount} 项 ✅`)
    }
  } catch (err: any) {
    console.error('[FATAL]', err?.message ?? err)
    console.error(err?.stack)
    server.close()
    try { await pg.close() } catch {}
    process.exitCode = 1
  }
}

main()
