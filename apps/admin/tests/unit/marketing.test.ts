/**
 * 营销模块单元测试
 *
 * 覆盖范围：
 *   1. 二维码内容生成：buildActivityQrContentWithOrigin
 *      - 契约第 7 节约定的 `/#/?activityId={id}` 拼接
 *      - 空值、trim、URL 编码、origin 斜杠处理
 *   2. 表单配置结构转换：buildActivityFields
 *      - UI 状态 → 后端 payload 的字段映射
 *      - 空数组 / 重复 componentId 校验
 *      - 必填开关缺失时默认 false
 *   3. 组件字典静态一致性：COMPONENT_DICT 必须覆盖 COMPONENT_IDS 所有条目
 *
 * 说明：
 *   - Vitest 默认 node 环境，无 window；二维码相关用 buildActivityQrContentWithOrigin
 *     显式传 origin，规避 window.location.origin 依赖；
 *   - 所有被测函数都是纯函数，无需 mock；
 *   - 测试文件放 tests/ 目录，不影响生产代码 tree-shaking。
 */

import { describe, expect, it } from 'vitest'
import { COMPONENT_DICT, COMPONENT_IDS } from '@/config'
import {
  activityDetailToFormState,
  buildActivityFields,
  buildActivityQrContentWithOrigin,
  buildCreateActivityPayload
} from '@/utils/marketing'

// ===========================================================================
// 二维码内容生成
// ===========================================================================

describe('buildActivityQrContentWithOrigin', () => {
  const ORIGIN = 'https://example.com'

  it('正常 activityId → 拼接出 H5 扫码 URL', () => {
    expect(buildActivityQrContentWithOrigin('1', ORIGIN)).toBe(
      'https://example.com/#/?activityId=1'
    )
  })

  it('activityId 前后有空格会被自动 trim', () => {
    expect(buildActivityQrContentWithOrigin('  42  ', ORIGIN)).toBe(
      'https://example.com/#/?activityId=42'
    )
  })

  it('空字符串 activityId → 返回空串', () => {
    expect(buildActivityQrContentWithOrigin('', ORIGIN)).toBe('')
    expect(buildActivityQrContentWithOrigin('   ', ORIGIN)).toBe('')
  })

  it('包含中文 / 特殊字符的 activityId → URL 编码', () => {
    const result = buildActivityQrContentWithOrigin('中文#测试/1', ORIGIN)
    expect(result).toBe(
      'https://example.com/#/?activityId=' + encodeURIComponent('中文#测试/1')
    )
    // 必须能被 decodeURIComponent 还原
    const query = result.split('activityId=')[1]
    expect(decodeURIComponent(query)).toBe('中文#测试/1')
  })

  it('origin 末尾带 / 不会产生双斜杠', () => {
    expect(buildActivityQrContentWithOrigin('7', 'https://foo.com/')).toBe(
      'https://foo.com/#/?activityId=7'
    )
  })

  it('origin 不传时 → 用空字符串兜底（node 环境安全）', () => {
    // node 环境 window 不存在，origin 也未传入 → base 为空串
    expect(buildActivityQrContentWithOrigin('99')).toBe('/#/?activityId=99')
  })
})

// ===========================================================================
// 表单配置结构转换
// ===========================================================================

describe('buildActivityFields', () => {
  it('正常转换：3 个组件，其中 2 个必填', () => {
    const result = buildActivityFields(
      [1, 3, 5],
      { 1: true, 3: false }
    )
    expect(result).toEqual([
      { componentId: 1, isRequired: true },
      { componentId: 3, isRequired: false },
      { componentId: 5, isRequired: false } // 未显式设置 → 默认 false
    ])
  })

  it('空数组 → 抛异常，提示至少选择 1 个组件', () => {
    expect(() => buildActivityFields([], {})).toThrow(/至少选择 1 个表单组件/)
  })

  it('有重复 componentId → 抛异常，提示类型不能重复', () => {
    expect(() => buildActivityFields([1, 1, 3], {})).toThrow(/组件类型不能重复/)
    expect(() => buildActivityFields([10, 3, 10], {})).toThrow(/组件类型不能重复/)
  })

  it('保持输入顺序，不自动排序', () => {
    const result = buildActivityFields([10, 1, 3, 7], {})
    expect(result.map((f) => f.componentId)).toEqual([10, 1, 3, 7])
  })

  it('所有 isRequired 显式设为 true', () => {
    const result = buildActivityFields([1, 3, 10], { 1: true, 3: true, 10: true })
    expect(result.every((f) => f.isRequired)).toBe(true)
  })

  it('requiredMap 里给了不在 selectedIds 中的 key → 不影响结果', () => {
    const result = buildActivityFields([1], { 999: true })
    expect(result).toEqual([{ componentId: 1, isRequired: false }])
  })
})

// ===========================================================================
// 组件字典静态一致性（类型安全网）
// ===========================================================================

describe('COMPONENT_DICT 静态校验', () => {
  it('COMPONENT_DICT 必须覆盖 COMPONENT_IDS 所有条目', () => {
    for (const id of COMPONENT_IDS) {
      expect(COMPONENT_DICT[id]).toBeDefined()
      expect(COMPONENT_DICT[id]!.id).toBe(id)
      expect(typeof COMPONENT_DICT[id]!.label).toBe('string')
      expect(typeof COMPONENT_DICT[id]!.field).toBe('string')
    }
  })

  it('COMPONENT_DICT 的 key 不能比 COMPONENT_IDS 多', () => {
    const dictKeys = Object.keys(COMPONENT_DICT).map((k) => Number(k)).sort()
    expect(dictKeys).toEqual([...COMPONENT_IDS].sort())
  })
})

// ===========================================================================
// 编辑预填：后端 ActivityDetail.fields → UI 表单状态
// ===========================================================================

describe('activityDetailToFormState（编辑预填）', () => {
  it('正常转换：3 个组件、2 个必填', () => {
    const result = activityDetailToFormState([
      { componentId: 1, isRequired: true },
      { componentId: 3, isRequired: false },
      { componentId: 10, isRequired: true }
    ])
    expect(result.selectedComponentIds).toEqual([1, 3, 10])
    expect(result.requiredMap).toEqual({ 1: true, 3: false, 10: true })
  })

  it('空数组 → 全部空态', () => {
    expect(activityDetailToFormState([])).toEqual({
      selectedComponentIds: [],
      requiredMap: {}
    })
  })

  it('undefined / null → 兜底成空数组', () => {
    expect(activityDetailToFormState(undefined).selectedComponentIds).toEqual([])
    expect(activityDetailToFormState(null).requiredMap).toEqual({})
  })

  it('保持后端返回的顺序（不自动排序）', () => {
    const result = activityDetailToFormState([
      { componentId: 10, isRequired: false },
      { componentId: 1, isRequired: true },
      { componentId: 8, isRequired: false }
    ])
    expect(result.selectedComponentIds).toEqual([10, 1, 8])
  })
})

// ===========================================================================
// CreateActivityPayload 构造（创建 / 编辑共用）
// ===========================================================================

describe('buildCreateActivityPayload', () => {
  it('trim 字符串 + 透传 fields', () => {
    const payload = buildCreateActivityPayload({
      name: '  我的活动  ',
      userId: '3',
      logoUrl: '  https://cdn.example.com/logo.png  ',
      companyName: '  普瑞教育  ',
      fields: [
        { componentId: 1, isRequired: true },
        { componentId: 3, isRequired: true }
      ]
    })
    expect(payload).toEqual({
      name: '我的活动',
      userId: '3',
      logoUrl: 'https://cdn.example.com/logo.png',
      companyName: '普瑞教育',
      fields: [
        { componentId: 1, isRequired: true },
        { componentId: 3, isRequired: true }
      ]
    })
  })

  it('空 logoUrl / companyName trim 后仍为空串', () => {
    const payload = buildCreateActivityPayload({
      name: 'X',
      userId: '1',
      logoUrl: '   ',
      companyName: '',
      fields: [{ componentId: 1, isRequired: false }]
    })
    expect(payload.logoUrl).toBe('')
    expect(payload.companyName).toBe('')
  })
})
