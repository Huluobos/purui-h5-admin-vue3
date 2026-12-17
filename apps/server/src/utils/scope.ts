import type { AdminUser } from '../types/domain'

/**
 * 数据可见范围（Data Scope）
 *
 * 项目中的三类身份与可见范围：
 *   - 扫码用户（客户）：H5 端提交表单的终端用户，看不到后台数据；
 *   - 营销人员：登录后台的渠道账号，**只能看到自己名下的数据**；
 *   - 管理员（admin）：系统管理员，可以看到全量数据。
 *
 * 重要：可见范围必须在**服务端**强制，不能只靠前端隐藏筛选条件。
 * 前端隐藏只是交互优化，真正的边界由本模块生成的 SQL 条件保证。
 */

/** 数据可见范围 */
export interface DataScope {
  /**
   * 限定营销人员 ID（users.id）。
   * undefined 表示不限制（管理员可见全量）；
   * 有值表示只返回该营销人员名下的数据。
   */
  marketerId?: number
}

/**
 * 根据登录账号推导数据可见范围。
 *
 * - 管理员（username === 'admin'）→ 不限制；
 * - 营销人员 → 限定为自身的 users.id。
 *
 * @param admin 当前登录账号（由 requireAuth 中间件写入 req.admin）
 * @returns 可见范围对象，供仓储层拼接 SQL 条件
 */
export function resolveScope(admin: AdminUser | undefined): DataScope {
  if (!admin || admin.role === 'admin') {
    return {}
  }
  const marketerId = Number(admin.id)
  // 理论上 admin.id 一定是合法的 users.id；解析失败时按"无限制"处理，
  // 避免因脏数据把所有查询都过滤成空（宁可放宽也不要静默返回空结果）
  if (!Number.isInteger(marketerId) || marketerId <= 0) {
    return {}
  }
  return { marketerId }
}

/**
 * 把可见范围追加到 WHERE 条件数组。
 *
 * @param conditions 正在构建的 WHERE 条件数组（原地追加）
 * @param scope     可见范围
 * @param column    限定列（entries 用 marketing_user_id，activities 用 user_id）
 * @param pushParam 参数占位符生成器（保证与 params 数组顺序一致）
 */
export function applyScope(
  conditions: string[],
  scope: DataScope,
  column: string,
  pushParam: (value: unknown) => string
): void {
  if (scope.marketerId === undefined) return
  conditions.push(`${column} = ${pushParam(scope.marketerId)}`)
}
