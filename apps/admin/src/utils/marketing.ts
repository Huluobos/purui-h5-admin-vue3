/**
 * 营销活动二维码工具
 *
 * 契约第 7 节：后端不提供二维码生成接口，
 * 二维码内容由前端用 H5 基础地址拼接 `/#/?activityId={id}` 构造。
 *
 * 独立成工具文件的目的：
 *   1. 单元测试可直接 import 验证内容拼接是否正确；
 *   2. 未来如需支持自定义域名或部署二级目录，只改这一处即可。
 */

/**
 * 根据活动 ID 生成扫码内容（纯函数，无副作用）
 *
 * @param activityId 营销活动 ID（字符串）
 * @returns 二维码文本内容，格式为 `{baseUrl}/#/?activityId={id}`
 *
 * 示例：activityId='1' → 'https://yourdomain.com/#/?activityId=1'
 */
export function buildActivityQrContent(activityId: string): string {
  return `${resolveH5Base()}/#/?activityId=${encodeURIComponent(activityId.trim())}`
}

/**
 * 生成「数据码」扫码内容：合作企业扫码查看本场活动获客数据。
 *
 * 与活动码指向的表单页不同，数据码指向 H5 的 /data 页面并携带随机访问凭证 t：
 *   `{baseUrl}/#/data?activityId={id}&t={dataToken}`
 * 客户无需登录，但服务端会校验 t 与活动 data_token 是否匹配，
 * 避免通过自增 activityId 遍历全部客户姓名与手机号。
 *
 * H5 基础地址与活动码共用同一套配置（VITE_H5_BASE_URL > window.location.origin），
 * 保证两个二维码的域名始终一致；凭证缺失时不生成链接，防止生成无保护的数据码。
 */
export function buildDataQrContent(activityId: string, dataToken: string): string {
  return buildDataQrContentWithOrigin(activityId, dataToken)
}

/**
 * 可传入自定义 origin 的数据码 URL 构造（供单元测试脱离 window 环境验证）
 */
export function buildDataQrContentWithOrigin(
  activityId: string,
  dataToken: string,
  origin?: string
): string {
  const trimmed = activityId.trim()
  const token = dataToken.trim()
  if (!trimmed || !token) {
    return ''
  }
  return `${resolveH5Base(origin)}/#/data?activityId=${encodeURIComponent(trimmed)}&t=${encodeURIComponent(token)}`
}

/**
 * 解析 H5 基础地址（去掉末尾斜杠 + 部署基础路径）。
 * 活动码与数据码共用，避免两处拼接规则漂移。
 */
function resolveH5Base(override?: string): string {
  // 基础地址优先级：override（测试传入）> VITE_H5_BASE_URL > window.location.origin
  // 生产环境后台可能跑在 3000 端口，而 H5 入口在 443 端口，必须显式配置
  const h5Base = override || (import.meta.env.VITE_H5_BASE_URL as string | undefined)
  const origin = h5Base || (typeof window !== 'undefined' ? window.location.origin : '')
  return `${origin.replace(/\/$/, '')}${getBaseUrl()}`
}

/**
 * 仅拼出路径部分（用于单元测试：脱离 window 环境时，可传入自定义 origin）
 *
 * @param activityId 营销活动 ID
 * @param origin  基础域名（默认 window.location.origin，传入后便于测试）
 */
export function buildActivityQrContentWithOrigin(activityId: string, origin?: string): string {
  const trimmed = activityId.trim()
  if (!trimmed) {
    return ''
  }
  // 参数 origin > VITE_H5_BASE_URL > window.location.origin（测试时可显式传入 origin）
  const envBase = typeof window !== 'undefined'
    ? ((import.meta.env.VITE_H5_BASE_URL as string | undefined) ?? window.location.origin)
    : ''
  const resolved = (origin ?? envBase).replace(/\/$/, '')
  const base = `${resolved}${getBaseUrl()}`
  return `${base}/#/?activityId=${encodeURIComponent(trimmed)}`
}

/** 读取部署基础路径（Vite 预注入的 BASE_URL，默认 '/'） */
function getBaseUrl(): string {
  // import.meta.env.BASE_URL 在 Vitest/node 环境里为 undefined，兜底到 '/'
  const raw = import.meta.env.BASE_URL || '/'
  return raw.replace(/\/$/, '')
}

/**
 * 把选中的组件 checkbox 列表（值为 componentId）+ 每个组件的必填设置
 * 转换成后端 CreateActivityPayload.fields 需要的数组结构。
 *
 * @param selectedIds    选中的 componentId 数组（顺序决定后端保存顺序）
 * @param requiredMap    每个 componentId 是否必填的映射
 * @returns  后端需要的 `Array<{ componentId, isRequired }>`
 *
 * 约束校验（纯函数，与后端 zod schema 对齐）：
 *   - 至少 1 个组件
 *   - componentId 不可重复
 * 校验失败时抛出 Error，页面在调用前也会做一次校验。
 */
export function buildActivityFields(
  selectedIds: number[],
  requiredMap: Partial<Record<number, boolean>>
): Array<{ componentId: number; isRequired: boolean }> {
  if (selectedIds.length === 0) {
    throw new Error('至少选择 1 个表单组件')
  }
  if (new Set(selectedIds).size !== selectedIds.length) {
    throw new Error('组件类型不能重复')
  }
  return selectedIds.map((componentId) => ({
    componentId,
    // 未显式设置时默认非必填
    isRequired: Boolean(requiredMap[componentId])
  }))
}

/** 编辑表单预填状态（由后端 ActivityDetail.fields 转换而来） */
export interface ActivityFormState {
  /** 选中的组件 ID 数组（保持后端返回的顺序） */
  selectedComponentIds: number[]
  /** 每个组件是否必填 */
  requiredMap: Partial<Record<number, boolean>>
}

/**
 * 后端活动详情的组件配置 → UI 表单预填状态
 *
 * 编辑活动时，把后端返回的 ActivityDetail.fields 数组"逆向"还原成
 * ActivityForm.vue 里两个 ref/reactive 的初始值，避免在组件里写重复的转换逻辑。
 *
 * @param fields 后端返回的活动组件配置数组（允许为空）
 * @returns { selectedComponentIds, requiredMap } 给表单直接用
 */
export function activityDetailToFormState(
  fields: Array<{ componentId: number; isRequired: boolean }> | undefined | null
): ActivityFormState {
  const arr = fields || []
  const requiredMap: Partial<Record<number, boolean>> = {}
  for (const f of arr) {
    requiredMap[f.componentId] = f.isRequired
  }
  return {
    selectedComponentIds: arr.map((f) => f.componentId),
    requiredMap
  }
}

/**
 * 构造 CreateActivityPayload（创建 / 编辑共用）
 *
 * 把 UI 里零散的 name / userId / logoUrl / companyName + fields 纯函数结果
 * 拼成后端接口需要的 payload，供页面提交时直接使用。
 */
export function buildCreateActivityPayload(params: {
  name: string
  userId: string
  logoUrl: string
  companyName: string
  fields: Array<{ componentId: number; isRequired: boolean }>
}) {
  return {
    name: params.name.trim(),
    userId: params.userId,
    logoUrl: params.logoUrl.trim(),
    companyName: params.companyName.trim(),
    fields: params.fields
  }
}