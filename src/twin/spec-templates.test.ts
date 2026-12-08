/**
 * 三个起步模板（P4）：都必须能通过校验、指纹两两不同、能编译出网格。
 * 模板是"改一个开始"的起点，坏了就等于新用户一进来就踩坑。
 */
import { describe, expect, it } from 'vitest'
import type { TwinItem } from '@iotgit/hmi-core/twin'
import { specFingerprint, specToBuilder } from './spec-models'
import { specFromTemplate, SPEC_TEMPLATES } from './spec-templates'
import { validateSpec } from './spec-validate'

const item = (): TwinItem => ({
  id: 'x', model: 'spec:t', x: 0, z: 0, w: 1, d: 1, h: 1, hx: 0.5, hz: 0.5, top: 1,
  rotY: 0, binding: 'state', fields: {}, threshold: 0.5, levelRange: [0, 100], label: 'T',
})

const meshCount = (g: { traverse: (cb: (o: unknown) => void) => void }): number => {
  let n = 0
  g.traverse((o) => { if ((o as { isMesh?: boolean }).isMesh) n += 1 })
  return n
}

describe('起步模板', () => {
  it('三个模板都通过校验（零错误），朝向覆盖 elevation / inline', () => {
    for (const t of SPEC_TEMPLATES) {
      const v = validateSpec(specFromTemplate(t, 't-' + t.key))
      expect(v.errors, `${t.name}: ${v.errors.join('; ')}`).toEqual([])
    }
    expect(SPEC_TEMPLATES.map((t) => t.make().orientation).sort()).toEqual(['elevation', 'elevation', 'inline'])
  })

  it('几何指纹两两不同（模板之间不能同形）', () => {
    const fps = SPEC_TEMPLATES.map((t) => ({ name: t.name, fp: specFingerprint(specFromTemplate(t, 't-' + t.key)) }))
    expect(new Set(fps.map((x) => x.fp)).size).toBe(fps.length)
  })

  it('每个模板都能编译出网格（部件数 > 0）', () => {
    for (const t of SPEC_TEMPLATES) {
      const spec = specFromTemplate(t, 't-' + t.key, '名字可改')
      const model = specToBuilder(spec)(item())
      expect(model, `${t.name} 没接管`).not.toBeNull()
      expect(meshCount(model!.group), `${t.name} 没有网格`).toBeGreaterThan(0)
    }
  })

  it('specFromTemplate 换 id / name，不改模板本体', () => {
    const t = SPEC_TEMPLATES[0]!
    const a = specFromTemplate(t, 'id-a', '甲')
    const b = specFromTemplate(t, 'id-b', '乙')
    expect([a.id, a.name]).toEqual(['id-a', '甲'])
    expect([b.id, b.name]).toEqual(['id-b', '乙'])
    expect(t.make().id).toBe('template-' + t.key) // 模板本体不变
  })
})
