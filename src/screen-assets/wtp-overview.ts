/**
 * WTP-01 工艺总览（wtp-overview，2026-12-28）——对标 voltrus-scada
 * `scenarios/wtp-hmi/seed.py::overview()`（第 211–273 行）。**纯 2D 组态**：
 * 3D 由孪生投影自动生成（设备图元 id = 位号，连线走 sys-line，端点由 sideMid 算出）。
 *
 * 数据全部来自 `mock-backend/physics-wtp.ts` 的 `wtp.*` 因果模型（47 点）。
 * 工艺主线：取水（XV-101 / P-101A/B / FT-101 / T-101）→ 混凝澄清（T-201 / M-202 /
 * T-202 / CL-203 / P-204）→ 过滤（F-301…303 / FCV-320）→ 消毒输配（P-401 / T-401 /
 * P-501A…C / PT-501）。
 *
 * 结构（1920×1080，坐标对齐 Voltrus 原页）：
 * ┌ 标题 + 4 张 KPI ─────────────────────────────────────────────┐
 * │ 四个区域：取水 / 混凝澄清 / 过滤 / 消毒输配（同高 y=104..656）    │
 * │ 下部：工艺趋势（6 张）+ 水质（3 表 + 报警牌）                    │
 * │ y=668..708 专设「操作」带：8 对开/关按钮 + 一行可写位说明         │
 * └──────────────────────────────────────────────────────────────┘
 *
 * 组态纪律（同 solar-pv / vertical-ui）：
 * 1. 设备图元 id = 位号（`F-301` / `P-101A`…），3D 铭牌走 `twin3d.label`；
 * 2. 连线用 sys-line，两端由 `sideMid()` 从设备 binfo 算出，不写字面量；
 * 3. 角色约定：run → `props.animation.val`（布尔两档）+ `props.fill.val`；level → `props.h.val`；
 *    读数 → `props.text.val` / `props.value.val`。
 */
import type { IDoneJsonBindList, IExportDoneJson } from '@iotgit/hmi-core'
import type { ScreenDoc } from '../lib/screens'
import { HP } from '../symbols/hp-hmi'
import { bind, canvas, link, route, sideMid, textItem } from './twin-demo'
import { DEMO_GROUP } from './demo-group'
import {
  V_TYPE, VBox, vAlarm, vAlarmAt, vGauge, vKpi, vTrend,
  wf, wtpButton, wtpDevice, wtpHeader, wtpZone,
} from './wtp-ui'

const W = 1920
const H = 1080
const LINE = '#8A939D'

/** 操作按钮缩放：专设的 40 px 高「操作」带（y=668..708）只能容纳 80×0.5 的按钮 */
const BTN_SCALE = 0.5
const BTN_PITCH = 46

const boxOf = new Map<string, VBox>()

/** 连线端点：设备某边中点（**单一事实源** = 设备自己的 binfo） */
function port(id: string, side: 'lc' | 'rc' | 'tc' | 'bc'): [number, number] {
  const b = boxOf.get(id)
  if (!b) throw new Error(`wtp-overview: 连线端点 ${id} 不存在（先放设备再连线）`)
  return sideMid(b, side)
}

/** 流体管线：端点由 sideMid 算出，两端不同高走直角折线 */
function pipe(id: string, a: string, aSide: 'lc' | 'rc' | 'tc' | 'bc', b: string, bSide: 'lc' | 'rc' | 'tc' | 'bc'): IExportDoneJson {
  return link(id, [a, aSide], [b, bSide], route(port(a, aSide), port(b, bSide)), { medium: 'flow', color: LINE })
}

/** 开/关按钮对（与 wtpToggle 同构，但可传 scale——见 BTN_SCALE 注释） */
function toggle(idBase: string, label: string, tag: string, left: number, top: number): IExportDoneJson[] {
  return [
    wtpButton(`${idBase}-on`, `${label} 开`, tag, 1, left, top, '#52c41a', BTN_SCALE),
    wtpButton(`${idBase}-off`, `${label} 关`, tag, 0, left + BTN_PITCH, top, '#8c8c8c', BTN_SCALE),
  ]
}

export function buildWtpOverviewScreen(): ScreenDoc {
  boxOf.clear()
  const items: IExportDoneJson[] = []

  // ── 区域框（先放：数组顺序 = 层叠顺序）────────────────────────────
  items.push(wtpZone('zone-intake', 16, 104, 556, 552, '取水'))
  items.push(wtpZone('zone-coag', 584, 104, 520, 552, '混凝 / 澄清'))
  items.push(wtpZone('zone-filter', 1116, 104, 372, 552, '过滤'))
  items.push(wtpZone('zone-disinf', 1500, 104, 404, 552, '消毒 / 输配'))
  items.push(wtpZone('zone-trends', 16, 668, 1176, 396, '工艺趋势'))
  items.push(wtpZone('zone-quality', 1204, 668, 700, 396, '水质'))

  // ── 标题 + 4 张 KPI ──────────────────────────────────────────────
  items.push(...wtpHeader(
    'WTP-01 · 工艺总览',
    '市政水厂 50,000 m³/d · Modbus TCP PLC · 实时（因果模型 wtp.*）',
  ))
  const kpis: Array<[string, string, string, number]> = [
    ['进水流量', 'intake_flow', 'm³/h', 0],
    ['出水流量', 'output_flow', 'm³/h', 0],
    ['余氯', 'chlorine_residual', 'mg/L', 2],
    ['全厂功率', 'power_kw', 'kW', 0],
  ]
  kpis.forEach(([label, tag, unit, precision], i) => {
    items.push(vKpi(`wtp-kpi-${i}`, label, wf(tag), unit, precision, 1000 + i * 228, 12, 216, 78))
  })

  // ── 取水：XV-101 → P-101A/B → FT-101 → T-101 ─────────────────────
  items.push(wtpDevice(boxOf, 'ah-gate-valve', 'XV-101', { left: 36, top: 300, width: 90, height: 112 },
    { runField: wf('xv101_open'), label: 'XV-101 进水阀' }))
  items.push(wtpDevice(boxOf, 'ah-pump', 'P-101A', { left: 176, top: 170, width: 90, height: 116 },
    { runField: wf('p101a_run'), label: 'P-101A 进水泵' }))
  items.push(wtpDevice(boxOf, 'ah-pump', 'P-101B', { left: 176, top: 400, width: 90, height: 116 },
    { runField: wf('p101b_run'), label: 'P-101B 备用泵' }))
  items.push(wtpDevice(boxOf, 'ah-gauge-pressure', 'AT-102', { left: 320, top: 140, width: 80, height: 118 }, {
    props: { label: '浊度 AT-102', unit: 'NTU', min: 0, max: 40 },
    binds: [bind('AT-102', wf('raw_turbidity'), 'props.value.val')],
    label: 'AT-102 原水浊度',
  }))
  items.push(wtpDevice(boxOf, 'ah-flow-meter', 'FT-101', { left: 320, top: 320, width: 80, height: 118 },
    { runField: wf('intake_flow'), label: 'FT-101 进水流量' }))
  items.push(wtpDevice(boxOf, 'ah-tank', 'T-101', { left: 448, top: 250, width: 110, height: 220 },
    { levelField: wf('raw_tank_level'), label: 'T-101 原水池' }))

  // ── 混凝 / 澄清：T-201 / P-201 / T-202 / M-202 / CL-203 / P-204 ──
  items.push(wtpDevice(boxOf, 'ah-tank', 'T-201', { left: 606, top: 380, width: 84, height: 172 },
    { levelField: wf('coag_tank_level'), label: 'T-201 混凝剂罐' }))
  items.push(wtpDevice(boxOf, 'pi-pump-metering', 'P-201', { left: 606, top: 220, width: 84, height: 108 },
    { runField: wf('coag_pump_run'), label: 'P-201 加药泵' }))
  // T-202 下移 80 px（原页 170）：让 M-202 搅拌器正上方落座而不与罐体重叠（见回报的版面偏差说明）
  items.push(wtpDevice(boxOf, 'ah-tank', 'T-202', { left: 740, top: 250, width: 110, height: 200 },
    { levelField: wf('flash_mix_level'), label: 'T-202 混合池' }))
  items.push(wtpDevice(boxOf, 'ah-agitator', 'M-202', { left: 771, top: 152, width: 48, height: 96 },
    { runField: wf('flash_mixer_run'), label: 'M-202 快速搅拌器' }))
  items.push(wtpDevice(boxOf, 'ah-clarifier', 'CL-203', { left: 864, top: 410, width: 224, height: 130 }, {
    runField: wf('clarifier_rake_run'),
    binds: [bind('CL-203', wf('clarifier_turbidity'), 'props.text.val')],
    label: 'CL-203 澄清池',
  }))
  items.push(wtpDevice(boxOf, 'ah-pump', 'P-204', { left: 940, top: 540, width: 84, height: 112 },
    { runField: wf('sludge_pump_run'), label: 'P-204 排泥泵' }))

  // ── 过滤：F-301…303 → FCV-320 ────────────────────────────────────
  for (let i = 0; i < 3; i++) {
    const n = i + 1
    const id = `F-30${n}`
    items.push(wtpDevice(boxOf, 'ah-gravity-filter', id, { left: 1150, top: 124 + i * 176, width: 110, height: 168 }, {
      // 水头损失走值牌路径 props.text.val（binding=value 的角色约定，见 classify.ts 文件头）
      binds: [bind(id, wf(`filter${n}_headloss`), 'props.text.val')],
      label: `F-30${n} 滤池`,
    }))
  }
  // pi-valve-control 只注册两个 CSS 变量键、没有 value prop → 按契约改用 ah-ball-valve，
  // run 位不绑；开度读数旁置一行文本绑定（值牌路径 props.text.val，见回报说明）。
  items.push(wtpDevice(boxOf, 'ah-ball-valve', 'FCV-320', { left: 1360, top: 300, width: 90, height: 120 },
    { label: 'FCV-320 滤后阀' }))
  items.push(textItem('wtp-fcv-read', {
    text: '开度 —', left: 1352, top: 426, width: 100, height: 20, fill: HP.inkDim, fontSize: 12,
    bindId: wf('fcv201_pos'),
  }))

  // ── 消毒 / 输配：P-401 → T-401 → P-501A…C → PT-501 ───────────────
  items.push(wtpDevice(boxOf, 'pi-pump-metering', 'P-401', { left: 1520, top: 150, width: 84, height: 108 },
    { runField: wf('cl2_pump_run'), label: 'P-401 加氯泵' }))
  items.push(wtpDevice(boxOf, 'ah-tank', 'T-401', { left: 1528, top: 330, width: 110, height: 220 },
    { levelField: wf('clearwell_level'), label: 'T-401 清水池' }))
  const hlRuns = ['p301a_run', 'p301b_run', 'p301c_run']
  hlRuns.forEach((tag, i) => {
    const c = 'ABC'[i]
    items.push(wtpDevice(boxOf, 'ah-pump', `P-501${c}`, { left: 1700, top: 140 + i * 150, width: 90, height: 116 },
      { runField: wf(tag), label: `P-501${c} 送水泵` }))
  })
  items.push(wtpDevice(boxOf, 'ah-gauge-pressure', 'PT-501', { left: 1816, top: 290, width: 76, height: 118 }, {
    props: { label: '输配压力 PT-501', unit: 'bar', min: 0, max: 8 },
    binds: [bind('PT-501', wf('distribution_pressure'), 'props.value.val')],
    label: 'PT-501 输配压力',
  }))

  // ── 管线（端点全部由 sideMid 从设备 binfo 算出）────────────────────
  items.push(pipe('ln-xv-p101a', 'XV-101', 'rc', 'P-101A', 'lc'))
  items.push(pipe('ln-xv-p101b', 'XV-101', 'rc', 'P-101B', 'lc'))
  items.push(pipe('ln-p101a-ft101', 'P-101A', 'rc', 'FT-101', 'lc'))
  items.push(pipe('ln-p101b-ft101', 'P-101B', 'rc', 'FT-101', 'lc'))
  items.push(pipe('ln-ft101-t101', 'FT-101', 'rc', 'T-101', 'lc'))
  items.push(pipe('ln-t101-t202', 'T-101', 'rc', 'T-202', 'lc'))
  items.push(pipe('ln-t201-p201', 'T-201', 'tc', 'P-201', 'bc'))
  items.push(pipe('ln-p201-t202', 'P-201', 'rc', 'T-202', 'lc'))
  items.push(pipe('ln-t202-cl203', 'T-202', 'rc', 'CL-203', 'lc'))
  items.push(pipe('ln-cl203-p204', 'CL-203', 'bc', 'P-204', 'tc'))
  for (let i = 1; i <= 3; i++) {
    items.push(pipe(`ln-cl203-f30${i}`, 'CL-203', 'rc', `F-30${i}`, 'lc'))
    items.push(pipe(`ln-f30${i}-fcv320`, `F-30${i}`, 'rc', 'FCV-320', 'lc'))
  }
  items.push(pipe('ln-fcv320-t401', 'FCV-320', 'rc', 'T-401', 'lc'))
  items.push(pipe('ln-p401-t401', 'P-401', 'bc', 'T-401', 'tc'))
  const hlIds = ['P-501A', 'P-501B', 'P-501C']
  hlIds.forEach((pid) => {
    items.push(pipe(`ln-t401-${pid}`, 'T-401', 'rc', pid, 'lc'))
    items.push(pipe(`ln-${pid}-pt501`, pid, 'rc', 'PT-501', 'lc'))
  })

  // ── 工艺趋势（6 张，3×2）─────────────────────────────────────────
  const trends: Array<[string, string, string]> = [
    ['raw_turbidity', '原水浊度', 'NTU'],
    ['treated_turbidity', '出水浊度', 'NTU'],
    ['distribution_pressure', '输配压力', 'bar'],
    ['raw_tank_level', '原水池液位', '%'],
    ['clearwell_level', '清水池液位', '%'],
    ['power_kw', '全厂功率', 'kW'],
  ]
  trends.forEach(([tag, label, unit], i) => {
    items.push(vTrend(`wtp-trend-${i}`, [{ field: wf(tag), label, unit, color: '#36a3f7' }],
      32 + (i % 3) * 386, 708 + Math.floor(i / 3) * 176, 374, 164, { yUnit: unit }))
  })

  // ── 水质：3 张表 + 报警牌 ────────────────────────────────────────
  const gauges: Array<[string, string, number, number]> = [
    ['treated_ph', '出水 pH', 0, 9],
    ['chlorine_residual', '余氯', 0, 4],
    ['treated_turbidity', '出水浊度', 0, 1],
  ]
  gauges.forEach(([tag, label, min, max], i) => {
    items.push(vGauge(`wtp-gauge-${i}`, label, wf(tag), min, max, '', 1222 + i * 226, 706, 214, 140))
  })
  const alarms: Array<[string, string, 'bool' | 'hi' | 'lo', number?]> = [
    ['原水池液位高', 'raw_tank_level', 'hi', 85],
    ['P-101B 跳闸', 'p101b_fault', 'bool'],
    ['原水浊度高', 'raw_turbidity', 'hi', 25],
    ['澄清出水浊度高', 'clarifier_turbidity', 'hi', 4],
    ['F-301 水头损失高', 'filter1_headloss', 'hi', 2.2],
    ['F-302 水头损失高', 'filter2_headloss', 'hi', 2.2],
    ['F-303 水头损失高', 'filter3_headloss', 'hi', 2.2],
    ['出水浊度高', 'treated_turbidity', 'hi', 0.3],
    ['余氯低', 'chlorine_residual', 'lo', 0.5],
    ['余氯高', 'chlorine_residual', 'hi', 2.5],
    ['清水池液位高', 'clearwell_level', 'hi', 90],
    ['输配压力低', 'distribution_pressure', 'lo', 3.0],
    ['全厂功率高', 'power_kw', 'hi', 650],
  ]
  alarms.forEach(([label, tag, kind, threshold], i) => {
    const left = 1222 + (i % 2) * 234
    const top = 862 + Math.floor(i / 2) * 28
    const id = `wtp-alm-${i}`
    if (kind === 'bool') items.push(vAlarm(id, label, wf(tag), left, top, 216, 28))
    else items.push(vAlarmAt(id, label, wf(tag), kind === 'hi' ? '>' : '<', threshold!, left, top, 216, 28))
  })

  // ── 操作带（y=668..708，zone-trends 顶部空带；不与任何图元重叠）──────
  const ops: Array<[string, string, string]> = [
    ['wtp-xv101', 'XV-101', 'xv101_open'],
    ['wtp-p101a', 'P-101A', 'p101a_run'],
    ['wtp-p101b', 'P-101B', 'p101b_run'],
    ['wtp-coag', '加药泵', 'coag_pump_run'],
    ['wtp-mixer', '搅拌器', 'flash_mixer_run'],
    ['wtp-sludge', '污泥泵', 'sludge_pump_run'],
    ['wtp-rake', '刮泥机', 'clarifier_rake_run'],
    ['wtp-cl2', '加氯泵', 'cl2_pump_run'],
  ]
  ops.forEach(([idBase, label, tag], i) => {
    items.push(...toggle(idBase, label, tag, 24 + i * 94, 668))
  })
  items.push(textItem('wtp-ops-note', {
    text: '可写位（开/关）：XV-101 进水阀 · P-101A/B 进水泵 · 加药泵 P-201 · 搅拌器 M-202 · 污泥泵 P-204 · 刮泥机 · 加氯泵 P-401',
    left: 786, top: 672, width: 400, height: 26, fill: HP.inkDim, fontSize: V_TYPE.note,
  }))

  return {
    name: 'WTP-01 工艺总览（孪生演示）',
    group: DEMO_GROUP,
    ...canvas(W, H),
    json: items,
    eventList: [],
    eventFlow: [],
  } as ScreenDoc
}

/** 画布尺寸（e2e / 文档引用） */
export const WTP_OVERVIEW_SIZE = { width: W, height: H }
