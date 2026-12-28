/**
 * WTP-01 三张水厂画面（2026-12-28）的公共构件与点位常量。
 *
 * 对标 voltrus-scada `scenarios/wtp-hmi/seed.py` 的三张屏（`overview` / `filtration` / `power`），
 * 数据全部来自 `physics-wtp.ts` 的 `wtp.*` 因果模型（47 点，14 个 run/位置位 + 1 个设定值可写）。
 * 三张画面共用：位号常量、可写按钮构造（走 `ah-push-button` 自带的 `$rsiot.send` click 模板）、
 * 设备轮（`pump unit`）、以及从 `vertical-ui.ts` 转出的读数/趋势/仪表构件。
 *
 * 组态纪律（同 solar-pv / vertical-ui）：
 * - 值牌 `props.text.val`、仪表 `props.value.val`、运行位 `props.animation.val`（布尔两档）+ `props.fill.val`；
 * - 设备图元 id = 位号（如 `P-101A` / `F-301`），3D 铭牌走 `twin3d.label`；
 * - 连线一律 `sys-line`，端点由 `sideMid()` 从设备 binfo 算出，不写字面量。
 */
import type { IDoneJsonBindList, IExportDoneJson } from '@iotgit/hmi-core'
import { HP } from '../symbols/hp-hmi'
import { bind, svgItem, textItem } from './twin-demo'
import { V_TYPE, VBox, vDev, vRunBinds } from './vertical-ui'

export { V_TYPE, vAlarm, vAlarmAt, vDev, vGauge, vKpi, vRow, vRunBinds, vStatus, vTrend, type VBox } from './vertical-ui'

/** 因果模型 devid（`physics-wtp.ts` / `wtp-catalog.ts` 单源） */
export const WTP = 'wtp'
/** 点位全名 */
export const wf = (tag: string): string => `${WTP}.${tag}`

/** 可写位（与 plant-sim.py 的 WRITABLE + SETPOINTS 一致；14 个 run/位置 + 氯设定值） */
export const WTP_WRITABLE_TAGS = [
  'clarifier_rake_run', 'p101a_run', 'p101b_run', 'xv101_open', 'coag_pump_run', 'flash_mixer_run',
  'sludge_pump_run', 'cl2_pump_run', 'p301a_run', 'p301b_run', 'p301c_run', 'air_blower_run',
  'backwash_pump_run', 'fcv201_pos', 'cl2_dose_sp',
] as const

/**
 * 操作按钮（`ah-push-button` 的注册项自带 click 模板：`$rsiot.send(devid, tag, value)`）。
 * `tag` 用**不带 devid 前缀**的裸 tag（模板拼 `devid.tag`），与 plant-demo 同法。
 */
export function wtpButton(
  id: string, label: string, tag: string, value: number,
  left: number, top: number, color = '#1677ff', scale = 1.15,
): IExportDoneJson {
  return svgItem('ah-push-button', id, {
    left, top, scale,
    props: { fill: color, label, devid: WTP, tag, value },
  })
}

/** 两态按钮对（开 / 关）：一个位两个按钮，颜色区分 */
export function wtpToggle(
  idBase: string, label: string, tag: string, left: number, top: number, pitch: number,
): IExportDoneJson[] {
  return [
    wtpButton(`${idBase}-on`, `${label} 开`, tag, 1, left, top, '#52c41a'),
    wtpButton(`${idBase}-off`, `${label} 关`, tag, 0, left + pitch, top, '#8c8c8c'),
  ]
}

/** 设备轮（卧式泵 / 立式泵 / 通用旋转设备）：登记盒子 + 运行位两档触发链 */
export function wtpDevice(
  boxOf: Map<string, VBox>, symbolId: string, id: string, b: VBox,
  o: { runField?: string; levelField?: string; label?: string; props?: Record<string, unknown>; binds?: IDoneJsonBindList[] } = {},
): IExportDoneJson {
  const binds = o.binds ?? []
  if (o.runField) binds.push(...vRunBinds(id, o.runField))
  if (o.levelField) binds.push(bind(id, o.levelField, 'props.h.val'))
  return vDev(boxOf, symbolId, id, b, { props: o.props, binds, label: o.label })
}

/** 就地读值行（惯用尺寸：标签 13px / 值 15px） */
export function wtpRows(
  idBase: string, rows: Array<[string, string]>, left: number, top: number, width: number, pitch = 22,
): IExportDoneJson[] {
  return rows.flatMap(([label, tag], j) => {
    const lw = Math.round(width * 0.58)
    return [
      textItem(`${idBase}-k-${j}`, { text: label, left, top: top + j * pitch, width: lw, height: pitch, fill: HP.inkDim, fontSize: V_TYPE.rowLabel }),
      textItem(`${idBase}-v-${j}`, { text: '—', left: left + lw, top: top + j * pitch, width: width - lw, height: pitch, fill: HP.ink, fontSize: V_TYPE.rowValue, bindId: wf(tag) }),
    ]
  })
}

/** 区域框 */
export function wtpZone(id: string, left: number, top: number, width: number, height: number, title: string): IExportDoneJson {
  return svgItem('ah-zone-frame', id, { left, top, width, height, props: { title } })
}

/** 画面标题 + 副标题（与 voltrus 原页 header() 同形） */
export function wtpHeader(title: string, subtitle: string): IExportDoneJson[] {
  return [
    textItem('wtp-title', { text: title, left: 24, top: 10, width: 940, height: 42, fill: HP.ink, fontSize: V_TYPE.title }),
    textItem('wtp-sub', { text: subtitle, left: 24, top: 58, width: 940, height: 26, fill: HP.inkDim, fontSize: V_TYPE.subtitle }),
  ]
}
