/**
 * 能源监测演示画面（energy-meters，2026-12-28）——对标 voltrus-scada 的
 * `scenarios/wtp-hmi/seed.py::meters()` 画面。**只有 2D 组态**：3D 由孪生投影自动生成
 * （进线变压器 + 断路器 + 主母线 + 5 条馈线 + 2 个机柜 PDU）。
 *
 * 结构：Schneider PM5560 进线（TX-01 1600 kVA / ACB 2500 A）→ 400 V 主母线 →
 * 5 条馈线（F1/F2 UPS-A/B、F3 冷机、F4 CRAC/AHU、F5 照明与小动力），每条馈线
 * 一台 PM5100；服务器机房两台 Raritan PX3 机柜 PDU（A01 存储稳态、A02 GPU 批处理）。
 * IT 负载 / PUE 由同一份 `meters_model.*` 因果模型派生。
 *
 * 结构（1920×1080，坐标对齐 Voltrus 原页）：
 * ┌ 标题 + 4 张 KPI ─────────────────────────────────────────────┐
 * │ 进线 PM5560 │ 5 条馈线 PM5100 │ 服务器机房 PX3                  │
 * │ 趋势 2 张 │ 告警 12 项                                         │
 * └──────────────────────────────────────────────────────────────┘
 *
 * 孪生纪律：进线→ACB→PM5560、母线→每条馈线断路器→电表均为电力线
 * （`medium: 'electricity'` → 宿主 classify 判成 3D 电缆）。
 */
import type { IDoneJsonBindList, IExportDoneJson } from '@iotgit/hmi-core'
import type { ScreenDoc } from '../lib/screens'
import { HP } from '../symbols/hp-hmi'
import { canvas, link, route, sideMid, svgItem, textItem } from './twin-demo'
import { DEMO_GROUP } from './demo-group'
import { V_TYPE, vAlarmAt, vDev, vGauge, vKpi, vRow, vRunBinds, vTrend, VBox } from './vertical-ui'

const W = 1920
const H = 1080
const PM = 'meters_model'
const pmField = (tag: string): string => `${PM}.${tag}`

type Box = { left: number; top: number; width: number; height: number }
const boxOf = new Map<string, VBox>()

function device(symbolId: string, id: string, b: Box, o: {
  binds?: IDoneJsonBindList[]
  label?: string
} = {}): IExportDoneJson {
  return vDev(boxOf, symbolId, id, b, o)
}

function port(id: string, side: 'lc' | 'rc' | 'tc' | 'bc'): [number, number] {
  const b = boxOf.get(id)
  if (!b) throw new Error(`energy-meters: 连线端点 ${id} 不存在（先放设备再连线）`)
  return sideMid(b, side)
}

/** 电力线：两端不同高走直角折线；ani_type=electricity → 3D 电缆 */
function power(id: string, a: string, aSide: 'lc' | 'rc' | 'tc' | 'bc', b: string, bSide: 'lc' | 'rc' | 'tc' | 'bc'): IExportDoneJson {
  return link(id, [a, aSide], [b, bSide], route(port(a, aSide), port(b, bSide)), { medium: 'electricity', color: '#8A939D' })
}

const FEEDERS: Array<[string, string, string]> = [
  ['f1', 'F1 UPS-A', 'UPS-A (IT)'],
  ['f2', 'F2 UPS-B', 'UPS-B (IT)'],
  ['f3', 'F3 Chiller CH-01', 'Chiller CH-01'],
  ['f4', 'F4 CRAC-AHU', 'CRAC / AHU'],
  ['f5', 'F5 Lighting and Small Power', 'Lighting & small power'],
]

export function buildEnergyMetersScreen(): ScreenDoc {
  boxOf.clear()
  const items: IExportDoneJson[] = []

  const zone = (id: string, b: Box, title: string): void => {
    items.push(svgItem('ah-zone-frame', id, { left: b.left, top: b.top, width: b.width, height: b.height, props: { title } }))
  }
  zone('zone-incomer', { left: 16, top: 104, width: 440, height: 600 }, '进线 · PM5560')
  zone('zone-feeders', { left: 468, top: 104, width: 1000, height: 600 }, '馈线 · PM5100')
  zone('zone-server', { left: 1480, top: 104, width: 424, height: 600 }, '服务器机房 · Raritan PX3')
  zone('zone-trends', { left: 16, top: 716, width: 1176, height: 348 }, '趋势')
  zone('zone-alarms', { left: 1204, top: 716, width: 700, height: 348 }, '告警')

  // ── 标题 + KPI ────────────────────────────────────────────────
  items.push(textItem('em-title', {
    text: 'MDP-01 能源监测 · 2 MW 数据中心', left: 24, top: 10, width: 900, height: 42,
    fill: HP.ink, fontSize: V_TYPE.title,
  }))
  items.push(textItem('em-sub', {
    text: 'Schneider PM5560 进线 · 5 × PM5100 馈线 · 2 × Raritan PX3 机柜 PDU · 实时数据（因果模型 meters_model.*）',
    left: 24, top: 58, width: 940, height: 26, fill: HP.inkDim, fontSize: V_TYPE.subtitle,
  }))
  const kpis: Array<[string, string, string, number]> = [
    ['进线有功', pmField('in_kw'), 'kW', 1],
    ['进线功率因数', pmField('in_pf'), '', 3],
    ['需量 15 min', pmField('in_dmd'), 'kW', 0],
    ['PUE', pmField('pue'), ' ', 2],
  ]
  kpis.forEach(([label, field, unit, precision], i) => {
    items.push(vKpi(`em-kpi-${i}`, label, field, unit, precision, 1000 + i * 152, 16))
  })

  // ── 进线：TX-01 → ACB-1 → PM5560 ──────────────────────────────
  items.push(device('ah-transformer', 'tx_01', { left: 60, top: 140, width: 72, height: 108 }, {
    binds: vRunBinds('tx_01', pmField('in_v1')), label: 'TX-01 20/0.4 kV',
  }))
  items.push(device('ah-breaker', 'acb_1', { left: 66, top: 270, width: 60, height: 96 }, {
    binds: vRunBinds('acb_1', pmField('in_kw')), label: 'ACB-1',
  }))
  items.push(device('ah-power-meter', 'pm_in', { left: 48, top: 390, width: 96, height: 116 }, { label: 'PM5560' }))
  items.push(power('ln-tx-acb', 'tx_01', 'bc', 'acb_1', 'tc'))
  items.push(power('ln-acb-pm', 'acb_1', 'bc', 'pm_in', 'tc'))
  const incomerRows: Array<[string, string]> = [
    ['V L1-N', 'in_v1'], ['V L2-N', 'in_v2'], ['V L3-N', 'in_v3'], ['I L1', 'in_i1'], ['I L2', 'in_i2'], ['I L3', 'in_i3'],
    ['kvar', 'in_kvar'], ['Frequency', 'in_hz'], ['THD-V', 'in_thdv'], ['THD-I', 'in_thdi'], ['Import', 'in_kwh'], ['PF', 'in_pf'],
  ]
  incomerRows.forEach(([label, tag], j) => {
    items.push(...vRow(`em-in-${j}`, label, pmField(tag), 230, 140 + j * 36, 210))
  })
  items.push(textItem('em-in-note', {
    text: 'PLN contract 690 kVA · kVArh charged when PF < 0.85',
    left: 32, top: 600, width: 420, height: 22, fill: HP.inkDim, fontSize: 12,
  }))

  // ── 5 条馈线：母线 → 断路器 → PM5100 ───────────────────────────
  items.push(device('ah-busbar', 'bus_main', { left: 500, top: 150, width: 940, height: 24 }, {
    binds: vRunBinds('bus_main', pmField('in_kw')), label: '400 V 主母线',
  }))
  FEEDERS.forEach(([k, name], i) => {
    const x = 490 + i * 194
    const qId = `q_${k}`
    const mId = `m_${k}`
    items.push(device('ah-breaker', qId, { left: x + 66, top: 180, width: 60, height: 90 }, {
      binds: vRunBinds(qId, pmField(`${k}_kw`)), label: `Q-${name}`,
    }))
    items.push(device('ah-power-meter', mId, { left: x + 48, top: 290, width: 96, height: 116 }, {
      label: `PM5100 · ${k.toUpperCase()}`,
    }))
    items.push(power(`ln-bus-${qId}`, 'bus_main', 'bc', qId, 'tc'))
    items.push(power(`ln-${qId}-${mId}`, qId, 'bc', mId, 'tc'))
    items.push(textItem(`em-feeder-label-${k}`, { text: FEEDERS[i]![2], left: x, top: 410, width: 190, height: 20, fill: HP.ink, fontSize: 12 }))
    const rows: Array<[string, string]> = [['kW', 'kw'], ['kWh', 'kwh'], ['PF', 'pf'], ['I avg', 'i'], ['THD-I', 'thdi']]
    rows.forEach(([label, tag], j) => {
      items.push(...vRow(`em-f-${k}-${j}`, label, pmField(`${k}_${tag}`), x + 6, 436 + j * 32, 178, { height: 28 }))
    })
  })

  // ── 服务器机房：2 个机柜 PDU ───────────────────────────────────
  for (const r of [1, 2] as const) {
    const x = 1496 + (r - 1) * 204
    items.push(textItem(`em-rack-${r}`, { text: `Rack A0${r}`, left: x, top: 136, width: 196, height: 20, fill: HP.ink, fontSize: 12 }))
    items.push(vGauge(`em-pdu${r}-gauge`, `A0${r} 入口电流`, pmField(`pdu${r}_i`), 0, 32, 'A', x, 160, 196, 124))
    const rows: Array<[string, string]> = [['kW', 'kw'], ['kWh', 'kwh'], ['Inlet V', 'v'], ['Inlet air', 'temp'], ['RH', 'rh']]
    rows.forEach(([label, tag], j) => {
      items.push(...vRow(`em-pdu${r}-${j}`, label, pmField(`pdu${r}_${tag}`), x + 4, 296 + j * 32, 188, { height: 28 }))
    })
  }
  items.push(vKpi('em-it-kw', 'IT 负载', pmField('it_kw'), 'kW', 1, 1496, 470, 196, 86))
  items.push(vKpi('em-pue', 'PUE', pmField('pue'), ' ', 2, 1700, 470, 196, 86))
  items.push(textItem('em-pue-note', {
    text: 'PUE = MDP-01 进线 / UPS 输出（IT 负载）',
    left: 1496, top: 566, width: 400, height: 22, fill: HP.inkDim, fontSize: 12,
  }))

  // ── 趋势 ──────────────────────────────────────────────────────
  items.push(vTrend('em-trend-feeders', [
    { field: pmField('f1_kw'), label: 'F1 UPS-A', unit: 'kW', color: '#36a3f7' },
    { field: pmField('f2_kw'), label: 'F2 UPS-B', unit: 'kW', color: '#34c47a' },
    { field: pmField('f3_kw'), label: 'F3 冷机', unit: 'kW', color: '#f5a623' },
  ], 32, 756, 568, 300, { yUnit: 'kW' }))
  items.push(vTrend('em-trend-qual', [
    { field: pmField('in_dmd'), label: '需量 15 min', unit: 'kW', color: '#36a3f7' },
    { field: pmField('f3_thdi'), label: 'F3 THD-I', unit: '%', color: '#f5a623' },
  ], 612, 756, 568, 300, { yUnit: '' }))

  // ── 告警（2 列 × 6 行）────────────────────────────────────────
  const alarms: Array<[string, string, number, '>' | '<']> = [
    ['进线 PF 低', 'in_pf', 0.88, '<'],
    ['需量高', 'in_dmd', 560, '>'],
    ['进线 THD-V 高', 'in_thdv', 5, '>'],
    ['进线 THD-I 高', 'in_thdi', 20, '>'],
    ['F3 THD-I 高', 'f3_thdi', 30, '>'],
    ['A01 入口电流高', 'pdu1_i', 25.6, '>'],
    ['A02 入口电流高', 'pdu2_i', 25.6, '>'],
    ['A01 入口温度高', 'pdu1_temp', 27, '>'],
    ['A02 入口温度高', 'pdu2_temp', 27, '>'],
    ['L1-N 电压高', 'in_v1', 245, '>'],
    ['L2-N 电压高', 'in_v2', 245, '>'],
    ['L3-N 电压高', 'in_v3', 245, '>'],
  ]
  alarms.forEach(([label, tag, threshold, op], i) => {
    const left = 1220 + (i % 2) * 340
    const top = 754 + Math.floor(i / 2) * 32
    items.push(vAlarmAt(`em-alm-${i}`, label, pmField(tag), op, threshold, left, top, 330, 28))
  })

  return {
    name: '能源监测（孪生演示）',
    group: DEMO_GROUP,
    ...canvas(W, H),
    json: items,
    eventList: [],
    eventFlow: [],
  } as ScreenDoc
}

/** 画布尺寸（e2e/文档引用） */
export const ENERGY_METERS_SIZE = { width: W, height: H }
