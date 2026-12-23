/**
 * 端到端验证脚本（更新版）
 *
 * 覆盖需求中的核心链路：
 *   旧链路：健康检查、单条提交、幂等、手机号重复、登录、列表、看板、删除权限
 *   新链路：用户管理（列表/搜索/新增/删除）、营销活动（创建/列表/详情）、
 *           H5 按 activityId 取配置、批量提交（家长+孩子绑定 parent_entry_id）
 *
 * 用法：
 *   1. 先执行 npm run migrate && npm run seed
 *   2. 启动服务 npm run dev（或 npm run build && npm start）
 *   3. 另开终端执行 npm run verify
 *   可通过 VERIFY_BASE_URL 指定接口地址，默认 http://127.0.0.1:8080
 */

const BASE_URL = process.env.VERIFY_BASE_URL ?? 'http://127.0.0.1:8080'

/** 验证使用的后台账号 */
const ADMIN_USERNAME = process.env.VERIFY_ADMIN_USERNAME ?? 'admin'
const ADMIN_PASSWORD = process.env.VERIFY_ADMIN_PASSWORD ?? 'admin123'

/** 统一响应体 */
interface ApiEnvelope<T> {
  code: number
  message: string
  data: T
}

/** 接口调用结果 */
interface ApiResult<T> {
  status: number
  body: ApiEnvelope<T>
  text: string
  headers: Headers
}

interface CallOptions {
  method?: 'GET' | 'POST' | 'DELETE'
  body?: unknown
  token?: string
}

/** 发起 JSON 请求 */
async function call<T>(path: string, options: CallOptions = {}): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {}
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'
  if (options.token) headers.Authorization = `Bearer ${options.token}`

  const response = await fetch(`${BASE_URL}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body)
  })
  const text = await response.text()
  let body: ApiEnvelope<T>
  try {
    body = JSON.parse(text) as ApiEnvelope<T>
  } catch {
    body = { code: -1, message: text, data: null as T }
  }
  return { status: response.status, body, text, headers: response.headers }
}

/** 发起原始请求（导出接口返回二进制） */
async function callRaw(
  path: string,
  options: CallOptions = {}
): Promise<{ status: number; text: string; bytes: Uint8Array; headers: Headers }> {
  const headers: Record<string, string> = {}
  if (options.token) headers.Authorization = `Bearer ${options.token}`
  const response = await fetch(`${BASE_URL}${path}`, {
    method: options.method ?? 'GET',
    headers
  })
  const bytes = new Uint8Array(await response.arrayBuffer())
  const text = new TextDecoder('utf-8').decode(bytes)
  return { status: response.status, text, bytes, headers: response.headers }
}

const failures: string[] = []
let passedCount = 0

/** 断言：失败时记录并继续，最后统一汇总 */
function check(name: string, condition: boolean, detail?: unknown): void {
  if (condition) {
    passedCount += 1
    console.log(`PASS  ${name}`)
    return
  }
  failures.push(name)
  console.error(`FAIL  ${name}`, detail === undefined ? '' : detail)
}

/** 生成测试手机号（避免冲突）
 * Date.now() 毫秒级精度，同一毫秒内多次调用会撞号，
 * 所以加 Math.random() 的后 4 位拼成 8 位后缀。
 */
function createTestMobile(): string {
  const ts = String(Date.now()).slice(-4)
  const rand = Math.random().toString().slice(2, 6)
  return `139${ts}${rand}`
}

/** 生成唯一幂等键 */
function createRequestId(): string {
  return `verify_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

async function main(): Promise<void> {
  console.log(`接口地址：${BASE_URL}\n`)

  // ================================================================
  // 1. 健康检查
  // ================================================================
  const health = await call<{ status: string }>('/health')
  check('健康检查返回 code=0', health.body.code === 0 && health.body.data.status === 'ok')

  // ================================================================
  // 2. 登录
  // ================================================================
  const login = await call<{ token: string; user: { id: string; username: string; role: string } }>(
    '/admin/auth/login',
    { method: 'POST', body: { username: ADMIN_USERNAME, password: ADMIN_PASSWORD } }
  )
  let token = login.body.data?.token ?? ''
  check('admin 登录成功，role=admin', login.body.code === 0 && login.body.data?.user.role === 'admin')

  const wrongPwd = await call('/admin/auth/login', {
    method: 'POST',
    body: { username: ADMIN_USERNAME, password: 'wrong' }
  })
  check('密码错误返回 40102', wrongPwd.body.code === 40102)

  const profile = await call<{ username: string }>('/admin/auth/profile', { token })
  check('携带 token 可获取 profile', profile.body.code === 0 && profile.body.data?.username === 'admin')

  const anonProfile = await call('/admin/auth/profile')
  check('无 token 访问返回 401', anonProfile.status === 401)

  // ================================================================
  // 3. 用户管理：列表 / 搜索 / 新增 / 删除
  // ================================================================
  const userList = await call<any[]>('/admin/users', { token })
  check('用户列表返回 code=0', userList.body.code === 0 && Array.isArray(userList.body.data))
  const adminUser = userList.body.data?.find((u) => u.username === 'admin')
  check('admin 账号在列表中且 role=admin', adminUser?.role === 'admin')

  // 模糊搜索
  const userSearch = await call<any[]>('/admin/users/search?keyword=a', { token })
  check('用户搜索返回 code=0', userSearch.body.code === 0)

  // 新增测试用户
  const newUsername = `testuser_${Date.now().toString().slice(-6)}`
  const newUser = await call<any>('/admin/users', {
    method: 'POST',
    token,
    body: { username: newUsername, password: 'testpwd123', name: '测试用户' }
  })
  check('新增营销人员成功', newUser.body.code === 0 && newUser.body.data?.username === newUsername)
  const newUserId = newUser.body.data?.id

  // 重复账号
  const dupUser = await call('/admin/users', {
    method: 'POST',
    token,
    body: { username: newUsername, password: 'testpwd123', name: '测试用户2' }
  })
  check('重复账号返回 40902', dupUser.body.code === 40902)

  // 删除新用户
  const delUser = await call(`/admin/users/${newUserId}`, { method: 'DELETE', token })
  check('删除营销人员成功', delUser.body.code === 0)

  // admin 账号不可删除
  const delAdmin = await call('/admin/users/1', { method: 'DELETE', token })
  check('admin 账号删除被拒（40301）', delAdmin.body.code === 40301)

  // ---- 修改 admin 密码 ----
  const NEW_ADMIN_PASSWORD = 'admin_new_1234'
  const changePwd = await call('/admin/users/1/password', {
    method: 'POST',
    token,
    body: { newPassword: NEW_ADMIN_PASSWORD }
  })
  check('修改 admin 密码成功', changePwd.body.code === 0)

  // 修改密码后原会话应失效（所有会话被吊销）
  const profileAfterChangePwd = await call('/admin/auth/profile', { token })
  check('改密后原 token 失效', profileAfterChangePwd.status === 401)

  // 用新密码重新登录
  const loginWithNewPwd = await call<{ token: string }>('/admin/auth/login', {
    method: 'POST',
    body: { username: ADMIN_USERNAME, password: NEW_ADMIN_PASSWORD }
  })
  const tokenAfterChange = loginWithNewPwd.body.data?.token ?? ''
  check('用新密码登录成功', loginWithNewPwd.body.code === 0 && Boolean(tokenAfterChange))

  // 普通账号尝试改密码被拒绝（即使路径 id=1 也应拦截）
  const viewerLogin = await call<{ token: string }>('/admin/auth/login', {
    method: 'POST',
    body: { username: 'viewer', password: 'viewer123' }
  })
  const viewerToken = viewerLogin.body.data?.token ?? ''
  const viewerChangePwd = await call('/admin/users/1/password', {
    method: 'POST',
    token: viewerToken,
    body: { newPassword: 'should_be_blocked' }
  })
  check('非 admin 账号改密码被拒（40301）', viewerChangePwd.body.code === 40301)

  // 新密码太短（少于 6 位）
  const shortPwd = await call('/admin/users/1/password', {
    method: 'POST',
    token: tokenAfterChange,
    body: { newPassword: '123' }
  })
  check('新密码太短返回 40001', shortPwd.body.code === 40001)

  // 恢复原始密码，让脚本后半段仍可用同一个 token 跑完
  const restorePwd = await call('/admin/users/1/password', {
    method: 'POST',
    token: tokenAfterChange,
    body: { newPassword: ADMIN_PASSWORD }
  })
  check('恢复原始密码成功', restorePwd.body.code === 0)

  // 恢复密码后所有会话再次被吊销，重新拿 token 并覆盖原变量，后续链路自动使用新 token
  const tokenAfterRestore = (await call<{ token: string }>('/admin/auth/login', {
    method: 'POST',
    body: { username: ADMIN_USERNAME, password: ADMIN_PASSWORD }
  })).body.data?.token ?? ''
  check('恢复密码后重新登录成功', Boolean(tokenAfterRestore))
  token = tokenAfterRestore

  // ================================================================
  // 4. 营销活动：创建 / 列表 / 详情
  // ================================================================
  const activities = await call<any[]>('/admin/activities', { token })
  check('活动列表返回 code=0', activities.body.code === 0 && Array.isArray(activities.body.data))

  // 创建活动
  const createAct = await call<any>('/admin/activities', {
    method: 'POST',
    token,
    body: {
      name: `测试活动_${Date.now().toString().slice(-6)}`,
      userId: '1', // admin 用户
      logoUrl: '',
      companyName: '测试企业',
      expectedAudience: 200,
      startTime: new Date(Date.now() - 3600_000).toISOString(),
      endTime: new Date(Date.now() + 10 * 86400_000).toISOString(),
      fields: [
        { componentId: 1, isRequired: true },
        { componentId: 3, isRequired: true },
        { componentId: 5, isRequired: false },
        { componentId: 10, isRequired: true }
      ]
    }
  })
  const activityId = createAct.body.data?.id
  check('创建营销活动成功', createAct.body.code === 0 && activityId !== undefined)
  check('活动返回 fields 数组', Array.isArray(createAct.body.data?.fields) && createAct.body.data.fields.length === 4)

  // H5 按 activityId 取活动配置（无需登录）
  const h5Activity = await call<any>(`/entry/activity/${activityId}`)
  check('H5 取活动配置成功', h5Activity.body.code === 0 && h5Activity.body.data?.id === activityId)
  check('H5 取配置包含 4 个组件', h5Activity.body.data?.fields?.length === 4)

  // 不存在的活动
  const badActivity = await call('/entry/activity/99999')
  check('不存在的活动返回 40402', badActivity.body.code === 40402)

  // ================================================================
  // 5. H5 批量提交（家长 + 孩子）
  // ================================================================
  const parentMobile = createTestMobile()
  const childMobile = createTestMobile()
  const batchRequestId = createRequestId()

  const submitBatch = await call<any[]>(`/entry/submit-batch`, {
    method: 'POST',
    body: {
      activityId: String(activityId),
      requestId: batchRequestId,
      agreePolicy: true,
      persons: [
        { name: '家长张三', mobile: parentMobile, gender: 1, age: 35, isChild: false },
        { name: '孩子张小宝', mobile: childMobile, gender: 2, age: 8, isChild: true }
      ]
    }
  })
  check('批量提交成功返回 2 条记录', submitBatch.body.code === 0 && submitBatch.body.data?.length === 2)
  const parentRecord = submitBatch.body.data?.find((r: any) => !r.isChild)
  const childRecord = submitBatch.body.data?.find((r: any) => r.isChild)
  check('孩子记录有 isChild=true', childRecord?.isChild === true)
  check('孩子记录绑定 parentRecordId', childRecord?.parentRecordId === parentRecord?.recordId)
  check('两条记录都关联 marketingActivityId',
    parentRecord?.marketingActivityId === String(activityId) &&
    childRecord?.marketingActivityId === String(activityId)
  )
  check('渠道固定为 qr', parentRecord?.channel === 'qr' && childRecord?.channel === 'qr')

  // 批次幂等：同一 requestId 重试
  const batchRetry = await call<any[]>(`/entry/submit-batch`, {
    method: 'POST',
    body: {
      activityId: String(activityId),
      requestId: batchRequestId,
      agreePolicy: true,
      persons: [
        { name: '家长张三', mobile: parentMobile, gender: 1, age: 35, isChild: false },
        { name: '孩子张小宝', mobile: childMobile, gender: 2, age: 8, isChild: true }
      ]
    }
  })
  check('批次幂等重试返回同一条记录',
    batchRetry.body.code === 0 &&
    batchRetry.body.data?.[0]?.recordId === parentRecord?.recordId
  )

  // 手机号重复
  const dupBatch = await call('/entry/submit-batch', {
    method: 'POST',
    body: {
      activityId: String(activityId),
      requestId: createRequestId(),
      agreePolicy: true,
      persons: [
        { name: '重复家长', mobile: parentMobile, gender: 1, isChild: false }
      ]
    }
  })
  check('重复手机号返回 40901', dupBatch.body.code === 40901)

  // 没有家长的批次（所有都是孩子）
  const noParent = await call('/entry/submit-batch', {
    method: 'POST',
    body: {
      activityId: String(activityId),
      requestId: createRequestId(),
      agreePolicy: true,
      persons: [
        { name: '孩子A', mobile: createTestMobile(), gender: 1, isChild: true }
      ]
    }
  })
  check('没有家长返回 40001', noParent.body.code === 40001)

  // 不存在的活动
  const badAct = await call('/entry/submit-batch', {
    method: 'POST',
    body: {
      activityId: '99999',
      requestId: createRequestId(),
      agreePolicy: true,
      persons: [
        { name: '张三', mobile: createTestMobile(), gender: 1, isChild: false }
      ]
    }
  })
  check('活动不存在返回 40402', badAct.body.code === 40402)

  // ================================================================
  // 6. 单条提交（兼容旧接口）
  // ================================================================
  const mobile = createTestMobile()
  const requestId = createRequestId()

  const submit = await call<{ recordId: string; submittedAt: string }>('/entry/submit', {
    method: 'POST',
    body: {
      name: '单条测试',
      mobile,
      gender: 1,
      age: 25,
      channel: 'qr',
      requestId,
      agreePolicy: true
    }
  })
  const recordId = submit.body.data?.recordId
  check('单条提交成功', submit.body.code === 0 && recordId?.startsWith('REC'))

  // 幂等
  const retry = await call<{ recordId: string }>('/entry/submit', {
    method: 'POST',
    body: { name: '单条测试', mobile, gender: 1, channel: 'qr', requestId, agreePolicy: true }
  })
  check('单条幂等返回同记录', retry.body.data?.recordId === recordId)

  // 手机号重复
  const dup = await call('/entry/submit', {
    method: 'POST',
    body: { name: '重复', mobile, gender: 1, channel: 'qr', requestId: createRequestId(), agreePolicy: true }
  })
  check('单条手机号重复返回 40901', dup.body.code === 40901)

  // ================================================================
  // 7. 后台列表、详情、统计
  // ================================================================
  const list = await call<any>('/admin/submissions?page=1&pageSize=5', { token })
  check('提交记录列表返回分页', list.body.code === 0 && list.body.data?.list !== undefined)

  const detail = await call<any>(`/admin/submissions/${recordId}`, { token })
  check('提交记录详情成功', detail.body.code === 0 && detail.body.data?.recordId === recordId)

  const overview = await call<any>('/admin/stats/overview', { token })
  check('看板总览成功', overview.body.code === 0 && overview.body.data?.total >= 1)

  const todayScan = await call<any>('/admin/stats/today-scan', { token })
  check('当日扫码成功', todayScan.body.code === 0 && todayScan.body.data?.count >= 1)

  // 按活动筛选列表
  const listByAct = await call<any>(`/admin/submissions?activityId=${activityId}&page=1&pageSize=20`, { token })
  check('按活动 ID 筛选成功', listByAct.body.code === 0)

  // 活动筛选命中的记录包含关联字段
  const activityRecord = listByAct.body.data?.list?.find((r: any) => r.marketingActivityId === String(activityId))
  check('按活动筛选命中批量提交的记录', activityRecord !== undefined)

  // ================================================================
  // 8. 删除权限 + 导出 + 退出登录
  // ================================================================
  const delRecord = await call(`/admin/submissions/${recordId}`, { method: 'DELETE', token })
  check('管理员删除记录成功', delRecord.body.code === 0)

  const detailAfterDel = await call(`/admin/submissions/${recordId}`, { token })
  check('删除后详情返回 40401', detailAfterDel.body.code === 40401)

  const exportCsv = await callRaw('/admin/submissions/export', { token })
  check('导出 CSV 返回 200', exportCsv.status === 200 && exportCsv.bytes.length > 0)

  const logout = await call('/admin/auth/logout', { method: 'POST', token })
  check('退出登录成功', logout.body.code === 0)

  const profileAfterLogout = await call('/admin/auth/profile', { token })
  check('退出后 token 失效', profileAfterLogout.status === 401)

  console.log('')
  if (failures.length > 0) {
    console.error(`验证未通过：${failures.length} 项失败，${passedCount} 项通过`)
    failures.forEach((name) => console.error(` - ${name}`))
    process.exitCode = 1
    return
  }
  console.log(`全部验证通过：共 ${passedCount} 项`)
}

main().catch((error: unknown) => {
  console.error('验证脚本执行异常：', error)
  process.exitCode = 1
})
