/**
 * WTP-01 工艺总览（wtp-overview）的结构与投影契约。判据同 pump-vsd.test.ts：
 * - 画布/标题/KPI/关键设备在场、tag 正确、运行位绑 `wtp.*`；
 * - 所有 bind_id 都在 `wtp-catalog.ts` 的 47 点名单内，bind_attr 恒以 `.val` 结尾；
 * - props 只用图元注册过的键；
 * - 排版不重叠、全部在画布内、正文 ≥12px；
 * - 真 classify 投影：设备数 / 管线数、零 notes / 零 skipped、模型键不含 generic。
 */
import { describe, expect, it } from 'vitest'
import { projectTwin } from '@iotgit/hmi-core/twin'
import type { IDoneJson } from '@iotgit/hmi-core'
import { buildWtpOverviewScreen, WTP_OVERVIEW_SIZE } from './wtp-overview'
import { WTP_TAGS } from './wtp-catalog'
import { allSymbols } from '../symbols/registry'
import { classifyTwin } from '../twin/classify'
import { registerDemoTwinModels } from '../twin/custom-models'

registerDemoTwinModels()

const doc = buildWtpOverviewScreen()
const items = doc.json as IDoneJson[]
const byId = new Map(items.map((i) => [i.id, i]))
const tagOf = (i: IDoneJson): string => (i as unknown as { tag?: string }).tag ?? ''
const propsOf = (i: IDoneJson): Record<string, unknown> =>
  ((i as unknown as { props?: Record<string, unknown> }).props ?? {})
const bindsOf = (i: IDoneJson): Array<{ bind_id: string; bind_attr: string }> =>
  ((i as unknown as { binds?: Array<{ bind_id: string; bind_attr: string }> }).binds ?? [])
const symbolOf = (tag: string) => allSymbols().find((s) => s.id === tag)
const WTP_SET = new Set(WTP_TAGS.map((t) => `wtp.${t.tag}`))

describe('wtp-overview 画面：组态结构', () => {
  it('画布 1920×1080，标题与 4 张 KPI 在场', () => {
    expect(WTP_OVERVIEW_SIZE).toEqual({ width: 1920, height: 1080 })
    expect(doc.canvasCfg?.width).toBe(1920)
    expect(doc.canvasCfg?.height).toBe(1080)
    expect(items.filter((i) => tagOf(i) === 'ah-kpi-card')).toHaveLength(4)
    expect(byId.get('wtp-title')).toBeTruthy()
  })

  it('取水/混凝/过滤/消毒关键设备在场，运行位绑 wtp.*', () => {
    expect(tagOf(byId.get('XV-101')!)).toBe('ah-gate-valve')
    expect(bindsOf(byId.get('XV-101')!).some((b) => b.bind_id === 'wtp.xv101_open')).toBe(true)
    for (const id of ['P-101A', 'P-101B']) {
      expect(tagOf(byId.get(id)!), `缺泵 ${id}`).toBe('ah-pump')
      expect(bindsOf(byId.get(id)!).some((b) => b.bind_attr === 'props.animation.val' && b.bind_id.startsWith('wtp.'))).toBe(true)
    }
    expect(tagOf(byId.get('FT-101')!)).toBe('ah-flow-meter')
    expect(tagOf(byId.get('T-101')!)).toBe('ah-tank')
    expect(bindsOf(byId.get('T-101')!).some((b) => b.bind_attr === 'props.h.val' && b.bind_id === 'wtp.raw_tank_level')).toBe(true)
    expect(tagOf(byId.get('T-201')!)).toBe('ah-tank')
    expect(tagOf(byId.get('CL-203')!)).toBe('ah-clarifier')
    expect(tagOf(byId.get('F-301')!)).toBe('ah-gravity-filter')
    expect(tagOf(byId.get('F-302')!)).toBe('ah-gravity-filter')
    expect(tagOf(byId.get('F-303')!)).toBe('ah-gravity-filter')
    expect(tagOf(byId.get('T-401')!)).toBe('ah-tank')
    for (const id of ['P-501A', 'P-501B', 'P-501C']) expect(tagOf(byId.get(id)!)).toBe('ah-pump')
  })

  it('滤池水头损失绑 props.text.val（binding=value 的角色路径）', () => {
    for (const [i, id] of ['F-301', 'F-302', 'F-303'].entries()) {
      const bs = bindsOf(byId.get(id)!)
      expect(bs.some((b) => b.bind_attr === 'props.text.val' && b.bind_id === `wtp.filter${i + 1}_headloss`)).toBe(true)
    }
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

describe('wtp-overview 画面：孪生投影（纯 2D → 3D）', () => {
  const layout = projectTwin(doc, { classify: classifyTwin })

  it('没有未投影项、没有 fallback / model-missing（3D 质量角标应为 0）', () => {
    expect(layout.skipped).toEqual([])
    expect(layout.notes).toEqual([])
  })

  it('模型键不含 generic（全部有专属/家族模型）', () => {
    const models = [...new Set(layout.items.map((i) => i.model))]
    expect(models).not.toContain('generic')
  })

  it('管线两端都锚到本画面设备', () => {
    const links = items.filter((i) => i.type === 'sys-line')
    expect(links.length).toBeGreaterThanOrEqual(8)
    for (const l of links) {
      const a = (propsOf(l).bind_anchors as { start: { id: string }; end: { id: string } })
      expect(byId.has(a.start.id), `${l.id} 起点 ${a.start.id} 不存在`).toBe(true)
      expect(byId.has(a.end.id), `${l.id} 终点 ${a.end.id} 不存在`).toBe(true)
    }
  })

  it('澄清池 run 位、滤池读值角色正确落到 3D 投影', () => {
    const cl = layout.items.find((i) => i.id === 'CL-203')
    expect(cl?.fields.run).toBe('wtp.clarifier_rake_run')
    const f1 = layout.items.find((i) => i.id === 'F-301')
    expect(f1?.fields.value).toBe('wtp.filter1_headloss')
  })
})
