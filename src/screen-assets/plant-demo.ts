/**
 * 净水工艺演示画面（plant-demo）——仿真因果模型（physics.ts Phase 3）的 2D 组态 **+ 3D 孪生投影**。
 *
 * 画面内容 = **注册图元实例 + binds**，页面代码零硬编 DOM/SVG：
 * - 工艺主线（**6 个位号，图元 id 保留位号作 3D 投影锚点**；数据与命令全部绑定到单设备
 *   因果模型 `plant_demo`，整条工艺链由同一份 Lua 推进）：
 *   TK-101 原水池（plant_tank，ah-tank）→ P-101 进水泵（plant_pump，ah-pump）→
 *   FIL-101 滤池（plant_filter，pi-filter）→ TK-102 清水池（plant_clear，ah-tank）→
 *   P-102 供水泵（plant_supply，ah-pump）；DOS-101 计量泵（plant_dose，pi-pump-metering）
 *   从下方接入 TK-102；
 * - 连线：5 条 **sys-line**（介质 flow）——tank→pump、pump→filter、filter→clear、clear→supply、
 *   dose→clear。端点全部由 `flushPort()` 从设备 binfo 算出，不写字面量坐标；
 * - 读数区（右侧 6 个 ah-value-block）：TK-101 液位 / TK-102 液位 / 余氯 / 过滤压差 /
 *   供水压力 / 需求流量；
 * - 状态徽标（3 个 ah-status-badge）：P-101 泵状态（plant_demo.pump_run）、P-101 控制模式
 *   （plant_demo.pump_mode）、P-102 控制模式（plant_demo.supply_mode）；
 * - 操作（7 个 ah-push-button，click 模板走 $rsiot.send）：启泵/停泵、投入自动、反洗/停止反洗、
 *   加药 70%、压力设定 3.5 bar；
 * - 面板：ah-panel-title + 四条说明文本。
 *
 * 孪生投影纪律（三条，违反任一条该图元即在 3D 断裂——对齐 src/screen-assets/twin-demo.ts）：
 * 1. **连线用 sys-line**：ah-pipe 是 DISPLAY_ONLY（classify 判 skip），进不了 3D；
 *    管线必须 type/tag='sys-line'，binfo 原点 = 第一个点（width/height 置 0），
 *    point_position 相对第一点，bind_anchors 两端绑到**已投影图元的 id**。
 * 2. **设备图元 id 保留工艺位号**（如 `plant_pump`）用于 3D 投影锚点 / 铭牌 / 连线；
 *    数据绑定前缀与 3D 操作面板命令取 `fields.run` 的 devid，本画面统一指向单设备
 *    `plant_demo`，因此图元 id 不必等于业务 devid。
 * 3. **3D 铭牌走图元顶层 `twin3d.label`**（中文位号），不依赖宿主 labelOf。
 *    角色约定：level → `props.h.val`；run → `props.animation.val`（布尔两档 trig 写
 *    true/false，直写 1 不转）+ `props.fill.val` 两档互斥色。
 *
 * 管线「视觉上连着设备」四条（2026-12-12 实测定型——内核端点规则没问题，是组态几何问题）：
 * 内核把管线端点落在设备**占地边界**上（project.ts `edge()`：x±hx / z±hz；朝向只看锚点
 * 相对中心的**方向**），所以：
 * A. **同线设备 midY 严格一致**：两端 z 不同时内核走「中点折扣」（planLink），管线中段在
 *    深度方向拐一个弯——错 6px 就是一条扭着的短管。位号文字另置，不靠挪设备让位。
 * B. **净间距 ≈ 设备宽度的 0.8 倍以上**：端点贴在占地边界不等于"看着连着"——设备间只留
 *    22~34px 时管线是短桩，3D 里读不出连接（首版就是这样被用户指出"未连接"）。
 * C. **2D 端点按符号内边距内缩**（`flushPort`/`GRAPHIC_INSET`）：sys-line 默认画到包围盒边，
 *    而符号图形比包围盒窄（ah-tank 罐体两侧各留 13%），2D 上两头露缝。内缩只影响 2D 像素；
 *    3D 端点只看方向，仍落在占地边界（罐体圆柱面），不受影响。
 * D. **侧向支管从设备正下方垂直接入，且支管设备的模型法兰要朝向管线**：加药线走 z 轴，
 *    计量泵（pi-pump-metering，模型 pump，轴线缺省沿 x）须 `yawDeg: 270` 把出口转到 −z，
 *    否则管线接在泵体侧面而不是法兰上；中心 x 必须与接入设备一致（差 12px 就是折线）。
 *
 * 仿真点位来源：单设备 `plant_demo`（simulator-v2 `examples/plant-demo.yaml` 与
 * hmi-studio-v2 `src/mock-backend/realtime.ts` 同形；六个位号只保留作图元/孪生投影 id）。
 */
import type { IDoneJsonBindList, IExportDoneJson } from '@iotgit/hmi-core'
import type { ScreenDoc } from '../lib/screens'
import { HP } from '../symbols/hp-hmi'
import { bind, canvas, link, sym, svgItem, textItem, trig } from './twin-demo'
import { DEMO_GROUP } from './demo-group'

type Side = 'lc' | 'rc' | 'tc' | 'bc'
type Box = { left: number; top: number; width: number; height: number }

/**
 * 2D 符号「图形」相对包围盒的内缩比例（**符号源码实测**，不是估的）：
 * - ah-tank：viewBox 48×64，罐体 rect x=7..41 / y=7..57（含 1.5 描边 → 6.25）→ 横向各 6.25/48≈13%
 * - ah-pump：viewBox 64×64，左右接管 rect x=2..62 → 各 2/64≈3%
 * - pi-filter：viewBox −1..49（宽 50），菱形接管到 1..47 → 各 2/50=4%
 * - pi-pump-metering：viewBox −1..49，接管只在**左右**（1..47），圆顶在 y=10 → 顶部内缩 11/50=22%
 *   （首版加药线画到包围盒顶边，离圆顶 20px——"竖管悬在半空"就是它）
 * `x` 用于左右两侧；`top`/`bottom` 缺省回落到 `x`。
 */
const GRAPHIC_INSET: Record<string, { x: number; top?: number; bottom?: number }> = {
  'ah-tank': { x: 6.25 / 48, top: 6.25 / 64, bottom: 6.25 / 64 },
  'ah-pump': { x: 2 / 64 },
  'pi-filter': { x: 2 / 50 },
  'pi-pump-metering': { x: 2 / 50, top: 11 / 50 },
}

/**
 * 2D 管线端点：取设备某边中点，再按该符号的图形内边距**向内缩**——线头落在符号图形的边缘
 * （罐体壁 / 接管端），而不是包围盒边。只改 2D 像素；3D 端点由内核按朝向落在占地边界。
 */
function flushPort(dev: IExportDoneJson, side: Side): [number, number] {
  const b = dev.binfo as Box
  const inset = GRAPHIC_INSET[String(dev.tag)] ?? { x: 0 }
  const cx = b.left + b.width / 2
  const cy = b.top + b.height / 2
  if (side === 'rc') return [b.left + b.width * (1 - inset.x), cy]
  if (side === 'lc') return [b.left + b.width * inset.x, cy]
  if (side === 'tc') return [cx, b.top + b.height * (inset.top ?? inset.x)]
  return [cx, b.top + b.height * (1 - (inset.bottom ?? inset.x))]
}

/** 工艺主线中线（y）：五台设备的 center-y 必须严格一致（纪律 A——3D 管线才是直线） */
const MID_Y = 200
/** 主线相邻设备净间距（px）：≈设备宽度的 0.8 倍（纪律 B） */
const LINE_GAP = 102
/** 主线起点 x */
const LINE_X0 = 24
/** 加药支管：TK-102 罐底图形 → 计量泵圆顶图形 的净距（px） */
const DOSE_GAP = 140
/** 设备位号文字的 top（设备正上方：设备顶 = MID_Y − 64，文字高 ~22） */
const LABEL_Y = 110
/** 读数列 x（主线终点 ≈1008 之后；宽 220 → 右缘 1260） */
const READOUT_X = 1040
/** 控制区（主线下方左侧）：按钮两行 + 徽标一列 */
const BTN_X0 = 24
const BTN_PITCH = 108
const BTN_ROW1_Y = 276
const BTN_ROW2_Y = 382
const BADGE_X = 480
const BADGE_Y0 = 276
const BADGE_PITCH = 36

/** 仿真设备与点位（契约钉死的字段名） */
// 图元 id 保留六个位号（连线 / 3D 投影锚点）；全部数据绑定与命令指向单设备因果模型 plant_demo.*：
// 整条「取水 → 过滤 → 消毒 → 供水」工艺状态由同一份 Lua 推进。
const DEV_TANK = 'plant_tank'
const DEV_PUMP = 'plant_pump'
const DEV_FILTER = 'plant_filter'
const DEV_CLEAR = 'plant_clear'
const DEV_DOSE = 'plant_dose'
const DEV_SUPPLY = 'plant_supply'
const CAUSAL = 'plant_demo'

const F_LEVEL = `${CAUSAL}.tank_level`
const F_PUMP = `${CAUSAL}.pump_run`
const F_PUMP_MODE = `${CAUSAL}.pump_mode`
const F_FILTER_DP = `${CAUSAL}.filter_dp`
const F_CLEAR_LEVEL = `${CAUSAL}.clear_level`
const F_CHLORINE = `${CAUSAL}.clear_chlorine`
const F_DOSE_SPEED = `${CAUSAL}.dose_speed`
const F_SUPPLY_PRESS = `${CAUSAL}.supply_pressure`
const F_SUPPLY_DEMAND = `${CAUSAL}.supply_demand`
const F_SUPPLY_SPEED = `${CAUSAL}.supply_speed`
const F_SUPPLY_MODE = `${CAUSAL}.supply_mode`

/** 稳定 id（E2E 锚点：运行页 DOM id = 图元 id） */
const ID_TITLE = 'pd-title'
const ID_VB_TK101 = 'pd-vb-tk101'
const ID_VB_TK102 = 'pd-vb-tk102'
const ID_VB_CHLORINE = 'pd-vb-chlorine'
const ID_VB_DP = 'pd-vb-dp'
const ID_VB_PRESS = 'pd-vb-press'
const ID_VB_DEMAND = 'pd-vb-demand'
const ID_BADGE_PUMP = 'pd-badge-pump'
const ID_BADGE_PUMP_MODE = 'pd-badge-pump-mode'
const ID_BADGE_SUPPLY_MODE = 'pd-badge-supply-mode'
const ID_BTN_RUN = 'pd-btn-run'
const ID_BTN_STOP = 'pd-btn-stop'
const ID_BTN_AUTO = 'pd-btn-auto'
const ID_BTN_BW_ON = 'pd-btn-bw-on'
const ID_BTN_BW_OFF = 'pd-btn-bw-off'
const ID_BTN_DOSE = 'pd-btn-dose'
const ID_BTN_SP = 'pd-btn-sp'

/**
 * 旋转机械（泵/计量泵）的 run 位两条 bind：animation 布尔两档 + fill 两档。
 * 触发规则用 '>' 0.5 / '<=' 0.5，两档互斥收口。计量泵没有 fill 属性（行业包图元），只喂 animation。
 */
const machineBinds = (pelId: string, field: string, withFill = true): IDoneJsonBindList[] => {
  const out: IDoneJsonBindList[] = [
    bind(pelId, field, 'props.animation.val', [
      trig(`${pelId}-run`, '>', 0.5, pelId, true, 'props.animation.val'),
      trig(`${pelId}-stop`, '<=', 0.5, pelId, false, 'props.animation.val'),
    ], '-anim'),
  ]
  if (withFill) {
    out.push(bind(pelId, field, 'props.fill.val', [
      trig(`${pelId}-fill-on`, '>', 0.5, pelId, HP.ok),
      trig(`${pelId}-fill-off`, '<=', 0.5, pelId, '#8c8c8c'),
    ], '-fill'))
  }
  return out
}

/** 纯函数组态：净水工艺演示画面（无随机、无副作用——快照可冻结）。 */
export function buildPlantDemoScreen(): ScreenDoc {
  // ---- 设备（id = devid；几何决定 3D 落地位置与连线端点） ----
  // 主线五台设备从左到右顺序排开：center-y 统一 = MID_Y（纪律 A）、净间距 = LINE_GAP（纪律 B）。
  // 位置由符号尺寸累加算出——换符号/改比例不用手调坐标，对齐与间距自动成立。
  const sizeOf = (symbolId: string, scale: number): { w: number; h: number } => {
    const s = sym(symbolId)
    return { w: Math.round((s.width ?? 64) * scale), h: Math.round((s.height ?? 64) * scale) }
  }
  let cursor = LINE_X0
  const nextLeft = (symbolId: string, scale: number): { left: number; top: number } => {
    const { w, h } = sizeOf(symbolId, scale)
    const pos = { left: cursor, top: MID_Y - h / 2 }
    cursor += w + LINE_GAP
    return pos
  }
  const posTank = nextLeft('ah-tank', 2)
  const posPump = nextLeft('ah-pump', 2)
  const posFilter = nextLeft('pi-filter', 2)
  const posClear = nextLeft('ah-tank', 2)
  const posSupply = nextLeft('ah-pump', 2)
  // 加药支管：计量泵正对 TK-102 中心（中心 x 必须一致，否则管线是折线——纪律 D）
  const doseSize = sizeOf('pi-pump-metering', 1.6)
  const clearSize = sizeOf('ah-tank', 2)
  const posDose = {
    left: posClear.left + clearSize.w / 2 - doseSize.w / 2,
    top: MID_Y + clearSize.h / 2 + DOSE_GAP,
  }

  const devices: IExportDoneJson[] = [
    // 原水池：level 绑 h（0–100 原值）——3D 罐体液位；2D 液柱同源
    svgItem('ah-tank', DEV_TANK, {
      ...posTank, scale: 2,
      twin3d: { label: 'TK-101 原水池' },
      binds: [bind(CAUSAL, F_LEVEL, 'props.h.val')],
    }),
    // 进水泵：运行位 → animation 布尔两档 + fill 两档；
    // yawDeg 180 让模型吸入口（+x）面向来水方向（罐在左、来水自左）
    svgItem('ah-pump', DEV_PUMP, {
      ...posPump, scale: 2, props: { animation: false, fill: '#8c8c8c' },
      twin3d: { yawDeg: 180, label: 'P-101 进水泵' },
      binds: machineBinds(DEV_PUMP, F_PUMP),
    }),
    // 滤池：行业包 pi-filter（classify → tank/vessel），纯设备本体——
    // 压差/出水是"读数"而非液位，不绑 h（罐体不显示假液位），读数走右侧值块
    svgItem('pi-filter', DEV_FILTER, {
      ...posFilter, scale: 2,
      twin3d: { label: 'FIL-101 滤池' },
    }),
    // 清水池：液位绑 h
    svgItem('ah-tank', DEV_CLEAR, {
      ...posClear, scale: 2,
      twin3d: { label: 'TK-102 清水池' },
      binds: [bind(CAUSAL, F_CLEAR_LEVEL, 'props.h.val')],
    }),
    // 供水泵：速度 > 0 即"在转"——run 位由写速反馈驱动，fill 同源
    svgItem('ah-pump', DEV_SUPPLY, {
      ...posSupply, scale: 2, props: { animation: false, fill: '#8c8c8c' },
      twin3d: { yawDeg: 180, label: 'P-102 供水泵' },
      binds: machineBinds(DEV_SUPPLY, F_SUPPLY_SPEED),
    }),
    // 计量泵：从正下方接入清水池。模型（pump，轴线缺省沿 x）转 270° 让出口朝 −z（朝清水池），
    // z 向的加药管线才接在它的法兰上而不是泵体侧面（纪律 D）。
    // 加药速度 > 0 即运行（行业包图元无 fill 属性，触发链只喂 3D 运行位——与阀类同一约定）
    svgItem('pi-pump-metering', DEV_DOSE, {
      ...posDose, scale: 1.6,
      twin3d: { yawDeg: 270, label: 'DOS-101 计量泵' },
      binds: machineBinds(DEV_DOSE, F_DOSE_SPEED, false),
    }),
  ]

  // ---- 连线（sys-line）：端点由 flushPort() 从设备 binfo 算出（图形内边距内缩，纪律 C）----
  // 主线四条 + 加药支管一条，全部是**两点直线**（同 midY / 同 center-x）——没有折线。
  const dev = (id: string): IExportDoneJson => {
    const d = devices.find((x) => x.id === id)
    if (!d) throw new Error(`plant-demo: 连线端点 ${id} 不是本画面的设备`)
    return d
  }
  const links: IExportDoneJson[] = [
    link('ln-tank-pump', [DEV_TANK, 'rc'], [DEV_PUMP, 'lc'], [flushPort(dev(DEV_TANK), 'rc'), flushPort(dev(DEV_PUMP), 'lc')], { medium: 'flow' }),
    link('ln-pump-filter', [DEV_PUMP, 'rc'], [DEV_FILTER, 'lc'], [flushPort(dev(DEV_PUMP), 'rc'), flushPort(dev(DEV_FILTER), 'lc')], { medium: 'flow' }),
    link('ln-filter-clear', [DEV_FILTER, 'rc'], [DEV_CLEAR, 'lc'], [flushPort(dev(DEV_FILTER), 'rc'), flushPort(dev(DEV_CLEAR), 'lc')], { medium: 'flow' }),
    link('ln-clear-supply', [DEV_CLEAR, 'rc'], [DEV_SUPPLY, 'lc'], [flushPort(dev(DEV_CLEAR), 'rc'), flushPort(dev(DEV_SUPPLY), 'lc')], { medium: 'flow' }),
    // 加药支管：计量泵圆顶 → 清水池罐底，垂直直线（中心 x 对齐）
    link('ln-dose-clear', [DEV_DOSE, 'tc'], [DEV_CLEAR, 'bc'], [flushPort(dev(DEV_DOSE), 'tc'), flushPort(dev(DEV_CLEAR), 'bc')], { medium: 'flow' }),
  ]

  /** 读数区专用（6 块同一列，纵向堆叠；x = READOUT_X，在主线终点之后，不与工艺区相交） */
  const readout = (id: string, left: number, top: number, label: string, unit: string, precision: number,
    min: number, max: number, field: string, limits?: { ll: number; l: number; h: number; hh: number }) =>
    svgItem('ah-value-block', id, {
      left, top,
      props: {
        label, unit, precision, min, max,
        ...(limits ? { show_limits: true, ...limits } : {}),
      },
      binds: [bind(id, field, 'props.value.val')],
    })

  return {
    name: '净水工艺演示（plant 因果模型）',
    group: DEMO_GROUP,
    ...canvas(1280, 800),
    json: [
      // ── 标题卡 ──────────────────────────────────────────────────────────
      svgItem('ah-panel-title', ID_TITLE, {
        left: 16, top: 12, width: 340, height: 72,
        props: { title: '净水工艺演示（plant 因果模型）', subtitle: '过滤 → 清水 → 供水 · 命令闭环', show_dot: true, dot_color: '#34c47a' },
      }),

      // ── 工艺主线（6 台设备 id = devid；3D 投影的 6 台设备） ─────────────
      ...devices,
      ...links,

      // ── 位号（旁置文本图元：设备 id 归 devid，文字不进 3D）──────────────
      // 统一放设备**正上方**：主线下方要留给徽标/按钮，且加药立管从 TK-102 罐底垂直下行
      // （位号放下方会被立管穿过——首版不得不把 TK-102 位号挪开，是让位让出来的将就）。
      textItem('pd-txt-tk101', { text: 'TK-101 原水池', left: posTank.left, top: LABEL_Y, width: clearSize.w, fontSize: 12 }),
      textItem('pd-txt-pump', { text: 'P-101 进水泵', left: posPump.left, top: LABEL_Y, width: sizeOf('ah-pump', 2).w, fontSize: 12 }),
      textItem('pd-txt-filter', { text: 'FIL-101 滤池', left: posFilter.left, top: LABEL_Y, width: sizeOf('pi-filter', 2).w, fontSize: 12 }),
      textItem('pd-txt-clear', { text: 'TK-102 清水池', left: posClear.left, top: LABEL_Y, width: clearSize.w, fontSize: 12 }),
      textItem('pd-txt-supply', { text: 'P-102 供水泵', left: posSupply.left, top: LABEL_Y, width: sizeOf('ah-pump', 2).w, fontSize: 12 }),
      // 计量泵位号在它下方（上方是立管）
      textItem('pd-txt-dose', { text: 'DOS-101 计量泵', left: posDose.left, top: posDose.top + doseSize.h + 6, width: doseSize.w, fontSize: 12 }),

      // ── 读数区：六个值块（数值直写 props.value.val） ────────────────────
      readout(ID_VB_TK101, READOUT_X, 20, 'TK-101 液位', '%', 1, 0, 100, F_LEVEL, { ll: 5, l: 15, h: 85, hh: 95 }),
      readout(ID_VB_TK102, READOUT_X, 132, 'TK-102 液位', '%', 1, 0, 100, F_CLEAR_LEVEL, { ll: 10, l: 20, h: 90, hh: 95 }),
      readout(ID_VB_CHLORINE, READOUT_X, 244, '余氯', 'mg/L', 2, 0, 2, F_CHLORINE),
      readout(ID_VB_DP, READOUT_X, 356, '过滤压差', 'kPa', 1, 0, 120, F_FILTER_DP),
      readout(ID_VB_PRESS, READOUT_X, 468, '供水压力', 'bar', 2, 0, 6, F_SUPPLY_PRESS),
      readout(ID_VB_DEMAND, READOUT_X, 580, '需求流量', 'LPM', 1, 0, 100, F_SUPPLY_DEMAND),

      // ── 状态徽标：P-101 泵状态 / P-101 模式 / P-102 模式（主线下方、按钮右侧一列）────
      svgItem('ah-status-badge', ID_BADGE_PUMP, {
        left: BADGE_X, top: BADGE_Y0,
        props: { label: 'P-101 泵状态', texts: '停止,运行,故障,维护,离线', state: 0 },
        binds: [bind(ID_BADGE_PUMP, F_PUMP, 'props.state.val')],
      }),
      // 注意：ah-status-badge 的 texts 少于 5 段会回落默认五词表（组件契约：按 state 0-4 取词），
      // 所以模式徽标补足到 5 段——实际只有 state 0/1（自动/手动）可达。
      svgItem('ah-status-badge', ID_BADGE_PUMP_MODE, {
        left: BADGE_X, top: BADGE_Y0 + BADGE_PITCH,
        props: { label: 'P-101 模式', texts: '自动,手动,故障,维护,离线', state: 0 },
        binds: [bind(ID_BADGE_PUMP_MODE, F_PUMP_MODE, 'props.state.val')],
      }),
      svgItem('ah-status-badge', ID_BADGE_SUPPLY_MODE, {
        left: BADGE_X, top: BADGE_Y0 + BADGE_PITCH * 2,
        props: { label: 'P-102 模式', texts: '自动,手动,故障,维护,离线', state: 0 },
        binds: [bind(ID_BADGE_SUPPLY_MODE, F_SUPPLY_MODE, 'props.state.val')],
      }),

      // ── 操作区：七个可写按钮（自带 click 模板 → $rsiot.send）——主线下方两行 ──
      svgItem('ah-push-button', ID_BTN_RUN, {
        left: BTN_X0, top: BTN_ROW1_Y, scale: 1.2,
        props: { fill: '#52c41a', label: '启泵', devid: CAUSAL, tag: 'pump_run', value: 1 },
      }),
      svgItem('ah-push-button', ID_BTN_STOP, {
        left: BTN_X0 + BTN_PITCH, top: BTN_ROW1_Y, scale: 1.2,
        props: { fill: '#8c8c8c', label: '停泵', devid: CAUSAL, tag: 'pump_run', value: 0 },
      }),
      svgItem('ah-push-button', ID_BTN_AUTO, {
        left: BTN_X0 + BTN_PITCH * 2, top: BTN_ROW1_Y, scale: 1.2,
        props: { fill: '#faad14', label: '投入自动', devid: CAUSAL, tag: 'tank_setpoint', value: 50 },
      }),
      svgItem('ah-push-button', ID_BTN_BW_ON, {
        left: BTN_X0 + BTN_PITCH * 3, top: BTN_ROW1_Y, scale: 1.2,
        props: { fill: '#1677ff', label: '反洗', devid: CAUSAL, tag: 'filter_backwash', value: 1 },
      }),
      svgItem('ah-push-button', ID_BTN_BW_OFF, {
        left: BTN_X0, top: BTN_ROW2_Y, scale: 1.2,
        props: { fill: '#8c8c8c', label: '停止反洗', devid: CAUSAL, tag: 'filter_backwash', value: 0 },
      }),
      svgItem('ah-push-button', ID_BTN_DOSE, {
        left: BTN_X0 + BTN_PITCH, top: BTN_ROW2_Y, scale: 1.2,
        props: { fill: '#1677ff', label: '加药 70%', devid: CAUSAL, tag: 'dose_speed', value: 70 },
      }),
      svgItem('ah-push-button', ID_BTN_SP, {
        left: BTN_X0 + BTN_PITCH * 2, top: BTN_ROW2_Y, scale: 1.2,
        props: { fill: '#1677ff', label: '压力 3.5', devid: CAUSAL, tag: 'supply_setpoint', value: 3.5 },
      }),

      // ── 说明（文字一律旁置文本图元：F16） ─────────────────────────────
      textItem('pd-note-1', {
        text: '工艺链：TK-101 → P-101 → FIL-101 滤池 → TK-102 清水池 → P-102 供水；DOS-101 计量泵向清水池加药',
        left: 16, top: 620, width: 1000, height: 24, fill: HP.ink, fontSize: 13,
      }),
      textItem('pd-note-2', {
        text: '可写：pump_run（P-101 泵位）/ tank_setpoint（回 auto）/ filter_backwash / dose_speed / supply_setpoint（回 auto）',
        left: 16, top: 648, width: 1000, height: 24, fill: HP.ink, fontSize: 13,
      }),
      textItem('pd-note-3', {
        text: '注意手动粘滞：写泵位或供水速度即进手动（泵/泵速度不再由 PI 接管），再写设定值才回自动',
        left: 16, top: 676, width: 1000, height: 24, fill: HP.stale, fontSize: 13,
      }),
      textItem('pd-note-4', {
        text: '读数口径：滤池压差 ≥70 kPa 请反洗；余氯目标 = 加药量/滤池出水（mg/L）；需求流量为昼夜曲线',
        left: 16, top: 704, width: 1000, height: 24, fill: HP.ink, fontSize: 12,
      }),
    ],
    eventList: [],
    eventFlow: [],
  }
}
