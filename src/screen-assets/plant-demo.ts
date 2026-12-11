/**
 * 水箱工艺演示画面（plant-demo）——仿真因果模型（physics.ts）的 2D 组态 **+ 3D 孪生投影**。
 *
 * 画面内容 = **注册图元实例 + binds**，页面代码零硬编 DOM/SVG：
 * - 工艺主线（两个设备图元，**id = devid**）：
 *   - ah-tank（`plant_tank` 水箱）：液位 h 0–100 绑 `plant_tank.level`；
 *   - ah-pump（`plant_pump` 泵）：运行位两档 + 状态色两档，绑 `plant_pump.pump_run`；
 * - 连线：**sys-line**（`type/tag='sys-line'`）——`plant_tank` 右侧 → `plant_pump` 左侧，
 *   端点由设备自己的 binfo 算出（`sideMid`/`route`，见 twin-demo），介质 = 'flow'（流体管）；
 * - 读数：三个 ah-value-block（液位 / 流量 / 设定值），数值分别绑 plant_tank.level /
 *   plant_pump.flow / plant_tank.setpoint；
 * - 状态：ah-status-badge（泵运行状态，state 绑 plant_pump.pump_run，0 停止 / 1 运行）；
 * - 操作：三个 ah-push-button（启泵 / 停泵 → plant_pump.pump_run；SP=90% → plant_tank.setpoint），
 *   命令走注册项自带的 click 模板（$rsiot.send(devid, tag, value)）；
 * - 面板：ah-panel-title（标题卡）+ text-vue 说明文本（因果链解释）。
 *
 * 孪生投影纪律（三条，违反任一条该图元即在 3D 断裂——对齐 src/screen-assets/twin-demo.ts）：
 * 1. **连线用 sys-line**：ah-pipe 是 DISPLAY_ONLY（classify 判 skip），进不了 3D；
 *    管线必须 type/tag='sys-line'，binfo 原点 = 第一个点（width/height 置 0），
 *    point_position 相对第一点，bind_anchors 两端绑到**已投影设备的 id**（= devid）。
 * 2. **设备图元 id = devid**：孪生视图 faultOf 靠 `${item.id}.__prio` 查活动告警，
 *    3D 铭牌/命令寻址也按 id 走——id 不是 devid 则告警与命令都对不上。
 * 3. **3D 铭牌走图元顶层 `twin3d.label`**（中文位号），不依赖宿主 labelOf。
 *    角色约定：level → `props.h.val`；run → `props.animation.val`（布尔两档 trig 写
 *    true/false，直写 1 不转）+ `props.fill.val` 两档互斥色。
 *
 * 仿真点位来源：src/mock-backend/realtime.ts 的 SIM_DEVICES —— **一个 devid = 一个物理对象**：
 * plant_tank（level / setpoint，可写 setpoint）与 plant_pump（pump_run / flow，可写 pump_run）。
 */
import type { IDoneJsonBindList, IExportDoneJson } from '@iotgit/hmi-core'
import type { ScreenDoc } from '../lib/screens'
import { bind, canvas, deviceBox, link, route, sideMid, svgItem, textItem, trig } from './twin-demo'

/** 仿真设备与点位（契约钉死的字段名：plant_tank.level / setpoint、plant_pump.pump_run / flow / mode） */
const DEV_TANK = 'plant_tank'
const DEV_PUMP = 'plant_pump'
const F_LEVEL = 'plant_tank.level'
const F_SETPOINT = 'plant_tank.setpoint'
const F_PUMP = 'plant_pump.pump_run'
const F_FLOW = 'plant_pump.flow'
/** 控制模式（只读派生位）：0=自动/1=手动——与 pump_run"泵实际状态"区分开 */
const F_MODE = 'plant_pump.mode'

/** 稳定 id（E2E 锚点：运行页 DOM id = 图元 id，见 hmi-core render-core 的 mt-dzr :id）。
 *  设备图元的 id 必须是 devid（孪生纪律 2）——不是 devid 的图元只能是非设备件。 */
const ID_TITLE = 'pd-title'
const ID_VB_LEVEL = 'pd-vb-level'
const ID_VB_FLOW = 'pd-vb-flow'
const ID_VB_SP = 'pd-vb-sp'
const ID_BADGE = 'pd-badge'
const ID_BADGE_MODE = 'pd-badge-mode'
const ID_BTN_RUN = 'pd-btn-run'
const ID_BTN_STOP = 'pd-btn-stop'
const ID_BTN_SP = 'pd-btn-sp'
const ID_BTN_AUTO = 'pd-btn-auto'
const ID_LINK = 'ln-tank-pump'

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
  // ---- 设备（id = devid；几何决定 3D 落地位置与连线端点） ----
  const devices: IExportDoneJson[] = [
    // 水箱：level 绑 h（0–100 原值）——3D 罐体液位；2D 液柱同源
    svgItem('ah-tank', DEV_TANK, {
      left: 140, top: 250, scale: 2.6,
      twin3d: { label: 'TK-101 水箱' },
      binds: [bind(DEV_TANK, F_LEVEL, 'props.h.val')],
    }),
    // 泵：运行位 → animation 布尔两档 + fill 两档；
    // yawDeg 180 让模型吸入口（+x）面向来水方向（罐在左、来水自左）
    svgItem('ah-pump', DEV_PUMP, {
      left: 520, top: 269, scale: 2, props: { animation: false, fill: '#8c8c8c' },
      twin3d: { yawDeg: 180, label: 'P-101 泵' },
      binds: pumpBinds(DEV_PUMP),
    }),
  ]

  // ---- 连线（sys-line）：端点全部由 sideMid()/route() 从设备 binfo 算出，无断头路 ----
  const links: IExportDoneJson[] = [
    link(ID_LINK, [DEV_TANK, 'rc'], [DEV_PUMP, 'lc'],
      route(sideMid(deviceBox(devices, DEV_TANK), 'rc'), sideMid(deviceBox(devices, DEV_PUMP), 'lc')),
      { medium: 'flow' }),
  ]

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

      // ── 工艺主线（设备图元 id = devid；3D 投影的 2 台设备） ─────────────
      ...devices,
      ...links,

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

      // ── 状态徽标：泵运行/停止（state 0–4 直写）+ 控制模式（自动/手动）─────────
      svgItem('ah-status-badge', ID_BADGE, {
        left: 880, top: 520,
        props: { label: '泵状态', texts: '停止,运行,故障,维护,离线', state: 0 },
        binds: [bind(ID_BADGE, F_PUMP, 'props.state.val')],
      }),
      // 控制模式：0=自动（PI 接管）/1=手动（泵位直通）。没有这个位，操作者看到"泵停了但水位
      // 还在降"会误以为模型坏了——实际是手动模式粘滞：写 pump_run 后 PI 不再接管，
      // 只能再写 setpoint（或点下面的「投入自动」）才回自动。
      svgItem('ah-status-badge', ID_BADGE_MODE, {
        left: 880, top: 570,
        props: { label: '控制模式', texts: '自动,手动', state: 0 },
        binds: [bind(ID_BADGE_MODE, F_MODE, 'props.state.val')],
      }),

      // ── 操作区：四个可写按钮（自带 click 模板 → $rsiot.send） ───────────
      svgItem('ah-push-button', ID_BTN_RUN, {
        left: 1130, top: 120, scale: 1.2,
        props: { fill: '#52c41a', label: '启泵', devid: DEV_PUMP, tag: 'pump_run', value: 1 },
      }),
      svgItem('ah-push-button', ID_BTN_STOP, {
        left: 1130, top: 240, scale: 1.2,
        props: { fill: '#8c8c8c', label: '停泵', devid: DEV_PUMP, tag: 'pump_run', value: 0 },
      }),
      svgItem('ah-push-button', ID_BTN_SP, {
        left: 1130, top: 360, scale: 1.2,
        props: { fill: '#1677ff', label: 'SP=90%', devid: DEV_TANK, tag: 'setpoint', value: 90 },
      }),
      // 「投入自动」：写 setpoint=50 → applyWrite(setpoint) 即切回 auto 并清 PI 积分。
      // 这是手动模式粘滞的显式出口（写 pump_run 进手动后，只有写 setpoint 能回自动）。
      svgItem('ah-push-button', ID_BTN_AUTO, {
        left: 1130, top: 480, scale: 1.2,
        props: { fill: '#faad14', label: '投入自动', devid: DEV_TANK, tag: 'setpoint', value: 50 },
      }),

      // ── 位号与说明（文字一律旁置文本图元：F16） ───────────────────────
      textItem('pd-txt-tank', { text: 'TK-101 水箱', left: 140, top: 420, width: 150, fontSize: 12 }),
      textItem('pd-txt-pump', { text: 'P-101 泵（运行位）', left: 505, top: 400, width: 190, fontSize: 12 }),
      textItem('pd-txt-note-1', {
        text: '因果链：命令 → 流量爬坡 → 水位积分 → 阈值告警（高限 ≥85% / 低限 ≤15%，连续越限 30s 才报）',
        left: 16, top: 600, width: 800, height: 26, fill: '#e8edf2', fontSize: 14,
      }),
      textItem('pd-txt-note-2', {
        text: '启泵 / 停泵 → plant_pump.pump_run（切手动，泵位直通）；SP=90% / 投入自动 → plant_tank.setpoint（切回自动 PID）',
        left: 16, top: 632, width: 800, height: 26, fill: '#e8edf2', fontSize: 13,
      }),
      // 手动模式粘滞 + 外排是"泵停水位仍降"的正解：泵停=进水断，但下游仍在取水（40 LPM）
      textItem('pd-txt-note-3', {
        text: '注意：手动停泵后下游仍在取水（40 LPM）→ 水位持续下降属正常；此时点「投入自动」交回 PID 才补得回来',
        left: 16, top: 664, width: 800, height: 26, fill: '#faad14', fontSize: 13,
      }),
      textItem('pd-txt-note-4', {
        text: '只读量：plant_tank.level（液位 %）· plant_pump.flow（流量 LPM）· plant_pump.mode（0 自动 / 1 手动）',
        left: 16, top: 696, width: 800, height: 26, fill: '#e8edf2', fontSize: 12,
      }),
    ],
    eventList: [],
    eventFlow: [],
  }
}
