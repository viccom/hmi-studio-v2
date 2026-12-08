/**
 * spec 导入格式（P4）：bundle / 裸 spec 都吃；有错的件跳过、合法的照常导入。
 */
import { describe, expect, it } from 'vitest'
import { parseSpecBundle } from './spec-io'
import type { TwinModelSpec } from './spec-types'

const spec = (id: string, name = id): TwinModelSpec => ({
  version: 1,
  id,
  name,
  orientation: 'elevation',
  ref: { w: 0.4, h: 0.6, d: 0.4 },
  parts: [{ id: 'body', shape: 'box', size: [0.4, 0.2, 0.4], pos: [0, 0.1, 0], mat: 'steel' }],
})

describe('spec 导入', () => {
  it('bundle：{version,specs:[…]} 全部合法 → 原样返回', () => {
    const r = parseSpecBundle(JSON.stringify({ version: 1, specs: [spec('a'), spec('b', '二号')] }))
    expect(r.errors).toEqual([])
    expect(r.specs.map((s) => s.id)).toEqual(['a', 'b'])
  })

  it('裸 spec 对象也接受（单件导出后手改的场景）', () => {
    const r = parseSpecBundle(JSON.stringify(spec('solo')))
    expect(r.errors).toEqual([])
    expect(r.specs).toHaveLength(1)
  })

  it('坏 JSON / 不是模型 → 明确报错', () => {
    expect(parseSpecBundle('{oops').errors.join()).toContain('JSON')
    expect(parseSpecBundle('{"hello":1}').errors.join()).toContain('不是模型文件')
  })

  it('版本不支持 → 报错（但合法件仍导入）', () => {
    const r = parseSpecBundle(JSON.stringify({ version: 2, specs: [spec('a')] }))
    expect(r.errors.join()).toContain('版本不支持')
    expect(r.specs).toHaveLength(1)
  })

  it('单件校验失败 → 跳过并回报原因，其他件不受影响', () => {
    const bad = { ...spec('bad'), parts: [] }
    const r = parseSpecBundle(JSON.stringify({ version: 1, specs: [bad, spec('ok')] }))
    expect(r.specs.map((s) => s.id)).toEqual(['ok'])
    expect(r.errors.join()).toContain('至少要有一个部件')
  })

  it('同包 id 重复 → 第二件跳过', () => {
    const r = parseSpecBundle(JSON.stringify({ version: 1, specs: [spec('dup'), spec('dup', '重复')] }))
    expect(r.specs).toHaveLength(1)
    expect(r.errors.join()).toContain('id 重复')
  })
})
