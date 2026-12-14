/**
 * 光伏电站演示画面（solar-pv，2026-12-09）的结构与投影契约。
 *
 * 这张画面是「3D 孪生线」的验收样板：**只有 2D**，3D 全靠投影。所以测试重点不是像素，而是
 * 投影会不会断：连线两端必须绑到已投影设备、模型键必须已注册（否则 3D 落灰盒/缺模型）、
 * 点位必须真实存在且全部来自 `pv_model.*` 因果模型（否则运行页没有数）、
 * 所有 props 必须是图元注册过的键（导入契约）。
 */
import { describe, expect, it } from 'vitest'
import { projectTwin } from '@iotgit/hmi-core/twin'
import type { IDoneJson } from '@iotgit/hmi-core'
import { buildSolarPvScreen, SOLAR_PV_SIZE } from './solar-pv'
import { PV_MODEL_DEVICE } from './iot-catalog'
import { allSymbols } from '../symbols/registry'
import { classifyTwin } from '../twin/classify'
import { registerDemoTwinModels } from '../twin/custom-models'

registerDemoTwinModels()

const doc = buildSolarPvScreen()
const items = doc.json as IDoneJson[]
const byId = new Map(items.map((i) => [i.id, i]))
const symbolOf = (tag: string): (typeof allSymbols extends () => Array<infer S> ? S : never) | undefined =>
  allSymbols().find((s) => s.id === tag)

const tagOf = (i: IDoneJson): string => (i as unknown as { tag?: string }).tag ?? ''
const propsOf = (i: IDoneJson): Record<string, unknown> =>
  ((i as unknown as { props?: Record<string, unknown> }).props ?? {})

describe('solar-pv 画面：组态结构', () => {
  it('画布 1920×1080，标题与 4 张 KPI 在场', () => {
    expect(SOLAR_PV_SIZE).toEqual({ width: 1920, height: 1080 })
    expect(doc.canvasCfg?.width).toBe(1920)
    expect(doc.canvasCfg?.height).toBe(1080)
    expect(items.filter((i) => tagOf(i) === 'ah-kpi-card')).toHaveLength(4)
    expect(items.find((i) => i.id === 'pv-title')).toBeTruthy()
  })

  it('1080P 可读性：正文文字 ≥12px，标题 30px（适配缩放后仍有足够字号）', () => {
    const text = items.filter((i) => tagOf(i) === 'text-vue')
    expect(text.length).toBeGreaterThan(100)
    const tooSmall = text
      .map((i) => ({ id: i.id, size: Number(propsOf(i).fontSize) }))
      .filter((t) => !Number.isFinite(t.size) || t.size < 12)
    expect(tooSmall).toEqual([])
    expect(Number(propsOf(byId.get('pv-title')!).fontSize)).toBeGreaterThanOrEqual(30)
  })

  it('8 组串逆变器：每台一张光伏阵列 + 一条阵列→逆变器电力线', () => {
    for (let k = 1; k <= 8; k++) {
      expect(byId.get(`pv_inv${k}`), `缺 pv_inv${k}`).toBeTruthy()
      expect(tagOf(byId.get(`pv_inv${k}`)!)).toBe('ah-inverter')
      expect(byId.get(`pv_inv${k}_arr`), `缺 pv_inv${k}_arr`).toBeTruthy()
      expect(tagOf(byId.get(`pv_inv${k}_arr`)!)).toBe('ah-solar-array')
      // 阵列在逆变器上方（2D 组态语义：板在上、机在下）
      const arr = byId.get(`pv_inv${k}_arr`)!.binfo
      const inv = byId.get(`pv_inv${k}`)!.binfo
      expect(arr.top).toBeLessThan(inv.top)
    }
  })

  it('并网链：母线 → 开关柜 → 电网表 → 变压器，三根电力线首尾相接', () => {
    const chain = ['pv_bus', 'pv_q', 'pv_pm', 'pv_tx']
    for (const id of chain) expect(byId.get(id), `缺 ${id}`).toBeTruthy()
    const anchors = (i: IDoneJson): { start: { id: string }; end: { id: string } } =>
      propsOf(i).bind_anchors as unknown as { start: { id: string }; end: { id: string } }
    const pairs = items.filter((i) => i.type === 'sys-line')
      .map((l) => `${anchors(l).start.id}->${anchors(l).end.id}`)
    expect(pairs).toContain('pv_bus->pv_q')
    expect(pairs).toContain('pv_q->pv_pm')
    expect(pairs).toContain('pv_pm->pv_tx')
  })

  it('所有连线都是电力线（ani_type=electricity），两端都绑本画面设备', () => {
    const links = items.filter((i) => i.type === 'sys-line')
    expect(links).toHaveLength(11) // 8 组阵列→逆变器 + 3 根并网链
    for (const l of links) {
      expect(propsOf(l).ani_type, `${l.id} 不是电力线`).toBe('electricity')
      const a = (propsOf(l).bind_anchors as { start: { id: string }; end: { id: string } })
      expect(byId.has(a.start.id), `${l.id} 起点 ${a.start.id} 不存在`).toBe(true)
      expect(byId.has(a.end.id), `${l.id} 终点 ${a.end.id} 不存在`).toBe(true)
    }
  })

  it('点位全部真实存在（pv_model 因果模型目录），且只绑 pv_model.*', () => {
    const known = new Set(PV_MODEL_DEVICE.tags.map((t) => `${PV_MODEL_DEVICE.devid}.${t.tag}`))
    for (const i of items) {
      for (const b of (i as unknown as { binds?: Array<{ bind_id: string; bind_attr: string }> }).binds ?? []) {
        expect(known.has(b.bind_id), `${i.id} 绑了不存在的点位 ${b.bind_id}`).toBe(true)
        expect(b.bind_id.startsWith('pv_model.'), `${i.id} 仍绑旧点位 ${b.bind_id}`).toBe(true)
        expect(b.bind_attr.endsWith('.val'), `${i.id} 的 ${b.bind_attr} 不以 .val 结尾`).toBe(true)
      }
    }
  })

  it('props 只用图元注册过的键（导入契约：不许多键）', () => {
    for (const i of items) {
      const tag = tagOf(i)
      const sym = symbolOf(tag)
      if (!sym) continue // text-vue / sys-line 是内核系统件
      const allowed = new Set(Object.keys(sym.props))
      for (const k of Object.keys(propsOf(i))) {
        expect(allowed.has(k), `${i.id}（${tag}）用了未注册的 props 键 ${k}`).toBe(true)
      }
    }
  })

  it('排版不重叠：除区域框与连线外，任意两个图元的框不相交', () => {
    const solid = items.filter((i) => tagOf(i) !== 'ah-zone-frame' && i.type !== 'sys-line')
    const hits: string[] = []
    for (let a = 0; a < solid.length; a++) {
      for (let b = a + 1; b < solid.length; b++) {
        const x = solid[a]!.binfo
        const y = solid[b]!.binfo
        const overlap = x.left < y.left + y.width && y.left < x.left + x.width &&
          x.top < y.top + y.height && y.top < x.top + x.height
        if (overlap) hits.push(`${solid[a]!.id} × ${solid[b]!.id}`)
      }
    }
    expect(hits.slice(0, 6)).toEqual([])
  })

  it('所有图元都在画布内', () => {
    for (const i of items) {
      const b = i.binfo
      expect(b.left, `${i.id} 越界`).toBeGreaterThanOrEqual(0)
      expect(b.top, `${i.id} 越界`).toBeGreaterThanOrEqual(0)
      expect(b.left + b.width, `${i.id} 越界`).toBeLessThanOrEqual(1920)
      expect(b.top + b.height, `${i.id} 越界`).toBeLessThanOrEqual(1080)
    }
  })
})

describe('solar-pv 画面：孪生投影（纯 2D → 3D）', () => {
  const layout = projectTwin(doc, { classify: classifyTwin })

  it('投影出 24 台设备 / 11 条电力线 / 3 个落地平台', () => {
    expect(layout.items).toHaveLength(24)
    expect(layout.links).toHaveLength(11)
    // 2D 画了 5 个区域框，但内核只给「真的有设备站在里面」的区域铺 3D 平台
    // （project.ts 的 floorAreas 过滤）——趋势区/告警区只有图表，不铺台，这是既定语义。
    expect(layout.areas.map((a) => a.id)).toEqual(['zone-arrays', 'zone-grid', 'zone-ess'])
    expect(layout.links.every((l) => l.kind === 'power'), '存在非电力线').toBe(true)
  })

  it('没有未投影项、没有 fallback / model-missing（3D 质量角标应为 0）', () => {
    expect(layout.skipped).toEqual([])
    expect(layout.notes).toEqual([])
  })

  it('设备模型键全是光伏六件 + 仪表族 + 其它已注册键（没有 generic）', () => {
    const models = [...new Set(layout.items.map((i) => i.model))].sort()
    expect(models).toContain('pv-array')
    expect(models).toContain('pv-inverter')
    expect(models).toContain('pv-transformer')
    expect(models).toContain('pv-breaker')
    expect(models).toContain('pv-busbar')
    expect(models).toContain('pv-battery')
    expect(models).not.toContain('generic')
  })

  it('8 台逆变器各自带运行位字段（3D 灯能跟着 pv_model.invN_load_status 亮）', () => {
    for (let k = 1; k <= 8; k++) {
      const it = layout.items.find((i) => i.id === `pv_inv${k}`)
      expect(it, `投影里缺 pv_inv${k}`).toBeTruthy()
      expect(it!.fields.run).toBe(`pv_model.inv${k}_load_status`)
    }
  })

  it('电池是 level 绑定（SoC 同时驱动 2D 液柱与 3D SoC 条）', () => {
    const bat = layout.items.find((i) => i.id === 'pv_ess')!
    expect(bat.binding).toBe('level')
    expect(bat.fields.level).toBe('pv_model.soc')
  })
})
