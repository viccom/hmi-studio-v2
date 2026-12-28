/**
 * 柴油发电站演示画面（genset，2026-12-28）——对标 voltrus-scada 的
 * `scenarios/wtp-hmi/seed.py::genset()` 画面。**只有 2D 组态**：3D 由孪生投影自动生成
 * （ATS/AMF 盘 + 同期并车盘，3 台机组 + 4 台断路器 + 2 段母线 + 日用油箱）。
 *
 * 工艺：PLN 20 kV → TX-A → Q-PLN → LVMDP A；市电失电时 DSE7320 MKII 按 AMF 时序启动
 * GEN-01（5 s 启动延迟 → 曲轴起动 → 10 s 暖机 → 合闸带载；市电恢复 30 s 返回、60 s 冷机）。
 * B 楼同期并车盘：GEN-02 常载，GEN-03 在负荷 > 640 kW 时启动、同期并车、50/50 分配；
 * 负荷 < 520 kW 时卸载、分闸、冷机停机。
 *
 * 结构（1920×1080，坐标对齐 Voltrus 原页）：
 * ┌ 标题 + 4 张 KPI ─────────────────────────────────────────────┐
 * │ A 楼 ATS/AMF：PLN → Q-PLN → GEN-01 → 母线 + 日用油箱 + 机组参数  │
 * │ B 楼同期并车：GEN-02/03 → Q-G2/Q-G3 → 同期母线 + 同步表 + 参数   │
 * │ 趋势 2 张 │ 告警 12 项                                         │
 * └──────────────────────────────────────────────────────────────┘
 *
 * 孪生纪律：电力线 `medium: 'electricity'`（3D 电缆）；机组运行位绑 `props.animation.val`；
 * 日用油箱液位绑 `props.h.val`。
 */
import type { IDoneJsonBindList, IExportDoneJson } from '@iotgit/hmi-core'
import type { ScreenDoc } from '../lib/screens'
import { HP } from '../symbols/hp-hmi'
import { bind, canvas, link, route, sideMid, svgItem, textItem } from './twin-demo'
import { DEMO_GROUP } from './demo-group'
import { V_TYPE, vAlarmAt, vDev, vGauge, vKpi, vRow, vRunBinds, vStatus, vTrend, VBox } from './vertical-ui'

const W = 1920
const H = 1080
const PM = 'genset_model'
const pmField = (tag: string): string => `${PM}.${tag}`

type Box = { left: number; top: number; width: number; height: number }
const boxOf = new Map<string, VBox>()

function device(symbolId: string, id: string, b: Box, o: {
  props?: Record<string, unknown>
  binds?: IDoneJsonBindList[]
  label?: string
} = {}): IExportDoneJson {
  return vDev(boxOf, symbolId, id, b, o)
}

function port(id: string, side: 'lc' | 'rc' | 'tc' | 'bc'): [number, number] {
  const b = boxOf.get(id)
  if (!b) throw new Error(`genset: 连线端点 ${id} 不存在（先放设备再连线）`)
  return sideMid(b, side)
}

/** 电力线：两端不同高走直角折线；ani_type=electricity → 3D 电缆 */
function power(id: string, a: string, aSide: 'lc' | 'rc' | 'tc' | 'bc', b: string, bSide: 'lc' | 'rc' | 'tc' | 'bc'): IExportDoneJson {
  return link(id, [a, aSide], [b, bSide], route(port(a, aSide), port(b, bSide)), { medium: 'electricity', color: '#8A939D' })
}

export function buildGensetScreen(): ScreenDoc {
  boxOf.clear()
  const items: IExportDoneJson[] = []

  const zone = (id: string, b: Box, title: string): void => {
    items.push(svgItem('ah-zone-frame', id, { left: b.left, top: b.top, width: b.width, height: b.height, props: { title } }))
  }
  zone('zone-a', { left: 16, top: 104, width: 820, height: 600 }, 'ATS / AMF 盘 · A 楼')
  zone('zone-b', { left: 848, top: 104, width: 1056, height: 600 }, '同期并车盘 · B 楼')
  zone('zone-trends', { left: 16, top: 716, width: 1176, height: 348 }, '趋势')
  zone('zone-alarms', { left: 1204, top: 716, width: 700, height: 348 }, '告警')

  // ── 标题 + KPI ────────────────────────────────────────────────
  items.push(textItem('gs-title', {
    text: '柴油发电站 · RS A/B 楼', left: 24, top: 10, width: 900, height: 42,
    fill: HP.ink, fontSize: V_TYPE.title,
  }))
  items.push(textItem('gs-sub', {
    text: 'ATS/AMF: Deep Sea DSE7320 MKII · 同期并车: 2 × SmartGen HGM9520N · 实时数据（因果模型 genset_model.*）',
    left: 24, top: 58, width: 940, height: 26, fill: HP.inkDim, fontSize: V_TYPE.subtitle,
  }))
  const kpis: Array<[string, string, string, number]> = [
    ['PLN 电压', pmField('m_v'), 'V', 0],
    ['A 楼负荷', pmField('load_a_kw'), 'kW', 0],
    ['B 楼负荷', pmField('load_b_kw'), 'kW', 0],
    ['同期母线频率', pmField('bus_hz'), 'Hz', 2],
  ]
  kpis.forEach(([label, field, unit, precision], i) => {
    items.push(vKpi(`gs-kpi-${i}`, label, field, unit, precision, 1000 + i * 152, 16))
  })

  // ── A 楼 ATS / AMF ────────────────────────────────────────────
  items.push(device('ah-transformer', 'tx_a', { left: 70, top: 160, width: 72, height: 108 }, {
    binds: vRunBinds('tx_a', pmField('m_ok')), label: 'TX-A 630 kVA',
  }))
  items.push(device('ah-breaker', 'q_pln', { left: 76, top: 300, width: 60, height: 96 }, {
    binds: vRunBinds('q_pln', pmField('qm')), label: 'Q-PLN',
  }))
  items.push(device('ah-generator', 'gen1', { left: 300, top: 140, width: 100, height: 132 }, {
    binds: vRunBinds('gen1', pmField('g1_run')), label: 'GEN-01',
  }))
  items.push(device('ah-breaker', 'q_g1', { left: 320, top: 300, width: 60, height: 96 }, {
    binds: vRunBinds('q_g1', pmField('qg1')), label: 'Q-G1',
  }))
  items.push(device('ah-busbar', 'bus_a', { left: 50, top: 430, width: 400, height: 24 }, {
    binds: vRunBinds('bus_a', pmField('qm')), label: 'LVMDP A 母线',
  }))
  items.push(device('ah-tank-horizontal', 'tank_g1', { left: 60, top: 576, width: 200, height: 110 }, {
    binds: [bind('tank_g1', pmField('g1_fuel'), 'props.h.val')], label: 'GEN-01 日用油箱',
  }))
  items.push(power('ln-tx-qpln', 'tx_a', 'bc', 'q_pln', 'tc'))
  items.push(power('ln-qpln-busa', 'q_pln', 'bc', 'bus_a', 'tc'))
  items.push(power('ln-gen1-qg1', 'gen1', 'bc', 'q_g1', 'tc'))
  items.push(power('ln-qg1-busa', 'q_g1', 'bc', 'bus_a', 'tc'))
  items.push(vKpi('gs-load-a', 'A 楼负荷', pmField('load_a_kw'), 'kW', 0, 130, 480, 240, 70))
  items.push(vStatus('gs-auto', 'GEN-01', pmField('g1_auto'), 660, 104, 140, 30, '手动,自动,故障,维护,离线'))
  const aRows: Array<[string, string]> = [
    ['Engine speed', 'g1_rpm'], ['Frequency', 'g1_hz'], ['Voltage L-L', 'g1_v'], ['Active power', 'g1_kw'],
    ['Oil pressure', 'g1_oil'], ['Coolant', 'g1_ct'], ['Fuel', 'g1_fuel'], ['Battery', 'g1_batt'],
    ['Engine hours', 'g1_hours'], ['PLN frequency', 'm_hz'],
  ]
  aRows.forEach(([label, tag], j) => {
    items.push(...vRow(`gs-a-${j}`, label, pmField(tag), 480, 166 + j * 36, 330))
  })
  const aNotes = [
    'AMF：PLN 失电 → 5 s 启动延迟 → 曲轴起动 → 10 s 暖机 → 合闸带载。',
    'PLN 恢复 → 30 s 返回延迟 → 反送电 → 60 s 冷机 → 停机。',
  ]
  aNotes.forEach((text, j) => {
    items.push(textItem(`gs-a-note-${j}`, { text, left: 290, top: 600 + j * 24, width: 530, height: 22, fill: HP.inkDim, fontSize: 12 }))
  })
  items.push(textItem('gs-a-head', { text: 'DSE7320 MKII · GEN-01', left: 480, top: 136, width: 340, height: 20, fill: HP.ink, fontSize: 12 }))

  // ── B 楼同期并车 ──────────────────────────────────────────────
  items.push(device('ah-generator', 'gen2', { left: 900, top: 140, width: 100, height: 132 }, {
    binds: vRunBinds('gen2', pmField('g2_run')), label: 'GEN-02',
  }))
  items.push(device('ah-breaker', 'q_g2', { left: 920, top: 300, width: 60, height: 96 }, {
    binds: vRunBinds('q_g2', pmField('g2_brk')), label: 'Q-G2',
  }))
  items.push(device('ah-generator', 'gen3', { left: 1150, top: 140, width: 100, height: 132 }, {
    binds: vRunBinds('gen3', pmField('g3_run')), label: 'GEN-03',
  }))
  items.push(device('ah-breaker', 'q_g3', { left: 1170, top: 300, width: 60, height: 96 }, {
    binds: vRunBinds('q_g3', pmField('g3_brk')), label: 'Q-G3',
  }))
  items.push(device('ah-busbar', 'bus_b', { left: 880, top: 430, width: 420, height: 24 }, {
    binds: vRunBinds('bus_b', pmField('g2_run')), label: '同期母线 400 V',
  }))
  items.push(power('ln-gen2-qg2', 'gen2', 'bc', 'q_g2', 'tc'))
  items.push(power('ln-qg2-busb', 'q_g2', 'bc', 'bus_b', 'tc'))
  items.push(power('ln-gen3-qg3', 'gen3', 'bc', 'q_g3', 'tc'))
  items.push(power('ln-qg3-busb', 'q_g3', 'bc', 'bus_b', 'tc'))
  items.push(vKpi('gs-load-b', 'B 楼负荷', pmField('load_b_kw'), 'kW', 0, 970, 480, 260, 70))
  items.push(vGauge('gs-sync', 'GEN-03 同步表', pmField('sync_phase'), -180, 180, '°', 870, 590, 170, 104))
  items.push(textItem('gs-sync-lbl', { text: 'Synchroscope (GEN-03 → bus)', left: 870, top: 566, width: 170, height: 20, fill: HP.inkDim, fontSize: 12 }))
  items.push(...vRow('gs-sync-slip', 'Slip', pmField('sync_slip'), 1050, 600, 250))
  items.push(...vRow('gs-sync-dv', 'ΔV', pmField('sync_dv'), 1050, 636, 250))
  const bRows: Array<[string, string]> = [
    ['Active power', 'kw'], ['Load share', 'share'], ['Frequency', 'hz'], ['Voltage L-L', 'v'], ['Engine speed', 'rpm'],
    ['Oil pressure', 'oil'], ['Coolant', 'ct'], ['Fuel', 'fuel'], ['Battery', 'batt'], ['Engine hours', 'hours'],
  ]
  for (const [k, x] of [['g2', 1330], ['g3', 1614]] as const) {
    items.push(textItem(`gs-b-head-${k}`, { text: `HGM9520N · ${k.toUpperCase()}`, left: x, top: 136, width: 270, height: 20, fill: HP.ink, fontSize: 12 }))
    bRows.forEach(([label, tag], j) => {
      items.push(...vRow(`gs-${k}-${j}`, label, pmField(`${k}_${tag}`), x, 166 + j * 36, 266))
    })
  }
  const bNotes = [
    'Load-dependent start: GEN-03 starts above 640 kW, synchronises',
    '(slip < 0.1 Hz, angle < 8°), closes Q-G3 and ramps to a 50/50 share;',
    'below 520 kW it unloads, opens Q-G3 and cools down.',
  ]
  bNotes.forEach((text, j) => {
    items.push(textItem(`gs-b-note-${j}`, { text, left: 1330, top: 560 + j * 24, width: 560, height: 22, fill: HP.inkDim, fontSize: 12 }))
  })

  // ── 趋势 ──────────────────────────────────────────────────────
  items.push(vTrend('gs-trend-a', [
    { field: pmField('m_v'), label: 'PLN 电压', unit: 'V', color: '#36a3f7' },
    { field: pmField('g1_v'), label: 'GEN-01 电压', unit: 'V', color: '#34c47a' },
  ], 32, 756, 568, 300, { yUnit: 'V' }))
  items.push(vTrend('gs-trend-b', [
    { field: pmField('load_b_kw'), label: 'B 楼负荷', unit: 'kW', color: '#36a3f7' },
    { field: pmField('g2_kw'), label: 'GEN-02', unit: 'kW', color: '#f5a623' },
    { field: pmField('g3_kw'), label: 'GEN-03', unit: 'kW', color: '#34c47a' },
  ], 612, 756, 568, 300, { yUnit: 'kW' }))

  // ── 告警（2 列 × 6 行）────────────────────────────────────────
  const alarms: Array<[string, string, number, '>' | '<']> = [
    ['PLN 电压高', 'm_v', 440, '>'],
    ['GEN-01 燃油低', 'g1_fuel', 30, '<'],
    ['GEN-01 水温高', 'g1_ct', 95, '>'],
    ['GEN-01 电池电压低', 'g1_batt', 21, '<'],
    ['GEN-01 过载', 'g1_kw', 360, '>'],
    ['GEN-02 过载', 'g2_kw', 720, '>'],
    ['GEN-02 水温高', 'g2_ct', 95, '>'],
    ['GEN-03 水温高', 'g3_ct', 95, '>'],
    ['GEN-02 燃油低', 'g2_fuel', 30, '<'],
    ['GEN-03 燃油低', 'g3_fuel', 30, '<'],
    ['B 楼负荷高', 'load_b_kw', 1350, '>'],
    ['GEN-03 电池电压低', 'g3_batt', 21, '<'],
  ]
  alarms.forEach(([label, tag, threshold, op], i) => {
    const left = 1220 + (i % 2) * 340
    const top = 754 + Math.floor(i / 2) * 32
    items.push(vAlarmAt(`gs-alm-${i}`, label, pmField(tag), op, threshold, left, top, 330, 28))
  })

  return {
    name: '柴油发电站（孪生演示）',
    group: DEMO_GROUP,
    ...canvas(W, H),
    json: items,
    eventList: [],
    eventFlow: [],
  } as ScreenDoc
}

/** 画布尺寸（e2e/文档引用） */
export const GENSET_SIZE = { width: W, height: H }
