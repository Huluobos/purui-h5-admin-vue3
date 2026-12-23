import { z } from 'zod'
import { ApiError, ErrorCode } from './errors'

/**
 * 请求参数校验工具
 * 统一把 zod 的英文错误信息转换成「字段中文名 + 中文提示」，直接返回给前端展示。
 */

/** 字段中文名映射，新增字段时在此补充 */
const FIELD_LABELS: Record<string, string> = {
  name: '姓名',
  mobile: '手机号',
  gender: '性别',
  age: '年龄',
  channel: '来源渠道',
  scene: '场景值',
  requestId: '请求幂等键',
  // 该字段的校验提示本身已是完整中文句子，不再拼接字段名
  agreePolicy: '',
  page: '页码',
  pageSize: '每页条数',
  keyword: '关键词',
  startDate: '开始日期',
  endDate: '结束日期',
  username: '账号',
  password: '密码',
  recordId: '记录编号',
  // 营销活动相关
  activityId: '营销活动 ID',
  activityName: '活动名称',
  userId: '营销人员',
  logoUrl: '宣发 logo',
  companyName: '合作企业',
  startTime: '活动开始时间',
  endTime: '活动结束时间',
  activityStatus: '活动状态',
  fields: '表单组件配置',
  componentId: '组件类型',
  isRequired: '是否必填',
  // 批量提交
  persons: '人员列表',
  isChild: '是否孩子',
  // 用户管理
  newPassword: '新密码',
  wechatQrcodeUrl: '微信二维码'
}

/** 取错误信息里的字段名（优先最内层字段） */
function resolveFieldLabel(path: (string | number)[]): string {
  const lastKey = path.length > 0 ? String(path[path.length - 1]) : ''
  return FIELD_LABELS[lastKey] ?? lastKey
}

/**
 * 校验入参，不通过时抛出 40001
 * @param schema zod 校验器
 * @param input 待校验数据（req.body / req.query / req.params）
 */
export function parseInput<S extends z.ZodTypeAny>(schema: S, input: unknown): z.infer<S> {
  const result = schema.safeParse(input)
  if (!result.success) {
    const issue = result.error.issues[0]
    if (!issue) {
      throw new ApiError(ErrorCode.INVALID_PARAMS, '参数校验失败')
    }
    const field = resolveFieldLabel(issue.path as (string | number)[])
    // 提示语中已包含「不能为空」「格式不正确」等中文描述，直接拼接字段名
    const message = field && !issue.message.startsWith(field) ? `${field}${issue.message}` : issue.message
    throw new ApiError(ErrorCode.INVALID_PARAMS, message)
  }
  return result.data
}

/** 查询串中的空字符串统一视为「未传」，与前端 cleanParams 的行为一致 */
export function emptyToUndefined(value: unknown): unknown {
  if (typeof value === 'string' && value.trim() === '') return undefined
  return value
}
