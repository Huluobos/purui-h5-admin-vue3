/**
 * PostgreSQL 错误判断工具
 * 提交接口依赖唯一约束（request_id / 手机号）做并发下的最终兜底，
 * 这里统一判断错误类型与约束名。
 */

interface PgErrorLike {
  code?: string
  constraint?: string
}

/** 是否为唯一约束冲突（SQLSTATE 23505） */
export function isUniqueViolation(error: unknown): error is PgErrorLike & { code: '23505' } {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as PgErrorLike).code === '23505'
  )
}

/** 唯一约束冲突是否来自指定约束/索引 */
export function isConstraint(error: unknown, constraintName: string): boolean {
  return isUniqueViolation(error) && (error as PgErrorLike).constraint === constraintName
}
