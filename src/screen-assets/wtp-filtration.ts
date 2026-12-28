/**
 * WTP-01 过滤车间（wtp-filtration，2026-12-28）——对标 voltrus-scada
 * `scenarios/wtp-hmi/seed.py::filtration()`（第 290–338 行）。
 *
 * 工艺：澄清出水 CL-203 → 三座重力快滤池 F-301…F-303（各自水头损失 + 在线浊度）
 * → 滤后阀 FCV-320 → 滤后流量 FT-320 → 清水池 T-401；反洗泵 P-310 / 空气擦洗鼓风机
 * B-311 经集管回接每座滤池的配水底。
 *
 * 结构（1920×1080）：
 * ┌ 标题 + 4 张 KPI ─────────────────────────────────────────────┐
 * │ zone-filters：澄清池 / 三座滤池 + 在线浊度 / FCV-320 / FT-320 / T-401 │
 * │ zone-trends：顶部「操作」带（按钮 + 说明）+ 6 张滤池趋势（3×2）      │
 * └──────────────────────────────────────────────────────────────┘
 *
 * 组态纪律同 wtp-overview：设备 id = 位号、连线走 sideMid、run→props.animation.val、
 * level→props.h.val、读数→props.text.val。反洗状态另绑 `props.fill.val`（两档手写触发链：
 * 反洗中蓝 `#1677ff`、常态灰 `#8c8c8c`——见 bindBackwashFill）。
 */
import type { IDoneJsonBindList, IExportDoneJson } from '@iotgit/hmi-core'
import type { ScreenDoc } from '../lib/screens'
import { HP } from '../symbols/hp-hmi'
import { bind, canvas, link, route, sideMid, textItem, trig } from './twin-demo'
import { DEMO_GROUP } from './demo-group'
import {
  V_TYPE, VBox, vKpi, vTrend,
  wf, wtpButton, wtpDevice, wtpHeader, wtpZone,
} from './wtp-ui'

const W = 1920
const H = 1080
const LINE = '#8A939D'

/** 操作按钮缩放：zone-trends 顶部 676..714 的 40 px 空带（趋势从 y=716 起） */
const BTN_SCALE = 0.48

const boxOf = new Map<string, VBox>()

function port(id: string, side: 'lc' | 'rc' | 'tc' | 'bc'): [number, number] {
  const b = boxOf.get(id)
  if (!b) throw new Error(`wtp-filtration: 连线端点 ${id} 不存在（先放设备再连线）`)
  return sideMid(b, side)
}

/** 折线管线：points 为绝对坐标，首末点由 sideMid 从设备 binfo 算出 */
function poly(id: string, from: [string, 'lc' | 'rc' | 'tc' | 'bc'], to: [string, 'lc' | 'rc' | 'tc' | 'bc'], points: [number, number][]): IExportDoneJson {
  return link(id, from, to, points, { medium: 'flow', color: LINE })
}

/** 反洗状态色：反洗中蓝 / 常态灰（两档手写触发链，写 `props.fill.val`） */
function bindBackwashFill(pelId: string, field: string): IDoneJsonBindList {
  return bind(pelId, field, 'props.fill.val', [
    trig(`${pelId}-bw-on`, '>', 0.5, pelId, '#1677ff'),
    trig(`${pelId}-bw-off`, '<=', 0.5, pelId, '#8c8c8c'),
  ], '-bwfill')
}

export function buildWtpFiltrationScreen(): ScreenDoc {
  boxOf.clear()
  const items: IExportDoneJson[] = []

  // ── 区域框 ──────────────────────────────────────────────────────
  items.push(wtpZone('zone-filters', 16, 104, 1888, 560, '滤池'))
  items.push(wtpZone('zone-trends', 16, 676, 1888, 388, '滤池趋势'))

  // ── 标题 + 4 张 KPI ──────────────────────────────────────────────
  items.push(...wtpHeader(
    'WTP-01 · 过滤车间',
    '重力快滤池 F-301…F-303 · 水头损失 ≥ 2.45 m 自动反洗',
  ))
  const kpis: Array<[string, string, string, number]> = [
    ['滤后流量', 'filtered_flow', 'm³/h', 0],
    ['出水浊度', 'treated_turbidity', 'NTU', 3],
    ['滤后阀开度', 'fcv201_pos', '%', 0],
    ['澄清出水浊度', 'clarifier_turbidity', 'NTU', 2],
  ]
  kpis.forEach(([label, tag, unit, precision], i) => {
    items.push(vKpi(`wtp-kpi-${i}`, label, wf(tag), unit, precision, 1000 + i * 228, 12, 216, 78))
  })

  // ── 澄清池（左）────────────────────────────────────────────────
  items.push(wtpDevice(boxOf, 'ah-clarifier', 'CL-203', { left: 40, top: 330, width: 236, height: 140 }, {
    runField: wf('clarifier_rake_run'),
    binds: [bind('CL-203', wf('clarifier_turbidity'), 'props.text.val')],
    label: 'CL-203 澄清池',
  }))

  // ── 反洗泵 / 空气擦洗鼓风机（下移 30 px：避免与澄清池包围盒相压，见回报）──
  items.push(wtpDevice(boxOf, 'ah-pump', 'P-310', { left: 330, top: 480, width: 90, height: 116 },
    { runField: wf('backwash_pump_run'), label: 'P-310 反洗泵' }))
  items.push(wtpDevice(boxOf, 'ah-air-blower', 'B-311', { left: 180, top: 480, width: 90, height: 116 },
    { runField: wf('air_blower_run'), label: 'B-311 空气擦洗风机' }))

  // ── 三座滤池 + 在线浊度 ──────────────────────────────────────────
  for (let i = 0; i < 3; i++) {
    const n = i + 1
    const id = `F-30${n}`
    const fx = 470 + i * 330
    items.push(wtpDevice(boxOf, 'ah-gravity-filter', id, { left: fx, top: 200, width: 150, height: 220 }, {
      // 水头损失 → 值牌（binding=value 的 props.text.val 路径）；
      // 反洗状态 → props.fill.val 两档（蓝 / 灰，同图元多条 bind 合法）
      binds: [
        bind(id, wf(`filter${n}_headloss`), 'props.text.val'),
        bindBackwashFill(id, wf(`filter${n}_backwash`)),
      ],
      label: `F-30${n} 滤池`,
    }))
    items.push(wtpDevice(boxOf, 'ah-gauge-pressure', `AT-30${n}`, { left: fx + 178, top: 236, width: 76, height: 118 }, {
      props: { label: `AT-30${n}`, unit: 'NTU', min: 0, max: 1 },
      binds: [bind(`AT-30${n}`, wf(`filter${n}_turbidity`), 'props.value.val')],
      label: `AT-30${n} 滤后浊度`,
    }))
  }

  // ── 滤后阀 / 流量计 / 清水池 ────────────────────────────────────
  items.push(wtpDevice(boxOf, 'ah-ball-valve', 'FCV-320', { left: 1460, top: 300, width: 90, height: 120 },
    { label: 'FCV-320 滤后阀' }))
  items.push(textItem('wtp-fcv-read', {
    text: '开度 —', left: 1452, top: 426, width: 100, height: 20, fill: HP.inkDim, fontSize: 12,
    bindId: wf('fcv201_pos'),
  }))
  // FT-320 与 FCV-320 竖直对齐（中心 y = 360）
  items.push(wtpDevice(boxOf, 'ah-flow-meter', 'FT-320', { left: 1600, top: 305, width: 72, height: 110 },
    { runField: wf('filtered_flow'), label: 'FT-320 滤后流量' }))
  items.push(wtpDevice(boxOf, 'ah-tank', 'T-401', { left: 1770, top: 240, width: 110, height: 220 },
    { levelField: wf('clearwell_level'), label: 'T-401 清水池' }))

  // ── 管线 ────────────────────────────────────────────────────────
  // 澄清池 → 三座滤池：顶部进水集管 y=186（端点由 sideMid 算出）
  const clOut = port('CL-203', 'rc')
  for (let i = 0; i < 3; i++) {
    const n = i + 1
    const fIn = port(`F-30${n}`, 'lc')
    items.push(poly(`ln-cl203-f30${n}`, ['CL-203', 'rc'], [`F-30${n}`, 'lc'], [
      clOut, [clOut[0] + 30, clOut[1]], [clOut[0] + 30, 186], [fIn[0] - 24, 186], [fIn[0] - 24, fIn[1]], fIn,
    ]))
  }
  // 三座滤池 → FCV-320：滤后集管 y=360（FCV 接口高度）
  const fcvIn = port('FCV-320', 'lc')
  for (let i = 0; i < 3; i++) {
    const n = i + 1
    const fOut = port(`F-30${n}`, 'rc')
    items.push(poly(`ln-f30${n}-fcv320`, [`F-30${n}`, 'rc'], ['FCV-320', 'lc'], [
      fOut, [fOut[0] + 18, fOut[1]], [fOut[0] + 18, fcvIn[1]], fcvIn,
    ]))
  }
  items.push(link('ln-fcv320-ft320', ['FCV-320', 'rc'], ['FT-320', 'lc'], route(port('FCV-320', 'rc'), port('FT-320', 'lc')), { medium: 'flow', color: LINE }))
  items.push(link('ln-ft320-t401', ['FT-320', 'rc'], ['T-401', 'lc'], route(port('FT-320', 'rc'), port('T-401', 'lc')), { medium: 'flow', color: LINE }))

  // 反洗集管：P-310 / B-311 → 每座滤池配水底（P-310 集管 y=600，B-311 集管 y=632）
  const bwOut = port('P-310', 'rc')
  const blOut = port('B-311', 'rc')
  for (let i = 0; i < 3; i++) {
    const n = i + 1
    const fBot = port(`F-30${n}`, 'bc')
    items.push(poly(`ln-p310-f30${n}`, ['P-310', 'rc'], [`F-30${n}`, 'bc'], [
      bwOut, [bwOut[0] + 20, bwOut[1]], [bwOut[0] + 20, 600], [fBot[0], 600], fBot,
    ]))
    items.push(poly(`ln-b311-f30${n}`, ['B-311', 'rc'], [`F-30${n}`, 'bc'], [
      blOut, [blOut[0] + 20, blOut[1]], [blOut[0] + 20, 632], [fBot[0], 632], fBot,
    ]))
  }

  // ── 趋势（6 张，608×160，3×2）───────────────────────────────────
  for (let i = 0; i < 3; i++) {
    const n = i + 1
    items.push(vTrend(`wtp-trend-hl${n}`, [{ field: wf(`filter${n}_headloss`), label: `F-30${n} 水头损失`, unit: 'm', color: '#36a3f7' }],
      32 + i * 624, 716, 608, 160, { yUnit: 'm' }))
    items.push(vTrend(`wtp-trend-ntu${n}`, [{ field: wf(`filter${n}_turbidity`), label: `F-30${n} 滤后浊度`, unit: 'NTU', color: '#34c47a' }],
      32 + i * 624, 888, 608, 160, { yUnit: 'NTU' }))
  }

  // ── 操作带（zone-trends 顶部 y=678 空带，不与趋势重叠）────────────
  const opsRow = (idBase: string, label: string, tag: string, value: number, left: number, color: string): IExportDoneJson =>
    wtpButton(idBase, label, tag, value, left, 678, color, BTN_SCALE)

  const buttons: IExportDoneJson[] = [
    // 反洗泵开/关
    opsRow('wtp-bw-on', '反洗泵 开', 'backwash_pump_run', 1, 24, '#52c41a'),
    opsRow('wtp-bw-off', '反洗泵 关', 'backwash_pump_run', 0, 72, '#8c8c8c'),
    // 空气擦洗风机开/关
    opsRow('wtp-ab-on', '擦洗风机 开', 'air_blower_run', 1, 120, '#52c41a'),
    opsRow('wtp-ab-off', '擦洗风机 关', 'air_blower_run', 0, 168, '#8c8c8c'),
    // 滤后阀开度三档
    opsRow('wtp-fcv-0', 'FCV 0%', 'fcv201_pos', 0, 216, '#8c8c8c'),
    opsRow('wtp-fcv-50', 'FCV 50%', 'fcv201_pos', 50, 264, '#1677ff'),
    opsRow('wtp-fcv-100', 'FCV 100%', 'fcv201_pos', 100, 312, '#1677ff'),
    // 氯设定值三档（e2e 锚点：wtp-cl2sp-30 = 3.0 mg/L）
    opsRow('wtp-cl2sp-15', '氯设定 1.5', 'cl2_dose_sp', 1.5, 360, '#1677ff'),
    opsRow('wtp-cl2sp-17', '氯设定 1.7', 'cl2_dose_sp', 1.7, 408, '#8c8c8c'),
    opsRow('wtp-cl2sp-30', '氯设定 3.0', 'cl2_dose_sp', 3, 456, '#1677ff'),
  ]
  items.push(...buttons)
  items.push(textItem('wtp-ops-note', {
    text: '注：反洗由水头损失自动触发（≥2.45 m，每池 75 s）；按钮可手动强制反洗泵 / 空气擦洗风机 / 滤后阀开度；氯设定 1.5/1.7/3.0 mg/L',
    left: 512, top: 682, width: 1150, height: 30, fill: HP.inkDim, fontSize: V_TYPE.note,
  }))

  // 反洗状态图例（小字）
  items.push(textItem('wtp-bw-legend', {
    text: '滤池填充：反洗中为蓝、常态为灰',
    left: 1680, top: 682, width: 200, height: 24, fill: HP.inkDim, fontSize: V_TYPE.note,
  }))

  return {
    name: 'WTP-01 过滤车间（孪生演示）',
    group: DEMO_GROUP,
    ...canvas(W, H),
    json: items,
    eventList: [],
    eventFlow: [],
  } as ScreenDoc
}

/** 画布尺寸（e2e / 文档引用） */
export const WTP_FILTRATION_SIZE = { width: W, height: H }
