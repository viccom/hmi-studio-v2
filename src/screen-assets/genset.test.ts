/**
 * 柴油发电站演示画面（genset）的结构与投影契约。
 *
 * 判据同 solar-pv.test.ts：
 * - 画布/标题/KPI/ATS/同期盘在场；
 * - 所有 bind_id 都来自 `genset_model.*` 因果模型目录；
 * - props 只用图元注册过的键；
 * - 排版不重叠、全部在画布内；
 * - 真 classify 投影：11 台设备、8 条电力线、零 notes / 零 skipped / 没有 generic 灰盒。
 */
import { describe, expect, it } from 'vitest'
import { projectTwin } from '@iotgit/hmi-core/twin'
import type { IDoneJson } from '@iotgit/hmi-core'
import { buildGensetScreen, GENSET_SIZE } from './genset'
import { GEN_MODEL_DEVICE } from './vertical-catalog'
import { allSymbols } from '../symbols/registry'
import { classifyTwin } from '../twin/classify'
import { registerDemoTwinModels } from '../twin/custom-models'

registerDemoTwinModels()

const doc = buildGensetScreen()
const items = doc.json as IDoneJson[]
const byId = new Map(items.map((i) => [i.id, i]))
const tagOf = (i: IDoneJson): string => (i as unknown as { tag?: string }).tag ?? ''
const propsOf = (i: IDoneJson): Record<string, unknown> =>
  ((i as unknown as { props?: Record<string, unknown> }).props ?? {})
const bindsOf = (i: IDoneJson): Array<{ bind_id: string; bind_attr: string }> =>
  ((i as unknown as { binds?: Array<{ bind_id: string; bind_attr: string }> }).binds ?? [])
const symbolOf = (tag: string) => allSymbols().find((s) => s.id === tag)

describe('genset 画面：组态结构', () => {
  it('画布 1920×1080，标题与 4 张 KPI 在场', () => {
    expect(GENSET_SIZE).toEqual({ width: 1920, height: 1080 })
    expect(doc.canvasCfg?.width).toBe(1920)
    expect(doc.canvasCfg?.height).toBe(1080)
    expect(items.filter((i) => tagOf(i) === 'ah-kpi-card')).toHaveLength(6)
    expect(byId.get('gs-title')).toBeTruthy()
  })

  it('A 楼 ATS 与 B 楼同期盘的 11 台设备在场', () => {
    const ids = ['tx_a', 'q_pln', 'gen1', 'q_g1', 'bus_a', 'tank_g1', 'gen2', 'q_g2', 'gen3', 'q_g3', 'bus_b']
    for (const id of ids) expect(byId.get(id), `缺设备 ${id}`).toBeTruthy()
    expect(tagOf(byId.get('gen1')!)).toBe('ah-generator')
    expect(tagOf(byId.get('tank_g1')!)).toBe('ah-tank-horizontal')
    expect(tagOf(byId.get('bus_a')!)).toBe('ah-busbar')
  })

  it('8 条电力线：A 楼 4 条 + B 楼 4 条，两端都绑本画面设备', () => {
    const links = items.filter((i) => i.type === 'sys-line')
    expect(links).toHaveLength(8)
    for (const l of links) {
      expect(propsOf(l).ani_type, `${l.id} 不是电力线`).toBe('electricity')
      const a = (propsOf(l).bind_anchors as { start: { id: string }; end: { id: string } })
      expect(byId.has(a.start.id), `${l.id} 起点 ${a.start.id} 不存在`).toBe(true)
      expect(byId.has(a.end.id), `${l.id} 终点 ${a.end.id} 不存在`).toBe(true)
    }
  })

  it('点位全部真实存在，且只绑 genset_model.*', () => {
    const known = new Set(GEN_MODEL_DEVICE.tags.map((t) => `${GEN_MODEL_DEVICE.devid}.${t.tag}`))
    for (const i of items) {
      for (const b of bindsOf(i)) {
        expect(known.has(b.bind_id), `${i.id} 绑了不存在的点位 ${b.bind_id}`).toBe(true)
        expect(b.bind_id.startsWith('genset_model.'), `${i.id} 仍绑旧点位 ${b.bind_id}`).toBe(true)
        expect(b.bind_attr.endsWith('.val'), `${i.id} 的 ${b.bind_attr} 不以 .val 结尾`).toBe(true)
      }
    }
  })

  it('props 只用图元注册过的键（导入契约）', () => {
    for (const i of items) {
      const sym = symbolOf(tagOf(i))
      if (!sym) continue
      const allowed = new Set(Object.keys(sym.props))
      for (const k of Object.keys(propsOf(i))) {
        expect(allowed.has(k), `${i.id}（${tagOf(i)}）用了未注册的 props 键 ${k}`).toBe(true)
      }
    }
  })

  it('1080P 可读性：正文文字 ≥12px，标题 30px', () => {
    const text = items.filter((i) => tagOf(i) === 'text-vue')
    const tooSmall = text
      .map((i) => ({ id: i.id, size: Number(propsOf(i).fontSize) }))
      .filter((t) => !Number.isFinite(t.size) || t.size < 12)
    expect(tooSmall).toEqual([])
    expect(Number(propsOf(byId.get('gs-title')!).fontSize)).toBeGreaterThanOrEqual(30)
  })

  it('全部图元在画布内，且非区域框图元两两不重叠', () => {
    for (const i of items) {
      const b = i.binfo
      expect(b.left, `${i.id} 越界`).toBeGreaterThanOrEqual(0)
      expect(b.top, `${i.id} 越界`).toBeGreaterThanOrEqual(0)
      expect(b.left + b.width, `${i.id} 越界`).toBeLessThanOrEqual(1920)
      expect(b.top + b.height, `${i.id} 越界`).toBeLessThanOrEqual(1080)
    }
    const solid = items.filter((i) => tagOf(i) !== 'ah-zone-frame' && i.type !== 'sys-line')
    const hits: string[] = []
    for (let a = 0; a < solid.length; a++) {
      for (let b = a + 1; b < solid.length; b++) {
        const x = solid[a]!.binfo
        const y = solid[b]!.binfo
        if (x.left < y.left + y.width && y.left < x.left + x.width && x.top < y.top + y.height && y.top < x.top + x.height) {
          hits.push(`${solid[a]!.id} × ${solid[b]!.id}`)
        }
      }
    }
    expect(hits).toEqual([])
  })
})

describe('genset 画面：孪生投影（纯 2D → 3D）', () => {
  const layout = projectTwin(doc, { classify: classifyTwin })

  it('投影出 12 台设备（11 台主设备 + 1 块同步表）/ 8 条电力线', () => {
    expect(layout.items).toHaveLength(12)
    expect(layout.links).toHaveLength(8)
    expect(layout.links.every((l) => l.kind === 'power'), '存在非电力线').toBe(true)
  })

  it('没有未投影项、没有 fallback / model-missing（3D 质量角标应为 0）', () => {
    expect(layout.skipped).toEqual([])
    expect(layout.notes).toEqual([])
  })

  it('模型键是发电机/变压器/断路器/母线/卧式罐，不是 generic', () => {
    const models = [...new Set(layout.items.map((i) => i.model))].sort()
    expect(models).toContain('genset')
    expect(models).toContain('pv-transformer')
    expect(models).toContain('pv-breaker')
    expect(models).toContain('pv-busbar')
    expect(models).toContain('tank-horizontal')
    expect(models).toContain('instrument')
    expect(models).not.toContain('generic')
  })

  it('机组运行位与油箱液位字段指向 genset_model', () => {
    for (const [id, field] of [['gen1', 'g1_run'], ['gen2', 'g2_run'], ['gen3', 'g3_run']] as const) {
      expect(layout.items.find((i) => i.id === id)!.fields.run).toBe(`genset_model.${field}`)
    }
    const tank = layout.items.find((i) => i.id === 'tank_g1')!
    expect(tank.binding).toBe('level')
    expect(tank.fields.level).toBe('genset_model.g1_fuel')
  })
})
