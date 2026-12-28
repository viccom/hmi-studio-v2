/**
 * PET 瓶包装线演示画面（packaging-line，2026-12-28）——对标 voltrus-scada 的
 * `scenarios/wtp-hmi/seed.py::packaging()` 画面。**只有 2D 组态**：3D 由孪生投影自动生成
 * （4 台电机 + 3 条输送机；没有单独 3D 场景、不加 twin3d 实例覆写）。
 *
 * 产线：M1 灌装机（S7-1500）→ M2 旋盖机（Omron NJ，EtherNet/IP）→ M3 贴标机（三菱 iQ-R，
 * Modbus TCP）→ M4 装箱机（S7-1200）；M3→M4 之间是 Sinamics G120 驱动的积放输送机。
 * 四条机器之间用缓冲区连接，OEE / 停机原因 / G120 读数全部来自 `packaging_model.*` 因果模型。
 *
 * 结构（1920×1080，坐标对齐 Voltrus 原页）：
 * ┌ 标题 + 4 张 KPI ─────────────────────────────────────────────┐
 * │ 产线流程：4 台电机 + 3 条输送机                                │
 * │ 4 张机器卡（OEE 表 + 本班读数）                                │
 * │ 停机原因 │ 趋势 2 张 │ 告警 15 项                              │
 * └──────────────────────────────────────────────────────────────┘
 *
 * 孪生纪律（同 solar-pv.ts）：
 * 1. 电机/输送机是设备图元，id 稳定（m1..m4 / cv1..cv3），铭牌走 twin3d.label；
 * 2. 运行位绑 `props.animation.val`（vRunBinds 的布尔两档触发链），2D 转动与 3D 灯同源；
 * 3. 这张画面没有管线（包装线是输送带不是管道），所以不画 sys-line；设备各自投影。
 */
import type { IDoneJsonBindList, IExportDoneJson } from '@iotgit/hmi-core'
import type { ScreenDoc } from '../lib/screens'
import { HP } from '../symbols/hp-hmi'
import { canvas, svgItem, textItem } from './twin-demo'
import { DEMO_GROUP } from './demo-group'
import { V_TYPE, vAlarm, vAlarmAt, vDev, vGauge, vKpi, vRow, vRunBinds, vTrend, VBox } from './vertical-ui'

const W = 1920
const H = 1080
const PM = 'packaging_model'
const pmField = (tag: string): string => `${PM}.${tag}`

type Box = { left: number; top: number; width: number; height: number }
const boxOf = new Map<string, VBox>()

/** 电机/输送机：登记盒子供 3D 投影（本画面无管线，盒子只用于设备自身的落位） */
function device(symbolId: string, id: string, b: Box, o: {
  binds?: IDoneJsonBindList[]
  label?: string
  props?: Record<string, unknown>
} = {}): IExportDoneJson {
  return vDev(boxOf, symbolId, id, b, o)
}

/** 四台机器的型号/协议文案（与 Voltrus 原页一致） */
const MACHINES: Array<{ k: string; label: string; plc: string; proto: string }> = [
  { k: 'm1', label: 'M1 灌装机', plc: 'Siemens S7-1500 · CPU 1515-2 PN', proto: 'S7 ISO-on-TCP · DB1' },
  { k: 'm2', label: 'M2 旋盖机', plc: 'Omron NJ501-1300', proto: 'EtherNet/IP · CIP tags' },
  { k: 'm3', label: 'M3 贴标机', plc: 'Mitsubishi iQ-R · R04ENCPU', proto: 'Modbus TCP · D5000' },
  { k: 'm4', label: 'M4 装箱机', plc: 'Siemens S7-1200 · CPU 1214C', proto: 'S7 ISO-on-TCP · DB1' },
]

export function buildPackagingScreen(): ScreenDoc {
  boxOf.clear()
  const items: IExportDoneJson[] = []

  const zone = (id: string, b: Box, title: string): void => {
    items.push(svgItem('ah-zone-frame', id, { left: b.left, top: b.top, width: b.width, height: b.height, props: { title } }))
  }
  zone('zone-line', { left: 16, top: 104, width: 1888, height: 200 }, '产线流程')
  MACHINES.forEach((m, i) => {
    zone(`zone-${m.k}`, { left: 16 + i * 472, top: 316, width: 460, height: 388 }, `${m.label} · 本班`)
  })
  zone('zone-downtime', { left: 16, top: 716, width: 560, height: 348 }, '本班停机（按原因）')
  zone('zone-trends', { left: 588, top: 716, width: 604, height: 348 }, '趋势')
  zone('zone-alarms', { left: 1204, top: 716, width: 700, height: 348 }, '告警')

  // ── 标题 + KPI ────────────────────────────────────────────────
  items.push(textItem('pk-title', {
    text: 'PET 瓶包装线 2 · 600 ml', left: 24, top: 10, width: 900, height: 42,
    fill: HP.ink, fontSize: V_TYPE.title,
  }))
  items.push(textItem('pk-sub', {
    text: '4 台设备 / 4 种 PLC · OEE 按班次累计 · 实时数据（因果模型 packaging_model.*）',
    left: 24, top: 58, width: 940, height: 26, fill: HP.inkDim, fontSize: V_TYPE.subtitle,
  }))
  const kpis: Array<[string, string, string, number]> = [
    ['线 OEE', pmField('line_oee'), '%', 1],
    ['本班产出', pmField('line_output'), '瓶', 0],
    ['产出速率', pmField('line_rate'), 'bpm', 0],
    ['班次计划', pmField('line_plan'), '瓶', 0],
  ]
  kpis.forEach(([label, field, unit, precision], i) => {
    items.push(vKpi(`pk-kpi-${i}`, label, field, unit, precision, 1000 + i * 152, 16))
  })

  // ── 产线流程：4 台电机 + 3 条输送机 ─────────────────────────────
  MACHINES.forEach((m, i) => {
    const cx = 16 + 236 + i * 472
    items.push(textItem(`pk-name-${m.k}`, { text: m.label, left: cx - 220, top: 128, width: 440, height: 22, fill: HP.ink, fontSize: 15 }))
    items.push(textItem(`pk-plc-${m.k}`, { text: m.plc, left: cx - 220, top: 150, width: 440, height: 20, fill: HP.inkDim, fontSize: 12 }))
    items.push(textItem(`pk-proto-${m.k}`, { text: m.proto, left: cx - 220, top: 170, width: 440, height: 18, fill: HP.inkDim, fontSize: V_TYPE.note }))
    items.push(device('ah-motor', m.k, { left: cx - 60, top: 192, width: 120, height: 104 }, {
      binds: vRunBinds(m.k, pmField(`${m.k}_run`)), label: m.label,
    }))
  })
  const conveyors: Array<[string, string, string]> = [
    ['cv1', 'CV-01 积放', 'm2_run'],
    ['cv2', 'CV-02 积放', 'm3_run'],
    ['cv3', 'CV-03 · Sinamics G120', 'g120_run'],
  ]
  conveyors.forEach(([id, label, runTag], i) => {
    const cx = 16 + 236 + i * 472
    items.push(device('ah-conveyor', id, { left: cx + 90, top: 214, width: 292, height: 76 }, {
      binds: vRunBinds(id, pmField(runTag)), label,
    }))
  })

  // ── 四张机器卡 ─────────────────────────────────────────────────
  MACHINES.forEach((m, i) => {
    const x = 16 + i * 472
    const k = m.k
    items.push(vGauge(`pk-oee-${k}`, 'OEE', pmField(`${k}_oee`), 0, 100, '%', x + 12, 352, 200, 130))
    items.push(textItem(`pk-oee-lbl-${k}`, { text: 'OEE', left: x + 12, top: 482, width: 200, height: 18, fill: HP.inkDim, fontSize: 12 }))
    const kpiRows: Array<[string, string]> = [
      ['可用率', 'avail'], ['性能率', 'perf'], ['质量率', 'qual'], ['停机', 'down'],
    ]
    kpiRows.forEach(([label, tag], j) => {
      items.push(...vRow(`pk-kpirow-${k}-${j}`, label, pmField(`${k}_${tag}`), x + 222, 352 + j * 34, 230))
    })
    const baseRows: Array<[string, string]> = [
      ['速度', 'speed'], ['节拍', 'cycle'], ['良品', 'good'], ['不良', 'rej'], ['停机码', 'code'],
    ]
    baseRows.forEach(([label, tag], j) => {
      items.push(...vRow(`pk-row-${k}-${j}`, label, pmField(`${k}_${tag}`), x + 12, 516 + j * 34, 214))
    })
    const extra: Array<[string, string]> = k === 'm1'
      ? [['料斗液位', 'm1_bowl'], ['料液温度', 'm1_temp']]
      : k === 'm2'
        ? [['旋盖扭矩', 'm2_torque']]
        : k === 'm3'
          ? [['标签余量', 'm3_stock']]
          : [['G120 转速', 'g120_rpm'], ['G120 电流', 'g120_amp'], ['G120 扭矩', 'g120_torque']]
    extra.forEach(([label, tag], j) => {
      items.push(...vRow(`pk-extra-${k}-${j}`, label, pmField(tag), x + 236, 516 + j * 34, 214))
    })
  })

  // ── 停机原因 ───────────────────────────────────────────────────
  const downtime: Array<[string, string]> = [
    ['卡瓶', 'dt_jam'], ['缺料', 'dt_material'], ['缺料 / 堵塞', 'dt_flow'], ['其他', 'dt_other'],
  ]
  downtime.forEach(([label, tag], j) => {
    items.push(...vRow(`pk-dt-${j}`, label, pmField(tag), 36, 756 + j * 44, 520, { height: 38, labelSize: 20, valueSize: 22 }))
  })
  items.push(textItem('pk-dt-note-1', {
    text: '停机码：0 运行 · 10 缺料 · 20 堵塞 · 31 卡瓶 · 32 缺料停机 · 41 操作停机',
    left: 36, top: 950, width: 520, height: 22, fill: HP.inkDim, fontSize: V_TYPE.panelNote,
  }))
  items.push(textItem('pk-dt-note-2', {
    text: 'OEE = 可用率 × 性能率 × 质量率（班次 06:00 / 14:00 / 22:00）',
    left: 36, top: 974, width: 520, height: 22, fill: HP.inkDim, fontSize: V_TYPE.panelNote,
  }))

  // ── 趋势 ──────────────────────────────────────────────────────
  items.push(vTrend('pk-trend-rate', [{ field: pmField('line_rate'), label: '产出速率', unit: 'bpm', color: '#36a3f7' }], 604, 756, 572, 145, { yUnit: 'bpm' }))
  items.push(vTrend('pk-trend-speed', [
    { field: pmField('m1_speed'), label: 'M1 速度', unit: 'bpm', color: '#36a3f7' },
    { field: pmField('m2_speed'), label: 'M2 速度', unit: 'bpm', color: '#f5a623' },
    { field: pmField('m3_speed'), label: 'M3 速度', unit: 'bpm', color: '#34c47a' },
  ], 604, 911, 572, 145, { yUnit: 'bpm' }))

  // ── 告警（2 列 × 8 行）────────────────────────────────────────
  const alarms: Array<[string, string, boolean, number?, string?]> = [
    ['M1 灌装机故障', 'm1_fault', true],
    ['M2 旋盖机故障', 'm2_fault', true],
    ['M3 贴标机故障', 'm3_fault', true],
    ['M4 装箱机故障', 'm4_fault', true],
    ['G120 输送机故障', 'g120_fault', true],
    ['M2 旋盖扭矩高', 'm2_torque', false, 230, '>'],
    ['M3 标签余量低', 'm3_stock', false, 15, '<'],
    ['M1 料斗液位低', 'm1_bowl', false, 40, '<'],
    ['G120 电流高', 'g120_amp', false, 7.5, '>'],
    ['线 OEE 偏低', 'line_oee', false, 65, '<'],
    ['M1 OEE 偏低', 'm1_oee', false, 65, '<'],
    ['M2 OEE 偏低', 'm2_oee', false, 65, '<'],
    ['M3 OEE 偏低', 'm3_oee', false, 65, '<'],
    ['M4 OEE 偏低', 'm4_oee', false, 65, '<'],
    ['M1 料液温度高', 'm1_temp', false, 28, '>'],
  ]
  alarms.forEach(([label, tag, isBool, threshold, op], i) => {
    const left = 1220 + (i % 2) * 340
    const top = 754 + Math.floor(i / 2) * 32
    const id = `pk-alm-${i}`
    if (isBool) items.push(vAlarm(id, label, pmField(tag), left, top, 330, 28))
    else items.push(vAlarmAt(id, label, pmField(tag), op as '>' | '<', threshold!, left, top, 330, 28))
  })

  return {
    name: 'PET 瓶包装线（孪生演示）',
    group: DEMO_GROUP,
    ...canvas(W, H),
    json: items,
    eventList: [],
    eventFlow: [],
  } as ScreenDoc
}

/** 画布尺寸（e2e/文档引用） */
export const PACKAGING_SIZE = { width: W, height: H }
