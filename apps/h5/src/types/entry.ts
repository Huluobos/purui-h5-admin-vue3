/**
 * 扫码填写个人信息：字段模型与接口契约
 *
 * 设计原则（便于后台管理系统读取）：
 * 1. 字段名与后台落库字段保持一一对应，前后端使用同一套 camelCase 命名，不做二次映射；
 * 2. 表单模型（EntryFormModel）只包含用户手动填写的字段：姓名、年龄（选填）、性别、手机号；
 *    来源渠道、幂等键等系统字段由前端补充，不占用用户输入；
 * 3. 后台列表读取使用 EntryRecord，字段与提交时完全一致，便于直接出表。
 */

/** 性别：0 未知 / 1 男 / 2 女 */
export type GenderCode = 0 | 1 | 2

/** 信息填写表单模型（用户可见字段） */
export interface EntryFormModel {
  /** 姓名 */
  name: string
  /** 年龄（选填，未填写时为 null） */
  age: number | null
  /** 性别 */
  gender: GenderCode
  /** 手机号（11 位） */
  mobile: string
}

/** 提交给后端的数据：后台管理系统读取的字段来源 */
export interface EntryFormPayload extends EntryFormModel {
  /** 来源渠道，如 qr（扫码）、menu（菜单）、link（分享链接） */
  channel: string
  /** 二维码场景值，用于区分不同投放点位 */
  scene: string
  /**
   * 幂等键：一次表单会话生成一个，
   * 防止弱网重试/用户连点导致后台出现重复记录
   */
  requestId: string
  /** 是否同意个人信息处理规则 */
  agreePolicy: boolean
}

/** 提交结果 */
export interface EntrySubmitResult {
  /** 记录主键，后台管理系统按此查询 */
  recordId: string
  /** 服务端落库时间（ISO 8601 字符串） */
  submittedAt: string
}

/**
 * 后台管理系统读取的记录结构
 * 前端不消费此结构，仅作为接口契约说明，后端与后台可直接复用同一字段定义。
 */
export interface EntryRecord extends EntryFormPayload {
  recordId: string
  /** 提交时间 */
  submittedAt: string
}
