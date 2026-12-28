/**
 * 光伏电站演示画面（solar-pv，2026-12-09）——对标 voltrus-scada 的
 * `/?screen=solar_pv&view=twin`，但**只有 2D**：3D 完全由孪生投影自动生成
 * （`classifyTwin` + 图元 twin 元数据 + `pv-models.ts` 的六个形状），
 * 不写 3D 场景、不加 twin3d 实例覆写。
 *
 * 结构（1920×1080，坐标对齐 Voltrus 原页）：
 * ┌ 标题 + 4 张 KPI ────────────────────────────────────────────┐
 * │ 区域 A：8 组串逆变器（阵列 → 逆变器，电力线；每组 7 行读数）        │
 * │ 区域 B：并网（母线 → 开关柜 → 电网表 → 变压器 → PLN 20kV）+ 气象站 │
 * │ 区域 C：趋势 2 张   │ 区域 D：ESS 储能 │ 区域 E：8 台逆变器告警    │
 * └────────────────────────────────────────────────────────────┘
 *
 * 三条孪生纪律（同 twin-demo.ts）：
 * 1. 连线用 `sys-line`，两端 `bind_anchors` 必须绑本画面已投影的设备 id；
 * 2. 设备图元 id = devid（故障判定用 `${id}.__prio`），3D 铭牌走顶层 `twin3d.label`；
 * 3. 角色属性只写 `props.animation.val`（运行位）/ `props.h.val`（液位）/ `props.text.val`（读数）。
 *
 * 电力线用 `medium: 'electricity'`（2D 的 ani_type）——宿主 classify 判成 `link:'power'`，
 * 3D 里是升空电缆而不是流体管。
 *
 * 数据绑定：整张画面只绑 `pv_model.*` 因果模型（PlantPhysics 推进），不再绑旧的
 * `pv_plant / pv_inv1…8 / pv_ess` 解析曲线。设备图元 id 仍保留 `pv_inv1…8` 等旧 id，
 * 保证 24 台设备投影、铭牌与既有 e2e 不漂移。
 */
import type { IDoneJsonBindList, IExportDoneJson } from '@iotgit/hmi-core'
import type { ScreenDoc } from '../lib/screens'
import { HP } from '../symbols/hp-hmi'
import { PV_DEVICES } from './iot-catalog'
import { bind, canvas, link, route, sideMid, svgItem, textItem, trig } from './twin-demo'
import { DEMO_GROUP } from './demo-group'

const W = 1920
const H = 1080
const LINE = '#8A939D'
const PM = 'pv_model'
const pmField = (tag: string): string => `${PM}.${tag}`
const invField = (n: number, tag: string): string => `${PM}.inv${n}_${tag}`

/** 1080P 可读性基线：设计画布乘 0.9 后仍保证正文落在 12–14px。 */
const TYPE = {
  title: 30, subtitle: 16, group: 13, model: 12, note: 13,
  gridLabel: 13, rowLabel: 14, rowValue: 15, panelNote: 12,
} as const

type Box = { left: number; top: number; width: number; height: number }
const boxOf = new Map<string, Box>()

/** 设备（登记盒子供连线取边中点） */
function dev(symbolId: string, id: string, b: Box, o: {
  props?: Record<string, unknown>
  binds?: IDoneJsonBindList[]
  label?: string
} = {}): IExportDoneJson {
  boxOf.set(id, b)
  return svgItem(symbolId, id, {
    left: b.left, top: b.top, width: b.width, height: b.height,
    props: o.props, binds: o.binds,
    twin3d: o.label ? { label: o.label } : undefined,
  })
}

function port(id: string, side: 'lc' | 'rc' | 'tc' | 'bc'): [number, number] {
  const b = boxOf.get(id)
  if (!b) throw new Error(`solar-pv: 连线端点 ${id} 不存在（先放设备再连线）`)
  return sideMid(b, side)
}

/** 电力线：两端不同高走直角折线 */
function powerLine(id: string, a: string, aSide: 'lc' | 'rc' | 'tc' | 'bc', b: string, bSide: 'lc' | 'rc' | 'tc' | 'bc'): IExportDoneJson {
  const p0 = port(a, aSide)
  const p1 = port(b, bSide)
  return link(id, [a, aSide], [b, bSide], route(p0, p1), { medium: 'electricity', color: HP.stale })
}

/** 运行位（布尔两档）+ 状态色（投入绿 / 退出灰）——与 twin-demo 的 pumpBinds 同法 */
function runBinds(pelId: string, field: string): IDoneJsonBindList[] {
  return [
    bind(pelId, field, 'props.animation.val', [
      trig(`${pelId}-run`, '>', 0.5, pelId, true, 'props.animation.val'),
      trig(`${pelId}-stop`, '<=', 0.5, pelId, false, 'props.animation.val'),
    ], '-anim'),
    bind(pelId, field, 'props.fill.val', [
      trig(`${pelId}-on`, '>', 0.5, pelId, HP.ok),
      trig(`${pelId}-off`, '<=', 0.5, pelId, '#8c8c8c'),
    ], '-fill'),
  ]
}

/** 一行读数：左标签 + 右数值（数值 props.text.val 直写） */
function row(pelId: string, field: string, label: string, left: number, top: number, width: number): IExportDoneJson[] {
  const lw = Math.round(width * 0.58)
  return [
    textItem(`${pelId}-k-${field}`, { text: label, left, top, width: lw, height: 22, fill: HP.inkDim, fontSize: TYPE.rowLabel }),
    textItem(`${pelId}-v-${field}`, { text: '—', left: left + lw, top, width: width - lw, height: 22, fill: HP.ink, fontSize: TYPE.rowValue, bindId: field }),
  ]
}

const INV = PV_DEVICES.filter((d) => d.devid.startsWith('pv_inv')) as typeof PV_DEVICES

export function buildSolarPvScreen(): ScreenDoc {
  boxOf.clear()
  const items: IExportDoneJson[] = []

  // ── 区域框（先放：数组顺序 = 层叠顺序）──────────────────────────────
  // ah-zone-frame 只认 title（无 subtitle 属性；副标题写在区域内的说明文字里）
  const zone = (id: string, b: Box, title: string): void => {
    items.push(svgItem('ah-zone-frame', id, { left: b.left, top: b.top, width: b.width, height: b.height, props: { title } }))
  }
  zone('zone-arrays', { left: 16, top: 104, width: 1376, height: 600 }, '光伏阵列与逆变器')
  zone('zone-grid', { left: 1404, top: 104, width: 500, height: 600 }, '并网与计量')
  zone('zone-trends', { left: 16, top: 716, width: 560, height: 348 }, '趋势')
  zone('zone-ess', { left: 588, top: 716, width: 804, height: 348 }, 'ESS 储能')
  zone('zone-alarms', { left: 1404, top: 716, width: 500, height: 348 }, '告警')

  // ── 标题 + KPI ──────────────────────────────────────────────────
  items.push(textItem('pv-title', { text: '屋顶光伏电站 · 925 kWp + 61 kWh 储能', left: 24, top: 10, width: 940, height: 42, fill: HP.ink, fontSize: TYPE.title }))
  items.push(textItem('pv-sub', { text: '8 台组串逆变器 · 并网计量 · 储能 · 实时数据（因果模型 pv_model.*）', left: 24, top: 58, width: 940, height: 26, fill: HP.inkDim, fontSize: TYPE.subtitle }))
  const kpis: Array<[string, string, string, number]> = [
    ['站点功率', pmField('station_kw'), 'kW', 0],
    ['今日发电量', pmField('energy_today'), 'kWh', 0],
    ['辐照度', pmField('irradiance'), 'W/m²', 0],
    ['PR（今日）', pmField('pr'), '%', 1],
  ]
  kpis.forEach(([label, field, unit, precision], i) => {
    items.push(svgItem('ah-kpi-card', `pv-kpi-${i}`, {
      left: 1000 + i * 152, top: 16, width: 140, height: 64,
      props: { label, unit, precision },
      binds: [bind(`pv-kpi-${i}`, field, 'props.value.val')],
    }))
  })

  // ── 区域 A：8 组串逆变器 ─────────────────────────────────────────
  INV.forEach((d, i) => {
    const cx = 16 + 86 + i * 170
    const p = d.devid
    const n = i + 1
    const runField = invField(n, 'load_status')
    items.push(textItem(`pv-grp-lbl-${i}`, {
      text: `PV-0${i + 1} · ${d.title.split(' ')[0]}`, left: cx - 80, top: 128, width: 160, height: 20, fill: HP.inkDim, fontSize: TYPE.group,
    }))
    items.push(dev('ah-solar-array', `${p}_arr`, { left: cx - 50, top: 150, width: 100, height: 86 }, {
      binds: runBinds(`${p}_arr`, runField), label: `PV-0${i + 1}`,
    }))
    items.push(dev('ah-inverter', p, { left: cx - 45, top: 262, width: 90, height: 136 }, {
      binds: runBinds(p, runField), label: `INV-0${i + 1}`,
    }))
    items.push(powerLine(`ln-pv-${i}`, `${p}_arr`, 'bc', p, 'tc'))
    items.push(textItem(`pv-model-${i}`, {
      text: '组串逆变器', left: cx - 84, top: 401, width: 168, height: 20, fill: HP.inkDim, fontSize: TYPE.model,
    }))
    const rows: Array<[string, string]> = [
      ['AC kW', 'kw'], ['DC kW', 'dc_kw'], ['今日 (kWh)', 'energy_today'],
      ['DC V', 'vdc'], ['DC A', 'idc'], ['AC V', 'vac'], ['温度', 'temp'],
    ]
    rows.forEach(([label, tag], j) => {
      items.push(...row(`pv-row-${i}-${j}`, invField(n, tag), label, cx - 78, 426 + j * 30, 156))
    })
  })
  items.push(textItem('pv-om-note', {
    text: '模型提示：组件温度按 −0.35%/°C 修正出力 · 逆变器 115 kW AC 削顶 · 故障位默认正常',
    left: 32, top: 668, width: 1340, height: 24, fill: HP.inkDim, fontSize: TYPE.note,
  }))

  // ── 区域 B：并网链 + 气象站 ──────────────────────────────────────
  items.push(textItem('pv-acp-lbl', { text: 'ACP-PV 400 V 汇流', left: 1430, top: 140, width: 256, height: 20, fill: HP.inkDim, fontSize: TYPE.gridLabel }))
  items.push(dev('ah-busbar', 'pv_bus', { left: 1430, top: 164, width: 240, height: 24 }, {
    binds: runBinds('pv_bus', pmField('ac_total_kw')), label: 'ACP-PV 母线',
  }))
  items.push(dev('ah-breaker', 'pv_q', { left: 1520, top: 196, width: 60, height: 96 }, {
    binds: runBinds('pv_q', pmField('ac_total_kw')), label: 'Q-PV',
  }))
  items.push(textItem('pv-q-lbl', { text: 'Q-PV', left: 1584, top: 232, width: 60, height: 22, fill: HP.inkDim, fontSize: TYPE.gridLabel }))
  // ah-power-gauge 只有 fill/value/pulse 三个属性（功率刻度盘固定 0–1000 kW）
  items.push(dev('ah-power-gauge', 'pv_pm', { left: 1502, top: 316, width: 96, height: 96 }, {
    binds: [bind('pv_pm', pmField('grid_kw'), 'props.value.val')], label: 'PM-EXP 电网表',
  }))
  items.push(textItem('pv-pm-lbl', { text: 'PM-EXP', left: 1602, top: 352, width: 90, height: 22, fill: HP.inkDim, fontSize: TYPE.gridLabel }))
  items.push(dev('ah-transformer', 'pv_tx', { left: 1514, top: 448, width: 72, height: 108 }, {
    binds: runBinds('pv_tx', pmField('ac_total_kw')), label: 'TX-PV 1 MVA',
  }))
  items.push(textItem('pv-tx-lbl', { text: 'TX-PV 1 MVA', left: 1590, top: 486, width: 120, height: 24, fill: HP.inkDim, fontSize: TYPE.gridLabel }))
  items.push(textItem('pv-pln', { text: '▼ PLN 20 kV', left: 1430, top: 566, width: 240, height: 24, fill: HP.ink, fontSize: 16 }))
  items.push(powerLine('ln-acp-q', 'pv_bus', 'bc', 'pv_q', 'tc'))
  items.push(powerLine('ln-q-pm', 'pv_q', 'bc', 'pv_pm', 'tc'))
  items.push(powerLine('ln-pm-tx', 'pv_pm', 'bc', 'pv_tx', 'tc'))

  // 气象站（B 区右侧）
  items.push(textItem('pv-wx-lbl', { text: '气象站', left: 1700, top: 140, width: 190, height: 20, fill: HP.inkDim, fontSize: TYPE.gridLabel }))
  items.push(dev('ah-gauge-pressure', 'pv_wx_irr', { left: 1706, top: 166, width: 84, height: 128 }, {
    props: { label: '总辐射表', unit: 'W/m²', min: 0, max: 1200 },
    binds: [bind('pv_wx_irr', pmField('irradiance'), 'props.value.val')], label: '总辐射表',
  }))
  items.push(dev('ah-thermometer', 'pv_wx_tmod', { left: 1800, top: 166, width: 84, height: 128 }, {
    props: { label: '组件温度', unit: '°C', min: -10, max: 90 },
    binds: [bind('pv_wx_tmod', pmField('cell_temp'), 'props.value.val')], label: '组件温度',
  }))
  const wxRows: Array<[string, string]> = [
    ['环境', pmField('ambient')], ['电网 V', pmField('grid_v')], ['电网 Hz', pmField('grid_hz')], ['上网电量', pmField('energy_export')],
  ]
  wxRows.forEach(([label, field], j) => {
    items.push(...row(`pv-wx-row-${j}`, field, label, 1706, 330 + j * 36, 186))
  })

  // ── 区域 C：趋势 ────────────────────────────────────────────────
  items.push(svgItem('ah-trend-chart', 'pv-trend-irr', {
    left: 32, top: 756, width: 528, height: 145,
    props: { points: JSON.stringify([{ field: pmField('irradiance'), label: '辐照度', unit: 'W/m²', color: '#f5a623' }]) },
    binds: [bind('pv-trend-irr', pmField('irradiance'), 'props.tick0.val')],
  }))
  items.push(svgItem('ah-trend-chart', 'pv-trend-kw', {
    left: 32, top: 911, width: 528, height: 145,
    props: { points: JSON.stringify([{ field: pmField('station_kw'), label: '站点功率', unit: 'kW', color: '#36a3f7' }]) },
    binds: [bind('pv-trend-kw', pmField('station_kw'), 'props.tick0.val')],
  }))

  // ── 区域 D：ESS 储能 ────────────────────────────────────────────
  items.push(dev('ah-battery', 'pv_ess', { left: 604, top: 768, width: 160, height: 96 }, {
    binds: [
      bind('pv_ess', pmField('soc'), 'props.h.val'),
      bind('pv_ess', pmField('bat_state'), 'props.animation.val', [
        trig('pv_ess-run', '>', 0.5, 'pv_ess', true, 'props.animation.val'),
        trig('pv_ess-idle', '<=', 0.5, 'pv_ess', false, 'props.animation.val'),
      ], '-anim'),
      bind('pv_ess', pmField('bat_state'), 'props.fill.val', [
        trig('pv_ess-on', '>', 0.5, 'pv_ess', HP.ok),
        trig('pv_ess-off', '<=', 0.5, 'pv_ess', '#8c8c8c'),
      ], '-fill'),
    ],
    label: '锂电 51.2 V · 61 kWh',
  }))
  items.push(dev('ah-inverter', 'pv_quattro', { left: 636, top: 896, width: 96, height: 128 }, {
    binds: runBinds('pv_quattro', pmField('vebus_state')), label: '3 × Quattro',
  }))
  const essRowsL: Array<[string, string]> = [
    ['SOC', 'soc'], ['电池功率', 'battery_power_w'], ['电池电压', 'battery_v'], ['电池电流', 'battery_i'], ['BMS 温度', 'bms_temp'], ['SoH', 'soh'],
  ]
  essRowsL.forEach(([label, tag], j) => {
    items.push(...row(`pv-ess-l-${j}`, pmField(tag), label, 784, 752 + j * 32, 286))
  })
  const essRowsR: Array<[string, string]> = [
    ['AC 输出 L1', 'out_p1'], ['AC 输出 L2', 'out_p2'], ['AC 输出 L3', 'out_p3'],
    ['VE.Bus', 'vebus_state'], ['电池状态', 'bat_state'], ['当前输入', 'active_in'],
  ]
  essRowsR.forEach(([label, tag], j) => {
    items.push(...row(`pv-ess-r-${j}`, pmField(tag), label, 1090, 752 + j * 32, 290))
  })
  items.push(textItem('pv-ess-note-1', {
    text: 'VE.Bus: 3 bulk · 4 absorption · 5 float · 9 inverting ｜ 电池: 0 空闲 · 1 充电 · 2 放电',
    left: 784, top: 950, width: 600, height: 20, fill: HP.inkDim, fontSize: TYPE.panelNote,
  }))
  items.push(textItem('pv-ess-note-2', {
    text: '当前输入: 0 = 市电（PLN），240 = 断开（重要负荷由电池带）',
    left: 784, top: 972, width: 600, height: 20, fill: HP.inkDim, fontSize: TYPE.panelNote,
  }))
  items.push(textItem('pv-ess-note-3', {
    text: 'ESS 先吃光伏余电，削下午峰，再浮充；重要负荷挂 AC-out。',
    left: 784, top: 998, width: 600, height: 20, fill: HP.inkDim, fontSize: TYPE.panelNote,
  }))

  // ── 区域 E：告警 ────────────────────────────────────────────────
  INV.forEach((_, i) => {
    const field = invField(i + 1, 'fault')
    items.push(svgItem('ah-alarm-badge', `pv-alm-${i}`, {
      left: 1420, top: 754 + i * 32, width: 468, height: 28,
      props: { label: `INV-0${i + 1} 逆变器故障` },
      binds: [bind(`pv-alm-${i}`, field, 'props.prio.val')],
    }))
  })

  return {
    name: '光伏电站（孪生演示）',
    group: DEMO_GROUP,
    ...canvas(W, H),
    json: items,
    eventList: [],
    eventFlow: [],
  } as ScreenDoc
}

/** 画布尺寸（e2e/文档引用） */
export const SOLAR_PV_SIZE = { width: W, height: H }
/** 电力线颜色（截图断言用） */
export const SOLAR_PV_WIRE = LINE
