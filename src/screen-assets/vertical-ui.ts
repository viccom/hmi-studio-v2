/**
 * 垂直场景画面公共构件（2026-12-28）：把四个 voltrus 垂直 demo 画面
 * （genset / energy-meters / pump-vsd / packaging）里反复出现的「一行读数 / KPI /
 * 半圆表 / 趋势 / 报警灯 / 运行位触发链」收成同款构件，避免四份画面各写一遍漂移。
 *
 * 与 solar-pv.ts 的约定一致：
 * - 值牌只写 `props.text.val`（bind 直写）；KPI 写 `props.value.val`；表盘写 `props.value.val`。
 * - 设备运行位用 `props.animation.val`（布尔两档触发链）+ `props.fill.val`（投入绿 / 退出灰）。
 * - 报警徽标直接绑 0/1 位到 `props.prio.val`（1 = P1，0 = 正常）——报警徽标语义见 symbols/alarm-badge.ts。
 * - 所有连线仍走 twin-demo 的 link()/sideMid()，端点由设备 binfo 算出，不写字面量。
 */
import type { IDoneJsonBindList, IExportDoneJson } from '@iotgit/hmi-core'
import { HP } from '../symbols/hp-hmi'
import { bind, svgItem, textItem, trig } from './twin-demo'

/** 1080P 可读性基线（与 solar-pv 同档）：正文 ≥12px，标题 30px。 */
export const V_TYPE = {
  title: 30, subtitle: 16, group: 13, model: 12, note: 12,
  rowLabel: 13, rowValue: 15, panelNote: 12,
} as const

/** 一行读数：左标签 + 右数值（数值 props.text.val 直写） */
export function vRow(
  pelId: string, label: string, field: string, left: number, top: number, width: number,
  o: { labelWidth?: number; height?: number; labelSize?: number; valueSize?: number } = {},
): IExportDoneJson[] {
  const lw = o.labelWidth ?? Math.round(width * 0.56)
  return [
    textItem(`${pelId}-k`, { text: label, left, top, width: lw, height: o.height ?? 22, fill: HP.inkDim, fontSize: o.labelSize ?? V_TYPE.rowLabel }),
    textItem(`${pelId}-v`, { text: '—', left: left + lw, top, width: width - lw, height: o.height ?? 22, fill: HP.ink, fontSize: o.valueSize ?? V_TYPE.rowValue, bindId: field }),
  ]
}

/** KPI 读数卡（ah-kpi-card；数值绑 props.value.val） */
export function vKpi(
  id: string, label: string, field: string, unit: string, precision: number,
  left: number, top: number, width = 140, height = 64,
): IExportDoneJson {
  return svgItem('ah-kpi-card', id, {
    left, top, width, height,
    props: { label, unit, precision },
    binds: [bind(id, field, 'props.value.val')],
  })
}

/** 半圆表盘（ah-gauge-pressure；量程/单位/标签可配，数值绑 props.value.val） */
export function vGauge(
  id: string, label: string, field: string, min: number, max: number, unit: string,
  left: number, top: number, width = 196, height = 124,
): IExportDoneJson {
  return svgItem('ah-gauge-pressure', id, {
    left, top, width, height,
    props: { label, unit, min, max, value: min },
    binds: [bind(id, field, 'props.value.val')],
  })
}

/** 趋势图（ah-trend-chart；≤3 条曲线，tick0..2 各绑一条） */
export function vTrend(
  id: string,
  series: Array<{ field: string; label: string; unit?: string; color?: string }>,
  left: number, top: number, width: number, height: number,
  o: { yUnit?: string; windowSecs?: number } = {},
): IExportDoneJson {
  const pts = series.slice(0, 3).map((s) => ({ field: s.field, label: s.label, unit: s.unit ?? '', color: s.color ?? '#36a3f7' }))
  const binds = series.slice(0, 3).map((s, i) => bind(id, s.field, `props.tick${i}.val`))
  return svgItem('ah-trend-chart', id, {
    left, top, width, height,
    props: { points: JSON.stringify(pts), yUnit: o.yUnit ?? '', windowSecs: o.windowSecs ?? 600 },
    binds,
  })
}

/** 报警徽标：0/1 位直绑 props.prio.val（1 = P1 报警，0 = 正常） */
export function vAlarm(
  id: string, label: string, field: string,
  left: number, top: number, width = 224, height = 28,
): IExportDoneJson {
  return svgItem('ah-alarm-badge', id, {
    left, top, width, height,
    props: { label },
    binds: [bind(id, field, 'props.prio.val')],
  })
}

/**
 * 阈值报警徽标：数值越过 `op value` → P1（prio=1），回落 → 正常（prio=0）。
 * 用于「mains 电压过高 / 燃油低 / 电流高」这类非 0/1 点位；两条触发器成对收口。
 */
export function vAlarmAt(
  id: string, label: string, field: string,
  op: '>' | '>=' | '<' | '<=', threshold: number,
  left: number, top: number, width = 224, height = 28,
): IExportDoneJson {
  const resetOp = op === '>' || op === '>=' ? '<' : '>'
  return svgItem('ah-alarm-badge', id, {
    left, top, width, height,
    props: { label },
    binds: [bind(id, field, 'props.prio.val', [
      trig(`${id}-hi`, op, threshold, id, 1, 'props.prio.val'),
      trig(`${id}-ok`, resetOp, threshold, id, 0, 'props.prio.val'),
    ])],
  })
}

/** 状态徽标：数值/布尔直绑 props.state.val（0 停 / 1 运行 / 2 故障…） */
export function vStatus(
  id: string, label: string, field: string,
  left: number, top: number, width = 140, height = 30,
  texts = '停止,运行,故障,维护,离线',
): IExportDoneJson {
  return svgItem('ah-status-badge', id, {
    left, top, width, height,
    props: { label, state: 0, texts },
    binds: [bind(id, field, 'props.state.val')],
  })
}

/** 设备运行位两条 bind：animation（布尔两档）+ fill（投入绿 / 退出灰），与 solar-pv 同法 */
export function vRunBinds(pelId: string, field: string): IDoneJsonBindList[] {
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

/** 设备实例：登记盒子供连线取边中点（与 solar-pv 的 dev() 同形） */
export type VBox = { left: number; top: number; width: number; height: number }

export function vDev(
  boxOf: Map<string, VBox>, symbolId: string, id: string, b: VBox,
  o: { props?: Record<string, unknown>; binds?: IDoneJsonBindList[]; label?: string } = {},
): IExportDoneJson {
  boxOf.set(id, b)
  return svgItem(symbolId, id, {
    left: b.left, top: b.top, width: b.width, height: b.height,
    props: o.props, binds: o.binds,
    twin3d: o.label ? { label: o.label } : undefined,
  })
}
