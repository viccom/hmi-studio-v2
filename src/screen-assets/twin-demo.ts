/**
 * 孪生投影演示画面（twin-demo，2026-12-07 重写）：这张画面是「孪生投影演示」的组态源——
 * 吸水罐(dev_pt1) → 1#/2# 泵(dev_em1/dev_em2) → 闸阀/蝶阀(gate-101/bfv-102) → 两块流量计
 * (flow-101/flow-102)，6 条 sys-line 连线 + 1 个 ah-zone-frame 区域框（「取水泵房」，宿主
 * classify 判成 area）。点位全部来自仿真后端真实设备目录（iot-catalog，`<devid>.<tag>`）。
 * 纯函数、零随机、稳定 id。
 *
 * 三条孪生投影纪律（对齐 hmi-core 0.16 projectTwin，形状示范 = hmi-core
 * verification/twin/initial.ts 的 link()/sideMid()，违反任何一条该图元即投影断裂）：
 * 1. 连线：type/tag='sys-line'，binfo 原点 = 第一个点（width/height 置 0），
 *    point_position 相对第一点，bind_anchors 两端必须绑到**已投影设备的 id**——
 *    否则 projectTwin 记 link-end-missing/degenerate，3D 上出现断头。
 * 2. 角色约定：run 位 → props.animation.val，level → props.h.val（0–100 原值），
 *    读数 → props.text.val；宿主 classify 按 bind_attr 匹配读出 fields（同一图元多条 bind 合法）。
 * 3. 设备图元 id = devid（dev_* 字面）：孪生视图 faultOf 靠 `${item.id}.__prio` 查活动告警；
 *    3D 铭牌文字走图元顶层 `twin3d.label`（不再依赖宿主 labelOf），2D 位号文字旁置 text-vue。
 *
 * 泵/阀的 run 位触发器 target_value 一律**布尔** true/false（泵符号 CSS 只认
 * `use[animation="true"]`，直写 1 不会转）；fill 触发器仍是两档互斥色。
 */
import type { CompareOperator, IExportDoneJson, IExportJson, IDoneJsonBindList, IDoneJsonEventList } from '@iotgit/hmi-core'
import type { ScreenDoc } from '../lib/screens'
import { HP } from '../symbols/hp-hmi'
import type { HmiSymbol } from '../symbols/types'
import { allSymbols } from '../symbols/registry'
import { packSymbols } from '../symbols/pack-symbols'

export const sym = (id: string): HmiSymbol => {
  const s = allSymbols().find((x) => x.id === id)
  if (s) return s
  // 行业包图元（pi-*）不在宿主注册表（注册走左面板 packSymbols），这里退到图元包查——
  // 否则组态源无法实例化 pi-filter / pi-pump-metering 这类"注册表里没有但 classify 认"的图元。
  // 包条目没有 width/height（内核实例化时用 64 兜底），svgItem 取默认 64。
  const p = packSymbols().find((x) => x.id === id)
  if (!p) throw new Error(`twin-demo: 未注册图元 ${id}`)
  return p as HmiSymbol
}

/** 画布骨架：缺省 1280×800（背景色 = HP.bgL1 浅色——图元库按浅底画，黑系描边才有边界；
 *  2026-12-14 从 #10151b 换回，此前与 3D 舞台同色的 R50 约定改为「2D 浅屏 / 3D 深舞台」）。
 *  大画面（如 1920×1080 的光伏电站）传参即可。 */
export const canvas = (w = 1280, h = 800): Pick<IExportJson, 'canvasCfg' | 'gridCfg'> => ({
  canvasCfg: {
    width: w, height: h, scale: 1, color: HP.bgL1, img: '',
    guide: true, adsorp: true, adsorp_diff: 3, transform_origin: { x: 0, y: 0 }, drag_offset: { x: 0, y: 0 },
  },
  gridCfg: { enabled: true, align: true, size: 10 },
})

export function bind(pelId: string, bindId: string, attr: string, triggers: IDoneJsonBindList['triggers'] = [], key = ''): IDoneJsonBindList {
  return {
    id: `bd-${pelId}${key}`, pel_id: pelId, bind_id: bindId, bind_name: bindId.split('.')[1] ?? bindId,
    bind_attr: attr, bind_mapping: [], triggers,
  }
}

/** 触发器：rule 命中 → changeAttr 点路径写入（形状同 demo-screen 的 trig()） */
export function trig(id: string, operator: CompareOperator, value: unknown, targetId: string, targetValue: string | boolean | number, targetAttr = 'props.fill.val'): IDoneJsonBindList['triggers'][number] {
  return {
    id, rule: { operator, value }, action: 'changeAttr',
    change_attr: [{ id: `ca-${id}`, target_id: targetId, target_attr: targetAttr, target_value: targetValue }],
    custom_code: '',
  }
}

/** 自绘图元实例（svg/vue 通用：type 取注册项；另支持显式 width/height、twin3d 铭牌/朝向）：
 *  几何 = 注册宽高 × scale；props 平面值（缺键回落注册默认，Jr 导入契约：不得多键） */
export function svgItem(symbolId: string, id: string, o: {
  left: number; top: number; scale?: number; width?: number; height?: number
  props?: Record<string, unknown>
  binds?: IDoneJsonBindList[]
  twin3d?: IExportDoneJson['twin3d']
}): IExportDoneJson {
  const s = sym(symbolId)
  const k = o.scale ?? 1
  const flat = Object.fromEntries(Object.entries(s.props).map(([key, d]) => [key, d.val]))
  const item = {
    active: false, hide: false, lock: false, resize: true, rotate: true,
    id, title: s.title, type: s.type, tag: s.id,
    binfo: {
      angle: 0,
      width: o.width ?? Math.round((s.width ?? 64) * k),
      height: o.height ?? Math.round((s.height ?? 64) * k),
      left: o.left, top: o.top,
    },
    common_animations: { val: '', delay: 'delay-0s', speed: 'slow', repeat: 'infinite' },
    events: (s.events ?? []) as IDoneJsonEventList[],
    ports: s.ports ?? [],
    props: { ...flat, ...o.props },
    binds: o.binds ?? [],
  } as IExportDoneJson
  if (o.twin3d) item.twin3d = o.twin3d
  return item
}

/** 内置文本图元（标签/值牌/按钮，classify skip）：形状同 demo-screen textItem，
 *  值牌带 bindId（props.text.val 直写），按钮带 events（click → custom_code） */
export function textItem(id: string, o: {
  text: string; left: number; top: number; width: number; height?: number
  fill?: string; fontSize?: number
  bindId?: string
  events?: IDoneJsonEventList[]
}): IExportDoneJson {
  return {
    active: false, hide: false, lock: false, resize: true, rotate: true,
    id, title: '文字', type: 'vue', tag: 'text-vue',
    binfo: { angle: 0, height: o.height ?? 24, left: o.left, top: o.top, width: o.width },
    common_animations: { val: '', delay: 'delay-0s', speed: 'slow', repeat: 'infinite' },
    events: o.events ?? [], ports: [],
    props: { fill: o.fill ?? HP.inkDim, fontFamily: '黑体', fontSize: o.fontSize ?? 13, text: o.text, vertical: false },
    binds: o.bindId ? [bind(id, o.bindId, 'props.text.val')] : [],
  } as IExportDoneJson
}

/** 操作按钮（text-vue + click custom_code，形状同 e2e/sim/full-flow.spec.ts 的命令按钮） */
function button(id: string, o: { text: string; left: number; top: number; code: string; hot: boolean }): IExportDoneJson {
  return textItem(id, {
    text: o.text, left: o.left, top: o.top, width: 110, height: 34,
    fill: o.hot ? HP.live : '#8c8c8c', fontSize: 16,
    events: [{
      id: `ev-${id}`, type: 'click', action: 'customCode', change_attr: [],
      custom_code: o.code, event_flow_ids: [], trigger_rule: {},
    }],
  })
}

// ---- 连线契约（纪律 1）：形状抄 hmi-core verification/twin/initial.ts 的 link()/sideMid() ----
export type Side = 'lc' | 'rc' | 'tc' | 'bc'
export type Box = { left: number; top: number; width: number; height: number }
const LINE = '#8A939D'

/** 设备某条边的中点（未旋转盒子；与编辑器吸附连线算法一致） */
export function sideMid(b: Box, side: Side): [number, number] {
  if (side === 'lc') return [b.left, b.top + b.height / 2]
  if (side === 'rc') return [b.left + b.width, b.top + b.height / 2]
  if (side === 'tc') return [b.left + b.width / 2, b.top]
  return [b.left + b.width / 2, b.top + b.height]
}

/** 两端不同高时走直角折线（中间点由两端坐标派生，非手写字面量）；等高直接两点直线 */
export function route(a: [number, number], b: [number, number]): [number, number][] {
  if (Math.abs(a[1] - b[1]) < 0.5) return [a, b]
  const mx = (a[0] + b[0]) / 2
  return [a, [mx, a[1]], [mx, b[1]], b]
}

/**
 * 从一组设备图元里按 id 取它的画布盒子（连线端点的**单一事实源**）。
 * 跨画面复用（plant-demo.ts 等）：端点永远由设备自己的 binfo 算出，不许写字面量坐标。
 * `label` 只进报错文案（定位是哪个画面的端点写错了）。
 */
export function deviceBox(items: ReadonlyArray<{ id: string; binfo: unknown }>, id: string, label = ''): Box {
  const it = items.find((d) => d.id === id)
  if (!it) throw new Error(`${label ? `${label}: ` : ''}连线端点 ${id} 不是本画面的设备`)
  return it.binfo as Box
}

/** sys-line 连线：points 为画布绝对坐标（一律由 sideMid()/route() 算出），保存态把第一个
 *  点当连线自己的原点（binfo.left/top = 首点，point_position 相对化） */
/** 连线介质：'none'（不流动）| 'flow'（液体）| 'electricity'（电力——宿主 classify 判成 3D 电缆） */
export type LinkMedium = 'none' | 'flow' | 'electricity'

export function link(
  id: string, from: [string, Side], to: [string, Side], points: [number, number][],
  o: { medium?: LinkMedium; color?: string } = {},
): IExportDoneJson {
  const [x0, y0] = points[0]!
  return {
    active: false, hide: false, lock: false, resize: false, rotate: false,
    // 标题与左面板的显示名一致（K2/S4）：结构树、属性面板里看到的都是「管线（进 3D）」，不与内核旧名混用
    id, title: '管线（进 3D）', type: 'sys-line', tag: 'sys-line',
    binfo: { angle: 0, width: 0, height: 0, left: x0, top: y0 },
    common_animations: { val: '', delay: 'delay-0s', speed: 'slow', repeat: 'infinite' },
    events: [], ports: [],
    props: {
      stroke: o.color ?? LINE, 'stroke-width': 2, 'marker-start': false, 'marker-end': true,
      point_position: points.map(([x, y]) => ({ x: x - x0, y: y - y0 })),
      bind_anchors: { start: { type: from[1], id: from[0] }, end: { type: to[1], id: to[0] } },
      ani_type: o.medium ?? 'none', ani_color: '#0a7ae2', ani_dur: 20, ani_play: true, ani_reverse: false,
    },
  } as IExportDoneJson
}

/** 泵运行位两条 bind：animation（布尔两档，2D 叶轮转/停）+ fill（投入绿 / 退出灰） */
const pumpBinds = (pelId: string): IDoneJsonBindList[] => [
  bind(pelId, `${pelId}.load_status`, 'props.animation.val', [
    trig(`${pelId}-run`, '>', 0.5, pelId, true, 'props.animation.val'),
    trig(`${pelId}-stop`, '<=', 0.5, pelId, false, 'props.animation.val'),
  ], '-anim'),
  bind(pelId, `${pelId}.load_status`, 'props.fill.val', [
    trig(`${pelId}-fill-on`, '>', 0.5, pelId, HP.ok),
    trig(`${pelId}-fill-off`, '<=', 0.5, pelId, '#8c8c8c'),
  ], '-fill'),
]

/** 阀门状态位两条 bind：fill 开绿/关灰 + animation 布尔两档（2D 阀无该属性，只喂 3D 运行位） */
const valveBinds = (pelId: string, field: string): IDoneJsonBindList[] => [
  bind(pelId, field, 'props.fill.val', [
    trig(`${pelId}-open`, '>', 0.5, pelId, HP.ok),
    trig(`${pelId}-close`, '<=', 0.5, pelId, '#8c8c8c'),
  ], '-fill'),
  bind(pelId, field, 'props.animation.val', [
    trig(`${pelId}-anim-on`, '>', 0.5, pelId, true, 'props.animation.val'),
    trig(`${pelId}-anim-off`, '<=', 0.5, pelId, false, 'props.animation.val'),
  ], '-anim'),
]

interface KpiRow {
  id: string
  label: string
  field: string
  unit: string
}

/** 纯函数组态：孪生演示画面。无随机、无副作用。 */
export function buildTwinDemoScreen(): ScreenDoc {
  // ---- 设备（id = devid 的按纪律 3；阀门/流量计为管件示意，id 为哑位号） ----
  // 区域框排最前（数组顺序 = 层叠顺序，压在设备之下；不挡下层点击）；props.title 供 classify 读 area 标题
  const devices: IExportDoneJson[] = [
    svgItem('ah-zone-frame', 'zone-pumps', {
      left: 288, top: 180, height: 430, props: { title: '取水泵房' },
    }),
    // 吸水罐：level 绑 h（0–100 原值）——3D 罐体液位；2D 液位同链驱动
    svgItem('ah-tank', 'dev_pt1', {
      left: 70, top: 300, scale: 2.6,
      twin3d: { label: 'PT-501 吸水罐' },
      binds: [bind('dev_pt1', 'dev_pt1.level', 'props.h.val')],
    }),
    // 1# 泵（运行主泵）/ 2# 泵（备用）：run 位 → animation 布尔两档 + fill 两档；
    // yawDeg 180 让模型吸入口（+x）面向来水方向
    svgItem('ah-pump', 'dev_em1', {
      left: 360, top: 240, scale: 2, props: { animation: false, fill: '#8c8c8c' },
      twin3d: { yawDeg: 180, label: 'EM-301 1#泵' },
      binds: pumpBinds('dev_em1'),
    }),
    svgItem('ah-pump', 'dev_em2', {
      left: 360, top: 430, scale: 2, props: { animation: false, fill: '#8c8c8c' },
      twin3d: { yawDeg: 180, label: 'EM-302 2#泵' },
      binds: pumpBinds('dev_em2'),
    }),
    // 闸阀：罐出口阀位（dev_pt1.valve_open）；蝶阀：支管阀（dev_wm1.valve_status）
    svgItem('ah-gate-valve', 'gate-101', {
      left: 560, top: 264, scale: 2, props: { fill: '#8c8c8c' },
      twin3d: { label: 'GV-101 闸阀' },
      binds: valveBinds('gate-101', 'dev_pt1.valve_open'),
    }),
    svgItem('ah-butterfly-valve', 'bfv-102', {
      left: 560, top: 446, scale: 2, props: { fill: '#8c8c8c' },
      twin3d: { label: 'BFV-102 蝶阀' },
      binds: valveBinds('bfv-102', 'dev_wm1.valve_status'),
    }),
    // 流量计：flow_rate > 0.5 即有流（run 位语义；2D 无 animation 属性，只喂 3D）
    svgItem('ah-flow-meter', 'flow-101', {
      left: 780, top: 240, scale: 2,
      twin3d: { label: 'FT-101 流量计' },
      binds: [bind('flow-101', 'dev_wm1.flow_rate', 'props.animation.val')],
    }),
    svgItem('ah-flow-meter', 'flow-102', {
      left: 780, top: 446, scale: 2,
      twin3d: { label: 'FT-102 流量计' },
      binds: [bind('flow-102', 'dev_wm2.flow_rate', 'props.animation.val')],
    }),
  ]

  /** 设备边中点重算依据 = 图元自己的 binfo（单一事实源，连线端点永不与设备漂移） */
  const boxOf = (id: string): Box => deviceBox(devices, id, 'twin-demo')
  const port = (id: string, side: Side): [number, number] => sideMid(boxOf(id), side)

  // ---- 连线（6 条；端点全部由 sideMid()/route() 从设备 binfo 算出，无断头路） ----
  const links: IExportDoneJson[] = [
    link('ln-pt-em1', ['dev_pt1', 'rc'], ['dev_em1', 'lc'], route(port('dev_pt1', 'rc'), port('dev_em1', 'lc'))),
    link('ln-pt-em2', ['dev_pt1', 'rc'], ['dev_em2', 'lc'], route(port('dev_pt1', 'rc'), port('dev_em2', 'lc'))),
    link('ln-em1-gate', ['dev_em1', 'rc'], ['gate-101', 'lc'], route(port('dev_em1', 'rc'), port('gate-101', 'lc'))),
    link('ln-gate-flow', ['gate-101', 'rc'], ['flow-101', 'lc'], route(port('gate-101', 'rc'), port('flow-101', 'lc'))),
    link('ln-em2-bfv', ['dev_em2', 'rc'], ['bfv-102', 'lc'], route(port('dev_em2', 'rc'), port('bfv-102', 'lc'))),
    link('ln-bfv-flow', ['bfv-102', 'rc'], ['flow-102', 'lc'], route(port('bfv-102', 'rc'), port('flow-102', 'lc'))),
  ]

  // ---- 位号文字（画布内，属俯视示意图的一部分；字号与 3D 铭牌同级 12px） ----
  const LABEL_TOP = (id: string): number => {
    const b = boxOf(id)
    return b.top + b.height + 4
  }
  const texts: IExportDoneJson[] = [
    textItem('text-vue-td-lbl-pt', { text: 'PT-501 吸水罐', left: 70, top: LABEL_TOP('dev_pt1'), width: 140, fontSize: 12 }),
    textItem('text-vue-td-lbl-em1', { text: 'EM-301 1#泵', left: 360, top: LABEL_TOP('dev_em1'), width: 128, fontSize: 12 }),
    textItem('text-vue-td-lbl-em2', { text: 'EM-302 2#泵', left: 360, top: LABEL_TOP('dev_em2'), width: 128, fontSize: 12 }),
    textItem('text-vue-td-lbl-gate', { text: 'GV-101 闸阀', left: 560, top: LABEL_TOP('gate-101'), width: 128, fontSize: 12 }),
    textItem('text-vue-td-lbl-bfv', { text: 'BFV-102 蝶阀', left: 560, top: LABEL_TOP('bfv-102'), width: 128, fontSize: 12 }),
    textItem('text-vue-td-lbl-flow1', { text: 'FT-101 流量计', left: 780, top: LABEL_TOP('flow-101'), width: 128, fontSize: 12 }),
    textItem('text-vue-td-lbl-flow2', { text: 'FT-102 流量计', left: 780, top: LABEL_TOP('flow-102'), width: 128, fontSize: 12 }),
  ]

  // ---- 面板浮层图元（R52：2D 外围由**图元组态**，与 3D 面板同款视觉）----
  // 标题卡（左上）+ KPI 读数卡（右上，值绑真实点位）+ 图例卡（左下）。
  // 全部是可在组态编辑器里拖放 / 改属性 / 绑点位的普通图元，页面代码不参与。
  const kpiRows: KpiRow[] = [
    { id: 'kpi-total-flow', label: '总流量', field: 'dev_wm1.flow_rate', unit: 'm³/h' },
    { id: 'kpi-press', label: '管网压力', field: 'dev_wm1.pressure', unit: 'MPa' },
    { id: 'kpi-level', label: '罐液位', field: 'dev_pt1.level', unit: '%' },
    { id: 'kpi-em1', label: '1#泵负荷', field: 'dev_em1.load_status', unit: '' },
  ]
  const overlays: IExportDoneJson[] = [
    svgItem('ah-panel-title', 'panel-title', {
      left: 16, top: 12, width: 260, height: 72,
      props: { title: '取水泵房（孪生演示）', subtitle: '实时读数', show_dot: true, dot_color: '#34c47a' },
    }),
    ...kpiRows.map((r, i) =>
      svgItem('ah-kpi-card', r.id, {
        left: 16 + 300 + i * 140, top: 12, width: 132, height: 64,
        props: { label: r.label, unit: r.unit, precision: 1 },
        binds: [bind(r.id, r.field, 'props.value.val')],
      })),
    svgItem('ah-legend', 'legend-card', {
      left: 16, top: 716, width: 240, height: 34,
      props: { run: 0, stop: 0, fault: 0 },
      binds: [
        bind('legend-card', '__sys.running', 'props.run.val'),
        bind('legend-card', '__sys.stopped', 'props.stop.val'),
        bind('legend-card', '__sys.fault', 'props.fault.val'),
      ],
    }),
  ]

  return {
    name: '取水泵房（孪生演示）', group: '工业 SCADA 演示', ...canvas(),
    json: [...devices, ...links, ...texts, ...overlays], eventList: [], eventFlow: [],
  }
}

/**
 * "孪生模板"画面（T1，方案 2026-12-07-twin-authoring-pipeline 阶段 1）：
 * 新建画面时可选"从孪生模板创建"，拿到一张**已按投影契约组态好**的起点画面——
 * 4 台设备（罐/泵/闸阀/流量计）+ 3 条 sys-line 管线 + 1 个区域框，全部预绑仿真点位，
 * 打开就是"会动"的（罐液位、泵叶轮、管线流动）。组态人员在这张画面上加设备、连管线、改铭牌即可。
 *
 * 与 twin-demo 的区别：只保留最小可教集合（不是演示画面，是**起点**），id 用可读的语义名。
 */
export function buildTwinTemplateScreen(): ScreenDoc {
  type TplBox = { left: number; top: number; width: number; height: number }
  const devices: IExportDoneJson[] = [
    svgItem('ah-zone-frame', 'zone-example', {
      left: 120, top: 140, width: 760, height: 420, props: { title: '示例泵房' },
    }),
    svgItem('ah-tank', 'dev_pt1', {
      left: 150, top: 300, scale: 2, props: {}, twin3d: { label: 'TK-101 示例罐' },
      binds: [bind('dev_pt1', 'dev_pt1.level', 'props.h.val')],
    }),
    svgItem('ah-pump', 'dev_em1', {
      left: 380, top: 300, scale: 1.8, props: { animation: false, fill: '#8c8c8c' },
      twin3d: { label: 'P-101 示例泵' },
      binds: pumpBinds('dev_em1'),
    }),
    svgItem('ah-gate-valve', 'gate-101', {
      left: 560, top: 316, scale: 1.8, props: { fill: '#8c8c8c' },
      twin3d: { label: 'GV-101 示例阀' },
      binds: valveBinds('gate-101', 'dev_pt1.valve_open'),
    }),
    svgItem('ah-flow-meter', 'flow-101', {
      left: 740, top: 316, scale: 1.6, props: {}, twin3d: { label: 'FT-101 示例流量计' },
      binds: [bind('flow-101', 'dev_wm1.flow_rate', 'props.animation.val')],
    }),
  ]

  const boxOf = (id: string): TplBox => deviceBox(devices, id, 'twin-template')
  const port = (id: string, side: Side): [number, number] => sideMid(boxOf(id), side)

  const links: IExportDoneJson[] = [
    link('ln-tk-pump', ['dev_pt1', 'rc'], ['dev_em1', 'lc'], route(port('dev_pt1', 'rc'), port('dev_em1', 'lc'))),
    link('ln-pump-gate', ['dev_em1', 'rc'], ['gate-101', 'lc'], route(port('dev_em1', 'rc'), port('gate-101', 'lc'))),
    link('ln-gate-flow', ['gate-101', 'rc'], ['flow-101', 'lc'], route(port('gate-101', 'rc'), port('flow-101', 'lc'))),
  ]

  const labelTop = (id: string): number => boxOf(id).top + boxOf(id).height + 4
  const texts: IExportDoneJson[] = [
    textItem('text-vue-tpl-lbl-tk', { text: 'TK-101 示例罐', left: 150, top: labelTop('dev_pt1'), width: 150, fontSize: 12 }),
    textItem('text-vue-tpl-lbl-pump', { text: 'P-101 示例泵', left: 380, top: labelTop('dev_em1'), width: 140, fontSize: 12 }),
    textItem('text-vue-tpl-lbl-gate', { text: 'GV-101 示例阀', left: 560, top: labelTop('gate-101'), width: 140, fontSize: 12 }),
    textItem('text-vue-tpl-lbl-flow', { text: 'FT-101 示例流量计', left: 740, top: labelTop('flow-101'), width: 150, fontSize: 12 }),
  ]

  const kpiRows: KpiRow[] = [
    { id: 'kpi-tpl-flow', label: '总流量', field: 'dev_wm1.flow_rate', unit: 'm³/h' },
    { id: 'kpi-tpl-level', label: '罐液位', field: 'dev_pt1.level', unit: '%' },
  ]
  const overlays: IExportDoneJson[] = [
    svgItem('ah-panel-title', 'panel-title', {
      left: 16, top: 12, width: 300, height: 72,
      props: { title: '孪生画面模板', subtitle: '从这台泵开始改', show_dot: true, dot_color: '#34c47a' },
    }),
    ...kpiRows.map((r, i) =>
      svgItem('ah-kpi-card', r.id, {
        left: 340 + i * 150, top: 12, width: 140, height: 64,
        props: { label: r.label, unit: r.unit, precision: 1 },
        binds: [bind(r.id, r.field, 'props.value.val')],
      })),
    svgItem('ah-legend', 'legend-card', {
      left: 16, top: 736, width: 240, height: 34,
      props: { run: 0, stop: 0, fault: 0 },
      binds: [
        bind('legend-card', '__sys.running', 'props.run.val'),
        bind('legend-card', '__sys.stopped', 'props.stop.val'),
        bind('legend-card', '__sys.fault', 'props.fault.val'),
      ],
    }),
  ]

  return {
    name: '孪生画面模板（示例泵房）', ...canvas(),
    json: [...devices, ...links, ...texts, ...overlays], eventList: [], eventFlow: [],
  }
}

/**
 * 五类阀门 2D↔3D 形状对照画面（2026-12-08）。
 *
 * 一张"看得见形似"的验收画面：罐 → 闸阀 → 蝶阀 → 球阀 → 安全阀 → 电磁阀 → 流量计，
 * 六个管段（sys-line）串成一条 3D 管线。五类阀各有专属模型键（`valve:gate` 是内核内置，
 * 其余四个由宿主 `registerValveModels()` 注册到 K4 模型注册表），2D 符号的辨识特征
 * （手轮 / 薄碟 / 球体+扳手 / 角式+弹簧 / 线圈方块）在 3D 里都有对应构件。
 *
 * 状态全部取自仿真点位（不写死颜色）：
 * - 闸阀/电磁阀 ← `dev_pt1.valve_open`（投运=1）
 * - 蝶阀/球阀   ← `dev_wm1.valve_status`（投运=1）
 * - 安全阀     ← `dev_pt1.fault`（平时 0=关闭；剧本 240–260s 故障窗口抬起，能看见开合动作）
 * 打开就是"四台开、安全阀关"，2D 的柄位与 3D 的杠杆/阀板/铁芯姿态一一对应。
 */
export function buildValveShowcaseScreen(): ScreenDoc {
  /** 全部设备的中线 y：统一中线，3D 里才是一条直线（否则管线在阀处上下错位） */
  const CY = 378
  const W = 96 // 统一宽度：3D 尺寸一致，比较的是形状而不是大小

  const rowItem = (
    symbolId: string, id: string, left: number, height: number,
    twin: IExportDoneJson['twin3d'], binds: IDoneJsonBindList[],
    props: Record<string, unknown> = { fill: '#8c8c8c' },
  ): IExportDoneJson => svgItem(symbolId, id, {
    left, top: CY - height / 2, width: W, height, props, twin3d: twin, binds,
  })

  // 球阀多一条 open 位 bind：2D 的翼柄 90° 翻转与 3D 的长扳手同源（`props.open`）
  const ballBinds = (id: string, field: string): IDoneJsonBindList[] => [
    ...valveBinds(id, field),
    bind(id, field, 'props.open.val', [
      trig(`${id}-open`, '>', 0.5, id, true, 'props.open.val'),
      trig(`${id}-close`, '<=', 0.5, id, false, 'props.open.val'),
    ], '-open'),
  ]

  // 高度按各符号原始比例 ×1.5（64×40 / 64×48 / 64×56 / 64×64），避免拉伸变形
  const devices: IExportDoneJson[] = [
    rowItem('ah-tank', 'dev_pt1', 30, 128, { label: 'PT-501 吸水罐' },
      [bind('dev_pt1', 'dev_pt1.level', 'props.h.val')], {}),
    rowItem('ah-gate-valve', 'GV-101', 210, 60, { label: 'GV-101 闸阀（手轮）' },
      valveBinds('GV-101', 'dev_pt1.valve_open')),
    rowItem('ah-butterfly-valve', 'BFV-102', 390, 72, { label: 'BFV-102 蝶阀（薄阀体）' },
      valveBinds('BFV-102', 'dev_wm1.valve_status')),
    rowItem('ah-ball-valve', 'BV-103', 570, 84, { label: 'BV-103 球阀（长扳手）' },
      ballBinds('BV-103', 'dev_wm1.valve_status')),
    rowItem('ah-safety-valve', 'PSV-104', 750, 72, { label: 'PSV-104 安全阀（弹簧罩）' },
      valveBinds('PSV-104', 'dev_pt1.fault')),
    rowItem('ah-solenoid-valve', 'SV-105', 930, 72, { label: 'SV-105 电磁阀（线圈）' },
      valveBinds('SV-105', 'dev_pt1.valve_open')),
    rowItem('ah-flow-meter', 'FT-101', 1110, 96, { label: 'FT-101 流量计' },
      [bind('FT-101', 'dev_wm1.flow_rate', 'props.animation.val')]),
  ]

  const boxOf = (id: string): Box => deviceBox(devices, id, 'valve-showcase')
  const port = (id: string, side: Side): [number, number] => sideMid(boxOf(id), side)

  // 一条主管线：罐 → 五类阀 → 流量计（端点全部由 sideMid 从 binfo 算出，无断头）
  const chain: Array<[string, string, string]> = [
    ['ln-tank-gate', 'dev_pt1', 'GV-101'],
    ['ln-gate-bfv', 'GV-101', 'BFV-102'],
    ['ln-bfv-ball', 'BFV-102', 'BV-103'],
    ['ln-ball-psv', 'BV-103', 'PSV-104'],
    ['ln-psv-sv', 'PSV-104', 'SV-105'],
    ['ln-sv-flow', 'SV-105', 'FT-101'],
  ]
  const links = chain.map(([id, a, b]) =>
    link(id, [a, 'rc'], [b, 'lc'], route(port(a, 'rc'), port(b, 'lc'))))

  // 2D 位号（与 3D 铭牌同一套位号，方便左右对照）
  const NAMES: Array<[string, string, number]> = [
    ['dev_pt1', 'PT-501 吸水罐', 30],
    ['GV-101', 'GV-101 闸阀', 210],
    ['BFV-102', 'BFV-102 蝶阀', 390],
    ['BV-103', 'BV-103 球阀', 570],
    ['PSV-104', 'PSV-104 安全阀', 750],
    ['SV-105', 'SV-105 电磁阀', 930],
    ['FT-101', 'FT-101 流量计', 1110],
  ]
  const texts: IExportDoneJson[] = [
    ...NAMES.map(([id, text, left]) =>
      textItem(`text-vue-vs-lbl-${id}`, { text, left, top: 456, width: 128, fontSize: 12 })),
    // 形状对照说明（2D 侧的"图例"；3D 侧看铭牌与构件本身）
    textItem('text-vue-vs-note-1', { text: '闸阀：手轮 + 上升阀杆（内置 valve:gate）', left: 30, top: 540, width: 520, fontSize: 13 }),
    textItem('text-vue-vs-note-2', { text: '蝶阀：薄对夹阀体 + 可转阀板 + 横杆（valve:butterfly）', left: 30, top: 562, width: 520, fontSize: 13 }),
    textItem('text-vue-vs-note-3', { text: '球阀：球形阀体 + 顶置长扳手（valve:ball）', left: 30, top: 584, width: 520, fontSize: 13 }),
    textItem('text-vue-vs-note-4', { text: '安全阀：角式阀体 + 弹簧罩（valve:safety；绑故障位，平时关闭）', left: 30, top: 606, width: 520, fontSize: 13 }),
    textItem('text-vue-vs-note-5', { text: '电磁阀：领结阀体 + 线圈方块 + 动铁芯（valve:solenoid）', left: 30, top: 628, width: 520, fontSize: 13 }),
    textItem('text-vue-vs-note-6', { text: '五类阀 = 五个模型键，形状各按 2D 符号的辨识特征搭建', left: 30, top: 658, width: 520, fontSize: 13, fill: HP.ok }),
  ]

  const overlays: IExportDoneJson[] = [
    svgItem('ah-panel-title', 'panel-title', {
      left: 16, top: 12, width: 320, height: 72,
      props: { title: '五类阀门 2D ↔ 3D 对照', subtitle: '同一管线串联 · 按实物搭形', show_dot: true, dot_color: '#34c47a' },
    }),
  ]

  return {
    name: '五类阀门（2D↔3D 对照）', group: '工业 SCADA 演示', ...canvas(),
    json: [...devices, ...links, ...texts, ...overlays], eventList: [], eventFlow: [],
  }
}
