/**
 * twin-demo 孪生演示画面结构防漂移（2026-12-07 重写）：设备表（id/tag/几何）、连线契约
 * （sys-line/point_position 相对化/端点=边中点）、角色约定（run→animation 布尔触发、
 * level→h、读数→text）、3D 铭牌 twin3d.label、值牌/按钮绑定面。
 * 终极判据：直接跑 @iotgit/hmi-core/twin 的 projectTwin（内联最小 classify），断言
 * links.length===6、设备/连线不进 skipped、inline 管件占地 hx≈0.672（拟合预设防回归）。
 */
import { describe, expect, it } from 'vitest'
import type { IDoneJson, IExportJson } from '@iotgit/hmi-core'
import { projectTwin, twinExtentsOf } from '@iotgit/hmi-core/twin'
import type { TwinClassify } from '@iotgit/hmi-core/twin'
import { buildTwinDemoScreen } from './twin-demo'
import { DEVICE_BY_ID } from './iot-catalog'

const doc = buildTwinDemoScreen()
const items = doc.json
const byId = new Map(items.map((i) => [i.id, i]))

type Side = 'lc' | 'rc' | 'tc' | 'bc'
type Box = { left: number; top: number; width: number; height: number }

/** 边中点纯函数（与 twin-demo 生成器/initial.ts 同式）——端点断言的重算依据 */
function sideMid(b: Box, side: Side): [number, number] {
  if (side === 'lc') return [b.left, b.top + b.height / 2]
  if (side === 'rc') return [b.left + b.width, b.top + b.height / 2]
  if (side === 'tc') return [b.left + b.width / 2, b.top]
  return [b.left + b.width / 2, b.top + b.height]
}

/** 设备表（规格冻结）：8 行（含区域框）；label = 3D 铭牌文字（区域框无铭牌） */
const TABLE: Array<{ id: string; tag: string; left: number; top: number; width: number; height: number; label?: string }> = [
  { id: 'zone-pumps', tag: 'ah-zone-frame', left: 288, top: 180, width: 320, height: 430 },
  { id: 'dev_pt1', tag: 'ah-tank', left: 70, top: 300, width: 125, height: 166, label: 'PT-501 吸水罐' },
  { id: 'dev_em1', tag: 'ah-pump', left: 360, top: 240, width: 128, height: 128, label: 'EM-301 1#泵' },
  { id: 'dev_em2', tag: 'ah-pump', left: 360, top: 430, width: 128, height: 128, label: 'EM-302 2#泵' },
  { id: 'gate-101', tag: 'ah-gate-valve', left: 560, top: 264, width: 128, height: 80, label: 'GV-101 闸阀' },
  { id: 'bfv-102', tag: 'ah-butterfly-valve', left: 560, top: 446, width: 128, height: 96, label: 'BFV-102 蝶阀' },
  { id: 'flow-101', tag: 'ah-flow-meter', left: 780, top: 240, width: 128, height: 128, label: 'FT-101 流量计' },
  { id: 'flow-102', tag: 'ah-flow-meter', left: 780, top: 446, width: 128, height: 128, label: 'FT-102 流量计' },
]

/** 真实设备（可作连线端点）：表里除区域框外的 7 件 */
const DEVICE_ROWS = TABLE.filter((r) => r.label !== undefined)
const DEVICE_IDS = new Set(DEVICE_ROWS.map((r) => r.id))
const lines = items.filter((i) => i.type === 'sys-line')

/** 平面 props 读取（保存态是裸值；类型仍按注册描述符声明） */
const p = (item: IDoneJson, key: string): unknown =>
  (item.props as Record<string, unknown>)[key]

describe('twin-demo 文档形状与 id 纪律', () => {
  it('形状可被 @iotgit/hmi-core 导出类型接受（无 cast 赋值即编译期判据）', () => {
    const asCore: IExportJson = doc
    expect(asCore.canvasCfg.width).toBe(1280)
    expect(asCore.canvasCfg.height).toBe(800)
    expect(doc.name).toBe('取水泵房（孪生演示）')
    expect(doc.group).toBe('工业 SCADA 演示')
  })

  it('id 全局唯一', () => {
    const ids = items.map((i) => i.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('8 个设备 id 与规格表逐字一致（e2e / 并行任务按此断言）', () => {
    for (const row of TABLE) expect(byId.has(row.id), `缺图元 ${row.id}`).toBe(true)
    expect(items.filter((i) => TABLE.some((r) => r.id === i.id))).toHaveLength(TABLE.length)
  })

  it('设备 tag 与几何（left/top/宽高）与规格表逐项一致', () => {
    for (const row of TABLE) {
      const item = byId.get(row.id)!
      expect(item.tag, `${row.id} tag`).toBe(row.tag)
      const b = item.binfo as Box
      expect({ left: b.left, top: b.top, width: b.width, height: b.height }, row.id)
        .toEqual({ left: row.left, top: row.top, width: row.width, height: row.height })
    }
  })

  it('旧件已删：无 ah-area-card、无风机 dev_env1', () => {
    expect(items.some((i) => i.tag === 'ah-area-card')).toBe(false)
    expect(items.some((i) => i.id === 'dev_env1')).toBe(false)
    expect(items.some((i) => i.tag === 'ah-fan')).toBe(false)
  })
})

describe('twin-demo 3D 铭牌（twin3d.label / 泵朝向）', () => {
  it('7 台设备都有中文铭牌（twin3d.label，不含 ah- 前缀）', () => {
    for (const row of DEVICE_ROWS) {
      const label = byId.get(row.id)!.twin3d?.label
      expect(label, `${row.id} 缺 twin3d.label`).toBe(row.label)
      expect(label!.startsWith('ah-'), `${row.id} 铭牌是 tag 而不是中文位号`).toBe(false)
      expect(label, `${row.id} 铭牌应为中文`).toMatch(/[\u4e00-\u9fa5]/)
    }
  })

  it('泵模型转 180°（吸入口朝 +x，转向来水方向）；其它设备不写 yawDeg', () => {
    expect(byId.get('dev_em1')!.twin3d).toMatchObject({ yawDeg: 180 })
    expect(byId.get('dev_em2')!.twin3d).toMatchObject({ yawDeg: 180 })
    for (const id of ['dev_pt1', 'gate-101', 'bfv-102', 'flow-101', 'flow-102']) {
      expect(byId.get(id)!.twin3d?.yawDeg, `${id} 不该转`).toBeUndefined()
    }
  })

  it('区域框不是设备：无 twin3d 铭牌', () => {
    expect(byId.get('zone-pumps')!.twin3d).toBeUndefined()
  })
})

describe('twin-demo sys-line 连线契约', () => {
  it('恰好 6 条连线，两端锚点都指向设备（不是区域框/文字）', () => {
    expect(lines).toHaveLength(6)
    for (const ln of lines) {
      expect(ln.tag).toBe('sys-line')
      const anchors = p(ln, 'bind_anchors') as { start: { type: Side; id: string }; end: { type: Side; id: string } }
      for (const a of [anchors.start, anchors.end]) {
        expect(DEVICE_IDS.has(a.id), `${ln.id} 端点 ${a.id} 不是设备`).toBe(true)
        expect(['lc', 'rc', 'tc', 'bc']).toContain(a.type)
      }
    }
  })

  it('point_position 首点相对化 (0,0)；端点像素 = 目标设备对应边中点（sideMid 重算，误差 <0.5）', () => {
    for (const ln of lines) {
      const binfo = ln.binfo as Box
      // 保存态：连线 binfo 原点 = 第一个点，宽高置 0
      expect(binfo.width).toBe(0)
      expect(binfo.height).toBe(0)
      const pts = p(ln, 'point_position') as { x: number; y: number }[]
      expect(pts.length).toBeGreaterThanOrEqual(2)
      expect(pts[0]).toEqual({ x: 0, y: 0 })
      const anchors = p(ln, 'bind_anchors') as { start: { type: Side; id: string }; end: { type: Side; id: string } }
      const startBox = byId.get(anchors.start.id)!.binfo as Box
      const endBox = byId.get(anchors.end.id)!.binfo as Box
      const abs = (pt: { x: number; y: number }): [number, number] => [binfo.left + pt.x, binfo.top + pt.y]
      const [sx, sy] = abs(pts[0]!)
      const [ex, ey] = abs(pts[pts.length - 1]!)
      const [sx0, sy0] = sideMid(startBox, anchors.start.type)
      const [ex0, ey0] = sideMid(endBox, anchors.end.type)
      expect(Math.abs(sx - sx0), `${ln.id} 起点 x`).toBeLessThan(0.5)
      expect(Math.abs(sy - sy0), `${ln.id} 起点 y`).toBeLessThan(0.5)
      expect(Math.abs(ex - ex0), `${ln.id} 终点 x`).toBeLessThan(0.5)
      expect(Math.abs(ey - ey0), `${ln.id} 终点 y`).toBeLessThan(0.5)
    }
  })

  it('拓扑：罐→双泵→闸阀/蝶阀→双流量计（备泵支路无断头）', () => {
    const edgeOf = (ln: IDoneJson): string => {
      const a = p(ln, 'bind_anchors') as { start: { id: string }; end: { id: string } }
      return `${a.start.id}->${a.end.id}`
    }
    expect(lines.map(edgeOf).sort()).toEqual([
      'dev_pt1->dev_em1', 'dev_pt1->dev_em2',
      'dev_em1->gate-101', 'gate-101->flow-101',
      'dev_em2->bfv-102', 'bfv-102->flow-102',
    ].sort())
  })
})

describe('twin-demo 角色绑定约定', () => {
  // 只统计**设备图元**的角色绑定（有 twin3d.label 的 7 件）；浮层件（KPI 卡/图例卡）另有 value/__sys 绑定
  const deviceItems = items.filter((i) => i.twin3d && (i.twin3d as { label?: string }).label)
  const allBinds = deviceItems.flatMap((i) => (i.binds ?? []).map((b) => ({ item: i, b })))

  it('bind_attr 只允许四个角色路径（animation/h/text/fill）', () => {
    for (const { b } of allBinds) {
      expect(['props.animation.val', 'props.h.val', 'props.text.val', 'props.fill.val'], `${b.id} → ${b.bind_attr}`)
        .toContain(b.bind_attr)
    }
  })

  it('所有 bind_id 命中 iot-catalog 目录（<devid>.<tag>）', () => {
    for (const { b } of allBinds) {
      const [devid, tag] = b.bind_id.split('.')
      expect(DEVICE_BY_ID[devid], `未知设备 ${devid}`).toBeDefined()
      expect(DEVICE_BY_ID[devid]?.tags.some((t) => t.tag === tag), `无点位 ${b.bind_id}`).toBe(true)
    }
  })

  it('泵：load_status → animation（布尔触发 true/false）与 fill（绿/灰）两条 bind', () => {
    for (const id of ['dev_em1', 'dev_em2']) {
      const binds = byId.get(id)!.binds!
      expect(binds.map((b) => b.bind_attr).sort()).toEqual(['props.animation.val', 'props.fill.val'])
      for (const b of binds) expect(b.bind_id).toBe(`${id}.load_status`)

      const anim = binds.find((b) => b.bind_attr === 'props.animation.val')!
      expect(anim.triggers).toHaveLength(2)
      const on = anim.triggers.find((t) => t.rule.operator === '>')!
      const off = anim.triggers.find((t) => t.rule.operator === '<=')!
      expect(on.change_attr[0]).toMatchObject({ target_id: id, target_attr: 'props.animation.val', target_value: true })
      expect(off.change_attr[0]).toMatchObject({ target_id: id, target_attr: 'props.animation.val', target_value: false })

      const fill = binds.find((b) => b.bind_attr === 'props.fill.val')!
      const ops = fill.triggers.map((t) => `${t.rule.operator}${String(t.rule.value)}`).sort()
      expect(ops).toEqual(['<=0.5', '>0.5'])
      expect(fill.triggers.find((t) => t.rule.operator === '>')!.change_attr[0])
        .toMatchObject({ target_attr: 'props.fill.val', target_value: '#2E7D32' })
      expect(fill.triggers.find((t) => t.rule.operator === '<=')!.change_attr[0])
        .toMatchObject({ target_attr: 'props.fill.val', target_value: '#8c8c8c' })
    }
    expect(byId.get('dev_em1')!.props).toMatchObject({ animation: false, fill: '#8c8c8c' })
    expect(byId.get('dev_em2')!.props).toMatchObject({ animation: false, fill: '#8c8c8c' })
  })

  it('阀：fill 开绿/关灰 + animation 布尔两档（只喂 3D）', () => {
    const cases: Array<[string, string]> = [['gate-101', 'dev_pt1.valve_open'], ['bfv-102', 'dev_wm1.valve_status']]
    for (const [id, field] of cases) {
      const binds = byId.get(id)!.binds!
      expect(binds.map((b) => b.bind_attr).sort()).toEqual(['props.animation.val', 'props.fill.val'])
      for (const b of binds) expect(b.bind_id).toBe(field)
      const anim = binds.find((b) => b.bind_attr === 'props.animation.val')!
      const on = anim.triggers.find((t) => t.rule.operator === '>')!
      const off = anim.triggers.find((t) => t.rule.operator === '<=')!
      expect(on.change_attr[0]).toMatchObject({ target_attr: 'props.animation.val', target_value: true })
      expect(off.change_attr[0]).toMatchObject({ target_attr: 'props.animation.val', target_value: false })
      const fill = binds.find((b) => b.bind_attr === 'props.fill.val')!
      expect(fill.triggers.find((t) => t.rule.operator === '>')!.change_attr[0])
        .toMatchObject({ target_value: '#2E7D32' })
      expect(fill.triggers.find((t) => t.rule.operator === '<=')!.change_attr[0])
        .toMatchObject({ target_value: '#8c8c8c' })
      expect(byId.get(id)!.props).toMatchObject({ fill: '#8c8c8c' })
    }
  })

  it('流量计：flow_rate → animation（>0.5 有流），两块各绑本支路水表', () => {
    const expectAnim: Record<string, string> = {
      'flow-101': 'dev_wm1.flow_rate',
      'flow-102': 'dev_wm2.flow_rate',
    }
    for (const [id, field] of Object.entries(expectAnim)) {
      const binds = byId.get(id)!.binds!
      expect(binds).toHaveLength(1)
      expect(binds[0]!.bind_attr).toBe('props.animation.val')
      expect(binds[0]!.bind_id).toBe(field)
    }
  })

  it('罐：level → h；旧的压力 text 死绑定已删', () => {
    const tank = byId.get('dev_pt1')!
    expect(tank.binds).toHaveLength(1)
    expect(tank.binds![0]!.bind_attr).toBe('props.h.val')
    expect(tank.binds![0]!.bind_id).toBe('dev_pt1.level')
    expect((tank.binds ?? []).some((b) => b.bind_attr === 'props.text.val')).toBe(false)
  })

  it('读数牌：四块 KPI 卡图元（R52）——id 稳定、值绑真实点位', () => {
    const expectVal: Record<string, string> = {
      'kpi-total-flow': 'dev_wm1.flow_rate',
      'kpi-press': 'dev_wm1.pressure',
      'kpi-level': 'dev_pt1.level',
      'kpi-em1': 'dev_em1.load_status',
    }
    for (const [id, field] of Object.entries(expectVal)) {
      const item = byId.get(id)
      expect(item, `缺 KPI 卡 ${id}`).toBeDefined()
      expect(item!.tag).toBe('ah-kpi-card')
      expect(item!.binds![0]!.bind_attr).toBe('props.value.val')
      expect(item!.binds![0]!.bind_id).toBe(field)
    }
  })
})

// R52：2D 面板外围（标题 / KPI 读数 / 图例）由图元组态——新增 ah-panel-title / ah-kpi-card /
// ah-legend 三个注册图元，可在组态编辑器拖放/改属性/绑点位；页面代码不写死 DOM。
describe('twin-demo 外围由图元组态（R52）', () => {
  it('标题卡 / KPI 卡 / 图例卡都是注册图元（非 text-vue 拼装）', () => {
    const title = byId.get('panel-title')!
    expect(title.tag).toBe('ah-panel-title')
    expect(p(title, 'title')).toBe('取水泵房（孪生演示）')
    expect(byId.get('legend-card')!.tag).toBe('ah-legend')
    for (const id of ['kpi-total-flow', 'kpi-press', 'kpi-level', 'kpi-em1']) {
      expect(byId.get(id)!.tag).toBe('ah-kpi-card')
    }
  })

  it('图例卡计数绑宿主合成点位（__sys.running/stopped/fault）', () => {
    const ids = (byId.get('legend-card')!.binds ?? []).map((b) => b.bind_id).sort()
    expect(ids).toEqual(['__sys.fault', '__sys.running', '__sys.stopped'])
  })

  it('画布内没有底部操作按钮图元（操作改由点图元弹面板）', () => {
    for (const id of ['btn-em1-on', 'btn-em1-off', 'btn-gate-on', 'btn-gate-off', 'btn-bfv-on', 'btn-bfv-off']) {
      expect(byId.get(id), `${id} 不应再是画布图元`).toBeUndefined()
    }
  })

  it('画布内位号文字保留（7 条），字号与 3D 铭牌同级（≤12）', () => {
    const labels = items.filter((i) => i.id.startsWith('text-vue-td-lbl') && !i.id.includes('val'))
    expect(labels).toHaveLength(7)
    for (const l of labels) expect(Number(p(l, 'fontSize'))).toBeLessThanOrEqual(12)
  })
})

describe('twin-demo projectTwin 强验证（内联最小 classify）', () => {
  /** 最小宿主判定：设备给 symbol 规则（inline 管件用内核 fitting 预设、罐用 vessel、立视用 box，
   *  与正式 classify 表同源）、sys-line→flow、text skip、区域框→area。 */
  const FITTING = twinExtentsOf('fitting')
  const VESSEL = twinExtentsOf('vessel')
  const BOX = twinExtentsOf('box')
  const INLINE_TAGS = new Set(['ah-gate-valve', 'ah-butterfly-valve', 'ah-flow-meter'])

  const classify = (item: IDoneJson): TwinClassify | null => {
    const tag = String(item.tag)
    if (tag === 'sys-line') return { link: 'flow' }
    if (tag === 'text-vue') return { skip: true }
    if (tag === 'ah-zone-frame') {
      return { area: { title: String((item.props as Record<string, unknown>).title ?? '') } }
    }
    if (tag === 'ah-tank') {
      return { symbol: { extents: VESSEL, binding: 'level', roles: { level: 'props.h.val' }, levelRange: [0, 100], model: 'tank' } }
    }
    if (tag === 'ah-pump') {
      return { symbol: { extents: BOX, binding: 'state', roles: { run: 'props.animation.val' }, model: 'pump' } }
    }
    if (INLINE_TAGS.has(tag)) {
      return { symbol: { extents: FITTING, orientation: 'inline', binding: 'state', roles: { run: 'props.animation.val' } } }
    }
    return null
  }
  const layout = projectTwin(doc, { classify })

  it('7 台设备全部投影、6 条连线全部成链（degenerate=0）', () => {
    expect(layout.items).toHaveLength(DEVICE_ROWS.length)
    expect(layout.items.map((it) => it.id).sort()).toEqual([...DEVICE_IDS].sort())
    expect(layout.links).toHaveLength(6)
    const ids = new Set(layout.items.map((it) => it.id))
    for (const ln of layout.links) {
      expect(ids.has(ln.from)).toBe(true)
      expect(ids.has(ln.to)).toBe(true)
      expect(ln.points.length).toBeGreaterThanOrEqual(2)
    }
  })

  it('设备/连线不进 skipped；区域框投影成「取水泵房」平台；角色点位读出', () => {
    const skipIds = new Set(layout.skipped.map((s) => s.id))
    for (const id of [...DEVICE_IDS, ...lines.map((l) => l.id)]) {
      expect(skipIds.has(id), `${id} 不应被跳过`).toBe(false)
    }
    expect(layout.areas).toHaveLength(1)
    expect(layout.areas[0]!.title).toBe('取水泵房')
    const em1 = layout.items.find((it) => it.id === 'dev_em1')!
    expect(em1.fields.run).toBe('dev_em1.load_status')
    expect(em1.label).toBe('EM-301 1#泵')
    const tank = layout.items.find((it) => it.id === 'dev_pt1')!
    expect(tank.fields.level).toBe('dev_pt1.level')
  })

  // R49 回归：inline 管件占地半长 = min(w,d)*0.42（fitting 预设），不是盒子宽/2。
  // 闸阀 128×80 px → w=3.2 m、inline 进深 d=1.6 m → hx=0.672 m；设备水平间距 2.3 m。
  it('管件占地 hx≈0.672（远小于设备间距的一半，3D 管线贴法兰不悬空）', () => {
    const gate = layout.items.find((it) => it.id === 'gate-101')!
    expect(gate.hx).toBeCloseTo(0.672, 3)
    const flow = layout.items.find((it) => it.id === 'flow-101')!
    const gapM = (flow.x - flow.hx) - (gate.x + gate.hx)
    expect(gate.hx).toBeLessThan(gapM / 2)
  })
})
