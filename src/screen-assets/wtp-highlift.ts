/**
 * WTP-01 送水泵与配电（wtp-highlift，2026-12-28）——对标 voltrus-scada
 * `scenarios/wtp-hmi/seed.py::power()`（第 339–374 行）。
 *
 * 左半 zone-hl：清水池 T-401 → 三台送水泵 P-501A/B/C → 各泵出口阀 XV-501/502/503
 * → 输配压力 PT-501 → 输出流量 FT-501（另有 P-501A 变频速度表盘）。
 * 右半 zone-elec：11 kV/0.4 kV 变压器 TX-1 → MCC 母线 → 6 条馈线（断路器 Q1…Q6
 * → 电机 M-01…M-06，分别跟随进水泵 / 送水泵 / 反洗泵的运行位）；电表 PM-01。
 *
 * 结构（1920×1080）：
 * ┌ 标题 + 4 张 KPI ─────────────────────────────────────────────┐
 * │ zone-hl（送水泵组）│ zone-elec（配电：变压器/电表/母线/6 馈线）    │
 * │ zone-trends：顶部「操作」带（6 个按钮 + 说明）+ 4 张趋势（2×2）   │
 * └──────────────────────────────────────────────────────────────┘
 *
 * 组态纪律同 wtp-overview。电力线用 `medium:'electricity'`（宿主 classify 判成 3D 电缆）。
 */
import type { IDoneJsonBindList, IExportDoneJson } from '@iotgit/hmi-core'
import type { ScreenDoc } from '../lib/screens'
import { HP } from '../symbols/hp-hmi'
import { bind, canvas, link, route, sideMid, textItem, trig } from './twin-demo'
import { DEMO_GROUP } from './demo-group'
import {
  V_TYPE, VBox, vGauge, vKpi, vRow, vTrend,
  wf, wtpButton, wtpDevice, wtpHeader, wtpZone,
} from './wtp-ui'

const W = 1920
const H = 1080
const LINE = '#8A939D'

/** 操作按钮缩放：zone-trends 顶部 676..714 的 40 px 空带（趋势从 y=716 起） */
const BTN_SCALE = 0.47
const BTN_PITCH = 48

const boxOf = new Map<string, VBox>()

function port(id: string, side: 'lc' | 'rc' | 'tc' | 'bc'): [number, number] {
  const b = boxOf.get(id)
  if (!b) throw new Error(`wtp-highlift: 连线端点 ${id} 不存在（先放设备再连线）`)
  return sideMid(b, side)
}

/** 流体管线 */
function pipe(id: string, a: string, aSide: 'lc' | 'rc' | 'tc' | 'bc', b: string, bSide: 'lc' | 'rc' | 'tc' | 'bc'): IExportDoneJson {
  return link(id, [a, aSide], [b, bSide], route(port(a, aSide), port(b, bSide)), { medium: 'flow', color: LINE })
}

/** 电力线（宿主 classify 判成 3D 电缆） */
function cable(id: string, a: string, b: string): IExportDoneJson {
  return link(id, [a, 'bc'], [b, 'tc'], route(port(a, 'bc'), port(b, 'tc')), { medium: 'electricity', color: HP.stale })
}

/** 布尔两档触发链（run → animation） */
function animBinds(pelId: string, field: string): IDoneJsonBindList[] {
  return [
    bind(pelId, field, 'props.animation.val', [
      trig(`${pelId}-on`, '>', 0.5, pelId, true, 'props.animation.val'),
      trig(`${pelId}-off`, '<=', 0.5, pelId, false, 'props.animation.val'),
    ], '-anim'),
  ]
}

/** 带电状态（`bus_voltage > 300 V` 判为带电，写 `props.animation.val`） */
function energizedBinds(pelId: string, field: string): IDoneJsonBindList[] {
  return [
    bind(pelId, field, 'props.animation.val', [
      trig(`${pelId}-on`, '>', 300, pelId, true, 'props.animation.val'),
      trig(`${pelId}-off`, '<=', 300, pelId, false, 'props.animation.val'),
    ], '-anim'),
  ]
}

export function buildWtpHighLiftScreen(): ScreenDoc {
  boxOf.clear()
  const items: IExportDoneJson[] = []

  // ── 区域框 ──────────────────────────────────────────────────────
  items.push(wtpZone('zone-hl', 16, 104, 1100, 560, '送水泵组'))
  items.push(wtpZone('zone-elec', 1128, 104, 776, 560, '配电（11 kV / 0.4 kV MCC）'))
  items.push(wtpZone('zone-trends', 16, 676, 1888, 388, '趋势'))

  // ── 标题 + 4 张 KPI ──────────────────────────────────────────────
  items.push(...wtpHeader('WTP-01 · 送水泵与配电', '清水池 → 输配管网 · 400 V MCC · 能耗'))
  const kpis: Array<[string, string, string, number]> = [
    ['全厂功率', 'power_kw', 'kW', 0],
    ['母线电压', 'bus_voltage', 'V', 1],
    ['功率因数', 'power_factor', '', 3],
    ['累计电能', 'energy_kwh', 'kWh', 0],
  ]
  kpis.forEach(([label, tag, unit, precision], i) => {
    items.push(vKpi(`wtp-kpi-${i}`, label, wf(tag), unit, precision, 1000 + i * 228, 12, 216, 78))
  })

  // ── 送水侧 ──────────────────────────────────────────────────────
  items.push(wtpDevice(boxOf, 'ah-tank', 'T-401', { left: 60, top: 220, width: 130, height: 260 },
    { levelField: wf('clearwell_level'), label: 'T-401 清水池' }))
  const hlRuns = ['p301a_run', 'p301b_run', 'p301c_run']
  hlRuns.forEach((tag, i) => {
    const c = 'ABC'[i]
    items.push(wtpDevice(boxOf, 'ah-pump', `P-501${c}`, { left: 380, top: 150 + i * 160, width: 100, height: 128 },
      { runField: wf(tag), label: `P-501${c} 送水泵` }))
    // 出水阀跟随同泵运行位
    items.push(wtpDevice(boxOf, 'ah-gate-valve', `XV-50${i + 1}`, { left: 600, top: 168 + i * 160, width: 90, height: 112 },
      { runField: wf(tag), label: `XV-50${i + 1} 出水阀` }))
  })
  items.push(wtpDevice(boxOf, 'ah-gauge-pressure', 'PT-501', { left: 900, top: 200, width: 84, height: 120 }, {
    props: { label: '输配压力', unit: 'bar', min: 0, max: 8 },
    binds: [bind('PT-501', wf('distribution_pressure'), 'props.value.val')],
    label: 'PT-501 输配压力',
  }))
  items.push(wtpDevice(boxOf, 'ah-flow-meter', 'FT-501', { left: 900, top: 410, width: 84, height: 120 },
    { runField: wf('output_flow'), label: 'FT-501 输出流量' }))
  items.push(vGauge('wtp-gauge-speed', 'P-501A 变频速度', wf('p301a_speed'), 0, 50, 'Hz', 860, 530, 200, 126))

  // ── 配电侧 ──────────────────────────────────────────────────────
  // ah-transformer 只有 fill+animation（无 value prop）→ 带电位按 bus_voltage > 300 两档触发，读数旁置
  items.push(wtpDevice(boxOf, 'ah-transformer', 'TX-1', { left: 1460, top: 132, width: 120, height: 108 }, {
    binds: energizedBinds('TX-1', wf('bus_voltage')),
    label: 'TX-1 变压器 11/0.4 kV',
  }))
  items.push(textItem('wtp-tx-lbl', { text: 'TX-1 · 11/0.4 kV', left: 1454, top: 246, width: 130, height: 22, fill: HP.inkDim, fontSize: 12 }))
  // ah-power-meter 只有 fill+pulse → 脉冲灯按 power_kw > 0.5 两档触发
  items.push(wtpDevice(boxOf, 'ah-power-meter', 'PM-01', { left: 1660, top: 140, width: 110, height: 116 }, {
    binds: animBinds('PM-01', wf('power_kw')),
    label: 'PM-01 电表',
  }))
  items.push(textItem('wtp-pm-lbl', { text: 'PM-01', left: 1660, top: 262, width: 110, height: 22, fill: HP.inkDim, fontSize: 12 }))
  // MCC 母线（带电位按 bus_voltage > 300 两档）
  items.push(wtpDevice(boxOf, 'ah-busbar', 'MCC-1', { left: 1160, top: 300, width: 720, height: 24 }, {
    binds: energizedBinds('MCC-1', wf('bus_voltage')),
    label: 'MCC 母线',
  }))
  items.push(textItem('wtp-bus-lbl', { text: 'MCC 0.4 kV 母线', left: 1160, top: 272, width: 220, height: 22, fill: HP.inkDim, fontSize: 12 }))
  // 6 条馈线：断路器 → 电机（各自跟随一台现场电机运行位）
  const feeders: Array<[string, string]> = [
    ['p101a_run', 'P-101A'], ['p101b_run', 'P-101B'], ['p301a_run', 'P-501A'],
    ['p301b_run', 'P-501B'], ['p301c_run', 'P-501C'], ['backwash_pump_run', 'P-310'],
  ]
  feeders.forEach(([tag, name], i) => {
    const x = 1170 + i * 120
    items.push(wtpDevice(boxOf, 'ah-breaker', `Q${i + 1}`, { left: x, top: 350, width: 100, height: 100 }, {
      binds: animBinds(`Q${i + 1}`, wf(tag)),
      label: `Q${i + 1} 馈线`,
    }))
    items.push(textItem(`wtp-q-${i}-lbl`, { text: `Q${i + 1}`, left: x, top: 452, width: 100, height: 20, fill: HP.inkDim, fontSize: 12 }))
    items.push(wtpDevice(boxOf, 'ah-motor', `M-0${i + 1}`, { left: x, top: 520, width: 100, height: 96 }, {
      binds: animBinds(`M-0${i + 1}`, wf(tag)),
      label: `${name} 电机`,
    }))
    items.push(textItem(`wtp-m-${i}-lbl`, { text: name, left: x, top: 618, width: 100, height: 20, fill: HP.inkDim, fontSize: 12 }))
    items.push(cable(`ln-bus-q${i + 1}`, 'MCC-1', `Q${i + 1}`))
    items.push(cable(`ln-q${i + 1}-m${i + 1}`, `Q${i + 1}`, `M-0${i + 1}`))
  })
  // 变压器 → 母线（电力）；电表 → 变压器（数据）
  items.push(cable('ln-tx-bus', 'TX-1', 'MCC-1'))
  items.push(link('ln-pm-tx', ['PM-01', 'lc'], ['TX-1', 'rc'], route(port('PM-01', 'lc'), port('TX-1', 'rc')), { medium: 'none', color: HP.stale }))

  // 配电读数行（zone-elec 左上空白，x=1140，busbar 之上）
  const elRows: Array<[string, string]> = [
    ['母线电压 (V)', 'bus_voltage'], ['功率因数', 'power_factor'],
    ['全厂功率 (kW)', 'power_kw'], ['累计电能 (kWh)', 'energy_kwh'],
  ]
  elRows.forEach(([label, tag], j) => {
    items.push(...vRow(`wtp-el-${j}`, label, wf(tag), 1140, 130 + j * 30, 250, { height: 24, labelSize: 13, valueSize: 14 }))
  })

  // ── 送水管线 ────────────────────────────────────────────────────
  ;['P-501A', 'P-501B', 'P-501C'].forEach((pid, i) => {
    items.push(pipe(`ln-t401-${pid}`, 'T-401', 'rc', pid, 'lc'))
    items.push(pipe(`ln-${pid}-xv`, pid, 'rc', `XV-50${i + 1}`, 'lc'))
    items.push(pipe(`ln-xv${i + 1}-pt501`, `XV-50${i + 1}`, 'rc', 'PT-501', 'lc'))
  })
  items.push(pipe('ln-pt501-ft501', 'PT-501', 'bc', 'FT-501', 'tc'))

  // ── 趋势（4 张，924×160，2×2）───────────────────────────────────
  const trends: Array<[string, string, string]> = [
    ['distribution_pressure', '输配压力', 'bar'],
    ['output_flow', '输出流量', 'm³/h'],
    ['power_kw', '全厂功率', 'kW'],
    ['clearwell_level', '清水池液位', '%'],
  ]
  trends.forEach(([tag, label, unit], i) => {
    items.push(vTrend(`wtp-trend-${i}`, [{ field: wf(tag), label, unit, color: '#36a3f7' }],
      32 + (i % 2) * 940, 716 + Math.floor(i / 2) * 172, 924, 160, { yUnit: unit }))
  })

  // ── 操作带（zone-trends 顶部 y=678 空带）────────────────────────
  const ops: Array<[string, string, string]> = [
    ['wtp-p301a', 'P-501A', 'p301a_run'],
    ['wtp-p301b', 'P-501B', 'p301b_run'],
    ['wtp-p301c', 'P-501C', 'p301c_run'],
  ]
  ops.forEach(([idBase, label, tag], i) => {
    items.push(wtpButton(`${idBase}-on`, `${label} 开`, tag, 1, 24 + i * 100, 678, '#52c41a', BTN_SCALE))
    items.push(wtpButton(`${idBase}-off`, `${label} 关`, tag, 0, 24 + i * 100 + BTN_PITCH, 678, '#8c8c8c', BTN_SCALE))
  })
  items.push(textItem('wtp-ops-note', {
    text: '可写位（开/关）：P-501A/B/C 送水泵；出口阀 XV-501…503 跟随同泵位；配电馈线电机随现场设备位',
    left: 340, top: 682, width: 1000, height: 26, fill: HP.inkDim, fontSize: V_TYPE.note,
  }))

  return {
    name: 'WTP-01 送水泵与配电（孪生演示）',
    group: DEMO_GROUP,
    ...canvas(W, H),
    json: items,
    eventList: [],
    eventFlow: [],
  } as ScreenDoc
}

/** 画布尺寸（e2e / 文档引用） */
export const WTP_HIGHLIFT_SIZE = { width: W, height: H }
