/**
 * 因果工艺模型（mock-backend 物理引擎 Phase 1）：水箱 / 泵 / PID 三件。
 *
 * 与 realtime.ts 的解析曲线（值 = f(t, field)）互补：这里是**有状态的因果模型**——
 * 值 = f(初态, 命令序列, dt 积分)。命令写泵/设定，水位是被"作用"出来的，不是查表查出来的，
 * 所以能演示真正的闭环因果（下发 → 流量爬坡 → 液位响应），这是解析式给不了的手感。
 *
 * 纯 TS 零 IO：不 import 目录/时钟/随机数。确定性 = 固定初态 + 无 Math.random +
 * tick 只消费调用方传入的真实 dt（server.ts 的 SSE 拍用 Date.now 差值；同 dt 序列同轨迹）。
 *
 * 模型（一阶惯性 + 积分对象，解析式风格）：
 * - 泵：布尔执行器，开 → 流量按一阶惯性向满流量爬坡（tau 3 s），关 → 同法衰减；
 * - 水箱：dLevel/dt = (flow - 恒定外排) / 60 / 每百分比水量，夹 0–100；
 * - PID：auto 模式下 PI（Kp + Ki，条件积分抗饱和）算占空比，经 10 s PWM 周期驱动布尔泵，
 *   把水位维持到 setpoint 附近（布尔执行器的连续调节）；写 pump_run = 手动模式直通。
 *
 * 模式语义（Phase 1，字段面只有四个，不另设 auto 位）：
 * - 写 `plant_pump.pump_run` → 手动：泵位跟随写入值；
 * - 写 `plant_tank.setpoint` → auto：PI 重新接管（积分清零防切换颠簸）。初态即 auto。
 *
 * Phase 3（净水工艺线，2026-12-11）：在水箱/泵下游接上**过滤 → 清水池 → 供水**，并挂加药泵。
 * 与 Phase 1/2 **并存于同一实例**、纯函数式状态，四段因果：
 * - FIL-101 滤池：进水 = TK-101 既有外排（恒定 40 LPM），压差 dp 随过水量累积（**含演示时间加速**）、
 *   水头损失让出水流量随堵塞下降；反洗（可写）→ 出水归零、dp 回落；
 * - TK-102 清水池：液位按 (滤池出水 − 供水流量) 积分（同一 8 L/% 换算）；余氯 = 加药浓度经
 *   CSTR 一阶滞后（tau 30 s）+ 停留时间衰减（**含演示时间加速**）；
 * - DOS-101 加药泵：dose_speed（可写 %）→ 投加流量读数，并决定余氯目标浓度；
 * - P-102 供水泵 + 管网：昼夜需求曲线（复用光伏当日秒时钟）→ 供水流量/压力，泵功率按相似律
 *   ∝ speed³、当日电量积分；auto 模式 PI 恒压（写 speed 进手动，写 setpoint 切回自动）。
 * 演示时间加速只作用于"滤池堵塞/余氯衰减"这两类现场小时~天级的慢过程——**加速演示，不是假造**：
 * 1 仿真分钟 = 1 秒，公式与量纲仍是现场量（DEMO_TIME_SCALE）。泵/水位/压力这些秒级过程不加速。
 *
 * Phase 2（光伏因果链）：与水箱**并存于同一实例**、互不反馈。外部驱动 = 板面辐照 irr(当日秒)
 * ——确定性昼夜余弦钟形（日出 06:00 / 日落 18:00、正午 1000 W/m²、夜间 0）。物理链按
 * 真实并网光伏系统展开：
 *   irr → 组件温度（环境 + 25×irr/1000）→ 晶硅温度系数 −0.35%/°C
 *   → 8 台组串逆变器 DC（925/8 kWp 均分）→ 逆变器效率 97.5% + 115 kW AC 削波
 *   → 交流汇总 → 厂用电 4 kW → 电池充放（12/10 kW、61 kWh、SOC 10–95%）
 *   → 并网交换（余电上网 / 不足购电）。
 * 逐机 DC/AC/电压/电流/温度/今日电量，电池 SOC/电压/电流/BMS 温度/SoH/三相输出，
 * 以及今日交流电量、上网电量、日累计 PR 都是同一组状态的派生量。今日累计在构造时按
 * 06:00 到当前时刻回填（重启后 KPI 不会从 0 开始），跨零点归零；SOC 跨零点保持。
 * 当日秒相位缺省取构造时的墙钟（与 server 的 Date.now 同基准），测试用
 * `pvStartDaySec` 注入固定时刻。
 *
 * Phase 4（voltrus 四个垂直场景因果模型，2026-12-28）：实例内部再持有一个 `createVerticalPhysics()`
 * （physics-verticals.ts：genset_model / meters_model / vsd_model / packaging_model，四个独立子模型）。
 * tick 同步推进、read 在既有分支都 miss 时兜底转发、`modeledFields()` 追加其字段全名（realtime.valueAt
 * 据此优先读模型）、reset 同步；applyWrite 既有字段不匹配时再试它（当前全只读 → false）。
 *
 * Phase 5（voltrus WTP 水厂工艺因果模型，2026-12-28）：同一实例再持有一个 `createWtpPhysics()`
 * （physics-wtp.ts：逐行移植上游 plant-sim.py 的 `class Plant`，**47 个 `wtp.*` 工艺点**，含 14 个
 * run/位置位 + 1 个氯设定值可写）。接入方式与 Phase 4 同款：tick 末尾同步推进、read 在 Phase 4 之后
 * 兜底转发、`modeledFields()` 追加在 vertical 段之后、reset 同步；applyWrite 既有字段（含 vertical）
 * 不匹配时再试它（命中 15 个可写位 → true）。字段目录单源于 `screen-assets/wtp-catalog.ts`。
 */

import { createVerticalPhysics } from './physics-verticals'
import { createWtpPhysics } from './physics-wtp'

/** 模型可调参数（缺省值即演示剧本；测试与 e2e 都按缺省断言方向/幅度，不钉绝对值） */
export interface PlantPhysicsOptions {
  /** 泵满流量（LPM） */
  maxFlowLpm?: number
  /** 恒定外排/用水流量（LPM）——泵停时水位下降的来源 */
  drainLpm?: number
  /** 流量爬坡一阶惯性时间常数（s） */
  flowTauSec?: number
  /** 每百分比水位对应水量（L）——水箱尺寸，决定积分快慢 */
  litersPerPercent?: number
  /** 初值水位（%） */
  initialLevel?: number
  /** 初值设定水位（%） */
  initialSetpoint?: number
  /** 光伏：起始当日秒（0–86399，当地零点起算；缺省 = 构造时的墙钟当日秒）——测试固定时刻用 */
  pvStartDaySec?: number
  /** 光伏：初值 SOC（%） */
  pvInitialSoc?: number
}

export interface PlantPhysics {
  /** 推进一个真实 dt（秒）；dt ≤ 0 忽略，> 30 s 截断（长暂停后不跳大步） */
  tick(dtSec: number): void
  /** 命令写入（field 见 modeledFields）；成功 true，未建模字段 false */
  applyWrite(field: string, value: number): boolean
  /** 当前值（未建模字段 undefined；已按目录 dec 舍入） */
  read(field: string): number | undefined
  /** 建模字段清单（realtime.valueAt 按它优先读绑定实例） */
  modeledFields(): string[]
  /** 光伏模型的建模字段（Phase 2；realtime.valueAt 的第二优先级，与水箱字段并存于同一实例） */
  modeledPvFields(): string[]
  /** 回固定初态 */
  reset(): void
}

/**
 * 模型字段名（**一个 devid = 一个物理对象**：孪生纪律要求设备图元 id = devid，
 * 一个 devid 承载两个设备会让 3D 铭牌/告警归属错位）。
 * - plant_tank（原水池）：level（液位 %）、setpoint（水位设定 %）
 * - plant_pump（进水泵）：pump_run（运行位 0/1）、flow（流量 LPM）、power_kw / energy_kwh（能耗）
 * 因果链跨 devid：命令写 plant_pump.pump_run（手动直通）/ plant_tank.setpoint（切回 auto PI），
 * pump 产出 flow，tank 按 (flow − 外排) 积分水位；外排即 FIL-101 进水，后续见 Phase 3 字段组。
 */
const F_LEVEL = 'plant_tank.level'
const F_FLOW = 'plant_pump.flow'
const F_PUMP = 'plant_pump.pump_run'
const F_SET = 'plant_tank.setpoint'
/** 控制模式（只读派生位，2026-12 审查 R2/R3）：0 = auto（PI 接管）、1 = 手动（泵位直通）。
 *  存在的理由：`pump_run` 是"泵实际状态"（auto 下随 PWM 每 10 s 通断），拿它判断"是否处于手动"
 *  是错的；手动模式又粘滞（写 pump_run 后 PI 不再接管，只能再写 setpoint 才回 auto）——
 *  没有这个位，操作者无法知道自己在哪个模式，也就无法理解"泵停了水位为什么还在降"。 */
const F_MODE = 'plant_pump.mode'
const MODELED = [F_LEVEL, F_FLOW, F_PUMP, F_SET, F_MODE] as const

/** 光伏模型字段名（devid = pv_model，realtime.ts SIM_DEVICES 单源于 iot-catalog） */
const PV_INVERTERS = 8
const PV_PREFIX = 'pv_model.'
const pvTag = (tag: string): string => `${PV_PREFIX}${tag}`

const F_IRR = pvTag('irradiance')
const F_AMB = pvTag('ambient')
const F_CELL = pvTag('cell_temp')
const F_DCT = pvTag('dc_total_kw')
const F_ACT = pvTag('ac_total_kw')
const F_STATION = pvTag('station_kw')
const F_GRID = pvTag('grid_kw')
const F_IMPORT = pvTag('grid_import_kw')
const F_AUX = pvTag('aux_kw')
const F_PVTOTAL = pvTag('pv_total_kw')
const F_PEN = pvTag('energy_today')
const F_PEXPORT = pvTag('energy_export')
const F_PR = pvTag('pr')
const F_GV = pvTag('grid_v')
const F_GHZ = pvTag('grid_hz')
const F_PSOC = pvTag('soc')
const F_BATW = pvTag('battery_power_w')
const F_BATV = pvTag('battery_v')
const F_BATI = pvTag('battery_i')
const F_BMST = pvTag('bms_temp')
const F_SOH = pvTag('soh')
const F_BATSTATE = pvTag('bat_state')
const F_OUT1 = pvTag('out_p1')
const F_OUT2 = pvTag('out_p2')
const F_OUT3 = pvTag('out_p3')
const F_VEBUS = pvTag('vebus_state')
const F_ACTIVEIN = pvTag('active_in')
const F_ESSON = pvTag('ess_online')

const PV_INVERTER_FIELDS = [
  'kw', 'dc_kw', 'energy_today', 'vdc', 'idc', 'vac', 'temp', 'load_status', 'fault',
] as const
const PV_MODELED: string[] = [
  F_IRR, F_AMB, F_CELL, F_DCT, F_ACT, F_STATION, F_GRID, F_IMPORT, F_AUX, F_PVTOTAL,
  F_PEN, F_PEXPORT, F_PR, F_GV, F_GHZ,
  ...Array.from({ length: PV_INVERTERS }, (_, i) =>
    PV_INVERTER_FIELDS.map((tag) => pvTag(`inv${i + 1}_${tag}`))).flat(),
  F_PSOC, F_BATW, F_BATV, F_BATI, F_BMST, F_SOH, F_BATSTATE,
  F_OUT1, F_OUT2, F_OUT3, F_VEBUS, F_ACTIVEIN, F_ESSON,
]

// ── Phase 3 净水工艺线字段（一个 devid = 一个物理对象：滤池/清水池/加药泵/供水泵各一个）──
const F_FILTER_DP = 'plant_filter.dp'
const F_FILTER_FLOW = 'plant_filter.flow'
const F_FILTER_TP = 'plant_filter.throughput_kl'
const F_FILTER_BW = 'plant_filter.backwash'
const F_CLEAR_LEVEL = 'plant_clear.level'
const F_CHLORINE = 'plant_clear.chlorine'
const F_DOSE_SPEED = 'plant_dose.dose_speed'
const F_DOSE_FLOW = 'plant_dose.dose_flow'
const F_SUP_SPEED = 'plant_supply.speed'
const F_SUP_SET = 'plant_supply.setpoint'
const F_SUP_MODE = 'plant_supply.mode'
const F_SUP_PRESS = 'plant_supply.pressure'
const F_SUP_FLOW = 'plant_supply.flow'
const F_SUP_DEMAND = 'plant_supply.demand'
const F_SUP_PKW = 'plant_supply.power_kw'
const F_SUP_EKWH = 'plant_supply.energy_kwh'
/** 进水泵（P-101）的派生/累计量：运行时 2.2 kW，当日电量积分 */
const F_PUMP_PKW = 'plant_pump.power_kw'
const F_PUMP_EKWH = 'plant_pump.energy_kwh'
const PROCESS_MODELED = [
  F_FILTER_DP, F_FILTER_FLOW, F_FILTER_TP, F_FILTER_BW,
  F_CLEAR_LEVEL, F_CHLORINE,
  F_DOSE_SPEED, F_DOSE_FLOW,
  F_SUP_SPEED, F_SUP_SET, F_SUP_MODE, F_SUP_PRESS, F_SUP_FLOW, F_SUP_DEMAND, F_SUP_PKW, F_SUP_EKWH,
  F_PUMP_PKW, F_PUMP_EKWH,
] as const

/** PI + PWM 缺省参数：Kp 使 5% 偏差即饱和（快速趋近），Ki 消 P 残差（稳态贴设定） */
const MAX_FLOW = 120
const DRAIN = 40
const FLOW_TAU = 3
const L_PER_PERCENT = 8
const KP = 0.2
const KI = 0.01
const INTEGRAL_LIMIT = 120 // ×KI = 1.2 > 1：积分不会顶满饱和输出
const PWM_PERIOD = 10
const DT_CAP = 30

// ── 光伏缺省参数（量纲对齐 iot-catalog PV_MODEL_DEVICE：925 kWp、8×115 kW AC、61 kWh） ──
const PV_CAPACITY_KWP = 925 // 直流装机
const PV_INVERTER_AC_KW = 115 // 单台 AC 额定（削波上限）
const PV_DC_PER_INV_KWP = PV_CAPACITY_KWP / PV_INVERTERS
const PV_INVERTER_EFF = 0.975 // DC→AC 效率（97.5%，落在行业 97–99% 区间）
const PV_TEMP_COEFF = -0.0035 // 晶硅组件温度系数 −0.35%/°C
const PV_IRR_CUTOFF = 50 // W/m²——弱辐照不出力
const PV_NOON_IRR = 1000 // 正午峰值辐照（W/m²）
const PV_AUX_KW = 4 // 厂用电（夜间由储能放电顶上）
const PV_CHARGE_KW = 12 // 储能最大充电功率（白天余量大于此值时封顶——缺省参数下会起作用）
const PV_DISCHARGE_KW = 10 // 储能最大放电功率（是**上限**不是目标：缺省厂用电 4 kW < 10，永不封顶）
const ESS_KWH = 61 // 储能容量
const SOC_MIN = 10
const SOC_MAX = 95
const SOC_INIT = 60
const DAY_SEC = 86400
const NOON_SEC = 43200

// ── Phase 3 净水工艺线缺省参数 ───────────────────────────────────────────────
/**
 * 演示时间加速：1 仿真分钟 = 1 秒。**只作用于**滤池堵塞（dp 累积）与余氯衰减（停留时间衰减）
 * 两类真实现场小时~天级的慢过程——否则演示画面里五分钟看不到压差爬、余氯变。
 * 这是"把慢过程放快"，不是改数值：公式、量纲、常数仍是现场量（kL / kPa / mg/L / bar）。
 */
export const DEMO_TIME_SCALE = 60
/** 滤池干净压差（kPa）——反洗下限，也是 dp 的初值 */
const DP_CLEAN = 15
/** 滤池压差上限（kPa）——堵死封顶，防止长时间无人反洗把数值积到离谱 */
const DP_MAX = 120
/** dp 累积系数：40 LPM × DP_K × DEMO_TIME_SCALE = 0.25 kPa/s（约 5 min 到 70 kPa） */
const DP_RATE_PER_LPM = 0.25 / (DRAIN * DEMO_TIME_SCALE)
/** 反洗回压速率（kPa/s，**不加速**——反洗是操作动作，速度就是现场 2 kPa/s 量级） */
const DP_BACKWASH_RATE = 2.0
/** 水头损失跨度：dp 每高 200 kPa 出水系数降 1（夹下限 0.6） */
const HEAD_LOSS_SPAN = 200
/** 水头损失系数下限（堵塞最坏也只降到六成流量） */
const HEAD_LOSS_FLOOR = 0.6
/** 清水池液位初值（%） */
const CLEAR_LEVEL_INIT = 50
/** 清水池每 1% 液位对应水量（L）。与 TK-101 的 8 L/% 分开：清水池是 2500 L（30 m³ 级小型水厂的
 *  清水池量级），作用就是**缓冲日峰**（峰 46.4 LPM 时滤池只出 24~40）——池子太小会在高峰 30 分钟内抽干，
 *  失去缓冲意义。8 L/% 时 800 L 不够；25 L/% → 2500 L，峰段 30 分钟只掉 ~27%。 */
const CLEAR_L_PER_PCT = 25
/** 余氯初值（mg/L） */
const CHLORINE_INIT = 0.4
/** 余氯 CSTR 一阶滞后时间常数（s） */
const TAU_C = 30
/** 余氯衰减半衰期（h）：城市管网余氯典型 2~4 h，取 2。演示加速只放大时间，不改稳态关系式 */
const CHLORINE_HALFLIFE_H = 2
/** 每仿真秒的衰减速率 k：ln2/(2×3600) × DEMO_TIME_SCALE ≈ 5.8e-3 /s（kτ ≈ 0.17） */
const CHLORINE_DECAY_PER_SEC = (Math.LN2 / (CHLORINE_HALFLIFE_H * 3600)) * DEMO_TIME_SCALE
/** 加药泵满速投加量（mg/min）。取 40 而非 30 的理由（**可测性**）：
 *  余氯 = Cin/(1+kτ)，Cin = 投加量/滤池出水；要让 `chlorine.hi`(≥1.0) 在真实工况下可达，
 *  需 满速投加 ÷ 滤池出水 ≥ 1.18 → 40/24(堵到最坏) = 1.67 → C_ss ≈ 1.42 可达；30 时全速也只有 0.88，告警永不可达。 */
const DOSE_MG_PER_MIN = 40
/** 加药泵满速投加流量（LPM，读数用） */
const DOSE_FLOW_LPM = 0.5
/** 加药泵无水流联锁阈值（LPM）：投加点没有水流动时加药泵必须停（空转保护，
 *  也避免"反洗时把药打进无流管路"造成余氯虚高——那是假象不是物理）。 */
const DOSE_MIN_FLOW = 1
/** 清水池干转保护水位（%）：池子见底时供水泵抽不到水 → 流量 0、压力 0（真实现场靠低液位停泵） */
const CLEAR_DRY_LEVEL = 0.5
/** 供水昼夜需求基线（LPM）与摆动幅度。
 *  **两条硬约束**（否则质量不守恒，是设计错误不是"演示夸张"）：
 *  ① 日峰 ≤ 滤池处理能力 40 LPM —— 处理能力必须覆盖峰值需求，否则清水池必然抽干；
 *  ② 日均 ≈ 滤池实际出力（带定期反洗时 ~32 LPM）—— 否则池子要么常空要么常溢。
 *  取 基线 32 / 摆动 ±25%：峰 40（= 滤池清洁出力，刚好够）、谷 24（富余回蓄）、日均 32。
 *  摆动比用户侧小是合理的：出厂干管流量经清水池与管网蓄水后本就比用户侧平坦。
 *  另注：**滤池堵塞后出力降到 24**，此时峰段供不应求 → 清水池开始下降 → 长时间不反洗会干转
 *  （这正是 `plant_supply.pressure.lo` 与反洗操作的因果来源）。 */
const DEMAND_BASE = 32
const DEMAND_SWING = 0.25
/** 需求峰值相位：正午（daySec − 6 h 的正弦峰） */
const DEMAND_PEAK_SEC = 21600
/** 供水泵满速能力（LPM） */
const SUPPLY_CAP = 100
/** 供水泵初值：速度（%）、压力设定（bar） */
const SUPPLY_SPEED_INIT = 80
const SUPPLY_SETPOINT_INIT = 3.5
/** PI 恒压：工作点 80% + Kp 8 %/bar + Ki 0.5 %/(bar·s)；积分限 ±200 */
const SUPPLY_BIAS = 80
const SUPPLY_KP = 8
const SUPPLY_KI = 0.5
const SUPPLY_SPEED_MIN = 20
const SUPPLY_SPEED_MAX = 100
const SUPPLY_INTEGRAL_LIMIT = 200
/** 满速扬程（bar）与供不应求的压降系数（bar / LPM 缺口） */
const SUPPLY_PRESS_PER_SPEED = 4.0
const SUPPLY_DEFICIT_DROP = 0.012
/** 泵功率：供水泵满速 5.5 kW（相似律 ∝ speed³）；进水泵运行时 2.2 kW */
const SUPPLY_POWER_KW = 5.5
const PUMP_POWER_KW = 2.2

/** read 的显示位数（对齐 realtime 目录 dev_plant 各 tag 的 dec） */
const DEC = {
  [F_LEVEL]: 1, [F_FLOW]: 1, [F_PUMP]: 0, [F_SET]: 1,
  [F_FILTER_DP]: 1, [F_FILTER_FLOW]: 1, [F_FILTER_TP]: 3, [F_FILTER_BW]: 0,
  [F_CLEAR_LEVEL]: 1, [F_CHLORINE]: 2,
  [F_DOSE_SPEED]: 0, [F_DOSE_FLOW]: 2,
  [F_SUP_SPEED]: 0, [F_SUP_SET]: 2, [F_SUP_MODE]: 0, [F_SUP_PRESS]: 2,
  [F_SUP_FLOW]: 1, [F_SUP_DEMAND]: 1, [F_SUP_PKW]: 2, [F_SUP_EKWH]: 2,
  [F_PUMP_PKW]: 2, [F_PUMP_EKWH]: 2,
} as Record<string, number>

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

function round(v: number, dec: number): number {
  const f = 10 ** dec
  return Math.round(v * f) / f
}

/** 昼夜钟形辐照：整段余弦（半周期 12 h）→ 日出 06:00 / 日落 18:00、正午峰值、夜间 0（早晚平滑过渡） */
function bellIrr(daySec: number): number {
  const c = Math.cos((Math.PI * (daySec - NOON_SEC)) / NOON_SEC)
  return c > 0 ? PV_NOON_IRR * c : 0
}

/** 环境温度：正午 26°C、午夜 10°C 的确定性昼夜余弦（与辐照同一当日秒时钟） */
function ambientAt(daySec: number): number {
  return 18 + 8 * Math.cos((2 * Math.PI * (daySec - NOON_SEC)) / DAY_SEC)
}

/** 并网点电压/频率：400 V / 50 Hz 上叠加小幅确定性纹波（不引入随机数） */
function gridVoltageAt(daySec: number): number {
  return 400 + 1.6 * Math.sin((2 * Math.PI * daySec) / 600) + 0.7 * Math.sin((2 * Math.PI * daySec) / 37)
}

function gridFrequencyAt(daySec: number): number {
  return 50 + 0.02 * Math.sin((2 * Math.PI * daySec) / 90)
}

interface PvInstant {
  irr: number
  ambient: number
  cellTemp: number
  tempFactor: number
  dcPerInv: number
  acPerInv: number
  dcTotal: number
  acTotal: number
}

/** 光伏瞬时链：辐照 → 组件温度 → 温度修正 → 单机 DC → 单机 AC（115 kW 削波）。 */
function pvInstantAt(daySec: number): PvInstant {
  const irr = bellIrr(daySec)
  const ambient = ambientAt(daySec)
  const cellTemp = ambient + 25 * (irr / PV_NOON_IRR)
  const tempFactor = Math.max(0, 1 + PV_TEMP_COEFF * (cellTemp - 25))
  const active = irr >= PV_IRR_CUTOFF
  const dcPerInv = active ? PV_DC_PER_INV_KWP * (irr / PV_NOON_IRR) * tempFactor : 0
  const acPerInv = Math.min(PV_INVERTER_AC_KW, Math.max(0, dcPerInv * PV_INVERTER_EFF))
  return {
    irr, ambient, cellTemp, tempFactor,
    dcPerInv, acPerInv,
    dcTotal: dcPerInv * PV_INVERTERS,
    acTotal: acPerInv * PV_INVERTERS,
  }
}

/**
 * 今日累计回填：从 06:00 积分到当前时刻（60 s 步长）。只用于构造/reset 的初值——
 * 让正午打开画面时 KPI 不是 0；跨零点仍按实时积分归零。上网电量按"余电先充电池
 * （12 kW 封顶），剩余才上网"估算，与实时策略同一口径。
 */
function seedPvToday(daySec: number): { energyKwh: number; exportMwh: number; poaKwhM2: number } {
  const sunrise = NOON_SEC - 21600
  const sunset = NOON_SEC + 21600
  const end = Math.min(Math.max(daySec, sunrise), sunset)
  let energyKwh = 0
  let exportMwh = 0
  let poaKwhM2 = 0
  for (let t = sunrise; t < end; t += 60) {
    const dt = Math.min(60, end - t)
    const s = pvInstantAt(t + dt / 2)
    energyKwh += (s.acTotal * dt) / 3600
    poaKwhM2 += (s.irr * dt) / 3600 / 1000
    const surplus = Math.max(0, s.acTotal - PV_AUX_KW)
    const charge = Math.min(surplus, PV_CHARGE_KW)
    exportMwh += ((surplus - charge) * dt) / 3600 / 1000
  }
  return { energyKwh, exportMwh, poaKwhM2 }
}

/** 当地当日秒（墙钟，无随机——与 server 的 Date.now 确定性基准同源） */
function localDaySec(d: Date): number {
  return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()
}

/** 管网昼夜需求（LPM）：45 × (1 ± 0.45)，正午峰、午夜谷（与光伏共用当日秒时钟） */
function dayDemand(daySec: number): number {
  return DEMAND_BASE * (1 + DEMAND_SWING * Math.sin((2 * Math.PI * (daySec - DEMAND_PEAK_SEC)) / DAY_SEC))
}

interface PvInverterSample {
  kw: number
  dcKw: number
  vdc: number
  idc: number
  vac: number
  temp: number
  run: number
  fault: number
}

interface PvSample {
  irr: number
  ambient: number
  cellTemp: number
  dcTotal: number
  acTotal: number
  stationKw: number
  gridKw: number
  gridImportKw: number
  auxKw: number
  batteryKw: number
  gridV: number
  gridHz: number
  inv: PvInverterSample[]
  batV: number
  batI: number
  bmsTemp: number
  soh: number
  batState: number
  outP: number
  vebus: number
  activeIn: number
  essOnline: number
}

export function createPlantPhysics(opts: PlantPhysicsOptions = {}): PlantPhysics {
  const maxFlow = opts.maxFlowLpm ?? MAX_FLOW
  const drain = opts.drainLpm ?? DRAIN
  const tau = opts.flowTauSec ?? FLOW_TAU
  const litersPerPercent = opts.litersPerPercent ?? L_PER_PERCENT
  const initLevel = opts.initialLevel ?? 50
  const initSetpoint = opts.initialSetpoint ?? 50
  // ── Phase 4：四个垂直场景因果子模型（与水箱/净水线/光伏并存于同一实例，互不反馈） ──
  const vertical = createVerticalPhysics()
  // ── Phase 5：voltrus WTP 水厂工艺因果子模型（47 点，与上面各线并存于同一实例，互不反馈） ──
  const wtp = createWtpPhysics()

  // ── 光伏状态（reset 全量还原；day0 = 注入或墙钟当日秒） ──
  const pvDay0 = (((opts.pvStartDaySec ?? localDaySec(new Date())) % DAY_SEC) + DAY_SEC) % DAY_SEC
  const pvSoc0 = clamp(opts.pvInitialSoc ?? SOC_INIT, SOC_MIN, SOC_MAX)
  const pvSeed0 = seedPvToday(pvDay0)
  let pvDaySec = pvDay0 // 当日秒（0..86400，tick 推进；跨零点归零当日电量）
  let pvSoc = pvSoc0 // 储能 SOC（%）
  let pvEnergyKwh = pvSeed0.energyKwh // 今日交流发电量（kWh，构造时从 06:00 回填）
  let pvEnergyExportMwh = pvSeed0.exportMwh // 今日上网电量（MWh）
  let pvPoaKwhM2 = pvSeed0.poaKwhM2 // 今日板面辐照积分（kWh/m²，PR 分母）
  const pvInvEnergyKwh = Array.from({ length: PV_INVERTERS }, () => pvSeed0.energyKwh / PV_INVERTERS)
  let pvSample: PvSample

  /**
   * 光伏瞬时采样：气象 → 逐机 DC/AC → 厂用电/电池 → 并网交换。
   * `dtForLimit` 只用于把 SOC 余量换算成功率上限（避免充到 95% 以上或放到 10% 以下）。
   */
  function pvCompute(dtForLimit: number): PvSample {
    const instant = pvInstantAt(pvDaySec)
    const surplus = instant.acTotal - PV_AUX_KW
    const safeDt = Math.max(dtForLimit, 1)
    let batteryKw = 0
    if (surplus > 0.01 && pvSoc < SOC_MAX) {
      const roomKwh = ((SOC_MAX - pvSoc) / 100) * ESS_KWH
      batteryKw = Math.min(surplus, PV_CHARGE_KW, roomKwh / (safeDt / 3600))
    } else if (surplus < -0.01 && pvSoc > SOC_MIN) {
      const availableKwh = ((pvSoc - SOC_MIN) / 100) * ESS_KWH
      batteryKw = -Math.min(-surplus, PV_DISCHARGE_KW, availableKwh / (safeDt / 3600))
    }
    const net = surplus - batteryKw
    const gridKw = Math.max(0, net)
    const gridImportKw = Math.max(0, -net)
    const gridV = gridVoltageAt(pvDaySec)
    const gridHz = gridFrequencyAt(pvDaySec)
    const on = instant.acPerInv > 0.5
    const vdc = on ? 620 + 100 * Math.sqrt(instant.irr / PV_NOON_IRR) : 0
    const idc = vdc > 0 ? (instant.dcPerInv * 1000) / vdc : 0
    const invTemp = instant.ambient + (on ? 3 + 20 * (instant.acPerInv / PV_INVERTER_AC_KW) : 0)
    const batteryW = batteryKw * 1000
    const batV = 48 + 0.12 * pvSoc
    const batI = batV > 0 ? batteryW / batV : 0
    const batState = batteryW > 10 ? 1 : batteryW < -10 ? 2 : 0
    const inv = Array.from({ length: PV_INVERTERS }, (): PvInverterSample => ({
      kw: instant.acPerInv,
      dcKw: instant.dcPerInv,
      vdc,
      idc,
      vac: gridV,
      temp: invTemp,
      run: on ? 1 : 0,
      fault: 0,
    }))
    return {
      irr: instant.irr,
      ambient: instant.ambient,
      cellTemp: instant.cellTemp,
      dcTotal: instant.dcTotal,
      acTotal: instant.acTotal,
      stationKw: Math.max(0, surplus),
      gridKw,
      gridImportKw,
      auxKw: PV_AUX_KW,
      batteryKw,
      gridV,
      gridHz,
      inv,
      batV,
      batI,
      bmsTemp: instant.ambient + 3 + (Math.abs(batteryW) / 12000) * 6,
      soh: 98,
      batState,
      outP: batteryKw < -0.01 ? (-batteryKw * 1000) / 3 : 0,
      vebus: batState === 2 ? 9
        : batState === 1 ? (pvSoc < 80 ? 3 : pvSoc < 92 ? 4 : 5)
          : (surplus > 0.01 && pvSoc >= SOC_MAX ? 5 : 0),
      activeIn: 0,
      essOnline: 1,
    }
  }

  /** 光伏子模型推进：跨零点电量归零 → 采样 → SOC/电量积分 → 刷新读数。 */
  function pvTick(dt: number): void {
    pvDaySec += dt
    if (pvDaySec >= DAY_SEC) {
      pvDaySec -= DAY_SEC
      pvEnergyKwh = 0
      pvEnergyExportMwh = 0
      pvPoaKwhM2 = 0
      pvInvEnergyKwh.fill(0)
      // 当日电量统一口径：跨零点把工艺线两处日电量一起归零（与光伏同一天时钟）
      supplyEnergyKwh = 0
      pumpEnergyKwh = 0
    }
    const sample = pvCompute(dt)
    pvSoc = clamp(pvSoc + ((sample.batteryKw / ESS_KWH) * 100 * dt) / 3600, SOC_MIN, SOC_MAX)
    pvEnergyKwh += (sample.acTotal * dt) / 3600
    pvEnergyExportMwh += (sample.gridKw * dt) / 3600 / 1000
    pvPoaKwhM2 += (sample.irr * dt) / 3600 / 1000
    for (let i = 0; i < PV_INVERTERS; i++) {
      pvInvEnergyKwh[i] = (pvInvEnergyKwh[i] ?? 0) + (sample.inv[i]!.kw * dt) / 3600
    }
    pvSample = pvCompute(dt) // 用更新后的 SOC 刷新读数（不重复积分）
  }

  pvSample = pvCompute(1)

  // ── 状态（reset 全量还原，保证确定性） ──
  let level = initLevel
  let flow = 0
  let setpoint = initSetpoint
  let manual = false // false=auto（PI 接管）；true=手动（pump_run 直通）
  let manualPump = 0
  let integral = 0 // PI 积分项（%·s）
  let pwmPhase = 0 // PWM 相位（s，0..PWM_PERIOD）
  let pumpOn = false // 泵当前实际状态（手动=写入值；auto=PWM 相位判定）

  // ── Phase 3 净水工艺线段状态（reset 全量还原） ──
  let filterDp = DP_CLEAN // FIL-101 压差（kPa）
  let filterFlow = drain // FIL-101 出水（LPM）——初值 = 进水（干净滤池无损失）
  let filterThroughputKl = 0 // 累积处理水量（kL）
  let backwash = 0 // 反洗位（0/1，可写）
  let clearLevel = CLEAR_LEVEL_INIT // TK-102 液位（%）
  let chlorine = CHLORINE_INIT // TK-102 余氯（mg/L）
  let doseSpeed = 50 // DOS-101 加药速度（%，可写）
  let supplySpeed = SUPPLY_SPEED_INIT // P-102 速度（%）
  let supplySetpoint = SUPPLY_SETPOINT_INIT // P-102 压力设定（bar，可写）
  let supplyManual = false // false=auto（PI 恒压）；true=手动（速度直通）
  let supplyIntegral = 0 // PI 积分项（%）
  let supplyDemand = dayDemand(pvDay0) // 管网需求（LPM，昼夜曲线）
  let supplyFlow = Math.min(supplyDemand, SUPPLY_CAP * (supplySpeed / 100)) // 供水流量（LPM）
  let supplyPressure = SUPPLY_PRESS_PER_SPEED * (supplySpeed / 100) // 供水压力（bar）
  let supplyEnergyKwh = 0 // P-102 当日电量（kWh）
  let pumpEnergyKwh = 0 // P-101 当日电量（kWh）

  /**
   * FIL-101 滤池：进水 = TK-101 既有外排（恒定 drain）——
   * 正常：dp 按过水量累积（×DEMO_TIME_SCALE 加速）→ 水头损失压出水；
   * 反洗：出水 0、dp 以 2 kPa/s 回落（下限干净压差），**不加速**（操作动作按现场速度）。
   */
  function filterTick(dt: number): void {
    if (backwash > 0.5) {
      filterFlow = 0
      filterDp = Math.max(DP_CLEAN, filterDp - DP_BACKWASH_RATE * dt)
      return
    }
    filterDp = Math.min(DP_MAX, filterDp + drain * DP_RATE_PER_LPM * dt * DEMO_TIME_SCALE)
    const loss = clamp(1 - (filterDp - DP_CLEAN) / HEAD_LOSS_SPAN, HEAD_LOSS_FLOOR, 1)
    filterFlow = drain * loss
    filterThroughputKl += (drain * dt) / 60 / 1000
  }

  /**
   * P-102 供水泵 + 管网：昼夜需求 → auto PI 恒压（积分抗饱和）→ 能力夹需求得流量 →
   * 压力 = 满速扬程×速度 − 缺口压降（供不应求时跌）；功率 ∝ speed³，日电量积分。
   * 复算压力用的是本拍开始时的压力（显式欧拉，确定性）。
   */
  function supplyTick(dt: number): void {
    supplyDemand = dayDemand(pvDaySec)
    if (!supplyManual) {
      const err = supplySetpoint - supplyPressure
      const uRaw = SUPPLY_BIAS + SUPPLY_KP * err + supplyIntegral
      const frozen = (uRaw > SUPPLY_SPEED_MAX && err > 0) || (uRaw < SUPPLY_SPEED_MIN && err < 0)
      if (!frozen) supplyIntegral = clamp(supplyIntegral + SUPPLY_KI * err * dt, -SUPPLY_INTEGRAL_LIMIT, SUPPLY_INTEGRAL_LIMIT)
      supplySpeed = clamp(SUPPLY_BIAS + SUPPLY_KP * err + supplyIntegral, SUPPLY_SPEED_MIN, SUPPLY_SPEED_MAX)
    }
    const capacity = SUPPLY_CAP * (supplySpeed / 100)
    // 干转保护：清水池见底时供水泵抽不到水——流量 0、压力 0（真实现场低液位停泵）。
    // 这让"滤池堵了没人反洗 → 清水池耗尽 → 供水压力低告警"成为一条真实的因果链。
    const dryRun = clearLevel <= CLEAR_DRY_LEVEL
    supplyFlow = dryRun ? 0 : Math.min(supplyDemand, capacity)
    supplyPressure = dryRun ? 0 : clamp(
      SUPPLY_PRESS_PER_SPEED * (supplySpeed / 100) - SUPPLY_DEFICIT_DROP * Math.max(0, supplyDemand - capacity),
      0, 6,
    )
    supplyEnergyKwh += (SUPPLY_POWER_KW * (supplySpeed / 100) ** 3 * dt) / 3600
  }

  /**
   * TK-102 清水池：液位按 (滤池出水 − 供水) 积分（同一 8 L/% 换算）；
   * 余氯 = CSTR 一阶滞后 + 停留时间衰减。两者串成"加药 → 余氯"的因果。
   *
   * 物理口径（质量平衡）：dC/dt = (Cin − C)/τ − k·C，稳态 **C_ss = Cin/(1 + kτ)**——
   * 衰减必然让余氯低于投加浓度 Cin = 加药量/滤池出水，这是物理事实，不做任何补偿。
   * 本模型 k = ln2/(2 h)×DEMO_TIME_SCALE ≈ 5.8e-3 /s → kτ ≈ 0.17，稳态 ≈ 0.85×Cin；
   * 加速只让"趋于稳态"在演示里看得见，不改上面这条稳态关系。
   *
   * 加药无水流联锁：滤池出水 < DOSE_MIN_FLOW（反洗/停水）时加药泵停，Cin = 0，余氯只会衰减。
   * （不去"把药打进无流管路"求余氯虚高——那是假象；`chlorine.hi` 靠加大 dose 或滤池堵塞时
   * 真实可达：满速 40 mg/min ÷ 堵后 24 LPM = 1.67 → C_ss ≈ 1.42 ≥ 1.0。）
   */
  function clearTick(dt: number): void {
    clearLevel = clamp(clearLevel + ((filterFlow - supplyFlow) / 60 / CLEAR_L_PER_PCT) * dt, 0, 100)
    const dosing = filterFlow >= DOSE_MIN_FLOW && doseSpeed > 0
    const cIn = dosing ? (DOSE_MG_PER_MIN * (doseSpeed / 100)) / filterFlow : 0
    chlorine = Math.max(0, chlorine + (cIn - chlorine) * (1 - Math.exp(-dt / TAU_C)))
    chlorine *= Math.exp(-CHLORINE_DECAY_PER_SEC * dt)
  }

  /** 泵位判定：手动=写入值直通；auto=PI 占空比经 PWM 相位通断（占空比/相位/积分在 tick 里推进） */
  function control(): void {
    if (manual) {
      pumpOn = manualPump > 0.5
      return
    }
    const u = clamp(KP * (setpoint - level) + KI * integral, 0, 1)
    pumpOn = pwmPhase < u * PWM_PERIOD
  }

  return {
    tick(dtSec: number): void {
      if (!Number.isFinite(dtSec) || dtSec <= 0) return
      const dt = Math.min(dtSec, DT_CAP)

      // 1) PI 积分（先于控制：本拍误差参与本拍占空比）+ PWM 相位推进
      if (!manual) {
        const err = setpoint - level
        const uRaw = KP * err + KI * integral
        const frozen = (uRaw > 1 && err > 0) || (uRaw < 0 && err < 0)
        if (!frozen) integral = clamp(integral + err * dt, -INTEGRAL_LIMIT, INTEGRAL_LIMIT)
        pwmPhase = (pwmPhase + dt) % PWM_PERIOD
      }

      // 2) 控制（泵位判定）
      control()

      // 3) 泵流量一阶爬坡：flow += (target - flow) * (1 - e^(-dt/tau))
      const target = pumpOn ? maxFlow : 0
      flow += (target - flow) * (1 - Math.exp(-dt / tau))

      // 4) 水箱积分：净流量(LPM) → L/s(/60) → %(/litersPerPercent)，夹 0–100
      level = clamp(level + ((flow - drain) / 60 / litersPerPercent) * dt, 0, 100)
      pumpEnergyKwh += ((pumpOn ? PUMP_POWER_KW : 0) * dt) / 3600

      // 5) 净水工艺线：滤池 → 供水 → 清水池（顺序即因果：滤池出水/供水流量是清水池的进出）
      filterTick(dt)
      supplyTick(dt)
      clearTick(dt)

      // 6) 光伏子模型（与工艺线互不反馈）：辐照采样 → 功率 → SOC/电量积分；同时推进当日秒
      pvTick(dt)

      // 7) 垂直场景子模型（Phase 4）：四个独立因果模型同步推进（dt 已截断到 DT_CAP）
      vertical.tick(dt)

      // 8) WTP 水厂工艺子模型（Phase 5）：47 点因果模型同步推进（dt 已截断到 DT_CAP）
      wtp.tick(dt)
    },

    applyWrite(field: string, value: number): boolean {
      if (field === F_PUMP) {
        manual = true
        manualPump = value > 0.5 ? 1 : 0
        pumpOn = manualPump > 0.5 // 手动直通：写入即反馈（流量仍按惯性下一拍才爬坡）
        return true
      }
      if (field === F_SET) {
        manual = false
        setpoint = clamp(Number.isFinite(value) ? value : initSetpoint, 0, 100)
        integral = 0 // 切回 auto 清积分：从当前水位重新趋近，不吃历史 windup
        return true
      }
      // ── Phase 3：反洗 / 加药速度 / 供水速度 / 供水压力设定 ──
      if (field === F_FILTER_BW) {
        backwash = value > 0.5 ? 1 : 0
        return true
      }
      if (field === F_DOSE_SPEED) {
        doseSpeed = clamp(Number.isFinite(value) ? value : 50, 0, 100)
        return true
      }
      if (field === F_SUP_SPEED) {
        // 写速度 = 进手动（与 P-101 写 pump_run 同款语义：执行器位直通）
        supplyManual = true
        supplySpeed = clamp(Number.isFinite(value) ? value : SUPPLY_SPEED_INIT, 0, 100)
        return true
      }
      if (field === F_SUP_SET) {
        // 写压力设定 = 交回 auto PI（清积分防切换颠簸）——手动粘滞的显式出口
        supplyManual = false
        supplySetpoint = clamp(Number.isFinite(value) ? value : SUPPLY_SETPOINT_INIT, 0, 6)
        supplyIntegral = 0
        return true
      }
      // ── Phase 4：四个垂直场景模型当前全只读 → 一律 false（接口留给后续的 ATS/泵/线控制） ──
      if (vertical.applyWrite(field, value)) return true
      // ── Phase 5：WTP 水厂工艺模型（14 个 run/位置位进 manual 覆盖表 + 氯设定值夹紧写值） ──
      return wtp.applyWrite(field, value)
    },

    read(field: string): number | undefined {
      switch (field) {
        case F_LEVEL: return round(level, DEC[F_LEVEL])
        case F_FLOW: return round(flow, DEC[F_FLOW])
        case F_PUMP: return pumpOn ? 1 : 0
        case F_SET: return round(setpoint, DEC[F_SET])
        case F_MODE: return manual ? 1 : 0
        // ── 光伏：气象 / 直流 / 交流 / 并网 ──
        case F_IRR: return round(pvSample.irr, 0)
        case F_AMB: return round(pvSample.ambient, 1)
        case F_CELL: return round(pvSample.cellTemp, 1)
        case F_DCT: return round(pvSample.dcTotal, 1)
        case F_ACT: return round(pvSample.acTotal, 1)
        case F_STATION: return round(pvSample.stationKw, 1)
        case F_GRID: return round(pvSample.gridKw, 1)
        case F_IMPORT: return round(pvSample.gridImportKw, 1)
        case F_AUX: return round(pvSample.auxKw, 1)
        case F_PVTOTAL: return round(pvSample.stationKw, 1)
        case F_PEN: return round(pvEnergyKwh, 2)
        case F_PEXPORT: return round(pvEnergyExportMwh, 2)
        case F_PR: return pvPoaKwhM2 > 0
          ? round((pvEnergyExportMwh * 1000) / (pvPoaKwhM2 * PV_CAPACITY_KWP) * 100, 1)
          : 0
        case F_GV: return round(pvSample.gridV, 0)
        case F_GHZ: return round(pvSample.gridHz, 2)
        // ── 光伏：储能直流侧 / 交流侧 ──
        case F_PSOC: return round(pvSoc, 2)
        case F_BATW: return round(pvSample.batteryKw * 1000, 0)
        case F_BATV: return round(pvSample.batV, 2)
        case F_BATI: return round(pvSample.batI, 1)
        case F_BMST: return round(pvSample.bmsTemp, 1)
        case F_SOH: return round(pvSample.soh, 0)
        case F_BATSTATE: return pvSample.batState
        case F_OUT1: return round(pvSample.outP, 0)
        case F_OUT2: return round(pvSample.outP, 0)
        case F_OUT3: return round(pvSample.outP, 0)
        case F_VEBUS: return pvSample.vebus
        case F_ACTIVEIN: return pvSample.activeIn
        case F_ESSON: return pvSample.essOnline
        case F_FILTER_DP: return round(filterDp, DEC[F_FILTER_DP])
        case F_FILTER_FLOW: return round(filterFlow, DEC[F_FILTER_FLOW])
        case F_FILTER_TP: return round(filterThroughputKl, DEC[F_FILTER_TP])
        case F_FILTER_BW: return backwash
        case F_CLEAR_LEVEL: return round(clearLevel, DEC[F_CLEAR_LEVEL])
        case F_CHLORINE: return round(chlorine, DEC[F_CHLORINE])
        case F_DOSE_SPEED: return round(doseSpeed, DEC[F_DOSE_SPEED])
        case F_DOSE_FLOW: return round(DOSE_FLOW_LPM * (doseSpeed / 100), DEC[F_DOSE_FLOW])
        case F_SUP_SPEED: return round(supplySpeed, DEC[F_SUP_SPEED])
        case F_SUP_SET: return round(supplySetpoint, DEC[F_SUP_SET])
        case F_SUP_MODE: return supplyManual ? 1 : 0
        case F_SUP_PRESS: return round(supplyPressure, DEC[F_SUP_PRESS])
        case F_SUP_FLOW: return round(supplyFlow, DEC[F_SUP_FLOW])
        case F_SUP_DEMAND: return round(supplyDemand, DEC[F_SUP_DEMAND])
        case F_SUP_PKW: return round(SUPPLY_POWER_KW * (supplySpeed / 100) ** 3, DEC[F_SUP_PKW])
        case F_SUP_EKWH: return round(supplyEnergyKwh, DEC[F_SUP_EKWH])
        case F_PUMP_PKW: return round(pumpOn ? PUMP_POWER_KW : 0, DEC[F_PUMP_PKW])
        case F_PUMP_EKWH: return round(pumpEnergyKwh, DEC[F_PUMP_EKWH])
        default: break
      }
      const m = /^pv_model\.inv([1-8])_(kw|dc_kw|energy_today|vdc|idc|vac|temp|load_status|fault)$/.exec(field)
      if (m) {
        const i = Number(m[1]) - 1
        const inv = pvSample.inv[i]
        if (!inv) return undefined
        switch (m[2]) {
          case 'kw': return round(inv.kw, 1)
          case 'dc_kw': return round(inv.dcKw, 1)
          case 'energy_today': return round(pvInvEnergyKwh[i] ?? 0, 2)
          case 'vdc': return round(inv.vdc, 0)
          case 'idc': return round(inv.idc, 1)
          case 'vac': return round(inv.vac, 0)
          case 'temp': return round(inv.temp, 1)
          case 'load_status': return inv.run
          case 'fault': return inv.fault
          default: return undefined
        }
      }
      // ── Phase 4：垂直场景模型字段（genset_model.* / meters_model.* / vsd_model.* / packaging_model.*）兜底 ──
      const vv = vertical.read(field)
      if (vv !== undefined) return vv
      // ── Phase 5：WTP 水厂工艺模型字段（wtp.*）兜底（只读查询，值来自 47 点因果状态） ──
      return wtp.read(field)
    },

    modeledFields(): string[] {
      // Phase 1 五字段顺序不变、Phase 3 追加在后，再追加 Phase 4 四个垂直场景模型的字段全名，
      // 最后追加 Phase 5 的 WTP 47 个工艺点（realtime.valueAt 按本清单优先读绑定实例，
      // 字段名 = vertical-catalog / wtp-catalog 的 devid.tag）
      return [...MODELED, ...PROCESS_MODELED, ...vertical.fields(), ...wtp.fields()]
    },

    modeledPvFields(): string[] {
      return [...PV_MODELED]
    },

    reset(): void {
      level = initLevel
      flow = 0
      setpoint = initSetpoint
      manual = false
      manualPump = 0
      integral = 0
      pwmPhase = 0
      pumpOn = false
      pvDaySec = pvDay0
      pvSoc = pvSoc0
      pvEnergyKwh = pvSeed0.energyKwh
      pvEnergyExportMwh = pvSeed0.exportMwh
      pvPoaKwhM2 = pvSeed0.poaKwhM2
      pvInvEnergyKwh.fill(pvSeed0.energyKwh / PV_INVERTERS)
      pvSample = pvCompute(1)
      // Phase 3
      filterDp = DP_CLEAN
      filterFlow = drain
      filterThroughputKl = 0
      backwash = 0
      clearLevel = CLEAR_LEVEL_INIT
      chlorine = CHLORINE_INIT
      doseSpeed = 50
      supplySpeed = SUPPLY_SPEED_INIT
      supplySetpoint = SUPPLY_SETPOINT_INIT
      supplyManual = false
      supplyIntegral = 0
      supplyDemand = dayDemand(pvDay0)
      supplyFlow = Math.min(supplyDemand, SUPPLY_CAP * (supplySpeed / 100))
      supplyPressure = SUPPLY_PRESS_PER_SPEED * (supplySpeed / 100)
      supplyEnergyKwh = 0
      pumpEnergyKwh = 0
      // Phase 4：四个垂直场景模型回各自初态（主电在、GEN-02 常运、PDU 初温、班次 2400 s 起）
      vertical.reset()
      // Phase 5：WTP 水厂工艺模型回固定初态（水位/水头/energy_kwh=184220、清空 manual 与反洗计时）
      wtp.reset()
    },
  }
}
