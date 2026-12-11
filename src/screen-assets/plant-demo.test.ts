/**
 * 水箱工艺演示画面（plant-demo）的组态结构契约。
 *
 * 这张画面的全部内容必须是**注册图元实例 + binds**（页面代码零硬编 DOM/SVG），
 * 所以本测试锁三件事：
 * 1. 文档形状（name/group/画布尺寸/图元数量）；
 * 2. 绑定面：plant_tank.level / plant_tank.setpoint / plant_pump.pump_run / plant_pump.flow
 *    四个点位都在，且 bind_attr 恒为 `props.<name>.val`、bind_id 恒为 `<devid>.<tag>`；
 * 3. 可写交互：按钮实例的 props.devid/props.tag 指向白名单里的可写位。
 *
 * 另附两组**孪生投影纪律**断言（本画面的 3D 投影靠它们保证不断裂）：
 * - 连线必须是 type/tag='sys-line'（ah-pipe 属 DISPLAY_ONLY → classify 判 skip，进不了 3D）；
 *   两端 bind_anchors 必须锚到**设备图元 id**，且设备图元 id 必须是 devid。
 * - 设备图元必须带 twin3d.label（3D 铭牌文字走图元顶层 twin3d，不依赖宿主 labelOf）。
 *
 * 终极判据：直接跑 @iotgit/hmi-core/twin 的 projectTwin（内联最小 classify），
 * 断言 2 台设备 + 1 条管线、设备/连线不进 skipped。
 */
import { describe, expect, it } from 'vitest'
import type { IDoneJson } from '@iotgit/hmi-core'
import { projectTwin, twinExtentsOf } from '@iotgit/hmi-core/twin'
import type { TwinClassify } from '@iotgit/hmi-core/twin'
import { buildPlantDemoScreen } from './plant-demo'
import { collectBinds } from '../lib/binds'
import { allSymbols } from '../symbols/registry'
import { classifyTwin } from '../twin/classify'

const doc = buildPlantDemoScreen()
const items = doc.json as IDoneJson[]
const byId = new Map(items.map((i) => [i.id, i]))

/** 平面 props（保存态是裸值，不是 {val} 描述符） */
const propsOf = (i: IDoneJson): Record<string, unknown> =>
  ((i as unknown as { props?: Record<string, unknown> }).props ?? {})
const tagOf = (i: IDoneJson): string => (i as unknown as { tag?: string }).tag ?? ''
const typeOf = (i: IDoneJson): string => (i as unknown as { type?: string }).type ?? ''
const bindsOf = (i: IDoneJson): Array<{ bind_id: string; bind_attr: string }> =>
  ((i as unknown as { binds?: Array<{ bind_id: string; bind_attr: string }> }).binds ?? [])

/** 仿真设备与点位（契约钉死的字段名：两个 devid = 两个物理对象） */
const DEV_TANK = 'plant_tank'
const DEV_PUMP = 'plant_pump'
/** 订阅面：四个模型量 + 控制模式（只读派生位，2026-12 审查 R2/R3 新增——
 *  区分"泵实际状态 pump_run"与"处于手动模式"，并给手动粘滞一个显式出口「投入自动」） */
const PLANT_FIELDS = ['plant_tank.level', 'plant_tank.setpoint', 'plant_pump.pump_run', 'plant_pump.flow', 'plant_pump.mode']
/** 可写位白名单（realtime.ts 的 WRITABLE，全字段名 <devid>.<tag>） */
const WRITABLE = new Set(['plant_pump.pump_run', 'plant_tank.setpoint'])

/** 设备图元（3D 投影出来的两台）：id = devid */
const DEVICE_IDS = new Set([DEV_TANK, DEV_PUMP])
/** sys-line 连线 */
const lines = items.filter((i) => typeOf(i) === 'sys-line')

describe('plant-demo 画面：文档形状', () => {
  it('画布 1280×800，组名与图元数量符合构图预期', () => {
    expect(doc.name).toBe('水箱工艺演示（plant 因果模型）')
    expect(doc.group).toBe('仿真演示')
    expect(doc.canvasCfg?.width).toBe(1280)
    expect(doc.canvasCfg?.height).toBe(800)
    expect(items.length).toBeGreaterThan(10)
    expect(doc.eventList).toEqual([])
    expect(doc.eventFlow).toEqual([])
  })

  it('id 全局唯一（E2E 锚点：运行页 DOM id = 图元 id）', () => {
    const ids = items.map((i) => i.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('全部图元在画布内', () => {
    for (const i of items) {
      const b = i.binfo
      expect(b.left, `${i.id} 越界`).toBeGreaterThanOrEqual(0)
      expect(b.top, `${i.id} 越界`).toBeGreaterThanOrEqual(0)
      expect(b.left + b.width, `${i.id} 越界`).toBeLessThanOrEqual(1280)
      expect(b.top + b.height, `${i.id} 越界`).toBeLessThanOrEqual(800)
    }
  })

  it('排版不重叠：任意两个图元的框不相交', () => {
    const hits: string[] = []
    for (let a = 0; a < items.length; a++) {
      for (let b = a + 1; b < items.length; b++) {
        const x = items[a]!.binfo
        const y = items[b]!.binfo
        const overlap = x.left < y.left + y.width && y.left < x.left + x.width &&
          x.top < y.top + y.height && y.top < x.top + x.height
        if (overlap) hits.push(`${items[a]!.id} × ${items[b]!.id}`)
      }
    }
    expect(hits).toEqual([])
  })
})

describe('plant-demo 画面：绑定面（五个点位）', () => {
  it('collectBinds 收集到的订阅面正是五个点位、两个 devid', () => {
    const { fields, devs } = collectBinds({ json: doc.json })
    expect(fields).toEqual([...PLANT_FIELDS].sort())
    expect(devs).toEqual([DEV_PUMP, DEV_TANK])
  })

  it('五个点位每个都出现在某个图元实例的 binds 里', () => {
    const seen = new Set(items.flatMap((i) => bindsOf(i).map((b) => b.bind_id)))
    for (const f of PLANT_FIELDS) expect(seen, `没有图元绑 ${f}`).toContain(f)
  })

  it('bind_attr 恒为 props.<name>.val，bind_id 恒为 <devid>.<tag>', () => {
    for (const i of items) {
      for (const b of bindsOf(i)) {
        expect(b.bind_attr, `${i.id} 的 bind_attr 不以 .val 结尾`).toMatch(/^props\.[a-zA-Z_]+\.val$/)
        expect(b.bind_id, `${i.id} 的 bind_id 不是 <devid>.<tag>`).toMatch(/^[a-z0-9_]+\.[a-z0-9_]+$/)
      }
    }
  })

  it('液位绑 props.h.val（罐），数值块绑 props.value.val，徽标绑 props.state.val', () => {
    expect(bindsOf(byId.get(DEV_TANK)!)).toEqual([
      expect.objectContaining({ bind_id: 'plant_tank.level', bind_attr: 'props.h.val' }),
    ])
    expect(bindsOf(byId.get('pd-vb-level')!)).toEqual([
      expect.objectContaining({ bind_id: 'plant_tank.level', bind_attr: 'props.value.val' }),
    ])
    expect(bindsOf(byId.get('pd-vb-flow')!)).toEqual([
      expect.objectContaining({ bind_id: 'plant_pump.flow', bind_attr: 'props.value.val' }),
    ])
    expect(bindsOf(byId.get('pd-vb-sp')!)).toEqual([
      expect.objectContaining({ bind_id: 'plant_tank.setpoint', bind_attr: 'props.value.val' }),
    ])
    expect(bindsOf(byId.get('pd-badge')!)).toEqual([
      expect.objectContaining({ bind_id: 'plant_pump.pump_run', bind_attr: 'props.state.val' }),
    ])
  })

  it('泵的运行位两档由 trig 写 true/false（CSS 只认 animation="true"）', () => {
    const pump = byId.get(DEV_PUMP)!
    const anim = (pump as unknown as { binds: Array<{ bind_attr: string; triggers: Array<{ rule: { operator: string; value: unknown }; change_attr: Array<{ target_attr: string; target_value: unknown }> }> }> }).binds
      .find((b) => b.bind_attr === 'props.animation.val')
    expect(anim, '泵缺 props.animation.val 绑定').toBeTruthy()
    expect(anim!.triggers).toHaveLength(2)
    const written = anim!.triggers.flatMap((t) => t.change_attr.map((c) => c.target_value))
    expect(written).toEqual([true, false])
    for (const t of anim!.triggers) {
      expect(t.change_attr[0]!.target_attr).toBe('props.animation.val')
    }
  })
})

describe('plant-demo 画面：可写交互（按钮实例）', () => {
  const buttons = items.filter((i) => tagOf(i) === 'ah-push-button')

  it('至少两个 ah-push-button，且都指向白名单里的可写位', () => {
    expect(buttons.length).toBeGreaterThanOrEqual(2)
    for (const b of buttons) {
      const p = propsOf(b)
      expect(p.devid, `${b.id} 的 devid 不是仿真设备`).toMatch(/^plant_(tank|pump)$/)
      expect(String(p.tag), `${b.id} 的 tag 不可写`).toBeTruthy()
      expect(WRITABLE.has(`${String(p.devid)}.${String(p.tag)}`), `${b.id} 的 ${String(p.devid)}.${String(p.tag)} 不在可写白名单`).toBe(true)
      expect(typeof p.value).toBe('number')
    }
  })

  it('启泵写 pump_run=1、停泵写 pump_run=0、还有写 setpoint 的控件（SP=90% 与 投入自动）', () => {
    const byTag = new Map(buttons.map((b) => {
      const p = propsOf(b)
      return [`${String(p.devid)}.${String(p.tag)}=${String(p.value)}`, b] as const
    }))
    expect(byTag.has('plant_pump.pump_run=1'), '缺启泵按钮（plant_pump.pump_run=1）').toBe(true)
    expect(byTag.has('plant_pump.pump_run=0'), '缺停泵按钮（plant_pump.pump_run=0）').toBe(true)
    expect([...byTag.keys()].some((k) => k.startsWith('plant_tank.setpoint=')), '缺写 plant_tank.setpoint 的控件').toBe(true)
    // 「投入自动」= 手动模式粘滞的显式出口：写 setpoint 才回 auto（R2 修复的可交互面）
    expect(byTag.has('plant_tank.setpoint=50'), '缺「投入自动」按钮（plant_tank.setpoint=50 切回 auto）').toBe(true)
  })

  it('有控制模式徽标（自动/手动）：state 绑 plant_pump.mode，档位文案两档', () => {
    const modeBadge = items.find((i) => i.id === 'pd-badge-mode')
    expect(modeBadge, '缺控制模式徽标 pd-badge-mode').toBeTruthy()
    const b = bindsOf(modeBadge!).find((x) => x.bind_id === 'plant_pump.mode')
    expect(b, '模式徽标没有绑 plant_pump.mode').toBeTruthy()
    expect(b!.bind_attr).toBe('props.state.val')
    const texts = String(propsOf(modeBadge!).texts)
    expect(texts.split(',')).toEqual(['自动', '手动']) // state 0=自动 / 1=手动
  })

  it('按钮带注册项自带的 click 事件模板（$rsiot.send(devid, tag, value)）', () => {
    for (const b of buttons) {
      const events = (b as unknown as { events?: Array<{ type: string; custom_code: string }> }).events ?? []
      const click = events.find((e) => e.type === 'click')
      expect(click, `${b.id} 缺 click 事件`).toBeTruthy()
      expect(click!.custom_code).toContain('$rsiot.send')
      expect(click!.custom_code).toContain('props.devid.val')
      expect(click!.custom_code).toContain('props.tag.val')
      expect(click!.custom_code).toContain('props.value.val')
    }
  })
})

// ── 孪生投影纪律（本画面的 3D 投影靠这几条不断裂） ─────────────────────────
describe('plant-demo 孪生纪律：连线 / 设备 id / 铭牌', () => {
  it('至少一条 type===\'sys-line\' 的 json 项（ah-pipe 属 DISPLAY_ONLY，进不了 3D）', () => {
    expect(lines.length).toBeGreaterThanOrEqual(1)
    for (const ln of lines) {
      expect(ln.tag, `${ln.id} 的 tag 必须是 sys-line`).toBe('sys-line')
    }
  })

  it('连线两端 bind_anchors 的 id 都是设备图元 id（不是展示件、不是字面量坐标）', () => {
    for (const ln of lines) {
      const anchors = (ln as unknown as { props: { bind_anchors: { start: { type: string; id: string }; end: { type: string; id: string } } } }).props.bind_anchors
      for (const a of [anchors.start, anchors.end]) {
        expect(DEVICE_IDS.has(a.id), `${ln.id} 端点 ${a.id} 不是设备图元`).toBe(true)
        expect(['lc', 'rc', 'tc', 'bc']).toContain(a.type)
      }
    }
  })

  it('连线端点像素 = 设备对应边中点（binfo 重算，误差 <0.5）', () => {
    type Box = { left: number; top: number; width: number; height: number }
    const sideMid = (b: Box, side: string): [number, number] => {
      if (side === 'lc') return [b.left, b.top + b.height / 2]
      if (side === 'rc') return [b.left + b.width, b.top + b.height / 2]
      if (side === 'tc') return [b.left + b.width / 2, b.top]
      return [b.left + b.width / 2, b.top + b.height]
    }
    for (const ln of lines) {
      const binfo = ln.binfo as Box
      expect(binfo.width).toBe(0)
      expect(binfo.height).toBe(0)
      const pts = (ln as unknown as { props: { point_position: { x: number; y: number }[] } }).props.point_position
      expect(pts.length).toBeGreaterThanOrEqual(2)
      expect(pts[0]).toEqual({ x: 0, y: 0 })
      const anchors = (ln as unknown as { props: { bind_anchors: { start: { type: string; id: string }; end: { type: string; id: string } } } }).props.bind_anchors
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

  it('设备图元 id 与 devid 一致（faultOf 靠 `${item.id}.__prio` 查告警）', () => {
    for (const id of DEVICE_IDS) {
      expect(byId.has(id), `缺设备图元 ${id}`).toBe(true)
    }
    // 反向：没有第三个无 devid 的设备图元（液位计这类会变成 3D 里的幽灵设备）
    const deviceTags = new Set(['ah-tank', 'ah-pump'])
    const deviceItems = items.filter((i) => deviceTags.has(tagOf(i)))
    expect(deviceItems).toHaveLength(2)
    for (const it of deviceItems) expect(DEVICE_IDS.has(it.id), `${it.id} 的 id 不是 devid`).toBe(true)
  })

  it('每个设备图元都有 twin3d.label（3D 铭牌走图元顶层，不退化成 tag）', () => {
    for (const id of DEVICE_IDS) {
      const label = (byId.get(id) as unknown as { twin3d?: { label?: string } }).twin3d?.label
      expect(label, `${id} 缺 twin3d.label`).toBeTruthy()
      expect(label!.startsWith('ah-'), `${id} 铭牌是 tag 而不是中文位号`).toBe(false)
      expect(label, `${id} 铭牌应为中文`).toMatch(/[\u4e00-\u9fa5]/)
    }
    expect((byId.get(DEV_TANK) as unknown as { twin3d?: { label?: string } }).twin3d?.label).toBe('TK-101 水箱')
    expect((byId.get(DEV_PUMP) as unknown as { twin3d?: { label?: string } }).twin3d?.label).toBe('P-101 泵')
  })

  it('泵模型转 180°（吸入口朝来水方向，罐在左）', () => {
    expect((byId.get(DEV_PUMP) as unknown as { twin3d?: { yawDeg?: number } }).twin3d?.yawDeg).toBe(180)
  })
})

describe('plant-demo projectTwin 强验证（内联最小 classify）', () => {
  /** 最小宿主判定：设备给 symbol 规则（罐用 vessel、泵用 box）、sys-line→flow、其余展示件 skip。 */
  const VESSEL = twinExtentsOf('vessel')
  const BOX = twinExtentsOf('box')

  const classify = (item: IDoneJson): TwinClassify | null => {
    const tag = String(item.tag)
    if (tag === 'sys-line') return { link: 'flow' }
    if (tag === 'text-vue') return { skip: true }
    if (tag === 'ah-tank') {
      return { symbol: { extents: VESSEL, binding: 'level', roles: { level: 'props.h.val' }, levelRange: [0, 100], model: 'tank' } }
    }
    if (tag === 'ah-pump') {
      return { symbol: { extents: BOX, binding: 'state', roles: { run: 'props.animation.val' }, model: 'pump' } }
    }
    return { skip: true }
  }
  const layout = projectTwin(doc, { classify })

  it('2 台设备 + 1 条管线全部投影（设备/连线不进 skipped）', () => {
    expect(layout.items).toHaveLength(2)
    expect(layout.items.map((it) => it.id).sort()).toEqual([...DEVICE_IDS].sort())
    expect(layout.links).toHaveLength(1)
    const ids = new Set(layout.items.map((it) => it.id))
    for (const ln of layout.links) {
      expect(ids.has(ln.from)).toBe(true)
      expect(ids.has(ln.to)).toBe(true)
      expect(ln.points.length).toBeGreaterThanOrEqual(2)
    }
    const skipIds = new Set(layout.skipped.map((s) => s.id))
    for (const id of [...DEVICE_IDS, ...lines.map((l) => l.id)]) {
      expect(skipIds.has(id), `${id} 不应被跳过`).toBe(false)
    }
  })

  it('角色点位读出（罐=level、泵=run），3D 铭牌取 twin3d.label', () => {
    const tank = layout.items.find((it) => it.id === DEV_TANK)!
    expect(tank.fields.level).toBe('plant_tank.level')
    expect(tank.label).toBe('TK-101 水箱')
    const pump = layout.items.find((it) => it.id === DEV_PUMP)!
    expect(pump.fields.run).toBe('plant_pump.pump_run')
    expect(pump.label).toBe('P-101 泵')
  })
})

describe('plant-demo 用宿主真 classify 投影（运行页走的就是这条链路）', () => {
  const layout = projectTwin(doc, { classify: classifyTwin })

  it('真表下同样是 2 台设备 + 1 条管线，且没有未投影项', () => {
    expect(layout.items).toHaveLength(2)
    expect(layout.items.map((it) => it.id).sort()).toEqual([DEV_PUMP, DEV_TANK])
    expect(layout.links).toHaveLength(1)
    expect(layout.skipped).toEqual([])
    expect(layout.notes ?? []).toEqual([])
  })

  it('设备模型键是 tank / pump（不是 generic 兜底灰盒），铭牌是中文位号', () => {
    const tank = layout.items.find((it) => it.id === DEV_TANK)!
    const pump = layout.items.find((it) => it.id === DEV_PUMP)!
    expect(tank.model).toBe('tank')
    expect(pump.model).toBe('pump')
    expect(tank.label).toBe('TK-101 水箱')
    expect(pump.label).toBe('P-101 泵')
    expect(tank.fields.level).toBe('plant_tank.level')
    expect(pump.fields.run).toBe('plant_pump.pump_run')
  })

  it('管线是流体管（medium=flow → kind=flow），两端就是这两台设备', () => {
    const ln = layout.links[0]!
    expect(ln.kind).toBe('flow')
    expect([ln.from, ln.to].sort()).toEqual([DEV_PUMP, DEV_TANK].sort())
    expect(ln.points.length).toBeGreaterThanOrEqual(2)
  })
})

describe('plant-demo 画面：导入契约（Jr：平面 props 键 ⊆ 注册表键）', () => {
  it('所有图元的 props 键都在注册表里（多键导入即抛 undefined.val）', () => {
    for (const i of items) {
      const tag = tagOf(i)
      const sym = allSymbols().find((s) => s.id === tag)
      if (!sym) continue // text-vue 是内核系统件，不在本仓注册表
      const allowed = new Set(Object.keys(sym.props))
      for (const k of Object.keys(propsOf(i))) {
        expect(allowed.has(k), `${i.id}（${tag}）用了未注册的 props 键 ${k}`).toBe(true)
      }
    }
  })

  it('用到的图元 key 全部已注册（ah-tank / ah-pump / ah-value-block / ah-status-badge / ah-panel-title / ah-push-button）', () => {
    const used = new Set(items.map(tagOf))
    for (const key of [
      'ah-tank', 'ah-pump', 'ah-value-block', 'ah-status-badge',
      'ah-panel-title', 'ah-push-button',
    ]) {
      expect(used, `画面没用 ${key}`).toContain(key)
      expect(allSymbols().some((s) => s.id === key), `${key} 未注册`).toBe(true)
    }
  })

  it('不再有 ah-pipe（2D 专用管线，classify 判 skip，进不了 3D）与 ah-level-gauge（无 devid 的第三台设备）', () => {
    const used = new Set(items.map(tagOf))
    expect(used.has('ah-pipe'), 'ah-pipe 是 DISPLAY_ONLY，孪生连线必须用 sys-line').toBe(false)
    expect(used.has('ah-level-gauge'), 'ah-level-gauge 无 devid，会在 3D 里变成幽灵设备').toBe(false)
  })
})
