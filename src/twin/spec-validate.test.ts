/**
 * spec 校验（P2）：7 条错误规则各自拒绝、2 条警告各自放行（2026-12-08 方案 §5.5）。
 * 断言只看"拦/放 + 命中哪条"，不锁文案全文；警告必须不拦保存。
 */
import { describe, expect, it } from 'vitest'
import { validateSpec } from './spec-validate'
import type { SpecBehavior, SpecPart, TwinModelSpec } from './spec-types'

const spec = (over: Partial<TwinModelSpec> = {}): TwinModelSpec => ({
  version: 1,
  id: 'v-test',
  name: '校验件',
  orientation: 'elevation',
  ref: { w: 0.4, h: 0.6, d: 0.4 },
  parts: [
    { id: 'body', shape: 'box', size: [0.4, 0.2, 0.4], pos: [0, 0.1, 0], mat: 'steel' },
    { id: 'arm', shape: 'box', size: [0.1, 0.4, 0.1], pos: [0, 0.4, 0], mat: 'yellow' },
  ],
  ...over,
})

const errs = (s: TwinModelSpec, others: TwinModelSpec[] = []): string[] => validateSpec(s, others).errors

describe('spec 校验：错误（拦保存）', () => {
  it('规则 1a：尺寸退化（0 / 负数）', () => {
    const parts: SpecPart[] = [{ id: 'b', shape: 'box', size: [0.4, 0, 0.4], pos: [0, 0, 0], mat: 'steel' }]
    expect(errs(spec({ parts })).join()).toContain('大于 0')
    const cyl: SpecPart[] = [{ id: 'c', shape: 'cylinder', size: { r: -0.1, h: 0.2 }, pos: [0, 0, 0], mat: 'steel' }]
    expect(errs(spec({ parts: cyl })).join()).toContain('半径 r')
  })

  it('规则 1b：pos / rot 非有限数', () => {
    const parts: SpecPart[] = [
      { id: 'b', shape: 'box', size: [0.1, 0.1, 0.1], pos: [0, Number.NaN, 0], mat: 'steel' },
      { id: 'c', shape: 'box', size: [0.1, 0.1, 0.1], pos: [0, 0, 0], rot: [0, 0, Infinity], mat: 'steel' },
    ]
    const out = errs(spec({ parts })).join()
    expect(out).toContain('pos')
    expect(out).toContain('rot')
  })

  it('规则 2：parts 空 / 超 60 / id 重复', () => {
    expect(errs(spec({ parts: [] })).join()).toContain('至少要有一个部件')
    const many: SpecPart[] = Array.from({ length: 61 }, (_, i) => (
      { id: `p${i}`, shape: 'box', size: [0.01, 0.01, 0.01], pos: [0, 0, 0], mat: 'steel' } as SpecPart
    ))
    expect(errs(spec({ parts: many })).join()).toContain('超过上限')
    const dup: SpecPart[] = [
      { id: 'b', shape: 'box', size: [0.1, 0.1, 0.1], pos: [0, 0, 0], mat: 'steel' },
      { id: 'b', shape: 'box', size: [0.1, 0.1, 0.1], pos: [0, 0, 0], mat: 'steel' },
    ]
    expect(errs(spec({ parts: dup })).join()).toContain('重复')
  })

  it('规则 3：行为引用不存在的部件（悬空 = 静默不动）', () => {
    const behaviors: SpecBehavior[] = [{ part: 'ghost', type: 'lamp', colorOn: '#fff' }]
    expect(errs(spec({ behaviors })).join()).toContain('不存在')
  })

  it('规则 4：行为 type / axis / 参数非法', () => {
    const badType = [{ part: 'body', type: 'wiggle', axis: 'y', closed: 0, open: 1 }] as unknown as SpecBehavior[]
    expect(errs(spec({ behaviors: badType })).join()).toContain('行为类型')
    const badAxis = [{ part: 'body', type: 'state-rotate', axis: 'w', closed: 0, open: 1 }] as unknown as SpecBehavior[]
    expect(errs(spec({ behaviors: badAxis })).join()).toContain('axis')
    const badNum = [{ part: 'body', type: 'state-slide', axis: 'x', closed: 0, open: Number.NaN }] as unknown as SpecBehavior[]
    expect(errs(spec({ behaviors: badNum })).join()).toContain('closed/open')
    const noColor = [{ part: 'body', type: 'lamp' }] as unknown as SpecBehavior[]
    expect(errs(spec({ behaviors: noColor })).join()).toContain('colorOn')
  })

  it('规则 5：parent 悬空 / 成环', () => {
    const missing: SpecPart[] = [{ id: 'b', shape: 'box', size: [0.1, 0.1, 0.1], pos: [0, 0, 0], mat: 'steel', parent: 'nope' }]
    expect(errs(spec({ parts: missing })).join()).toContain('父件')
    const cycle: SpecPart[] = [
      { id: 'a', shape: 'box', size: [0.1, 0.1, 0.1], pos: [0, 0, 0], mat: 'steel', parent: 'b' },
      { id: 'b', shape: 'box', size: [0.1, 0.1, 0.1], pos: [0, 0, 0], mat: 'steel', parent: 'a' },
    ]
    expect(errs(spec({ parts: cycle })).join()).toContain('成环')
  })

  it('规则 6：inline 必须给锚点', () => {
    expect(errs(spec({ orientation: 'inline' })).join()).toContain('锚点')
    expect(errs(spec({ orientation: 'inline', anchor: { inline: { lengthFactor: 0, flangeAt: 0.22 } } })).join()).toContain('锚点')
  })

  it('规则 7：ref / id / 名称的硬性前置条件', () => {
    expect(errs(spec({ ref: { w: 0, h: 0.6, d: 0.4 } })).join()).toContain('参考尺寸')
    expect(errs(spec({ id: 'Bad Id' })).join()).toContain('id')
    expect(errs(spec({ name: '  ' })).join()).toContain('模型名')
  })
})

describe('spec 校验：警告（放行）', () => {
  it('合法 spec：零错误零警告', () => {
    const v = validateSpec(spec())
    expect(v.errors).toEqual([])
    expect(v.warnings).toEqual([])
  })

  it('警告 1：与已有模型几何完全相同 → 放行并提示', () => {
    const other = spec({ id: 'v-other', name: '另一个' })
    const v = validateSpec(spec({ id: 'v-mine', name: '我的' }), [other])
    expect(v.errors).toEqual([])
    expect(v.warnings.join()).toContain('几何完全相同')
    // 自己和自己不算重复
    expect(validateSpec(spec({ id: 'v-other' }), [other]).warnings).toEqual([])
  })

  it('警告 2：ref 与部件包围盒偏差 >10% → 放行并提示', () => {
    const v = validateSpec(spec({ ref: { w: 0.4, h: 1.2, d: 0.4 } }))
    expect(v.errors).toEqual([])
    expect(v.warnings.join()).toContain('偏差超过 10%')
  })
})
