/**
 * 变频增压泵站演示画面（pump-vsd）的结构与投影契约。
 *
 * 判据同 solar-pv.test.ts：
 * - 画布/标题/KPI/泵组设备在场；
 * - 所有 bind_id 都来自 `vsd_model.*` 因果模型目录；
 * - props 只用图元注册过的键；
 * - 排版不重叠、全部在画布内；
 * - 真 classify 投影：6 台设备（吸水池 + 4 泵 + 流量计）、8 条管线、
 *   零 notes / 零 skipped / 没有 generic 灰盒。
 */
import { describe, expect, it } from 'vitest'
import { projectTwin } from '@iotgit/hmi-core/twin'
import type { IDoneJson } from '@iotgit/hmi-core'
import { buildPumpVsdScreen, PUMP_VSD_SIZE } from './pump-vsd'
import { VSD_MODEL_DEVICE } from './vertical-catalog'
import { allSymbols } from '../symbols/registry'
import { classifyTwin } from '../twin/classify'
import { registerDemoTwinModels } from '../twin/custom-models'

registerDemoTwinModels()

const doc = buildPumpVsdScreen()
const items = doc.json as IDoneJson[]
const byId = new Map(items.map((i) => [i.id, i]))
const tagOf = (i: IDoneJson): string => (i as unknown as { tag?: string }).tag ?? ''
const propsOf = (i: IDoneJson): Record<string, unknown> =>
  ((i as unknown as { props?: Record<string, unknown> }).props ?? {})
const bindsOf = (i: IDoneJson): Array<{ bind_id: string; bind_attr: string }> =>
  ((i as unknown as { binds?: Array<{ bind_id: string; bind_attr: string }> }).binds ?? [])
const symbolOf = (tag: string) => allSymbols().find((s) => s.id === tag)

describe('pump-vsd 画面：组态结构', () => {
  it('画布 1920×1080，标题与 4 张 KPI 在场', () => {
    expect(PUMP_VSD_SIZE).toEqual({ width: 1920, height: 1080 })
    expect(doc.canvasCfg?.width).toBe(1920)
    expect(doc.canvasCfg?.height).toBe(1080)
    expect(items.filter((i) => tagOf(i) === 'ah-kpi-card')).toHaveLength(4)
    expect(byId.get('vsd-title')).toBeTruthy()
  })

  it('吸水池 + 4 台泵 + 出口流量计在场，运行位/液位绑因果模型', () => {
    expect(tagOf(byId.get('gr01')!)).toBe('ah-tank')
    expect(bindsOf(byId.get('gr01')!).some((b) => b.bind_attr === 'props.h.val' && b.bind_id === 'vsd_model.lvl')).toBe(true)
    for (const id of ['p1', 'p2', 'p3', 'p4']) {
      expect(tagOf(byId.get(id)!), `缺泵 ${id}`).toBe('ah-pump')
      expect(bindsOf(byId.get(id)!).some((b) => b.bind_attr === 'props.animation.val' && b.bind_id === `vsd_model.${id}_run`)).toBe(true)
    }
    expect(tagOf(byId.get('ft02')!)).toBe('ah-flow-meter')
  })

  it('8 条管线：吸水池→每台泵、每台泵→流量计，两端都绑本画面设备', () => {
    const links = items.filter((i) => i.type === 'sys-line')
    expect(links).toHaveLength(8)
    for (const l of links) {
      const a = (propsOf(l).bind_anchors as { start: { id: string }; end: { id: string } })
      expect(byId.has(a.start.id), `${l.id} 起点 ${a.start.id} 不存在`).toBe(true)
      expect(byId.has(a.end.id), `${l.id} 终点 ${a.end.id} 不存在`).toBe(true)
    }
  })

  it('点位全部真实存在，且只绑 vsd_model.*', () => {
    const known = new Set(VSD_MODEL_DEVICE.tags.map((t) => `${VSD_MODEL_DEVICE.devid}.${t.tag}`))
    for (const i of items) {
      for (const b of bindsOf(i)) {
        expect(known.has(b.bind_id), `${i.id} 绑了不存在的点位 ${b.bind_id}`).toBe(true)
        expect(b.bind_id.startsWith('vsd_model.'), `${i.id} 仍绑旧点位 ${b.bind_id}`).toBe(true)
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
    expect(Number(propsOf(byId.get('vsd-title')!).fontSize)).toBeGreaterThanOrEqual(30)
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

describe('pump-vsd 画面：孪生投影（纯 2D → 3D）', () => {
  const layout = projectTwin(doc, { classify: classifyTwin })

  it('投影出 10 台设备（6 台主设备 + 4 块仪表）/ 8 条管线', () => {
    expect(layout.items).toHaveLength(10)
    expect(layout.links).toHaveLength(8)
    expect(layout.items.map((i) => i.id).sort()).toEqual([
      'ft02', 'gr01', 'p1', 'p2', 'p3', 'p4', 'vsd-gauge-lvl', 'vsd-gauge-pd', 'vsd-pt1', 'vsd-pt2',
    ])
  })

  it('没有未投影项、没有 fallback / model-missing（3D 质量角标应为 0）', () => {
    expect(layout.skipped).toEqual([])
    expect(layout.notes).toEqual([])
  })

  it('模型键是罐/泵/流量计，不是 generic', () => {
    const models = [...new Set(layout.items.map((i) => i.model))].sort()
    expect(models).toContain('tank')
    expect(models).toContain('pump')
    expect(models).toContain('flow-meter')
    expect(models).not.toContain('generic')
  })

  it('吸水池是 level 绑定，四台泵的运行位指向 vsd_model', () => {
    const tank = layout.items.find((i) => i.id === 'gr01')!
    expect(tank.binding).toBe('level')
    expect(tank.fields.level).toBe('vsd_model.lvl')
    for (const id of ['p1', 'p2', 'p3', 'p4']) {
      expect(layout.items.find((i) => i.id === id)!.fields.run).toBe(`vsd_model.${id}_run`)
    }
  })
})
