/**
 * WTP-01 过滤车间（wtp-filtration）的结构与投影契约。判据同 pump-vsd.test.ts。
 */
import { describe, expect, it } from 'vitest'
import { projectTwin } from '@iotgit/hmi-core/twin'
import type { IDoneJson } from '@iotgit/hmi-core'
import { buildWtpFiltrationScreen, WTP_FILTRATION_SIZE } from './wtp-filtration'
import { WTP_TAGS } from './wtp-catalog'
import { allSymbols } from '../symbols/registry'
import { classifyTwin } from '../twin/classify'
import { registerDemoTwinModels } from '../twin/custom-models'

registerDemoTwinModels()

const doc = buildWtpFiltrationScreen()
const items = doc.json as IDoneJson[]
const byId = new Map(items.map((i) => [i.id, i]))
const tagOf = (i: IDoneJson): string => (i as unknown as { tag?: string }).tag ?? ''
const propsOf = (i: IDoneJson): Record<string, unknown> =>
  ((i as unknown as { props?: Record<string, unknown> }).props ?? {})
const bindsOf = (i: IDoneJson): Array<{ bind_id: string; bind_attr: string }> =>
  ((i as unknown as { binds?: Array<{ bind_id: string; bind_attr: string }> }).binds ?? [])
const symbolOf = (tag: string) => allSymbols().find((s) => s.id === tag)
const WTP_SET = new Set(WTP_TAGS.map((t) => `wtp.${t.tag}`))

describe('wtp-filtration 画面：组态结构', () => {
  it('画布 1920×1080，标题与 4 张 KPI 在场', () => {
    expect(WTP_FILTRATION_SIZE).toEqual({ width: 1920, height: 1080 })
    expect(doc.canvasCfg?.width).toBe(1920)
    expect(doc.canvasCfg?.height).toBe(1080)
    expect(items.filter((i) => tagOf(i) === 'ah-kpi-card')).toHaveLength(4)
    expect(byId.get('wtp-title')).toBeTruthy()
  })

  it('澄清池/三座滤池/反洗泵/鼓风机/滤后阀/清水池在场，运行位绑 wtp.*', () => {
    expect(tagOf(byId.get('CL-203')!)).toBe('ah-clarifier')
    for (const id of ['F-301', 'F-302', 'F-303']) expect(tagOf(byId.get(id)!), `缺滤池 ${id}`).toBe('ah-gravity-filter')
    expect(tagOf(byId.get('P-310')!)).toBe('ah-pump')
    expect(bindsOf(byId.get('P-310')!).some((b) => b.bind_attr === 'props.animation.val' && b.bind_id === 'wtp.backwash_pump_run')).toBe(true)
    expect(tagOf(byId.get('B-311')!)).toBe('ah-air-blower')
    expect(bindsOf(byId.get('B-311')!).some((b) => b.bind_attr === 'props.animation.val' && b.bind_id === 'wtp.air_blower_run')).toBe(true)
    expect(tagOf(byId.get('T-401')!)).toBe('ah-tank')
    expect(bindsOf(byId.get('T-401')!).some((b) => b.bind_attr === 'props.h.val' && b.bind_id === 'wtp.clearwell_level')).toBe(true)
  })

  it('滤池水头损失绑 props.text.val；反洗状态另绑 props.fill.val', () => {
    for (const [i, id] of ['F-301', 'F-302', 'F-303'].entries()) {
      const bs = bindsOf(byId.get(id)!)
      expect(bs.some((b) => b.bind_attr === 'props.text.val' && b.bind_id === `wtp.filter${i + 1}_headloss`)).toBe(true)
      expect(bs.some((b) => b.bind_attr === 'props.fill.val' && b.bind_id === `wtp.filter${i + 1}_backwash`)).toBe(true)
    }
  })

  it('在线浊度仪 AT-301…303 绑滤后浊度', () => {
    for (let i = 1; i <= 3; i++) {
      const id = `AT-30${i}`
      expect(tagOf(byId.get(id)!)).toBe('ah-gauge-pressure')
      expect(bindsOf(byId.get(id)!).some((b) => b.bind_attr === 'props.value.val' && b.bind_id === `wtp.filter${i}_turbidity`)).toBe(true)
    }
  })

  it('氯设定值按钮带 e2e 锚点 wtp-cl2sp-30（可写 cl2_dose_sp）', () => {
    const btn = byId.get('wtp-cl2sp-30')
    expect(btn, '缺氯设定按钮 wtp-cl2sp-30').toBeTruthy()
    expect(tagOf(btn!)).toBe('ah-push-button')
    expect(propsOf(btn!).tag).toBe('cl2_dose_sp')
    expect(Number(propsOf(btn!).value)).toBe(3)
    expect(byId.get('wtp-cl2sp-15')).toBeTruthy()
    expect(byId.get('wtp-cl2sp-17')).toBeTruthy()
  })

  it('点位全部真实存在，且只绑 wtp.*，bind_attr 恒以 .val 结尾', () => {
    for (const i of items) {
      for (const b of bindsOf(i)) {
        expect(WTP_SET.has(b.bind_id), `${i.id} 绑了不存在的点位 ${b.bind_id}`).toBe(true)
        expect(b.bind_id.startsWith('wtp.'), `${i.id} 仍绑非 wtp 点位 ${b.bind_id}`).toBe(true)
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

  it('1080P 可读性：正文文字 ≥12px，标题 ≥30px', () => {
    const text = items.filter((i) => tagOf(i) === 'text-vue')
    const tooSmall = text
      .map((i) => ({ id: i.id, size: Number(propsOf(i).fontSize) }))
      .filter((t) => !Number.isFinite(t.size) || t.size < 12)
    expect(tooSmall).toEqual([])
    expect(Number(propsOf(byId.get('wtp-title')!).fontSize)).toBeGreaterThanOrEqual(30)
  })

  it('全部图元在画布内，且非区域框/连线图元两两不重叠', () => {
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

describe('wtp-filtration 画面：孪生投影（纯 2D → 3D）', () => {
  const layout = projectTwin(doc, { classify: classifyTwin })

  it('没有未投影项、没有 fallback / model-missing（3D 质量角标应为 0）', () => {
    expect(layout.skipped).toEqual([])
    expect(layout.notes).toEqual([])
  })

  it('模型键不含 generic', () => {
    const models = [...new Set(layout.items.map((i) => i.model))]
    expect(models).not.toContain('generic')
  })

  it('管线两端都锚到本画面设备', () => {
    const links = items.filter((i) => i.type === 'sys-line')
    expect(links.length).toBeGreaterThanOrEqual(5)
    for (const l of links) {
      const a = (propsOf(l).bind_anchors as { start: { id: string }; end: { id: string } })
      expect(byId.has(a.start.id), `${l.id} 起点 ${a.start.id} 不存在`).toBe(true)
      expect(byId.has(a.end.id), `${l.id} 终点 ${a.end.id} 不存在`).toBe(true)
    }
  })

  it('滤池读值角色（水头损失）正确落到 3D 投影', () => {
    for (const [i, id] of ['F-301', 'F-302', 'F-303'].entries()) {
      expect(layout.items.find((it) => it.id === id)?.fields.value).toBe(`wtp.filter${i + 1}_headloss`)
    }
  })
})
