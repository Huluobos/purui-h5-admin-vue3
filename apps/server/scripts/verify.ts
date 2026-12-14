/**
 * 端到端验证脚本
 *
 * 覆盖需求中的核心链路：
 *   提交 → 幂等重试 → 手机号重复拦截 → 登录 → 列表筛选 → 当日扫码 → 看板统计
 *   → 导出权限 → 查看员删除被拒 → 管理员删除 → 删除后查询 404 → 退出登录令牌失效
 *
 * 用法：
 *   1. 先执行 npm run migrate && npm run seed
 *   2. 启动服务 npm run dev（或 npm run build && npm start）
 *   3. 另开终端执行 npm run verify
 * 可通过 VERIFY_BASE_URL 指定接口地址，默认 http://127.0.0.1:8080
 */

const BASE_URL = process.env.VERIFY_BASE_URL ?? 'http://127.0.0.1:8080'
const DEFAULT_TREND_DAYS = 14

/**
 * 验证使用的后台账号
 * 默认沿用 seed 的演示密码；生产环境通过环境变量注入真实密码，避免把密码写进仓库。
 */
const ADMIN_USERNAME = process.env.VERIFY_ADMIN_USERNAME ?? 'admin'
const ADMIN_PASSWORD = process.env.VERIFY_ADMIN_PASSWORD ?? 'admin123'
const VIEWER_USERNAME = process.env.VERIFY_VIEWER_USERNAME ?? 'viewer'
const VIEWER_PASSWORD = process.env.VERIFY_VIEWER_PASSWORD ?? 'viewer123'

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

/** 提交记录（与前端 SubmissionRecord 字段一致） */
interface SubmissionRecord {
  recordId: string
  name: string
  mobile: string
  gender: number
  age?: number
  channel: string
  scene: string
  requestId: string
  submittedAt: string
}

/** 分页结果 */
interface PageResult<T> {
  list: T[]
  total: number
  page: number
  pageSize: number
}

/** 看板总览 */
interface StatsOverview {
  total: number
  today: number
  last7Days: number
  latestSubmittedAt: string
  trend: Array<{ date: string; count: number }>
  genderDistribution: Array<{ label: string; value: number }>
  channelDistribution: Array<{ label: string; value: number }>
}

/** 登录结果 */
interface LoginResult {
  token: string
  user: { id: string; username: string; name: string; role: string }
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

/** 发起原始请求（导出接口返回二进制文本） */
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
  // TextDecoder 会去掉 UTF-8 BOM，因此 BOM 需要从原始字节判断
  const text = new TextDecoder('utf-8').decode(bytes)
  return { status: response.status, text, bytes, headers: response.headers }
}

/** 生成 11 位测试手机号（13x + 时间戳后 8 位，避免与已有数据冲突） */
function createTestMobile(): string {
  const suffix = String(Date.now()).slice(-8)
  return `139${suffix}`
}

/** 生成唯一幂等键 */
function createRequestId(): string {
  return `verify_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

async function main(): Promise<void> {
  console.log(`接口地址：${BASE_URL}\n`)

  // ---------------------------------------------------------------- 1. 健康检查
  const health = await call<{ status: string }>('/health')
  check('健康检查返回 code=0', health.body.code === 0 && health.body.data.status === 'ok', health.body)

  // ---------------------------------------------------------------- 2. 提交表单
  const mobile = createTestMobile()
  const requestId = createRequestId()
  const name = `验证用户${String(Date.now()).slice(-4)}`

  const submit = await call<{ recordId: string; submittedAt: string }>('/entry/submit', {
    method: 'POST',
    body: {
      name,
      mobile,
      gender: 1,
      age: 30,
      channel: 'qr',
      scene: 'verify_flow',
      requestId,
      agreePolicy: true
    }
  })
  const recordId = submit.body.data?.recordId ?? ''
  check('提交表单成功并返回记录编号', submit.body.code === 0 && recordId.startsWith('REC'), submit.body)
  check(
    '提交返回 ISO 8601 提交时间',
    typeof submit.body.data?.submittedAt === 'string' &&
      !Number.isNaN(Date.parse(submit.body.data.submittedAt)),
    submit.body.data?.submittedAt
  )

  // ---------------------------------------------------------------- 3. requestId 幂等
  const repeated = await call<{ recordId: string; submittedAt: string }>('/entry/submit', {
    method: 'POST',
    body: {
      name,
      mobile,
      gender: 1,
      age: 30,
      channel: 'qr',
      scene: 'verify_flow',
      requestId,
      agreePolicy: true
    }
  })
  check(
    '同一 requestId 重复提交返回同一条记录（幂等）',
    repeated.body.code === 0 && repeated.body.data?.recordId === recordId,
    repeated.body
  )

  // ---------------------------------------------------------------- 4. 手机号重复
  const duplicated = await call('/entry/submit', {
    method: 'POST',
    body: {
      name,
      mobile,
      gender: 0,
      channel: 'qr',
      scene: 'verify_flow',
      requestId: createRequestId(),
      agreePolicy: true
    }
  })
  check(
    '同一手机号换 requestId 提交被拒绝（HTTP 200 + 40901）',
    duplicated.status === 200 && duplicated.body.code === 40901,
    duplicated.body
  )

  // ---------------------------------------------------------------- 5. 参数校验
  const badMobile = await call('/entry/submit', {
    method: 'POST',
    body: { name: '张三', mobile: '12345', gender: 1, channel: 'qr', scene: '', requestId: createRequestId(), agreePolicy: true }
  })
  check(
    '手机号格式错误返回 40001',
    badMobile.status === 200 && badMobile.body.code === 40001,
    badMobile.body
  )

  const noAgreement = await call('/entry/submit', {
    method: 'POST',
    body: { name: '张三', mobile: createTestMobile(), gender: 1, channel: 'qr', scene: '', requestId: createRequestId(), agreePolicy: false }
  })
  check(
    '未勾选隐私政策返回 40001',
    noAgreement.status === 200 && noAgreement.body.code === 40001,
    noAgreement.body
  )

  // ---------------------------------------------------------------- 6. 登录与鉴权
  const adminLogin = await call<LoginResult>('/admin/auth/login', {
    method: 'POST',
    body: { username: ADMIN_USERNAME, password: ADMIN_PASSWORD }
  })
  const adminToken = adminLogin.body.data?.token ?? ''
  check(
    '管理员登录成功并返回 token 与角色',
    adminLogin.body.code === 0 && adminToken !== '' && adminLogin.body.data?.user.role === 'admin',
    adminLogin.body
  )

  const viewerLogin = await call<LoginResult>('/admin/auth/login', {
    method: 'POST',
    body: { username: VIEWER_USERNAME, password: VIEWER_PASSWORD }
  })
  const viewerToken = viewerLogin.body.data?.token ?? ''
  check(
    '查看员登录成功且角色为 viewer',
    viewerLogin.body.code === 0 && viewerLogin.body.data?.user.role === 'viewer',
    viewerLogin.body
  )

  const wrongPassword = await call('/admin/auth/login', {
    method: 'POST',
    body: { username: ADMIN_USERNAME, password: 'wrong-password' }
  })
  check(
    '密码错误返回 40102',
    wrongPassword.status === 401 && wrongPassword.body.code === 40102,
    wrongPassword.body
  )

  const anonymousProfile = await call('/admin/auth/profile')
  check(
    '未携带令牌访问 profile 返回 40101',
    anonymousProfile.status === 401 && anonymousProfile.body.code === 40101,
    anonymousProfile.body
  )

  const profile = await call<LoginResult['user']>('/admin/auth/profile', { token: adminToken })
  check(
    '携带令牌可获取当前登录用户',
    profile.body.code === 0 && profile.body.data?.username === ADMIN_USERNAME,
    profile.body
  )

  // ---------------------------------------------------------------- 7. 当日扫码统计
  const todayScan = await call<{ date: string; count: number }>('/admin/stats/today-scan', {
    token: adminToken
  })
  const today = todayScan.body.data?.date ?? ''
  check(
    '当日扫码统计返回日期与数量，且包含本次提交',
    todayScan.body.code === 0 &&
      /^\d{4}-\d{2}-\d{2}$/.test(today) &&
      todayScan.body.data?.count >= 1,
    todayScan.body
  )

  // ---------------------------------------------------------------- 8. 列表与筛选
  const query = new URLSearchParams({
    keyword: name,
    gender: '1',
    channel: 'qr',
    startDate: today,
    endDate: today,
    page: '1',
    pageSize: '20'
  })
  const list = await call<PageResult<SubmissionRecord>>(`/admin/submissions?${query.toString()}`, {
    token: adminToken
  })
  const matched = list.body.data?.list.find((item) => item.recordId === recordId)
  check(
    '关键词/性别/渠道/日期组合筛选可命中记录',
    list.body.code === 0 && list.body.data?.total >= 1 && Boolean(matched),
    list.body.data
  )
  check(
    '列表返回分页字段',
    list.body.data?.page === 1 && list.body.data?.pageSize === 20,
    list.body.data
  )

  const invalidRange = await call(`/admin/submissions?startDate=${today}&endDate=2000-01-01`, {
    token: adminToken
  })
  check(
    '开始日期晚于结束日期返回 40001',
    invalidRange.status === 200 && invalidRange.body.code === 40001,
    invalidRange.body
  )

  // ---------------------------------------------------------------- 9. 详情
  const detail = await call<SubmissionRecord>(`/admin/submissions/${recordId}`, {
    token: adminToken
  })
  check(
    '详情返回完整手机号与幂等键',
    detail.body.code === 0 && detail.body.data?.mobile === mobile && detail.body.data?.requestId === requestId,
    detail.body
  )

  // ---------------------------------------------------------------- 10. 看板统计
  const overview = await call<StatsOverview>('/admin/stats/overview', { token: adminToken })
  const overviewData = overview.body.data
  check(
    '看板总览包含累计/今日/近 7 天/最新提交',
    overview.body.code === 0 &&
      overviewData.total >= 1 &&
      overviewData.today >= 1 &&
      overviewData.last7Days >= 1 &&
      overviewData.latestSubmittedAt !== '',
    overview.body
  )
  check(
    `趋势默认返回 ${DEFAULT_TREND_DAYS} 天且末位为今天`,
    overviewData.trend.length === DEFAULT_TREND_DAYS &&
      overviewData.trend[overviewData.trend.length - 1]?.date === today,
    overviewData.trend.map((item) => item.date)
  )
  check(
    '性别分布固定返回男/女/未知三组',
    overviewData.genderDistribution.length === 3 &&
      overviewData.genderDistribution.map((item) => item.label).join(',') === '男,女,未知',
    overviewData.genderDistribution
  )
  check(
    '渠道分布按中文名聚合',
    overviewData.channelDistribution.some((item) => item.label === '扫码' && item.value >= 1),
    overviewData.channelDistribution
  )

  // ---------------------------------------------------------------- 11. 导出权限
  const viewerExport = await callRaw('/admin/submissions/export', { token: viewerToken })
  const viewerExportBody = JSON.parse(viewerExport.text) as ApiEnvelope<null>
  check(
    '查看员导出被拒绝（40301）',
    viewerExport.status === 200 && viewerExportBody.code === 40301,
    viewerExportBody
  )

  const adminExport = await callRaw(`/admin/submissions/export?keyword=${encodeURIComponent(name)}`, {
    token: adminToken
  })
  // UTF-8 BOM 的三个字节：EF BB BF
  const hasBom =
    adminExport.bytes[0] === 0xef && adminExport.bytes[1] === 0xbb && adminExport.bytes[2] === 0xbf
  check(
    '管理员导出返回带 BOM 的 CSV',
    adminExport.status === 200 &&
      (adminExport.headers.get('content-type') ?? '').includes('text/csv') &&
      hasBom &&
      adminExport.text.includes(recordId) &&
      adminExport.text.includes('记录 ID,姓名,手机号,性别,来源渠道,场景值,提交时间'),
    { contentType: adminExport.headers.get('content-type'), head: adminExport.text.slice(0, 80) }
  )

  // ---------------------------------------------------------------- 12. 删除权限与软删除
  const viewerDelete = await call(`/admin/submissions/${recordId}`, {
    method: 'DELETE',
    token: viewerToken
  })
  check(
    '查看员删除被拒绝（40301）',
    viewerDelete.status === 200 && viewerDelete.body.code === 40301,
    viewerDelete.body
  )

  const adminDelete = await call<null>(`/admin/submissions/${recordId}`, {
    method: 'DELETE',
    token: adminToken
  })
  check('管理员删除成功', adminDelete.body.code === 0, adminDelete.body)

  const detailAfterDelete = await call(`/admin/submissions/${recordId}`, { token: adminToken })
  check(
    '删除后查询详情返回 40401',
    detailAfterDelete.status === 200 && detailAfterDelete.body.code === 40401,
    detailAfterDelete.body
  )

  const listAfterDelete = await call<PageResult<SubmissionRecord>>(
    `/admin/submissions?keyword=${encodeURIComponent(name)}`,
    { token: adminToken }
  )
  check(
    '软删除记录不再出现在列表中',
    listAfterDelete.body.code === 0 && listAfterDelete.body.data?.total === 0,
    listAfterDelete.body.data
  )

  const overviewAfterDelete = await call<StatsOverview>('/admin/stats/overview', {
    token: adminToken
  })
  check(
    '删除后看板累计数量同步减少',
    overviewAfterDelete.body.data.total === overviewData.total - 1,
    { before: overviewData.total, after: overviewAfterDelete.body.data.total }
  )

  // ---------------------------------------------------------------- 13. 退出登录
  const logout = await call<null>('/admin/auth/logout', { method: 'POST', token: adminToken })
  check('退出登录成功', logout.body.code === 0, logout.body)

  const profileAfterLogout = await call('/admin/auth/profile', { token: adminToken })
  check(
    '退出登录后原令牌立即失效（40101）',
    profileAfterLogout.status === 401 && profileAfterLogout.body.code === 40101,
    profileAfterLogout.body
  )

  // 收尾：查看员令牌同样退出，避免留下有效会话
  await call('/admin/auth/logout', { method: 'POST', token: viewerToken })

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
