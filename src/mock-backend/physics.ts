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
 * - 写 `plant.pump_run` → 手动：泵位跟随写入值；
 * - 写 `plant.setpoint` → auto：PI 重新接管（积分清零防切换颠簸）。初态即 auto。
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
  /** 回固定初态 */
  reset(): void
}

/** 模型字段名（dev_plant 的 tag 与之一一对应） */
const F_LEVEL = 'plant.level'
const F_FLOW = 'plant.flow'
const F_PUMP = 'plant.pump_run'
const F_SET = 'plant.setpoint'
const MODELED = [F_LEVEL, F_FLOW, F_PUMP, F_SET] as const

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
/** read 的显示位数（对齐 realtime 目录 dev_plant 各 tag 的 dec） */
const DEC = { [F_LEVEL]: 1, [F_FLOW]: 1, [F_PUMP]: 0, [F_SET]: 1 } as Record<string, number>

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

function round(v: number, dec: number): number {
  const f = 10 ** dec
  return Math.round(v * f) / f
}

export function createPlantPhysics(opts: PlantPhysicsOptions = {}): PlantPhysics {
  const maxFlow = opts.maxFlowLpm ?? MAX_FLOW
  const drain = opts.drainLpm ?? DRAIN
  const tau = opts.flowTauSec ?? FLOW_TAU
  const litersPerPercent = opts.litersPerPercent ?? L_PER_PERCENT
  const initLevel = opts.initialLevel ?? 50
  const initSetpoint = opts.initialSetpoint ?? 50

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
        default: return undefined
      }
    },

    modeledFields(): string[] {
      return [...MODELED]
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
    },
  }
}
