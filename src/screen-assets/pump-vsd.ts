/**
 * 变频增压泵站演示画面（pump-vsd，2026-12-28）——对标 voltrus-scada 的
 * `scenarios/wtp-hmi/seed.py::pumps()` 画面。**只有 2D 组态**：3D 由孪生投影自动生成
 * （吸水池 + 4 台变频泵 + 出口流量计 + 8 条吸/排管线）。
 *
 * 工艺：GR-01 吸水池 → P-01..P-04（2 × Danfoss VLT FC 302 + 2 × ABB ACS580）→ FT-02 →
 * 城市管网；恒压 4.5 bar，按需求投 1/2/3 台（duty/assist），P-04 备用；P-02 每 9 分钟
 * 过流跳闸一次（FC 302 alarm 13），备用泵接替、母管压力短时下探后恢复。
 *
 * 结构（1920×1080，坐标对齐 Voltrus 原页）：
 * ┌ 标题 + 4 张 KPI ─────────────────────────────────────────────┐
 * │ 泵组与管网：吸水池 + 4 台泵 + 出口流量计 + 2 块压力表           │
 * │ 泵站参数：2 块半圆表 + 5 行读数 + 3 行说明                     │
 * │ 趋势 3 张 │ 告警 12 项                                         │
 * └──────────────────────────────────────────────────────────────┘
 *
 * 孪生纪律（同 solar-pv.ts / plant-demo.ts）：
 * 1. 吸水池 → 每台泵、每台泵 → 出口流量计各一条 sys-line，端点由 sideMid() 从设备 binfo 算出；
 * 2. 泵运行位绑 `props.animation.val`（布尔两档触发链），2D 叶轮与 3D 灯同源；
 * 3. 吸水池液位绑 `props.h.val`（2D 液柱与 3D 液面同一份 `vsd_model.lvl`）。
 */
import type { IDoneJsonBindList, IExportDoneJson } from '@iotgit/hmi-core'
import type { ScreenDoc } from '../lib/screens'
import { HP } from '../symbols/hp-hmi'
import { bind, canvas, link, route, sideMid, svgItem, textItem } from './twin-demo'
import { DEMO_GROUP } from './demo-group'
import { V_TYPE, vAlarm, vAlarmAt, vDev, vGauge, vKpi, vRow, vRunBinds, vTrend, VBox } from './vertical-ui'

const W = 1920
const H = 1080
const PM = 'vsd_model'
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
  if (!b) throw new Error(`pump-vsd: 连线端点 ${id} 不存在（先放设备再连线）`)
  return sideMid(b, side)
}

/** 流体管线：两端不同高走直角折线，端点锚在设备边中点 */
function pipe(id: string, a: string, aSide: 'lc' | 'rc' | 'tc' | 'bc', b: string, bSide: 'lc' | 'rc' | 'tc' | 'bc'): IExportDoneJson {
  return link(id, [a, aSide], [b, bSide], route(port(a, aSide), port(b, bSide)), { medium: 'flow', color: '#8A939D' })
}

/** 四台泵：型号/额定功率（与 Voltrus 原页一致） */
const PUMPS: Array<{ k: string; model: string; kw: number }> = [
  { k: 'p1', model: 'Danfoss VLT FC 302', kw: 37 },
  { k: 'p2', model: 'Danfoss VLT FC 302', kw: 37 },
  { k: 'p3', model: 'ABB ACS580', kw: 45 },
  { k: 'p4', model: 'ABB ACS580', kw: 45 },
]

export function buildPumpVsdScreen(): ScreenDoc {
  boxOf.clear()
  const items: IExportDoneJson[] = []

  const zone = (id: string, b: Box, title: string): void => {
    items.push(svgItem('ah-zone-frame', id, { left: b.left, top: b.top, width: b.width, height: b.height, props: { title } }))
  }
  zone('zone-pumping', { left: 16, top: 104, width: 1376, height: 600 }, '泵组与管网')
  zone('zone-station', { left: 1404, top: 104, width: 500, height: 600 }, '泵站参数')
  zone('zone-trends', { left: 16, top: 716, width: 1176, height: 348 }, '趋势')
  zone('zone-alarms', { left: 1204, top: 716, width: 700, height: 348 }, '告警')

  // ── 标题 + KPI ────────────────────────────────────────────────
  items.push(textItem('vsd-title', {
    text: '变频增压泵站 BPS-01 · 恒压 4.5 bar', left: 24, top: 10, width: 900, height: 42,
    fill: HP.ink, fontSize: V_TYPE.title,
  }))
  items.push(textItem('vsd-sub', {
    text: '2 × Danfoss VLT FC 302 + 2 × ABB ACS580 · 4 台泵（duty / assist / standby）· 实时数据（因果模型 vsd_model.*）',
    left: 24, top: 58, width: 940, height: 26, fill: HP.inkDim, fontSize: V_TYPE.subtitle,
  }))
  const kpis: Array<[string, string, string, number]> = [
    ['出口压力', pmField('pd'), 'bar', 2],
    ['总流量', pmField('flow'), 'm³/h', 0],
    ['泵站功率', pmField('kw'), 'kW', 1],
    ['单位能耗', pmField('sec'), 'kWh/m³', 3],
  ]
  kpis.forEach(([label, field, unit, precision], i) => {
    items.push(vKpi(`vsd-kpi-${i}`, label, field, unit, precision, 1000 + i * 152, 16))
  })

  // ── 吸水池 + 4 台泵 + 出口流量计 ───────────────────────────────
  items.push(device('ah-tank', 'gr01', { left: 36, top: 200, width: 120, height: 240 }, {
    binds: bindLevel('gr01'), label: 'GR-01 吸水池',
  }))
  PUMPS.forEach((p, i) => {
    const y = 252 + i * 112
    items.push(device('ah-pump', p.k, { left: 200, top: y, width: 90, height: 108 }, {
      binds: vRunBinds(p.k, pmField(`${p.k}_run`)), label: `P-0${i + 1} ${p.model}`,
    }))
    items.push(textItem(`vsd-pump-name-${p.k}`, {
      text: `P-0${i + 1} · ${p.model}`, left: 336, top: y + 8, width: 140, height: 20,
      fill: HP.ink, fontSize: 12,
    }))
    items.push(textItem(`vsd-pump-kw-${p.k}`, {
      text: `${p.kw} kW · 400 V`, left: 336, top: y + 28, width: 140, height: 20,
      fill: HP.inkDim, fontSize: 12,
    }))
    const cells: Array<[string, string]> = [
      ['输出 Hz', 'hz'], ['转速 rpm', 'rpm'], ['电流 A', 'amp'], ['功率 kW', 'kw'],
      ['散热器 °C', 'temp'], ['直流母线 V', 'dc'], ['故障码', 'code'],
    ]
    cells.forEach(([label, tag], j) => {
      items.push(...vRow(`vsd-cell-${p.k}-${j}`, label, pmField(`${p.k}_${tag}`), 480 + j * 128, y + 6, 118, {
        labelWidth: 58, height: 40, labelSize: 12, valueSize: 14,
      }))
    })
  })
  items.push(device('ah-flow-meter', 'ft02', { left: 1040, top: 128, width: 110, height: 104 }, {
    binds: vRunBinds('ft02', pmField('flow')), label: 'FT-02 出口流量',
  }))
  items.push(textItem('vsd-ft-lbl', { text: 'FT-02 出口流量', left: 1040, top: 232, width: 110, height: 20, fill: HP.inkDim, fontSize: 12 }))
  items.push(textItem('vsd-network', { text: '▶ 至城市管网', left: 1280, top: 160, width: 110, height: 40, fill: HP.ink, fontSize: 12 }))

  // 就地压力表（显示件，不进 3D）
  items.push(vGauge('vsd-pt1', 'PT-01 吸入压力', pmField('ps'), 0, 2, 'bar', 36, 470, 84, 128))
  items.push(vGauge('vsd-pt2', 'PT-02 出口压力', pmField('pd'), 0, 8, 'bar', 1190, 116, 84, 128))

  // 管线：吸水池 → 每台泵 → 出口流量计（端点全部由 sideMid 从设备 binfo 算出）
  PUMPS.forEach((p) => {
    items.push(pipe(`ln-tank-${p.k}`, 'gr01', 'rc', p.k, 'lc'))
    items.push(pipe(`ln-${p.k}-ft`, p.k, 'rc', 'ft02', 'lc'))
  })

  // ── 泵站参数 ──────────────────────────────────────────────────
  items.push(vGauge('vsd-gauge-pd', '出口压力 PT-02', pmField('pd'), 0, 8, 'bar', 1424, 158, 220, 140))
  items.push(vGauge('vsd-gauge-lvl', '吸水池液位', pmField('lvl'), 0, 100, '%', 1664, 158, 220, 140))
  const stationRows: Array<[string, string]> = [
    ['压力设定', 'sp'], ['吸入压力', 'ps'], ['母管流量', 'flow'], ['泵站功率', 'kw'], ['单位能耗', 'sec'],
  ]
  stationRows.forEach(([label, tag], j) => {
    items.push(...vRow(`vsd-st-${j}`, label, pmField(tag), 1430, 316 + j * 38, 450, { height: 32, labelSize: 17, valueSize: 18 }))
  })
  const notes = [
    'duty P-01 · assist P-02, P-03（按需求）· standby P-04。',
    'P-02 过流跳闸（FC 302 alarm 13）时，下一台泵启动，',
    '母管压力短时降到 3.9 bar 以下，待替换泵升速后恢复。',
  ]
  notes.forEach((text, j) => {
    items.push(textItem(`vsd-note-${j}`, { text, left: 1430, top: 530 + j * 24, width: 460, height: 22, fill: HP.inkDim, fontSize: V_TYPE.note }))
  })

  // ── 趋势 ──────────────────────────────────────────────────────
  items.push(vTrend('vsd-trend-pd', [{ field: pmField('pd'), label: '出口压力', unit: 'bar', color: '#36a3f7' }], 32, 756, 568, 145, { yUnit: 'bar' }))
  items.push(vTrend('vsd-trend-flow', [{ field: pmField('flow'), label: '母管流量', unit: 'm³/h', color: '#34c47a' }], 32, 911, 568, 145, { yUnit: 'm³/h' }))
  items.push(vTrend('vsd-trend-hz', [
    { field: pmField('p1_hz'), label: 'P-01 Hz', unit: 'Hz', color: '#36a3f7' },
    { field: pmField('p2_hz'), label: 'P-02 Hz', unit: 'Hz', color: '#f5a623' },
    { field: pmField('p3_hz'), label: 'P-03 Hz', unit: 'Hz', color: '#34c47a' },
  ], 612, 756, 568, 300, { yUnit: 'Hz' }))

  // ── 告警（2 列 × 6 行）────────────────────────────────────────
  const alarms: Array<[string, string, boolean, number?, string?]> = [
    ['P-01 跳闸', 'p1_fault', true],
    ['P-02 跳闸', 'p2_fault', true],
    ['P-03 跳闸', 'p3_fault', true],
    ['P-04 跳闸', 'p4_fault', true],
    ['母管压力低', 'pd', false, 3.9, '<'],
    ['吸水池液位低', 'lvl', false, 30, '<'],
    ['P-01 电流高', 'p1_amp', false, 78, '>'],
    ['P-02 电流高', 'p2_amp', false, 78, '>'],
    ['P-03 电流高', 'p3_amp', false, 92, '>'],
    ['P-04 电流高', 'p4_amp', false, 92, '>'],
    ['P-01 散热器高温', 'p1_temp', false, 75, '>'],
    ['P-03 散热器高温', 'p3_temp', false, 75, '>'],
  ]
  alarms.forEach(([label, tag, isBool, threshold, op], i) => {
    const left = 1220 + (i % 2) * 340
    const top = 754 + Math.floor(i / 2) * 32
    const id = `vsd-alm-${i}`
    if (isBool) items.push(vAlarm(id, label, pmField(tag), left, top, 330, 28))
    else items.push(vAlarmAt(id, label, pmField(tag), op as '>' | '<', threshold!, left, top, 330, 28))
  })

  return {
    name: '变频增压泵站（孪生演示）',
    group: DEMO_GROUP,
    ...canvas(W, H),
    json: items,
    eventList: [],
    eventFlow: [],
  } as ScreenDoc
}

/** 吸水池液位：2D 液柱与 3D 液面同一份 vsd_model.lvl */
function bindLevel(id: string): IDoneJsonBindList[] {
  return [bind(id, pmField('lvl'), 'props.h.val')]
}

/** 画布尺寸（e2e/文档引用） */
export const PUMP_VSD_SIZE = { width: W, height: H }
