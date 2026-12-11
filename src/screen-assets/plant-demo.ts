/**
 * 水箱工艺演示画面（plant-demo）——仿真设备 `plant` 的因果模型（physics.ts）的 2D 组态。
 *
 * 画面内容 = **注册图元实例 + binds**，页面代码零硬编 DOM/SVG：
 * - 工艺主线：ah-tank（罐，液位 h 0–100）+ ah-level-gauge（液位计）+ ah-pump（泵，运行位两档 +
 *   状态色两档）+ ah-pipe（管线，2D 专用）；
 * - 读数：三个 ah-value-block（液位 / 流量 / 设定值），数值绑 plant.level / plant.flow /
 *   plant.setpoint；
 * - 状态：ah-status-badge（泵运行状态，state 绑 plant.pump_run，0 停止 / 1 运行）；
 * - 操作：三个 ah-push-button（启泵 / 停泵 → plant.pump_run；SP=90% → plant.setpoint），
 *   命令走注册项自带的 click 模板（$rsiot.send(devid, tag, value)）；
 * - 面板：ah-panel-title（标题卡）+ text-vue 说明文本（因果链解释）。
 *
 * 组态依据（与既有画面同套路）：
 * - **保存态 props 是平面值**（Jr 导入契约：平面键 ⊆ 注册表键，多键导入即 i[r].val 抛错；
 *   缺键回落注册默认）——本文件用 twin-demo 的 svgItem（已按注册表铺平默认 props）。
 * - **bind_attr 恒为 `props.<name>.val`**，bind_id 恒为 `<devid>.<tag>`（plant.level 等）。
 * - 运行位两档**必须由 trig 写 true/false**（泵符号 CSS 只认 `use[animation="true"]`，
 *   直写 1 不会转）；同一 pel 上 animation 与 fill 两条 bind 各自收口一档（同 twin-demo 的
 *   pumpBinds：直写 bind_attr 先落原值，triggers 随后收口为最终两档）。
 * - 状态徽标 / 数值块是 vue 型图元：bind_attr 分别是 props.state.val / props.value.val。
 *
 * 点位来源：src/mock-backend/realtime.ts 的 SIM_DEVICES —— devid='plant'，
 * tags = level(%) / flow(LPM) / pump_run(0|1) / setpoint(%)；可写位白名单含
 * plant.pump_run 与 plant.setpoint（physics.ts 兑现因果：命令 → 流量爬坡 → 水位积分）。
 */
import type { IDoneJsonBindList } from '@iotgit/hmi-core'
import type { ScreenDoc } from '../lib/screens'
import { bind, canvas, svgItem, textItem, trig } from './twin-demo'

/** 仿真设备与四个点位（契约钉死的字段名：plant.level / flow / pump_run / setpoint） */
const DEV = 'plant'
const F_LEVEL = 'plant.level'
const F_FLOW = 'plant.flow'
const F_PUMP = 'plant.pump_run'
const F_SETPOINT = 'plant.setpoint'

/** 稳定 id（E2E 锚点：运行页 DOM id = 图元 id，见 hmi-core render-core 的 mt-dzr :id） */
const ID_TITLE = 'pd-title'
const ID_TANK = 'pd-tank'
const ID_GAUGE = 'pd-gauge'
const ID_PUMP = 'pd-pump'
const ID_PIPE_1 = 'pd-pipe-1'
const ID_PIPE_2 = 'pd-pipe-2'
const ID_VB_LEVEL = 'pd-vb-level'
const ID_VB_FLOW = 'pd-vb-flow'
const ID_VB_SP = 'pd-vb-sp'
const ID_BADGE = 'pd-badge'
const ID_BTN_RUN = 'pd-btn-run'
const ID_BTN_STOP = 'pd-btn-stop'
const ID_BTN_SP = 'pd-btn-sp'

/**
 * 泵的两条 bind：运行位（animation 布尔两档）+ 状态色（fill 两档）。
 * 触发规则用 '>' 0.5 / '<=' 0.5（pump_run 是 0/1 数值位），两档互斥收口。
 */
const pumpBinds = (pelId: string): IDoneJsonBindList[] => [
  bind(pelId, F_PUMP, 'props.animation.val', [
    trig(`${pelId}-run`, '>', 0.5, pelId, true, 'props.animation.val'),
    trig(`${pelId}-stop`, '<=', 0.5, pelId, false, 'props.animation.val'),
  ], '-anim'),
  bind(pelId, F_PUMP, 'props.fill.val', [
    trig(`${pelId}-fill-on`, '>', 0.5, pelId, '#52c41a'),
    trig(`${pelId}-fill-off`, '<=', 0.5, pelId, '#8c8c8c'),
  ], '-fill'),
]

/** 纯函数组态：水箱工艺演示画面（无随机、无副作用——快照可冻结）。 */
export function buildPlantDemoScreen(): ScreenDoc {
  return {
    name: '水箱工艺演示（plant 因果模型）',
    group: '仿真演示',
    ...canvas(1280, 800),
    json: [
      // ── 标题卡 ──────────────────────────────────────────────────────────
      svgItem('ah-panel-title', ID_TITLE, {
        left: 16, top: 12, width: 340, height: 72,
        props: { title: '水箱工艺演示（plant 因果模型）', subtitle: '实时读数 · 命令闭环', show_dot: true, dot_color: '#34c47a' },
      }),

      // ── 工艺主线：罐 → 液位计 → 管线 → 泵 → 出水管线 ───────────────────
      // 液位链（⑥/F18）：h 直写 props.h.val（0–100 原值）——2D 液柱与 3D 罐体同源
      svgItem('ah-tank', ID_TANK, {
        left: 100, top: 230, scale: 2.6,
        binds: [bind(ID_TANK, F_LEVEL, 'props.h.val')],
      }),
      svgItem('ah-level-gauge', ID_GAUGE, {
        left: 250, top: 245, scale: 2.2,
        binds: [bind(ID_GAUGE, F_LEVEL, 'props.h.val')],
      }),
      svgItem('ah-pipe', ID_PIPE_1, { left: 340, top: 300, props: { fill: '#5b6570' } }),
      svgItem('ah-pump', ID_PUMP, {
        left: 520, top: 260, scale: 2, props: { animation: false, fill: '#8c8c8c' },
        binds: pumpBinds(ID_PUMP),
      }),
      svgItem('ah-pipe', ID_PIPE_2, { left: 660, top: 300, props: { fill: '#5b6570' } }),

      // ── 读数区：三个值块（数值直写 props.value.val） ────────────────────
      svgItem('ah-value-block', ID_VB_LEVEL, {
        left: 880, top: 120,
        props: {
          label: '水箱液位', unit: '%', precision: 1, min: 0, max: 100,
          show_limits: true, ll: 5, l: 15, h: 85, hh: 95,
        },
        binds: [bind(ID_VB_LEVEL, F_LEVEL, 'props.value.val')],
      }),
      svgItem('ah-value-block', ID_VB_FLOW, {
        left: 880, top: 250,
        props: { label: '泵流量', unit: 'LPM', precision: 1, min: 0, max: 150 },
        binds: [bind(ID_VB_FLOW, F_FLOW, 'props.value.val')],
      }),
      svgItem('ah-value-block', ID_VB_SP, {
        left: 880, top: 380,
        props: { label: '水位设定', unit: '%', precision: 1, min: 0, max: 100 },
        binds: [bind(ID_VB_SP, F_SETPOINT, 'props.value.val')],
      }),

      // ── 状态徽标：泵运行/停止（state 0–4 直写） ─────────────────────────
      svgItem('ah-status-badge', ID_BADGE, {
        left: 880, top: 520,
        props: { label: '泵状态', texts: '停止,运行,故障,维护,离线', state: 0 },
        binds: [bind(ID_BADGE, F_PUMP, 'props.state.val')],
      }),

      // ── 操作区：三个可写按钮（自带 click 模板 → $rsiot.send） ───────────
      svgItem('ah-push-button', ID_BTN_RUN, {
        left: 1130, top: 120, scale: 1.2,
        props: { fill: '#52c41a', label: '启泵', devid: DEV, tag: 'pump_run', value: 1 },
      }),
      svgItem('ah-push-button', ID_BTN_STOP, {
        left: 1130, top: 240, scale: 1.2,
        props: { fill: '#8c8c8c', label: '停泵', devid: DEV, tag: 'pump_run', value: 0 },
      }),
      svgItem('ah-push-button', ID_BTN_SP, {
        left: 1130, top: 360, scale: 1.2,
        props: { fill: '#1677ff', label: 'SP=90%', devid: DEV, tag: 'setpoint', value: 90 },
      }),

      // ── 位号与说明（文字一律旁置文本图元：F16） ───────────────────────
      textItem('pd-txt-tank', { text: 'TK-101 水箱', left: 90, top: 400, width: 150, fontSize: 12 }),
      textItem('pd-txt-gauge', { text: 'LG-101 液位计', left: 250, top: 392, width: 140, fontSize: 12 }),
      textItem('pd-txt-pump', { text: 'P-101 泵（手动位）', left: 510, top: 392, width: 180, fontSize: 12 }),
      textItem('pd-txt-pipe2', { text: '出水 → 工艺下游', left: 660, top: 325, width: 170, fontSize: 12 }),
      textItem('pd-txt-note-1', {
        text: '因果链：命令 → 流量爬坡 → 水位积分 → 阈值告警（高限 ≥85% / 低限 ≤15%）',
        left: 16, top: 600, width: 790, height: 26, fill: '#e8edf2', fontSize: 14,
      }),
      textItem('pd-txt-note-2', {
        text: '可写交互：启泵 / 停泵 → plant.pump_run（手动直通）；SP=90% → plant.setpoint（切回自动 PID 控水位）',
        left: 16, top: 632, width: 790, height: 26, fontSize: 13,
      }),
      textItem('pd-txt-note-3', {
        text: '只读量：plant.level（液位 %）· plant.flow（泵流量 LPM）｜ 画面全部由注册图元实例 + 绑定组成',
        left: 16, top: 664, width: 790, height: 26, fontSize: 12,
      }),
    ],
    eventList: [],
    eventFlow: [],
  }
}
