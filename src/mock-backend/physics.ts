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
 * Phase 2（光伏因果链）：与水箱**并存于同一实例**、互不反馈。外部驱动 = 辐照 irr(当日秒)
 * ——确定性昼夜余弦钟形（日出 06:00 / 日落 18:00、正午 1000 W/m²、夜间 0）；因果链：
 * irr → 每逆变器功率（铭牌 × irr/1000 × 0.97，irr<50 → 0）→ 站内总有功 = 8×单机 − 厂用电（夹 ≥0）
 * → 储能 SOC 积分（白天余量充电、夜间放电解扣厂用电，夹 10–95%）→ energy_today 积分
 * （站内功率对时间积分，kWh，当日零点起、跨零点归零）。SOC/电量是状态积分（tick 推进），
 * 辐照/总功率是瞬时量。当日秒相位缺省取构造时的墙钟（与 server 的 Date.now 同基准），
 * 测试用 `pvStartDaySec` 注入固定时刻。
 */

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
 * - plant_tank（水箱）：level（液位 %）、setpoint（水位设定 %）
 * - plant_pump（泵）：pump_run（运行位 0/1）、flow（流量 LPM）
 * 因果链跨两个 devid：命令写 plant_pump.pump_run（手动直通）/ plant_tank.setpoint（切回 auto PI），
 * pump 产出 flow，tank 按 (flow − 外排) 积分水位。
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

/** 光伏模型字段名（devid = pv_model，realtime.ts SIM_DEVICES 有对应设备条目） */
const F_IRR = 'pv_model.irradiance'
const F_PKW = 'pv_model.pv_total_kw'
const F_PSOC = 'pv_model.soc'
const F_PEN = 'pv_model.energy_today'
const PV_MODELED = [F_IRR, F_PKW, F_PSOC, F_PEN] as const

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

// ── 光伏缺省参数（量纲对齐 iot-catalog PV_DEVICES：8×115 kWp、Victron 61 kWh） ──
const PV_INVERTERS = 8
const PV_NAMEPLATE_KW = 115 // 每台铭牌（对齐 pv_inv*.kw 量程上限）
const PV_DERATING = 0.97 // 综合效率
const PV_IRR_CUTOFF = 50 // W/m²——弱辐照不出力
const PV_NOON_IRR = 1000 // 正午峰值辐照（W/m²）
const PV_HOUSE_KW = 4 // 厂用电（夜间由储能放电顶上）
const PV_CHARGE_KW = 12 // 储能最大充电功率（白天余量大于此值时封顶——缺省参数下会起作用）
const PV_DISCHARGE_KW = 10 // 储能最大放电功率（是**上限**不是目标：缺省厂用电 4 kW < 10，永不封顶）
const ESS_KWH = 61 // 储能容量
const SOC_MIN = 10
const SOC_MAX = 95
const SOC_INIT = 60
const DAY_SEC = 86400
const NOON_SEC = 43200

/** read 的显示位数（对齐 realtime 目录 dev_plant 各 tag 的 dec） */
const DEC = { [F_LEVEL]: 1, [F_FLOW]: 1, [F_PUMP]: 0, [F_SET]: 1, [F_IRR]: 0, [F_PKW]: 1, [F_PSOC]: 2, [F_PEN]: 2 } as Record<string, number>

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

/** 站内总有功（kW）：8 × 单机（铭牌 × irr/1000 × derating，irr<50 → 0）− 厂用电，夹 ≥0 */
function stationKw(irr: number): number {
  const perInv = irr < PV_IRR_CUTOFF ? 0 : PV_NAMEPLATE_KW * (irr / PV_NOON_IRR) * PV_DERATING
  return Math.max(0, perInv * PV_INVERTERS - PV_HOUSE_KW)
}

/** 当地当日秒（墙钟，无随机——与 server 的 Date.now 确定性基准同源） */
function localDaySec(d: Date): number {
  return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()
}

export function createPlantPhysics(opts: PlantPhysicsOptions = {}): PlantPhysics {
  const maxFlow = opts.maxFlowLpm ?? MAX_FLOW
  const drain = opts.drainLpm ?? DRAIN
  const tau = opts.flowTauSec ?? FLOW_TAU
  const litersPerPercent = opts.litersPerPercent ?? L_PER_PERCENT
  const initLevel = opts.initialLevel ?? 50
  const initSetpoint = opts.initialSetpoint ?? 50

  // ── 光伏状态（reset 全量还原；day0 = 注入或墙钟当日秒） ──
  const pvDay0 = (((opts.pvStartDaySec ?? localDaySec(new Date())) % DAY_SEC) + DAY_SEC) % DAY_SEC
  const pvSoc0 = clamp(opts.pvInitialSoc ?? SOC_INIT, SOC_MIN, SOC_MAX)
  let pvDaySec = pvDay0 // 当日秒（0..86400，tick 推进；跨零点归零当日电量）
  let pvSoc = pvSoc0 // 储能 SOC（%）
  let pvEnergyKwh = 0 // 今日发电量（kWh，零点起算）
  let pvIrr = bellIrr(pvDay0) // 瞬时辐照（构造即采样，read 不要求先 tick）
  let pvKw = stationKw(pvIrr) // 瞬时站内总有功

  /** 光伏子模型推进：跨零点电量归零 → 采样辐照/功率 → SOC 积分（充放限功率、夹 10–95）→ 电量积分 */
  function pvTick(dt: number): void {
    pvDaySec += dt
    if (pvDaySec >= DAY_SEC) {
      pvDaySec -= DAY_SEC
      pvEnergyKwh = 0
    }
    pvIrr = bellIrr(pvDaySec)
    const perInv = pvIrr < PV_IRR_CUTOFF ? 0 : PV_NAMEPLATE_KW * (pvIrr / PV_NOON_IRR) * PV_DERATING
    const gross = perInv * PV_INVERTERS
    pvKw = Math.max(0, gross - PV_HOUSE_KW)
    // 储能：白天余量充电（限充）、夜间放电解扣厂用电（限放）；ΔSOC = P/C × 100 × dt/3600
    const pBat = clamp(gross - PV_HOUSE_KW, -PV_DISCHARGE_KW, PV_CHARGE_KW)
    pvSoc = clamp(pvSoc + ((pBat / ESS_KWH) * 100 * dt) / 3600, SOC_MIN, SOC_MAX)
    pvEnergyKwh += (pvKw * dt) / 3600
  }

  // ── 状态（reset 全量还原，保证确定性） ──
  let level = initLevel
  let flow = 0
  let setpoint = initSetpoint
  let manual = false // false=auto（PI 接管）；true=手动（pump_run 直通）
  let manualPump = 0
  let integral = 0 // PI 积分项（%·s）
  let pwmPhase = 0 // PWM 相位（s，0..PWM_PERIOD）
  let pumpOn = false // 泵当前实际状态（手动=写入值；auto=PWM 相位判定）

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

      // 5) 光伏子模型（与水箱互不反馈）：辐照采样 → 功率 → SOC/电量积分
      pvTick(dt)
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
      return false
    },

    read(field: string): number | undefined {
      switch (field) {
        case F_LEVEL: return round(level, DEC[F_LEVEL])
        case F_FLOW: return round(flow, DEC[F_FLOW])
        case F_PUMP: return pumpOn ? 1 : 0
        case F_SET: return round(setpoint, DEC[F_SET])
        case F_MODE: return manual ? 1 : 0
        case F_IRR: return round(pvIrr, DEC[F_IRR])
        case F_PKW: return round(pvKw, DEC[F_PKW])
        case F_PSOC: return round(pvSoc, DEC[F_PSOC])
        case F_PEN: return round(pvEnergyKwh, DEC[F_PEN])
        default: return undefined
      }
    },

    modeledFields(): string[] {
      return [...MODELED]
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
      pvEnergyKwh = 0
      pvIrr = bellIrr(pvDay0)
      pvKw = stationKw(pvIrr)
    },
  }
}
