/**
 * 净水工艺演示画面（plant-demo）的组态结构契约。
 *
 * 这张画面的全部内容必须是**注册图元实例 + binds**（页面代码零硬编 DOM/SVG），
 * 所以本测试锁五件事：
 * 1. 文档形状（name/group/画布尺寸/图元数量）；
 * 2. 绑定面：净水线各设备的点位都在，且 bind_attr 恒为 `props.<name>.val`、bind_id 恒为 `<devid>.<tag>`；
 * 3. 可写交互：7 个按钮的 props.devid/props.tag 指向白名单里的可写位；
 * 4. 孪生投影纪律：6 台设备（id = devid）+ 5 条 sys-line（锚在设备上）+ 每个设备有中文 twin3d.label；
 * 5. 真 classify 投影 = 6 台设备 + 5 条管线、零未投影、排版不重叠（1280×800 内）。
 *
 * 终极判据：直接跑 @iotgit/hmi-core/twin 的 projectTwin（宿主真 classify），
 * 断言设备/管线数量与模型键、跳过表为空。
 */
import { describe, expect, it } from 'vitest'
import type { IDoneJson } from '@iotgit/hmi-core'
import { projectTwin } from '@iotgit/hmi-core/twin'
import { buildPlantDemoScreen } from './plant-demo'
import { DEMO_GROUP } from './demo-group'
import { collectBinds } from '../lib/binds'
import { allSymbols } from '../symbols/registry'
import { packSymbols } from '../symbols/pack-symbols'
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

/** 六个位号保留作图元/3D 投影 id；数据与命令统一指向 plant_demo 单设备因果模型 */
const DEV_TANK = 'plant_tank'
const DEV_PUMP = 'plant_pump'
const DEV_FILTER = 'plant_filter'
const DEV_CLEAR = 'plant_clear'
const DEV_DOSE = 'plant_dose'
const DEV_SUPPLY = 'plant_supply'
const DEVICE_IDS = new Set([DEV_TANK, DEV_PUMP, DEV_FILTER, DEV_CLEAR, DEV_DOSE, DEV_SUPPLY])
const CAUSAL = 'plant_demo'

/** 订阅面：全部落在同一个因果设备上（单设备 Lua 推进整条工艺链） */
const PLANT_FIELDS = [
  'plant_demo.tank_level',
  'plant_demo.pump_run', 'plant_demo.pump_mode',
  'plant_demo.filter_dp',
  'plant_demo.clear_level', 'plant_demo.clear_chlorine',
  'plant_demo.dose_speed',
  'plant_demo.supply_speed', 'plant_demo.supply_mode', 'plant_demo.supply_pressure', 'plant_demo.supply_demand',
]
/** 可写位白名单（单设备因果模型的 on_write 接受面） */
const WRITABLE = new Set([
  'plant_demo.pump_run', 'plant_demo.tank_setpoint',
  'plant_demo.filter_backwash', 'plant_demo.dose_speed',
  'plant_demo.supply_setpoint',
])
/** sys-line 连线 */
const lines = items.filter((i) => typeOf(i) === 'sys-line')

describe('plant-demo 画面：文档形状', () => {
  it('画布 1280×800，组名与图元数量符合构图预期', () => {
    expect(doc.name).toBe('净水工艺演示（plant 因果模型）')
    expect(doc.group).toBe(DEMO_GROUP)
    expect(doc.canvasCfg?.width).toBe(1280)
    expect(doc.canvasCfg?.height).toBe(800)
    expect(items.length).toBeGreaterThan(20)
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

  it('排版不重叠：任意两个图元的框不相交（管线是连接件，显式排除）', () => {
    // sys-line 是零尺寸连接件，线头**有意**落在所连设备的包围盒之内（flushPort 按符号图形
    // 内边距内缩——纪律 C）。原写法靠"线头恰在包围盒边上"才不报重叠，属碰巧成立；
    // 这里显式排除管线，只检查有尺寸的图元之间互不相交。
    const solids = items.filter((i) => typeOf(i) !== 'sys-line')
    const hits: string[] = []
    for (let a = 0; a < solids.length; a++) {
      for (let b = a + 1; b < solids.length; b++) {
        const x = solids[a]!.binfo
        const y = solids[b]!.binfo
        const overlap = x.left < y.left + y.width && y.left < x.left + x.width &&
          x.top < y.top + y.height && y.top < x.top + x.height
        if (overlap) hits.push(`${solids[a]!.id} × ${solids[b]!.id}`)
      }
    }
    expect(hits).toEqual([])
  })
})

describe('plant-demo 画面：绑定面（净水线点位）', () => {
  it('collectBinds 收集到的订阅面正是这些点位、六个 devid', () => {
    const { fields, devs } = collectBinds({ json: doc.json })
    expect(fields).toEqual([...PLANT_FIELDS].sort())
    expect(devs).toEqual([CAUSAL])
  })

  it('每个点位都出现在某个图元实例的 binds 里', () => {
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

  it('液位绑 props.h.val（两个罐），数值块绑 props.value.val，徽标绑 props.state.val', () => {
    expect(bindsOf(byId.get(DEV_TANK)!)).toEqual([
      expect.objectContaining({ bind_id: 'plant_demo.tank_level', bind_attr: 'props.h.val' }),
    ])
    expect(bindsOf(byId.get(DEV_CLEAR)!)).toEqual([
      expect.objectContaining({ bind_id: 'plant_demo.clear_level', bind_attr: 'props.h.val' }),
    ])
    for (const [id, field] of [
      ['pd-vb-tk101', 'plant_demo.tank_level'],
      ['pd-vb-tk102', 'plant_demo.clear_level'],
      ['pd-vb-chlorine', 'plant_demo.clear_chlorine'],
      ['pd-vb-dp', 'plant_demo.filter_dp'],
      ['pd-vb-press', 'plant_demo.supply_pressure'],
      ['pd-vb-demand', 'plant_demo.supply_demand'],
    ] as const) {
      expect(bindsOf(byId.get(id)!), `${id} 绑定不对`).toEqual([
        expect.objectContaining({ bind_id: field, bind_attr: 'props.value.val' }),
      ])
    }
    expect(bindsOf(byId.get('pd-badge-pump')!)).toEqual([
      expect.objectContaining({ bind_id: 'plant_demo.pump_run', bind_attr: 'props.state.val' }),
    ])
  })

  it('泵的运行位两档由 trig 写 true/false（CSS 只认 animation="true"）', () => {
    for (const dev of [DEV_PUMP]) {
      const pump = byId.get(dev)!
      const anim = (pump as unknown as { binds: Array<{ bind_attr: string; triggers: Array<{ rule: { operator: string; value: unknown }; change_attr: Array<{ target_attr: string; target_value: unknown }> }> }> }).binds
        .find((b) => b.bind_attr === 'props.animation.val')
      expect(anim, `${dev} 缺 props.animation.val 绑定`).toBeTruthy()
      expect(anim!.triggers).toHaveLength(2)
      const written = anim!.triggers.flatMap((t) => t.change_attr.map((c) => c.target_value))
      expect(written).toEqual([true, false])
      for (const t of anim!.triggers) {
        expect(t.change_attr[0]!.target_attr).toBe('props.animation.val')
      }
    }
  })
})

describe('plant-demo 画面：可写交互（7 个按钮）', () => {
  const buttons = items.filter((i) => tagOf(i) === 'ah-push-button')

  it('七个 ah-push-button，且都指向白名单里的可写位', () => {
    expect(buttons).toHaveLength(7)
    for (const b of buttons) {
      const p = propsOf(b)
      expect(String(p.devid), `${b.id} 的 devid 不是因果设备`).toBe(CAUSAL)
      expect(String(p.tag), `${b.id} 的 tag 不可写`).toBeTruthy()
      expect(WRITABLE.has(`${String(p.devid)}.${String(p.tag)}`), `${b.id} 的 ${String(p.devid)}.${String(p.tag)} 不在可写白名单`).toBe(true)
      expect(typeof p.value).toBe('number')
    }
  })

  it('覆盖七条命令：启/停泵、投入自动、反洗/停止反洗、加药 70%、压力 3.5 bar', () => {
    const keys = new Set(buttons.map((b) => {
      const p = propsOf(b)
      return `${String(p.devid)}.${String(p.tag)}=${String(p.value)}`
    }))
    expect(keys.has('plant_demo.pump_run=1'), '缺启泵按钮').toBe(true)
    expect(keys.has('plant_demo.pump_run=0'), '缺停泵按钮').toBe(true)
    expect(keys.has('plant_demo.tank_setpoint=50'), '缺「投入自动」按钮').toBe(true)
    expect(keys.has('plant_demo.filter_backwash=1'), '缺「反洗」按钮').toBe(true)
    expect(keys.has('plant_demo.filter_backwash=0'), '缺「停止反洗」按钮').toBe(true)
    expect(keys.has('plant_demo.dose_speed=70'), '缺「加药 70%」按钮').toBe(true)
    expect(keys.has('plant_demo.supply_setpoint=3.5'), '缺「压力 3.5」按钮').toBe(true)
  })

  it('三个状态徽标：P-101 泵状态 / P-101 模式 / P-102 模式（文案两档）', () => {
    const badges = items.filter((i) => tagOf(i) === 'ah-status-badge')
    expect(badges).toHaveLength(3)
    for (const [id, field] of [
      ['pd-badge-pump', 'plant_demo.pump_run'],
      ['pd-badge-pump-mode', 'plant_demo.pump_mode'],
      ['pd-badge-supply-mode', 'plant_demo.supply_mode'],
    ] as const) {
      const b = byId.get(id)
      expect(b, `缺徽标 ${id}`).toBeTruthy()
      expect(bindsOf(b!).find((x) => x.bind_id === field)?.bind_attr).toBe('props.state.val')
    }
    // 前两段必须是 自动/手动（组件要求 texts ≥5 段才覆盖默认五词表，其余段在 state 0/1 不可达）
    expect(String(propsOf(byId.get('pd-badge-pump-mode')!).texts).split(',').slice(0, 2)).toEqual(['自动', '手动'])
    expect(String(propsOf(byId.get('pd-badge-supply-mode')!).texts).split(',').slice(0, 2)).toEqual(['自动', '手动'])
    // 运行时契约：AhStatusBadge 只有 ≥5 段才采用自定义文案，否则回落默认五词表（运行页会显示错词）
    for (const b of badges) {
      const words = String(propsOf(b).texts ?? '').split(',').map((x) => x.trim()).filter(Boolean)
      expect(words.length, `${b.id} 的 texts 少于 5 段，运行页会回落默认文案`).toBeGreaterThanOrEqual(5)
    }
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
  it('五条 type===\'sys-line\' 的连线（ah-pipe 属 DISPLAY_ONLY，进不了 3D）', () => {
    expect(lines).toHaveLength(5)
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

  it('管线「视觉连接」四条纪律（独立数值断言，不复用 flushPort）', () => {
    type Box = { left: number; top: number; width: number; height: number }
    type Anchors = { start: { type: string; id: string }; end: { type: string; id: string } }
    const anchorsOf = (ln: unknown) => (ln as { props: { bind_anchors: Anchors } }).props.bind_anchors
    const ptsOf = (ln: unknown) => (ln as { props: { point_position: { x: number; y: number }[] } }).props.point_position
    const midY = (id: string): number => { const b = byId.get(id)!.binfo as Box; return b.top + b.height / 2 }
    const midX = (id: string): number => { const b = byId.get(id)!.binfo as Box; return b.left + b.width / 2 }

    // ── 结构不变量（孪生纪律 1）：binfo 原点 = 第一个点、宽高置 0、相对坐标从 (0,0) 起 ──
    for (const ln of lines) {
      const b = ln.binfo as Box
      expect(b.width, `${ln.id} binfo.width`).toBe(0)
      expect(b.height, `${ln.id} binfo.height`).toBe(0)
      expect(ptsOf(ln)[0], `${ln.id} 首点`).toEqual({ x: 0, y: 0 })
    }

    // ── 纪律 A：主线五台设备 center-y 严格一致（错位 = 3D 管线中段拐深度弯） ──
    const main = [DEV_TANK, DEV_PUMP, DEV_FILTER, DEV_CLEAR, DEV_SUPPLY]
    for (const id of main) expect(midY(id), `${id} 的 center-y 与 TK-101 不一致`).toBe(midY(DEV_TANK))

    // ── 纪律 B：净间距 ≥ 设备宽度的 0.7 倍（22~34px 的短桩在 3D 里读不出连接） ──
    for (let i = 0; i < main.length - 1; i++) {
      const a = byId.get(main[i]!)!.binfo as Box, b = byId.get(main[i + 1]!)!.binfo as Box
      const gap = b.left - (a.left + a.width)
      expect(gap, `${main[i]} → ${main[i + 1]} 净间距`).toBeGreaterThanOrEqual(90)
      expect(gap).toBeGreaterThanOrEqual(Math.min(a.width, b.width) * 0.7)
    }

    // ── 纪律 C：2D 线头按符号图形内边距内缩（落在罐体壁/接管端，而不是包围盒边） ──
    const insetOf = (devId: string): number => {
      const tag = tagOf(byId.get(devId)!)
      if (tag === 'ah-tank') return 6.25 / 48 // 罐体 rect x=7..41（viewBox 48）
      if (tag === 'ah-pump') return 2 / 64 // 接管 rect x=2..62
      if (tag === 'pi-filter') return 2 / 50 // 接管 1..47（viewBox −1..49）
      throw new Error(`主线不该出现 ${tag}`)
    }
    /** axis = 管线延展方向：'x' 水平（两端等 y）/ 'y' 垂直（两端等 x） */
    const straight = (ln: unknown, axis: 'x' | 'y'): Array<[number, number]> => {
      const pts = ptsOf(ln)
      expect(pts.length, '管线应是两点直线（没有折线）').toBe(2)
      const b = (ln as { binfo: Box }).binfo
      const abs = pts.map((p) => [b.left + p.x, b.top + p.y] as [number, number])
      const same = axis === 'x' ? 1 : 0
      expect(Math.abs(abs[0]![same] - abs[1]![same]), '两端应等高/等宽（直线）').toBeLessThan(0.5)
      return abs
    }
    const mainLinks: Array<[string, string, string]> = [
      ['ln-tank-pump', DEV_TANK, DEV_PUMP], ['ln-pump-filter', DEV_PUMP, DEV_FILTER],
      ['ln-filter-clear', DEV_FILTER, DEV_CLEAR], ['ln-clear-supply', DEV_CLEAR, DEV_SUPPLY],
    ]
    for (const [lnId, a, b] of mainLinks) {
      const ba = byId.get(a)!.binfo as Box, bb = byId.get(b)!.binfo as Box
      const abs = straight(byId.get(lnId)!, 'x')
      const [sx] = abs[0]!, [ex] = abs[1]!
      // 起点 = a 的右边中点向内缩 inset×宽；终点 = b 的左边中点向内缩
      expect(Math.abs(sx - (ba.left + ba.width * (1 - insetOf(a)))), `${lnId} 起点应贴 ${a} 的罐壁/接管端`).toBeLessThan(0.5)
      expect(Math.abs(ex - (bb.left + bb.width * insetOf(b))), `${lnId} 终点应贴 ${b} 的接管端`).toBeLessThan(0.5)
      // 且确实在包围盒**之内**（不是画到包围盒边——那是 2D 露缝的根源）
      expect(sx, `${lnId} 起点没内缩进 ${a}`).toBeLessThan(ba.left + ba.width - 1)
      expect(ex, `${lnId} 终点没内缩进 ${b}`).toBeGreaterThan(bb.left + 1)
    }

    // ── 纪律 D：加药支管——垂直直线、中心 x 与两台设备一致、线头落在圆顶/罐底图形上 ──
    const dose = byId.get('ln-dose-clear')!
    const dabs = straight(dose, 'y')
    expect(midX(DEV_DOSE)).toBe(midX(DEV_CLEAR))
    const db = byId.get(DEV_DOSE)!.binfo as Box, cb = byId.get(DEV_CLEAR)!.binfo as Box
    const [, sy] = dabs[0]!, [, ey] = dabs[1]!
    // 起点：计量泵圆顶在 viewBox y=10（框 −1..49）→ 距框顶 22%（画到框顶就离圆顶 20px——首版"竖管悬空"）
    expect(Math.abs(sy - (db.top + (11 / 50) * db.height)), '加药线起点应落在计量泵圆顶').toBeLessThan(0.5)
    // 终点：清水池罐底 rect y=57（框高 64，含描边 6.25）
    expect(Math.abs(ey - (cb.top + cb.height * (1 - 6.25 / 64))), '加药线终点应落在清水池罐底').toBeLessThan(0.5)
    // 朝向（内核 sideOf 按端点相对中心的方向判定）：起点在泵中心之上 → z−；终点在池中心之下 → z+
    expect(sy).toBeLessThan(midY(DEV_DOSE))
    expect(ey).toBeGreaterThan(midY(DEV_CLEAR))
    expect(anchorsOf(dose).start.id).toBe(DEV_DOSE)
    expect(anchorsOf(dose).end.id).toBe(DEV_CLEAR)
  })

  it('设备图元恰好 6 台，id 与 devid 一致（faultOf 靠 `${item.id}.__prio` 查告警）', () => {
    const deviceTags = new Set(['ah-tank', 'ah-pump', 'pi-filter', 'pi-pump-metering'])
    const deviceItems = items.filter((i) => deviceTags.has(tagOf(i)))
    expect(deviceItems).toHaveLength(6)
    for (const it of deviceItems) expect(DEVICE_IDS.has(it.id), `${it.id} 的 id 不是 devid`).toBe(true)
    for (const id of DEVICE_IDS) expect(byId.has(id), `缺设备图元 ${id}`).toBe(true)
  })

  it('每个设备图元都有中文 twin3d.label（3D 铭牌走图元顶层，不退化成 tag）', () => {
    const labels: Record<string, string> = {
      plant_tank: 'TK-101 原水池',
      plant_pump: 'P-101 进水泵',
      plant_filter: 'FIL-101 滤池',
      plant_clear: 'TK-102 清水池',
      plant_dose: 'DOS-101 计量泵',
      plant_supply: 'P-102 供水泵',
    }
    for (const [id, text] of Object.entries(labels)) {
      const label = (byId.get(id) as unknown as { twin3d?: { label?: string } }).twin3d?.label
      expect(label, `${id} 缺 twin3d.label`).toBeTruthy()
      expect(label).toBe(text)
      expect(label!.startsWith('ah-'), `${id} 铭牌是 tag 而不是中文位号`).toBe(false)
      expect(label, `${id} 铭牌应为中文`).toMatch(/[\u4e00-\u9fa5]/)
    }
  })

  it('两台主线泵模型转 180°（吸入口朝来水方向，罐在左）；计量泵转 270°（出口朝清水池）', () => {
    for (const id of [DEV_PUMP, DEV_SUPPLY]) {
      expect((byId.get(id) as unknown as { twin3d?: { yawDeg?: number } }).twin3d?.yawDeg).toBe(180)
    }
    // 加药线走 z 轴（从下方向上接入清水池）：计量泵模型轴线缺省沿 x，不转 90° 的奇数倍，
    // z 向管线会接在泵体侧面而不是法兰上——"立管悬空/接不上"的一处成因（纪律 D）
    expect((byId.get(DEV_DOSE) as unknown as { twin3d?: { yawDeg?: number } }).twin3d?.yawDeg).toBe(270)
  })
})

describe('plant-demo 用宿主真 classify 投影（运行页走的就是这条链路）', () => {
  const layout = projectTwin(doc, { classify: classifyTwin })

  it('6 台设备 + 5 条管线，且没有未投影项', () => {
    expect(layout.items).toHaveLength(6)
    expect(layout.items.map((it) => it.id).sort()).toEqual([...DEVICE_IDS].sort())
    expect(layout.links).toHaveLength(5)
    expect(layout.skipped).toEqual([])
    expect(layout.notes ?? []).toEqual([])
  })

  it('设备模型键：两个罐 tank、两台泵 pump、滤池 tank、计量泵 pump（不是 generic 兜底）', () => {
    const model = (id: string): string => layout.items.find((it) => it.id === id)!.model
    expect(model(DEV_TANK)).toBe('tank')
    expect(model(DEV_CLEAR)).toBe('tank')
    expect(model(DEV_FILTER)).toBe('tank')
    expect(model(DEV_PUMP)).toBe('pump')
    expect(model(DEV_SUPPLY)).toBe('pump')
    expect(model(DEV_DOSE)).toBe('pump')
  })

  it('角色点位读出：罐=level、泵/计量泵=run；铭牌取 twin3d.label', () => {
    const tank = layout.items.find((it) => it.id === DEV_TANK)!
    expect(tank.fields.level).toBe('plant_demo.tank_level')
    expect(tank.label).toBe('TK-101 原水池')
    const clear = layout.items.find((it) => it.id === DEV_CLEAR)!
    expect(clear.fields.level).toBe('plant_demo.clear_level')
    const pump = layout.items.find((it) => it.id === DEV_PUMP)!
    expect(pump.fields.run).toBe('plant_demo.pump_run')
    expect(pump.label).toBe('P-101 进水泵')
    const supply = layout.items.find((it) => it.id === DEV_SUPPLY)!
    expect(supply.fields.run).toBe('plant_demo.supply_speed')
    const dose = layout.items.find((it) => it.id === DEV_DOSE)!
    expect(dose.fields.run).toBe('plant_demo.dose_speed')
  })

  it('五条管线都是流体管（medium=flow → kind=flow），两端是相邻设备', () => {
    expect(layout.links.map((l) => l.kind)).toEqual(['flow', 'flow', 'flow', 'flow', 'flow'])
    const pairs = layout.links.map((l) => [l.from, l.to].sort().join('>')).sort()
    expect(pairs).toEqual([
      [DEV_CLEAR, DEV_SUPPLY].sort().join('>'),
      [DEV_DOSE, DEV_CLEAR].sort().join('>'),
      [DEV_FILTER, DEV_CLEAR].sort().join('>'),
      [DEV_PUMP, DEV_FILTER].sort().join('>'),
      [DEV_TANK, DEV_PUMP].sort().join('>'),
    ].sort())
    for (const ln of layout.links) expect(ln.points.length).toBeGreaterThanOrEqual(2)
  })

  it('3D 管线是两点直线、端点落在设备占地边界上、长度 ≥ 设备宽度的 0.7 倍（"视觉上连着"的内核侧证据）', () => {
    const item = new Map(layout.items.map((it) => [it.id, it]))
    const onEdge = (it: { x: number; z: number; hx: number; hz: number }, p: [number, number] | undefined): boolean => {
      if (!p) return false
      const eq = (a: number, b: number) => Math.abs(a - b) < 1e-6
      return (eq(p[0], it.x + it.hx) || eq(p[0], it.x - it.hx)) && eq(p[1], it.z) ||
        (eq(p[1], it.z + it.hz) || eq(p[1], it.z - it.hz)) && eq(p[0], it.x)
    }
    for (const ln of layout.links) {
      // 折线（>2 点）= 两端错位，内核在中点拐一个深度弯——3D 里就是一条扭着的管
      expect(ln.points.length, `${ln.id} 在 3D 里是折线`).toBe(2)
      const a = item.get(ln.from)!, b = item.get(ln.to)!
      const s = ln.points[0], e = ln.points[ln.points.length - 1]
      expect(onEdge(a, s) || onEdge(a, e), `${ln.id} 有一端没落在 ${ln.from} 的占地边界上（悬空）`).toBe(true)
      expect(onEdge(b, s) || onEdge(b, e), `${ln.id} 有一端没落在 ${ln.to} 的占地边界上（悬空）`).toBe(true)
      const len = Math.hypot(e![0] - s![0], e![1] - s![1])
      expect(len, `${ln.id} 3D 管长太短`).toBeGreaterThanOrEqual(Math.min(a.hx, b.hx) * 2 * 0.7)
    }
  })
})

describe('plant-demo 画面：导入契约（Jr：平面 props 键 ⊆ 注册表键）', () => {
  it('所有图元的 props 键都在注册表里（宿主图元查 allSymbols，行业包查 packSymbols）', () => {
    const pack = new Map(packSymbols().map((s) => [s.id, s]))
    for (const i of items) {
      const tag = tagOf(i)
      const sym = allSymbols().find((s) => s.id === tag) ?? pack.get(tag)
      if (!sym) continue // text-vue 是内核系统件，不在本仓注册表
      const allowed = new Set(Object.keys((sym as unknown as { props?: Record<string, unknown> }).props ?? {}))
      for (const k of Object.keys(propsOf(i))) {
        expect(allowed.has(k), `${i.id}（${tag}）用了未注册的 props 键 ${k}`).toBe(true)
      }
    }
  })

  it('用到的图元 key 全部已注册（宿主 6 类 + 行业包 2 类）', () => {
    const used = new Set(items.map(tagOf))
    const packIds = new Set(packSymbols().map((s) => s.id))
    for (const key of [
      'ah-tank', 'ah-pump', 'ah-value-block', 'ah-status-badge', 'ah-panel-title', 'ah-push-button',
    ]) {
      expect(used, `画面没用 ${key}`).toContain(key)
      expect(allSymbols().some((s) => s.id === key), `${key} 未注册`).toBe(true)
    }
    for (const key of ['pi-filter', 'pi-pump-metering']) {
      expect(used, `画面没用 ${key}`).toContain(key)
      expect(packIds.has(key), `${key} 不在行业包`).toBe(true)
    }
  })

  it('不再有 ah-pipe / ah-level-gauge / ah-gauge-pressure（后两者会在 3D 里变成多余设备）', () => {
    const used = new Set(items.map(tagOf))
    expect(used.has('ah-pipe'), 'ah-pipe 是 DISPLAY_ONLY，孪生连线必须用 sys-line').toBe(false)
    expect(used.has('ah-level-gauge'), 'ah-level-gauge 无 devid，会在 3D 里变成幽灵设备').toBe(false)
    // 压力读数走 ah-value-block；ah-gauge-pressure 是设备图元（会变成第 7 台设备）
    expect(used.has('ah-gauge-pressure'), '压力表盘是设备图元，会破坏 6 设备约定').toBe(false)
  })
})
