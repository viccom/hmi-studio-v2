/**
 * T14 水处理演示画面（长期 LAN 演示资产，slug 恒定、不入 e2e 清扫）：
 * A=取水泵房 water-demo-m3（10 自绘 svg：9 类图元全覆盖 + 8 文本），B=water-demo-m3-b 极简互跳页。
 * 纯函数、零随机——id 稳定兼作 E2E 锚点（[id^="ah-"] / [id^="text-vue-"]）；快照防漂移见伴生测试。
 *
 * 组态依据（types.d.ts + F 系实证）：
 * - 保存态 props 为**平面值**（⑤/Jr：导入时按注册表默认描述符归一化回 *.val——故平面键必须
 *   ⊆ 注册表键，多键导入即 i[r].val 抛错；缺键回落注册默认）。
 * - 阈值变色链（vP→Lc→Nl）：bind 直写 bind_attr 后逐条评估 triggers——rule{operator,value}
 *   命中即执行 changeAttr targetAttr/targetValue 点路径写入。泵 fill 直写 cpu 原值是无效色
 *   （同 tick 被触发覆盖，最终态收口两档绿/红）；两触发 >80 红 + <=80 绿 互斥收口。
 * - 二值链：alarm_active（"0"/"1" 串→parseCell 归一 0/1）用 '=' 串比较两档映射。
 * - 液位链（⑥/F18）：h 直写 props.h.val——use[h] 属性选择器枚举 → --ah-lvl → scaleY。
 * - 电机整件旋转：common_animations.val='rotate360' 只能组态直写（⑦ 注册不可预设）。
 * - nav-button：默认 click 事件模板随注册项实例化（⑦/F19①），target prop 驱动跳转；
 *   按钮文案旁置内置文本图元（F16：svg 内文本注入不可行）。
 */
import type {
  CompareOperator, IExportDoneJson, IExportJson, IDoneJsonBindList, IDoneJsonEventList,
} from '@iotgit/hmi-core'
import type { ScreenDoc } from '../lib/screens'
import { HP } from '../symbols/hp-hmi'
import type { HmiSymbol } from '../symbols/types'
import { allSymbols } from '../symbols/registry'

// slug 常量定义在 protected.ts（权威源），此处 re-import + re-export 保持既有导入路径
import { DEMO_A, DEMO_B } from './protected'
export { DEMO_A, DEMO_B, DEMO_CATALOG } from './protected'

const sym = (id: string): HmiSymbol => {
  const s = allSymbols().find((x) => x.id === id)
  if (!s) throw new Error(`demo-screen: 未注册图元 ${id}`)
  return s
}

/** 画布骨架：800x600 深色（fixtures 种子同形） */
const canvas = (): Pick<IExportJson, 'canvasCfg' | 'gridCfg'> => ({
  canvasCfg: {
    width: 800, height: 600, scale: 1, color: HP.bgL1, img: '',
    guide: true, adsorp: true, adsorp_diff: 3, transform_origin: { x: 0, y: 0 }, drag_offset: { x: 0, y: 0 },
  },
  gridCfg: { enabled: true, align: true, size: 10 },
})

/** 触发器：rule 命中 → changeAttr 点路径写入（vP 评估序：直写 bind_attr 在前，触发在后收口） */
function trig(id: string, operator: CompareOperator, value: unknown, targetId: string, targetValue: string | boolean, targetAttr = 'props.fill.val'): IDoneJsonBindList['triggers'][number] {
  return {
    id, rule: { operator, value }, action: 'changeAttr',
    change_attr: [{ id: `ca-${id}`, target_id: targetId, target_attr: targetAttr, target_value: targetValue }],
    custom_code: '',
  }
}

function bind(pelId: string, bindId: string, attr: string, triggers: IDoneJsonBindList['triggers'] = [], key = ''): IDoneJsonBindList {
  return {
    id: `bd-${pelId}${key}`, pel_id: pelId, bind_id: bindId, bind_name: bindId.split('.')[1] ?? bindId,
    bind_attr: attr, bind_mapping: [], triggers,
  }
}

/** 自绘图元实例（全类型：svg / custom-svg / vue——拖入建元实证 tag=注册项 id，类型随注册表）：
 * 几何 = 注册宽高 × scale；props 平面值（缺键回落注册默认，见文件头） */
function svgItem(symbolId: string, id: string, o: {
  left: number; top: number; scale?: number
  props?: Record<string, unknown>
  binds?: IDoneJsonBindList[]
  rotate360?: boolean
}): IExportDoneJson {
  const s = sym(symbolId)
  const k = o.scale ?? 1
  const flat = Object.fromEntries(Object.entries(s.props).map(([key, d]) => [key, d.val]))
  return {
    active: false, hide: false, lock: false, resize: true, rotate: true,
    id, title: s.title, type: s.type, tag: s.id,
    binfo: { angle: 0, width: Math.round((s.width ?? 64) * k), height: Math.round((s.height ?? 64) * k), left: o.left, top: o.top },
    common_animations: { val: o.rotate360 ? 'rotate360' : '', delay: 'delay-0s', speed: 'slow', repeat: 'infinite' },
    events: (s.events ?? []) as IDoneJsonEventList[],
    ports: s.ports ?? [],
    props: { ...flat, ...o.props },
    binds: o.binds ?? [],
  } as IExportDoneJson
}

/** 内置文本图元（F12）：标签（无 bind）与值牌（props.text.val 直写）共用 */
function textItem(id: string, o: {
  text: string; left: number; top: number; width: number; height?: number
  fill?: string; fontSize?: number; bindId?: string
}): IExportDoneJson {
  return {
    active: false, hide: false, lock: false, resize: true, rotate: true,
    id, title: '文字', type: 'vue', tag: 'text-vue',
    binfo: { angle: 0, height: o.height ?? 32, left: o.left, top: o.top, width: o.width },
    common_animations: { val: '', delay: 'delay-0s', speed: 'slow', repeat: 'infinite' },
    events: [], ports: [],
    props: { fill: o.fill ?? HP.live, fontFamily: '黑体', fontSize: o.fontSize ?? 20, text: o.text, vertical: false },
    binds: o.bindId ? [bind(id, o.bindId, 'props.text.val')] : [],
  } as IExportDoneJson
}

// ---- 稳定 id（E2E 锚点 + 快照基线） ----
const P1 = 'ah-pump-wdm3a-1'
const P2 = 'ah-pump-wdm3a-2'
const TANK = 'ah-tank-wdm3a-1'
const GAUGE = 'ah-level-gauge-wdm3a-1'
const GATE = 'ah-gate-valve-wdm3a-1'
const BFV = 'ah-butterfly-valve-wdm3a-1'
const FLOW = 'ah-flow-meter-wdm3a-1'
const CABINET = 'ah-cabinet-wdm3a-1'
const MOTOR = 'ah-motor-wdm3a-1'
const DISSW = 'ah-dis-switch-wdm3a-1'
const NAV_A_ID = 'ah-nav-button-wdm3a-1'
const NAV_B_ID = 'ah-nav-button-wdm3b-1'

/** 泵阈值触发链：>80 红 / <=80 绿（互斥收口，G-M3 阈值变色判据的组态源） */
const pumpBinds = (pelId: string): IDoneJsonBindList[] => [bind(pelId, 'rsiot.cpu_percent', 'props.fill.val', [
  trig(`${pelId}-hot`, '>', 80, pelId, HP.alarmP1),
  trig(`${pelId}-ok`, '<=', 80, pelId, HP.ok),
])]

/** 二值状态链：alarm_active 0/1 两档（'=' 串比较，parseCell 归一后 String(0)/String(1) 命中） */
const binaryBinds = (pelId: string, hotColor: string, coldColor: string): IDoneJsonBindList[] =>
  [bind(pelId, 'rsiot.alarm_active', 'props.fill.val', [
    trig(`${pelId}-on`, '=', 1, pelId, hotColor),
    trig(`${pelId}-off`, '=', 0, pelId, coldColor),
  ])]

/** 纯函数组态：A（取水泵房 18 图元）+ B（互跳页 3 图元）。无随机、无副作用——快照可冻结。 */
export function buildDemoScreen(): { a: ScreenDoc; b: ScreenDoc } {
  const a: ScreenDoc = {
    name: '取水泵房（M3 演示）', group: '水处理演示', ...canvas(),
    json: [
      // 顶栏：标题 + 双值牌（标签旁置——bind 直写会覆盖整段文本，F12）
      textItem('text-vue-wdm3a-title', { text: '取水泵房 · 水处理演示（M3）', left: 16, top: 8, width: 430, height: 34, fill: HP.ink, fontSize: 24 }),
      textItem('text-vue-wdm3a-lbl-up', { text: '运行时长(s)', left: 452, top: 16, width: 108, height: 26, fill: HP.inkDim, fontSize: 14 }),
      textItem('text-vue-wdm3a-val-up', { text: '—', left: 564, top: 12, width: 88, height: 32, fill: HP.live, fontSize: 18, bindId: 'rsiot.uptime_s' }),
      textItem('text-vue-wdm3a-lbl-cpu', { text: 'CPU(%)', left: 660, top: 16, width: 66, height: 26, fill: HP.inkDim, fontSize: 14 }),
      textItem('text-vue-wdm3a-val-cpu', { text: '—', left: 730, top: 12, width: 56, height: 32, fill: HP.live, fontSize: 18, bindId: 'rsiot.cpu_percent' }),
      // 工艺主线：吸水罐 + 液位计 | 双泵纵列 | 双阀 | 流量计
      svgItem('ah-tank', TANK, { left: 60, top: 170, scale: 2, binds: [bind(TANK, 'rsiot.cpu_percent', 'props.h.val')] }),
      svgItem('ah-level-gauge', GAUGE, { left: 176, top: 178, scale: 1.75, binds: [bind(GAUGE, 'rsiot.cpu_percent', 'props.h.val')] }),
      svgItem('ah-pump', P1, { left: 300, top: 150, scale: 2, props: { animation: true }, binds: pumpBinds(P1) }),
      svgItem('ah-pump', P2, { left: 300, top: 330, scale: 2, props: { animation: false }, binds: pumpBinds(P2) }),
      svgItem('ah-gate-valve', GATE, { left: 460, top: 186, scale: 2 }), // 出口闸阀：常开绿（静态）
      svgItem('ah-butterfly-valve', BFV, { left: 460, top: 350, scale: 2, binds: binaryBinds(BFV, HP.stale, HP.ok) }),
      svgItem('ah-flow-meter', FLOW, { left: 620, top: 220, scale: 1.75 }),
      // 电气柜（2026-12-14）：3D 是 Sculta 产的 GLB，柜门是铰链件——选中它就绕铰链摆开
      svgItem('ah-cabinet', CABINET, { left: 620, top: 70, scale: 2 }),
      // 底部：电机（整件旋转展示）+ 隔离开关（alarm 二值）+ 跳转按钮（闭环 → B）
      svgItem('ah-motor', MOTOR, { left: 80, top: 430, scale: 2.5, rotate360: true }),
      svgItem('ah-dis-switch', DISSW, { left: 470, top: 460, scale: 2, binds: binaryBinds(DISSW, '#8c8c8c', HP.ok) }),
      svgItem('ah-nav-button', NAV_A_ID, { left: 630, top: 470, scale: 2.5, props: { target: DEMO_B } }),
      // 泵位标签 + 跳转标签（F16：文案一律旁置文本图元）
      textItem('text-vue-wdm3a-lbl-p1', { text: '1#泵 运行', left: 310, top: 282, width: 108, height: 24, fill: HP.inkDim, fontSize: 13 }),
      textItem('text-vue-wdm3a-lbl-p2', { text: '2#泵 备用', left: 310, top: 462, width: 108, height: 24, fill: HP.inkDim, fontSize: 13 }),
      textItem('text-vue-wdm3a-lbl-nav', { text: '工艺画面 B →', left: 622, top: 442, width: 136, height: 24, fill: HP.inkDim, fontSize: 13 }),
    ],
    eventList: [], eventFlow: [],
  }
  const b: ScreenDoc = {
    name: '清水池 B（M3 互跳）', group: '水处理演示', ...canvas(),
    json: [
      textItem('text-vue-wdm3b-title', { text: '清水池画面 B（M3 互跳演示）', left: 16, top: 8, width: 420, height: 34, fill: HP.ink, fontSize: 24 }),
      textItem('text-vue-wdm3b-val-up', { text: '—', left: 320, top: 260, width: 160, height: 40, fontSize: 22, bindId: 'rsiot.uptime_s' }),
      textItem('text-vue-wdm3b-lbl-back', { text: '← 返回取水泵房', left: 320, top: 330, width: 170, height: 24, fill: HP.inkDim, fontSize: 14 }),
      svgItem('ah-nav-button', NAV_B_ID, { left: 340, top: 360, scale: 2.5, props: { target: DEMO_A } }),
    ],
    eventList: [], eventFlow: [],
  }
  return { a, b }
}

// ---- 图元陈列室（批 C）：21 类注册图元一页陈列（工艺/仪表/操作三分区），长期资产 ----
// 绑定表（≥4 活点 + ≥2 触发链）：
//   cpu_percent → 泵 fill（>80 红/<=80 绿触发链①）、罐 h 直写、压力表盘 value 直写
//   uptime_s    → 数显面板 value 直写
//   alarm_active→ 三色灯 red（=1 亮/=0 灭触发链②）、隔离开关 fill（二值链③）
const C = 'cat'
const cid = (key: string): string => `ah-${key}-${C}-1`

/** 陈列室触发链：布尔点位 → switch prop 两档互斥收口（三色灯 red / P2 表计 bool props 用）；
 * 触发/ca id 带 attr 后缀——同一图元多条 bool 链（燃气表 valve+leak）不撞 id */
const boolBinds = (pelId: string, attr: string, bindId = 'rsiot.alarm_active'): IDoneJsonBindList[] =>
  [bind(pelId, bindId, `props.${attr}.val`, [
    trig(`${pelId}-${attr}-on`, '=', 1, pelId, true, `props.${attr}.val`),
    trig(`${pelId}-${attr}-off`, '=', 0, pelId, false, `props.${attr}.val`),
  ])]

/** 纯函数组态：图元陈列室（registry 全量覆盖判据的承载画面）。无随机、无副作用。
 * 画布 800×5800（P2 三表与趋势节自 y596 起，P2-BI 图表节自 y950 起，补三件节自 y2050，P3 扩容节自 y2380，
 * 工业功能件节自 y3380 起，历史趋势节自 y4460，区域框节自 y4620、面板浮层节自 y4920，新能源节自 y5120，
 * 场景设备节自 y5400，水厂设备节自 y5620——出界/重叠判据由布局测试按 canvasCfg 推导）。 */
export function buildCatalogScreen(): ScreenDoc {
  const c: ScreenDoc = {
    name: '图元陈列室', group: '水处理演示',
    canvasCfg: {
      width: 800, height: 5800, scale: 1, color: HP.bgL1, img: '',
      guide: true, adsorp: true, adsorp_diff: 3, transform_origin: { x: 0, y: 0 }, drag_offset: { x: 0, y: 0 },
    },
    gridCfg: { enabled: true, align: true, size: 10 },
    json: [
      // 标题行 + 顶部活点值牌
      textItem(`text-vue-${C}-title`, { text: '图元陈列室 · HMI 图元全目录', left: 16, top: 8, width: 430, height: 34, fill: HP.ink, fontSize: 24 }),
      textItem(`text-vue-${C}-lbl-up`, { text: '运行时长(s)', left: 452, top: 16, width: 108, height: 26, fill: HP.inkDim, fontSize: 14 }),
      textItem(`text-vue-${C}-val-up`, { text: '—', left: 564, top: 12, width: 88, height: 32, fill: HP.live, fontSize: 18, bindId: 'rsiot.uptime_s' }),
      textItem(`text-vue-${C}-lbl-cpu`, { text: 'CPU(%)', left: 660, top: 16, width: 66, height: 26, fill: HP.inkDim, fontSize: 14 }),
      textItem(`text-vue-${C}-val-cpu`, { text: '—', left: 730, top: 12, width: 56, height: 32, fill: HP.live, fontSize: 18, bindId: 'rsiot.cpu_percent' }),
      // 分区一：工艺设备（13 svg）
      textItem(`text-vue-${C}-sec1`, { text: '── 工艺设备 ──', left: 16, top: 44, width: 180, height: 22, fill: HP.inkDim, fontSize: 14 }),
      // 第一行（y 66..150）：泵/闸阀/蝶阀/止回阀/球阀/安全阀/电磁阀
      svgItem('ah-pump', cid('pump'), { left: 24, top: 66, scale: 1.3, binds: pumpBinds(cid('pump')) }),
      svgItem('ah-gate-valve', cid('gate-valve'), { left: 134, top: 82, scale: 1.3 }),
      svgItem('ah-butterfly-valve', cid('butterfly-valve'), { left: 244, top: 74, scale: 1.3 }),
      svgItem('ah-check-valve', cid('check-valve'), { left: 354, top: 82, scale: 1.3 }),
      svgItem('ah-ball-valve', cid('ball-valve'), { left: 464, top: 70, scale: 1.3, props: { open: false } }),
      svgItem('ah-safety-valve', cid('safety-valve'), { left: 574, top: 74, scale: 1.3 }),
      svgItem('ah-solenoid-valve', cid('solenoid-valve'), { left: 684, top: 74, scale: 1.3 }),
      // 第二行（y 152..232）：罐/液位计/流量计/风机/搅拌器/电机
      svgItem('ah-tank', cid('tank'), { left: 24, top: 152, scale: 1.25, binds: [bind(cid('tank'), 'rsiot.cpu_percent', 'props.h.val')] }),
      svgItem('ah-level-gauge', cid('level-gauge'), { left: 100, top: 152, scale: 1.25 }),
      svgItem('ah-flow-meter', cid('flow-meter'), { left: 150, top: 158, scale: 1.2 }),
      svgItem('ah-fan', cid('fan'), { left: 240, top: 158, scale: 1.15, props: { animation: true } }),
      svgItem('ah-agitator', cid('agitator'), { left: 326, top: 158, scale: 1.15 }),
      svgItem('ah-motor', cid('motor'), { left: 398, top: 168, scale: 1.2, rotate360: true }),
      // 风力发电机（2026-12-08，img2threejs 产物）：animation 绑 cpu_percent（>0.5 恒真）→ 2D 叶轮转 + 3D 叶轮随 run 位转
      svgItem('ah-bracket', cid('bracket'), { left: 680, top: 176, scale: 1.0 }),
      svgItem('ah-wind-turbine', cid('wind-turbine'), { left: 560, top: 150, scale: 1.0, binds: [bind(cid('wind-turbine'), 'rsiot.cpu_percent', 'props.animation.val', [
        trig(cid('wind-turbine') + '-run', '>', 0.5, cid('wind-turbine'), true, 'props.animation.val'),
        trig(cid('wind-turbine') + '-stop', '<=', 0.5, cid('wind-turbine'), false, 'props.animation.val'),
      ]) ] }),
      // 分区二：仪表（4：数显/压力表盘/温度计/三色灯）
      textItem(`text-vue-${C}-sec2`, { text: '── 仪表 ──', left: 16, top: 246, width: 140, height: 22, fill: HP.inkDim, fontSize: 14 }),
      svgItem('ah-digital-display', cid('digital-display'), { left: 24, top: 300, scale: 1.3, binds: [bind(cid('digital-display'), 'rsiot.cpu_percent', 'props.value.val')] }),
      svgItem('ah-gauge-pressure', cid('gauge-pressure'), { left: 216, top: 272, scale: 1.4, binds: [bind(cid('gauge-pressure'), 'rsiot.cpu_percent', 'props.value.val')] }),
      svgItem('ah-thermometer', cid('thermometer'), { left: 432, top: 262, scale: 1.1 }),
      svgItem('ah-stack-light', cid('stack-light'), { left: 524, top: 262, scale: 1.3, binds: boolBinds(cid('stack-light'), 'red') }),
      // 分区三：操作（4：隔离开关/跳转按钮/操作按钮/选择开关）
      textItem(`text-vue-${C}-sec3`, { text: '── 操作 ──', left: 16, top: 438, width: 140, height: 22, fill: HP.inkDim, fontSize: 14 }),
      svgItem('ah-dis-switch', cid('dis-switch'), { left: 24, top: 490, scale: 1.5, binds: binaryBinds(cid('dis-switch'), '#8c8c8c', HP.ok) }),
      svgItem('ah-nav-button', cid('nav-button'), { left: 150, top: 498, scale: 1.4, props: { target: DEMO_A } }),
      svgItem('ah-push-button', cid('push-button'), { left: 240, top: 464, scale: 1.2 }),
      svgItem('ah-selector-switch', cid('selector-switch'), { left: 360, top: 456, scale: 1.3 }),
      // 电气柜（2026-12-14）：与演示画面同一台设备——3D 选中即开柜门
      svgItem('ah-cabinet', cid('cabinet'), { left: 500, top: 450, scale: 1.5 }),
      // 分区四：三表与趋势（P2，自 y596 起——避让操作区隔离开关 y490-586）
      textItem(`text-vue-${C}-sec4`, { text: '── 三表与趋势（P2）──', left: 24, top: 600, width: 200, height: 22, fill: HP.inkDim, fontSize: 14 }),
      // 趋势数据通道（机制展示位）：cpu_percent 绑 tick0 直写 → 环形缓冲 → 曲线（AhTrendChart 头注释）
      svgItem('ah-trend-chart', cid('trend-chart'), {
        left: 24, top: 624,
        props: { points: JSON.stringify([{ field: 'rsiot.cpu_percent', label: 'CPU', unit: '%', color: '#f5a623' }]) },
        binds: [bind(cid('trend-chart'), 'rsiot.cpu_percent', 'props.tick0.val')],
      }),
      // 电表面板：五行数显 + status 全接 home-meter-e1 真实字段（数据面语义一一对应）；
      // status(u16) 纯直写（非 0 告警由组件解释，无触发链）；pulse 走二值触发链
      svgItem('ah-meter-panel', cid('meter-panel'), {
        left: 260, top: 624,
        binds: [
          bind(cid('meter-panel'), 'home-meter-e1.voltage', 'props.v.val'),
          bind(cid('meter-panel'), 'home-meter-e1.current', 'props.i.val', [], 'i'),
          bind(cid('meter-panel'), 'home-meter-e1.power', 'props.p.val', [], 'p'),
          bind(cid('meter-panel'), 'home-meter-e1.pf', 'props.pf.val', [], 'pf'),
          bind(cid('meter-panel'), 'home-meter-e1.frequency', 'props.freq.val', [], 'f'),
          bind(cid('meter-panel'), 'home-meter-e1.status', 'props.status.val', [], 'st'),
          ...boolBinds(cid('meter-panel'), 'pulse', 'home-meter-e1.pulse'),
        ],
      }),
      // 电表功率盘：value 直写 + pulse 二值链（home-meter-e1）
      svgItem('ah-power-gauge', cid('power-gauge'), {
        left: 480, top: 624,
        binds: [
          bind(cid('power-gauge'), 'home-meter-e1.power', 'props.value.val'),
          ...boolBinds(cid('power-gauge'), 'pulse', 'home-meter-e1.pulse'),
        ],
      }),
      // 水表盘 / 燃气表盘：home-meter-w1 / home-meter-g1 真实字段
      svgItem('ah-water-meter', cid('water-meter'), {
        left: 24, top: 790,
        binds: [
          bind(cid('water-meter'), 'home-meter-w1.flow_total', 'props.total.val'),
          bind(cid('water-meter'), 'home-meter-w1.flow_instant', 'props.flow.val', [], 'f'),
          ...boolBinds(cid('water-meter'), 'reverse', 'home-meter-w1.reverse_flag'),
        ],
      }),
      svgItem('ah-gas-meter', cid('gas-meter'), {
        left: 220, top: 790,
        binds: [
          bind(cid('gas-meter'), 'home-meter-g1.gas_total', 'props.total.val'),
          bind(cid('gas-meter'), 'home-meter-g1.balance', 'props.balance.val', [], 'b'),
          ...boolBinds(cid('gas-meter'), 'valve', 'home-meter-g1.valve'),
          // leak 挂 rsiot.alarm_active（G-SYMBOLS e2e 可驱动，锁 SMIL 红闪全链；
          // 真实组态绑 home-meter-g1.leak_alarm，组件 prop 语义一致）
          ...boolBinds(cid('gas-meter'), 'leak', 'rsiot.alarm_active'),
        ],
      }),
      // 设备选择器（W11 vue 型）：参数化画面设备上下文切换入口
      {
        active: false, hide: false, lock: false, resize: true, rotate: true,
        id: cid('dev-selector'), title: '设备选择器', type: 'vue', tag: 'ah-dev-selector',
        binfo: { angle: 0, height: 40, left: 440, top: 800, width: 220 },
        common_animations: { val: '', delay: 'delay-0s', speed: 'slow', repeat: 'infinite' },
        events: [], ports: [],
        props: { devices: '[{"id":"home-meter-e1","label":"1# 电表"},{"id":"home-meter-e2","label":"2# 电表"}]', value: '' },
        binds: [],
      },
      // 分区五：BI 图表（P2，自 y860 起）——BI 图元走通道 B（宿主聚合收集器写
      // props.data.val），陈列室里不绑 SSE 点位；series 规格给的是真实点位，
      // 运行页的宿主采集器据此取历史数据。
      // 布局按各图元注册默认尺寸排布（kpi 200×120 / rank 280×200 / pie 220×200 /
      // stack 240×120），两两不重叠且不出画布（布局测试按 canvasCfg 派生判据）。
      textItem(`text-vue-${C}-sec5`, { text: '── BI 图表（P2 通道 B）──', left: 24, top: 950, width: 240, height: 22, fill: HP.inkDim, fontSize: 14 }),
      svgItem('ah-bi-kpi', cid('bi-kpi'), {
        left: 24, top: 976,
        props: {
          title: '有功功率',
          series: JSON.stringify([{ dev_id: 'home-meter-e1', tag: 'power', label: '1#电表', unit: 'kW' }]),
          agg: 'avg', windowSecs: 3600, shape: 'aggregate',
        },
      }),
      svgItem('ah-bi-rank', cid('bi-rank'), {
        left: 244, top: 976,
        props: {
          title: '设备功率排名',
          series: JSON.stringify([
            { dev_id: 'home-meter-e1', tag: 'power', label: '1#电表', unit: 'kW' },
            { dev_id: 'home-meter-e2', tag: 'power', label: '2#电表', unit: 'kW' },
          ]),
          agg: 'avg', windowSecs: 3600, shape: 'aggregate',
        },
      }),
      svgItem('ah-bi-pie', cid('bi-pie'), {
        left: 544, top: 976,
        props: {
          title: '用量构成',
          series: JSON.stringify([
            { dev_id: 'home-meter-e1', tag: 'energy_today', label: '电', unit: 'kWh', mode: 'daily' },
            { dev_id: 'home-meter-g1', tag: 'gas_total', label: '气', unit: 'm3', mode: 'cumulative' },
            { dev_id: 'home-meter-w1', tag: 'flow_total', label: '水', unit: 'm3', mode: 'cumulative' },
          ]),
          agg: 'avg', windowSecs: 86400, shape: 'aggregate',
        },
      }),
      svgItem('ah-bi-stack', cid('bi-stack'), {
        left: 24, top: 1190,
        props: {
          title: '三表累计构成',
          series: JSON.stringify([
            { dev_id: 'home-meter-e1', tag: 'energy_today', label: '电', unit: 'kWh', mode: 'daily' },
            { dev_id: 'home-meter-e2', tag: 'energy_today', label: '电2', unit: 'kWh', mode: 'daily' },
            { dev_id: 'home-meter-g1', tag: 'gas_total', label: '气', unit: 'm3', mode: 'cumulative' },
            { dev_id: 'home-meter-w1', tag: 'flow_total', label: '水', unit: 'm3', mode: 'cumulative' },
          ]),
          agg: 'avg', windowSecs: 86400, shape: 'aggregate',
        },
      }),
      svgItem('ah-bi-trend', cid('bi-trend'), {
        left: 24, top: 1330,
        props: {
          title: '功率趋势',
          series: JSON.stringify([
            { dev_id: 'home-meter-e1', tag: 'power', label: '1#电表', unit: 'kW' },
            { dev_id: 'home-meter-e2', tag: 'power', label: '2#电表', unit: 'kW' },
          ]),
          agg: 'avg', interval: 60, windowSecs: 3600, shape: 'series',
        },
      }),
      svgItem('ah-bi-heat', cid('bi-heat'), {
        left: 364, top: 1330,
        props: {
          title: '时段负荷热力',
          series: JSON.stringify([
            { dev_id: 'home-meter-e1', tag: 'power', label: '1#电表', unit: 'kW' },
            { dev_id: 'home-meter-e2', tag: 'power', label: '2#电表', unit: 'kW' },
          ]),
          agg: 'avg', interval: 300, windowSecs: 86400, shape: 'series',
        },
      }),
      svgItem('ah-bi-matrix', cid('bi-matrix'), {
        left: 24, top: 1570,
        props: {
          title: '设备 × 时间 矩阵热力',
          series: JSON.stringify([
            { dev_id: 'home-meter-e1', tag: 'power', label: '1#电表', unit: 'kW' },
            { dev_id: 'home-meter-e2', tag: 'power', label: '2#电表', unit: 'kW' },
          ]),
          agg: 'avg', interval: 600, windowSecs: 86400, shape: 'series',
        },
      }),
      svgItem('ah-bi-stack-area', cid('bi-stack-area'), {
        left: 404, top: 1570,
        props: {
          title: '多设备堆叠负荷',
          series: JSON.stringify([
            { dev_id: 'home-meter-e1', tag: 'power', label: '1#电表', unit: 'kW' },
            { dev_id: 'home-meter-e2', tag: 'power', label: '2#电表', unit: 'kW' },
          ]),
          agg: 'avg', interval: 300, windowSecs: 3600, shape: 'series',
        },
      }),
      svgItem('ah-bi-bars', cid('bi-bars'), {
        left: 24, top: 1810,
        props: {
          title: '时段用量柱状',
          series: JSON.stringify([
            { dev_id: 'home-meter-e1', tag: 'power', label: '1#电表', unit: 'kW' },
          ]),
          agg: 'avg', interval: 600, windowSecs: 86400, shape: 'series',
        },
      }),
      svgItem('ah-bi-table', cid('bi-table'), {
        left: 404, top: 1810,
        props: {
          title: '设备指标明细',
          series: JSON.stringify([
            { dev_id: 'home-meter-e1', tag: 'power', label: '1#电表 功率', unit: 'kW' },
            { dev_id: 'home-meter-e2', tag: 'power', label: '2#电表 功率', unit: 'kW' },
          ]),
          agg: 'avg', windowSecs: 86400, shape: 'aggregate',
        },
      }),
      svgItem('ah-bi-spike', cid('bi-spike'), {
        left: 24, top: 2050,
        props: {
          title: '功率尖峰',
          series: JSON.stringify([{ dev_id: 'home-meter-e1', tag: 'power', label: '1#电表', unit: 'kW' }]),
          agg: 'avg', interval: 60, windowSecs: 3600, shape: 'series', spikeMode: 'p90',
        },
      }),
      // 无 series 面板：告警统计（宿主拉活动告警快照）/ 窗口切换器（上行控制）
      svgItem('ah-bi-alarms', cid('bi-alarms'), { left: 404, top: 2050 }),
      svgItem('ah-bi-window', cid('bi-window'), { left: 24, top: 2300, props: { title: '' } }),
      // ---- P3 扩容七件（2026-10-29）：双列四行自 y2380 起 ----
      svgItem('ah-bi-gauge', cid('bi-gauge'), {
        left: 24, top: 2380,
        props: {
          title: '实时表盘',
          series: JSON.stringify([{ dev_id: 'home-meter-e1', tag: 'power', label: '1#电表', unit: 'kW' }]),
          agg: 'avg', windowSecs: 3600, shape: 'aggregate', maxVal: 6,
        },
      }),
      svgItem('ah-bi-scatter', cid('bi-scatter'), {
        left: 404, top: 2380,
        props: {
          title: '功率 × 电流',
          series: JSON.stringify([
            { dev_id: 'home-meter-e1', tag: 'power', label: '功率', unit: 'kW' },
            { dev_id: 'home-meter-e1', tag: 'current', label: '电流', unit: 'A' },
          ]),
          agg: 'avg', interval: 60, windowSecs: 3600, shape: 'series',
        },
      }),
      svgItem('ah-bi-radar', cid('bi-radar'), {
        left: 24, top: 2620,
        props: {
          title: '两表负荷对比',
          series: JSON.stringify([
            { dev_id: 'home-meter-e1', tag: 'power', label: '1#电表', unit: 'kW' },
            { dev_id: 'home-meter-e2', tag: 'power', label: '2#电表', unit: 'kW' },
            { dev_id: 'home-meter-w1', tag: 'flow_instant', label: '1#水表', unit: 'm³/h' },
          ]),
          agg: 'avg', windowSecs: 3600, shape: 'aggregate',
        },
      }),
      svgItem('ah-bi-boxplot', cid('bi-boxplot'), {
        left: 404, top: 2620,
        props: {
          title: '负荷分布',
          series: JSON.stringify([
            { dev_id: 'home-meter-e1', tag: 'power', label: '1#电表', unit: 'kW' },
            { dev_id: 'home-meter-e2', tag: 'power', label: '2#电表', unit: 'kW' },
          ]),
          agg: 'avg', interval: 60, windowSecs: 3600, shape: 'series',
        },
      }),
      svgItem('ah-bi-calendar', cid('bi-calendar'), {
        left: 24, top: 2880,
        props: {
          title: '每日用电热力（30 天）',
          series: JSON.stringify([{ dev_id: 'home-meter-e1', tag: 'energy_today', label: '1#电表', unit: 'kWh', mode: 'daily' }]),
          agg: 'last', interval: 86400, windowSecs: 2592000, shape: 'series',
        },
      }),
      svgItem('ah-bi-progress', cid('bi-progress'), {
        left: 404, top: 2880,
        props: {
          title: '相对负荷条',
          series: JSON.stringify([
            { dev_id: 'home-meter-e1', tag: 'power', label: '1#电表', unit: 'kW' },
            { dev_id: 'home-meter-e2', tag: 'power', label: '2#电表', unit: 'kW' },
          ]),
          agg: 'avg', windowSecs: 3600, shape: 'aggregate', maxVal: 0,
        },
      }),
      svgItem('ah-bi-waterfall', cid('bi-waterfall'), {
        left: 24, top: 3120,
        props: {
          title: '两表用电构成',
          series: JSON.stringify([
            { dev_id: 'home-meter-e1', tag: 'energy_today', label: '1#电表', unit: 'kWh', mode: 'daily' },
            { dev_id: 'home-meter-e2', tag: 'energy_today', label: '2#电表', unit: 'kWh', mode: 'daily' },
          ]),
          agg: 'last', windowSecs: 86400, shape: 'aggregate',
        },
      }),
      // 分区九：工业功能件（HP-HMI / ISA-101，2026-11-24）——浅色卡片在深色陈列室内自成一格，
      // 绑定用真实 dev_wm1.flow_rate / rsiot 系统点，保证 /view 下有活数据可看
      textItem(`text-vue-${C}-sec9`, { text: '── 工业功能件（HP-HMI）──', left: 24, top: 3380, width: 260, height: 22, fill: HP.inkDim, fontSize: 14 }),
      svgItem('ah-value-block', cid('value-block'), {
        left: 24, top: 3440,
        props: {
          label: '瞬时流量', unit: 'm³/h', precision: 2, min: 0, max: 40,
          show_limits: true, l: 10, h: 30, hh: 31.5, prio: 0, quality: 0,
        },
        binds: [bind(cid('value-block'), 'dev_wm1.flow_rate', 'props.value.val')],
      }),
      svgItem('ah-sparkline', cid('sparkline'), {
        left: 264, top: 3440,
        props: { label: '流量趋势', min: 0, max: 40, show_limits: true, l: 10, h: 30, window: 300 },
        binds: [bind(cid('sparkline'), 'dev_wm1.flow_rate', 'props.value.val')],
      }),
      svgItem('ah-status-badge', cid('status-badge'), {
        left: 544, top: 3450,
        props: { state: 1, label: '阀门', texts: '关,开,故障,维护,离线' },
        binds: [bind(cid('status-badge'), 'dev_wm1.valve_status', 'props.state.val')],
      }),
      svgItem('ah-alarm-badge', cid('alarm-badge'), {
        left: 544, top: 3490,
        props: { prio: 2, count: 1, label: '报警', blink: false },
      }),
      svgItem('ah-quality-badge', cid('quality-badge'), {
        left: 544, top: 3530,
        props: { quality: 0, label: '通信' },
      }),
      svgItem('ah-area-card', cid('area-card'), {
        left: 24, top: 3580,
        props: {
          title: '水系统', total: 3, alarms: 0, prio: 0,
          kpi1_label: '瞬时流量', kpi1_unit: 'm³/h',
          kpi2_label: '管网压力', kpi2_unit: 'MPa', quality: 0,
        },
        binds: [
          bind(cid('area-card'), 'dev_wm1.flow_rate', 'props.kpi1_value.val'),
          bind(cid('area-card'), 'dev_wm1.pressure', 'props.kpi2_value.val'),
        ],
      }),
      svgItem('ah-pipe', cid('pipe'), { left: 620, top: 3660, props: { fill: '#5b6570' } }),
      svgItem('ah-hist-trend', cid('hist-trend'), {
        left: 24, top: 4460,
        props: {
          title: '1# 水表流量历史（1h）', windowSecs: 3600, interval: 60, shape: 'series', agg: 'avg',
          series: JSON.stringify([{ dev_id: 'dev_wm1', tag: 'flow_rate', label: '1#水表', unit: 'm³/h' }]),
        },
      }),
      svgItem('ah-dev-faceplate', cid('dev-faceplate'), {
        left: 24, top: 3820,
        props: {
          title: 'WM-101 远传水表', dev: 'dev_wm1', unit: 'm³/h', precision: 2, min: 0, max: 40,
          show_limits: true, l: 10, h: 30, hh: 31.5, status: 1, quality: 0, prio: 0, alarms: 0,
        },
        binds: [bind(cid('dev-faceplate'), 'dev_wm1.flow_rate', 'props.pv.val')],
      }),
      // 分区十：区域框（孪生投影的 area 来源；透明虚线框所以单独一节，不压任何图元）
      textItem(`text-vue-${C}-sec10`, { text: '── 区域框（孪生 area）──', left: 24, top: 4620, width: 240, height: 22, fill: HP.inkDim, fontSize: 14 }),
      svgItem('ah-zone-frame', cid('zone-frame'), { left: 24, top: 4650, props: { title: '区域框' } }),
      // 分区十一：面板浮层件（标题卡 / KPI 读数卡 / 图例卡）——2D 画面外围的组态件
      textItem(`text-vue-${C}-sec11`, { text: '── 面板浮层（标题 / KPI / 图例）──', left: 24, top: 4920, width: 300, height: 22, fill: HP.inkDim, fontSize: 14 }),
      svgItem('ah-panel-title', cid('panel-title'), {
        left: 24, top: 4960,
        props: { title: '取水泵房', subtitle: '实时读数', show_dot: true, dot_color: '#34c47a' },
      }),
      svgItem('ah-kpi-card', cid('kpi-card'), {
        left: 300, top: 4960,
        props: { label: '总流量', unit: 'm³/h', precision: 1 },
        binds: [bind(cid('kpi-card'), 'dev_wm1.flow_rate', 'props.value.val')],
      }),
      svgItem('ah-legend', cid('legend'), {
        left: 24, top: 5060,
        props: { run: 3, stop: 1, fault: 0 },
      }),
      // 分区十二：新能源（2026-12-09，光伏电站示例的六件套）——阵列/逆变器/变压器/开关/母线/储能
      textItem(`text-vue-${C}-sec12`, { text: '── 新能源（光伏 / 储能）──', left: 24, top: 5120, width: 300, height: 22, fill: HP.inkDim, fontSize: 14 }),
      svgItem('ah-solar-array', cid('solar-array'), {
        left: 24, top: 5160, scale: 1.2,
        binds: [bind(cid('solar-array'), 'pv_plant.station_kw', 'props.animation.val', [
          trig(cid('solar-array') + '-run', '>', 0.5, cid('solar-array'), true, 'props.animation.val'),
          trig(cid('solar-array') + '-stop', '<=', 0.5, cid('solar-array'), false, 'props.animation.val'),
        ])],
      }),
      svgItem('ah-inverter', cid('inverter'), {
        left: 170, top: 5160, scale: 1.2,
        binds: [bind(cid('inverter'), 'pv_inv1.load_status', 'props.animation.val', [
          trig(cid('inverter') + '-run', '>', 0.5, cid('inverter'), true, 'props.animation.val'),
          trig(cid('inverter') + '-stop', '<=', 0.5, cid('inverter'), false, 'props.animation.val'),
        ])],
      }),
      svgItem('ah-transformer', cid('transformer'), { left: 300, top: 5160, scale: 1.2 }),
      svgItem('ah-breaker', cid('breaker'), { left: 400, top: 5160, scale: 1.2 }),
      svgItem('ah-battery', cid('battery'), {
        left: 480, top: 5160, scale: 1.2,
        binds: [bind(cid('battery'), 'pv_ess.soc', 'props.h.val')],
      }),
      svgItem('ah-busbar', cid('busbar'), { left: 24, top: 5340, scale: 1.2 }),
      // 分区十三：场景设备（2026-12-28，voltrus 垂直场景四件）——发电机 / 卧式罐 / 电表 / 皮带输送机。
      // 一行四件自 y5440 起（x 24/170/430/530，scale 1.2 后最宽 240、最高 132，两两不重叠、不出 800 宽）。
      // 绑定：发电机 animation 绑 pv_inv1.load_status（>0.5 转 / <=0.5 停，触发链同逆变器）；
      // 卧式罐 h 直写 dev_pt1.level（8–92% 往复剧本，液面看得见升降）；电表 pulse 绑 pv_plant.station_kw
      // （>0.5 脉冲——电站有功率输出电表就在走）；输送机 animation 绑 dev_env1.fan_status（bool 两档）。
      textItem(`text-vue-${C}-sec13`, { text: '── 场景设备（电站 / 储罐 / 计量 / 物流）──', left: 24, top: 5400, width: 320, height: 22, fill: HP.inkDim, fontSize: 14 }),
      svgItem('ah-generator', cid('generator'), {
        left: 24, top: 5440, scale: 1.2,
        binds: [bind(cid('generator'), 'pv_inv1.load_status', 'props.animation.val', [
          trig(cid('generator') + '-run', '>', 0.5, cid('generator'), true, 'props.animation.val'),
          trig(cid('generator') + '-stop', '<=', 0.5, cid('generator'), false, 'props.animation.val'),
        ])],
      }),
      svgItem('ah-tank-horizontal', cid('tank-horizontal'), {
        left: 170, top: 5440, scale: 1.2,
        binds: [bind(cid('tank-horizontal'), 'dev_pt1.level', 'props.h.val')],
      }),
      svgItem('ah-power-meter', cid('power-meter'), {
        left: 430, top: 5440, scale: 1.2,
        binds: [bind(cid('power-meter'), 'pv_plant.station_kw', 'props.pulse.val', [
          trig(cid('power-meter') + '-on', '>', 0.5, cid('power-meter'), true, 'props.pulse.val'),
          trig(cid('power-meter') + '-off', '<=', 0.5, cid('power-meter'), false, 'props.pulse.val'),
        ])],
      }),
      svgItem('ah-conveyor', cid('conveyor'), { left: 530, top: 5440, scale: 1.2, binds: boolBinds(cid('conveyor'), 'animation', 'dev_env1.fan_status') }),
      // 分区十四：水厂设备（2026-12-28，voltrus WTP 三张水厂画面三件）——澄清池 / 重力滤池 / 罗茨鼓风机。
      // 一行三件自 y5660 起（x 24/280/400；澄清池 224×130、滤池 0.6 缩后 90×132、鼓风机 110×96——
      // 两两不重叠、不出 800 宽 / 5800 高）。绑定：三件都**不绑** spec 里没有的点位；鼓风机 animation
      // 复用现有仿真点 dev_env1.fan_status（bool 两档，转/停）。
      textItem(`text-vue-${C}-sec14`, { text: '── 水厂设备（澄清 / 过滤 / 鼓风）──', left: 24, top: 5620, width: 320, height: 22, fill: HP.inkDim, fontSize: 14 }),
      svgItem('ah-clarifier', cid('clarifier'), { left: 24, top: 5660, scale: 1.0 }),
      svgItem('ah-gravity-filter', cid('gravity-filter'), { left: 280, top: 5660, scale: 0.6 }),
      svgItem('ah-air-blower', cid('air-blower'), {
        left: 400, top: 5660, scale: 1.0,
        binds: boolBinds(cid('air-blower'), 'animation', 'dev_env1.fan_status'),
      }),
    ],
    eventList: [], eventFlow: [],
  }
  return c
}
