/**
 * voltrus WTP 水厂工艺因果模型（mock-backend 物理引擎 Phase 5，2026-12-28）。
 *
 * 逐行忠实移植上游 `voltrus-scada/scenarios/wtp-hmi/plant-sim.py` 的 `class Plant`（47 个工艺点）。
 * 该文件是"一个工艺模型出全部值"的 HMI 演示后端：泵灌满/排空水箱、滤池随过水量堵塞与反洗、
 * 值班泵跳闸后备用泵顶上、流量跟随需求——一张画面看到的是一座会像真厂一样反应的水厂。
 *
 * 移植只改两处（与 physics-verticals.ts 同口径）：
 * - `random.gauss(0, s)` → **确定性伪噪声** `nz(t, seed, s)`（三路不可通约正弦叠加，幅度 ≈ ±s，
 *   每个调用点独立 seed）；
 * - `self.t` 的墙钟（`time.monotonic() - t0`）→ 由 `tick(dt)` 传入的 dt 累加（同 dt 序列 → 同轨迹）。
 * 公式、顺序、周期剧本、常数、量纲一字不改：DT=0.5、FAULT_PERIOD=300、FAULT_LEN=110。
 *
 * 因果链（顺序即因果，照抄 step()）：
 *   原水水质 → 取水（P-101A 值班 / P-101B 低于 45% 助抽、每 300 s 跳闸 110 s）→ 原水池液位
 *   → 混凝加药 / 搅拌 / 絮凝 / 沉淀 → 三池过滤（水头损失累积到 2.45 m 触发 75 s 反洗）→ 滤后水
 *   → 高位泵（需求驱动 + 高水平泵）→ 清水池液位 → 加氯消毒（余氯一阶滞后）→ 电量（顺序上必须在
 *   p301a_speed 之后算）。
 *
 * 可写语义（照抄 plant-sim.py）：
 * - `SETPOINTS = { cl2_dose_sp: [0, 5] }`：写它即 `cl2_dose_sp = clamp(value, 0, 5)`，过程随后跟随
 *   （余氯一阶滞后爬向新值）；
 * - `WRITABLE`（14 个 run/位置位）：写进 `manual` 覆盖表，持久生效直到再次写入；
 * - `cmd(name, auto) = manual[name] ?? auto`。
 * **`filter1_backwash` 等反洗位不在可写列表里**：voltrus 里反洗由水头损失自动触发，不为它开写口。
 *
 * 确定性：**无 Math.random / Date.now**；同初始态 + 同 dt 序列 → 完全相同的轨迹。本文件零 IO、
 * 不 import 目录/时钟/随机数，浏览器预览（lib/sim-curve.ts 不用它）与仿真后端都可用。
 * 字段目录（标签/单位/精度/量程/报警限）单源于 `screen-assets/wtp-catalog.ts`，两边集合由单测钉死。
 */

export interface WtpPhysics {
  /** 推进 dt 秒（≤ 0 忽略，> 30 s 截断——与 PlantPhysics.DT_CAP 同口径） */
  tick(dtSec: number): void
  /** 命令写入（field 形如 `wtp.<tag>`）；命中可写位 true，其余 false */
  applyWrite(field: string, value: number): boolean
  /** 当前值（已按 3 位小数舍入；布尔位 0/1；未建模字段 undefined） */
  read(field: string): number | undefined
  /** 建模字段全名清单（`wtp.<tag>`，顺序即上游 TAGS 顺序，47 个） */
  fields(): string[]
  /** 15 个可写位全名（14 个 run/位置 + `wtp.cl2_dose_sp`）——只读查询用 */
  writableFields(): string[]
  /** 回固定初态（含清空 manual / backwash_left / t，energy_kwh 回 184220） */
  reset(): void
}

// ── 47 个工艺点全名（顺序 = plant-sim.py 的 TAGS，**一个都不能少、不能改名**）──────
// 顺序也决定 fields() 的目录顺序——realtime.valueAt 按本清单优先读模型。
const TAGS = [
  // Intake
  'intake_flow', 'raw_tank_level', 'p101a_run', 'p101b_run', 'p101b_fault', 'xv101_open',
  'raw_turbidity', 'raw_ph',
  // Coagulation / flocculation / clarification
  'coag_dose', 'coag_pump_run', 'coag_tank_level', 'flash_mixer_run', 'floc_speed',
  'clarifier_turbidity', 'sludge_pump_run',
  // Filtration
  'filter1_headloss', 'filter2_headloss', 'filter3_headloss',
  'filter1_turbidity', 'filter2_turbidity', 'filter3_turbidity',
  'filter1_backwash', 'filter2_backwash', 'filter3_backwash',
  'backwash_pump_run', 'air_blower_run', 'filtered_flow', 'fcv201_pos',
  // Disinfection / clearwell / distribution
  'cl2_dose', 'cl2_pump_run', 'clearwell_level', 'chlorine_residual', 'treated_ph',
  'treated_turbidity', 'p301a_run', 'p301b_run', 'p301c_run', 'p301a_speed',
  'distribution_pressure', 'output_flow',
  // Electrical
  'power_kw', 'energy_kwh', 'bus_voltage', 'power_factor',
  // Added later; kept at the end so earlier addresses stay put
  'flash_mix_level', 'clarifier_rake_run',
  'cl2_dose_sp',
] as const

/** 14 个 run/位置位（写进 manual 覆盖表，持久生效）——order 与 wtp-ui 的可写清单一致 */
const WRITABLE = [
  'clarifier_rake_run', 'p101a_run', 'p101b_run', 'xv101_open', 'coag_pump_run', 'flash_mixer_run',
  'sludge_pump_run', 'cl2_pump_run', 'p301a_run', 'p301b_run', 'p301c_run', 'air_blower_run',
  'backwash_pump_run', 'fcv201_pos',
] as const

/** 设定值 -> (low, high)：写它即夹紧后写值，过程随后跟随（PLC 施加的夹紧范围） */
const SETPOINTS: Record<string, [number, number]> = { cl2_dose_sp: [0, 5] }

const PREFIX = 'wtp.'
const DT_CAP = 30
/** 模型步长（plant-sim.py 的 DT）——0.5 s；仅作说明，实际积分用传入的 dt */
const DT = 0.5
const FAULT_PERIOD = 300 // P-101B 每 300 s 跳闸
const FAULT_LEN = 110 // 跳闸持续 110 s

function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x))
}

/** 3 位小数舍入；`+ 0` 把 −0 归成 0（读数面不该出现 −0） */
function round3(x: number): number {
  return Math.round(x * 1000) / 1000 + 0
}

/** Python 语义的非负取模（JS 的 % 对负数返回负值） */
function posMod(x: number, m: number): number {
  return ((x % m) + m) % m
}

/**
 * 确定性伪噪声：三路不可通约正弦叠加，均值 0、幅度 ≈ ±amp，连续且无周期重合——
 * 替代 plant-sim.py 的 `random.gauss(0, amp)`。每个调用点用独立 seed，字段间不相关。
 */
function nz(t: number, seed: number, amp: number): number {
  return amp * (
    0.5 * Math.sin(t * 1.618 + seed * 1.3) +
    0.3 * Math.sin(t * 3.732 + seed * 2.9) +
    0.2 * Math.sin(t * 7.113 + seed * 0.7)
  )
}

/** 每个噪声调用点的独立 seed（值本身无意义，只求彼此不相关） */
const S_TURB = 101
const S_PH = 102
const S_INTAKE = 103
const S_COAGDOSE = 104
const S_FLASH = 105
const S_FLOC = 106
const S_CLART = 107
const S_FILT_T_1 = 111
const S_FILT_T_2 = 112
const S_FILT_T_3 = 113
const S_FILTFLOW = 114
const S_DEMAND = 115
const S_OUTFLOW = 116
const S_SPEED = 117
const S_PRESS = 118
const S_CL2DOSE = 119
const S_TREATPH = 120
const S_POWER = 121
const S_BUSV = 122
const S_PF = 123
const FILT_T_SEED = [S_FILT_T_1, S_FILT_T_2, S_FILT_T_3]

/** 构造 / reset 的固定初态（照抄 plant-sim.py 的 __init__） */
function initialState(): Record<string, number> {
  const v: Record<string, number> = {}
  for (const name of TAGS) v[name] = 0
  v.raw_tank_level = 58
  v.coag_tank_level = 71
  v.clearwell_level = 64
  v.xv101_open = 1
  v.filter1_headloss = 0.9
  v.filter2_headloss = 2.25
  v.filter3_headloss = 1.5
  v.energy_kwh = 184_220
  v.fcv201_pos = 46
  v.p301a_speed = 48.5
  v.chlorine_residual = 1.15
  v.cl2_dose_sp = 1.7
  return v
}

export function createWtpPhysics(): WtpPhysics {
  /** 47 点当前值（原地更新，与 plant-sim.py 的 self.v 同法） */
  let v: Record<string, number> = initialState()
  /** 可写 run/位置位的覆盖表（写一次持久生效，直到再次写入） */
  let manual: Record<string, number> = {}
  /** 三池反洗剩余秒数（> 0 即该池反洗中） */
  let backwashLeft: number[] = [0, 0, 0]
  /** 工艺模型时间（s，由 tick 累加） */
  let t = 0

  /** 命令取值：manual 覆盖优先，否则用 auto */
  const cmd = (name: string, auto: number): number => manual[name] ?? auto

  /**
   * 推进一步：`t += dt` 后按 plant-sim.py `step()` 的顺序原地更新全部 47 点。
   * `dt = 0` 只做"首拍前求值"（构造/reset 后的读数），不推进 t、不积分。
   */
  function step(dt: number): void {
    t += dt

    // ── 原水水质：跟随缓慢（类昼夜）摆动 ──
    v.raw_turbidity = 14 + 7 * Math.sin(t / 260) + nz(t, S_TURB, 0.3)
    v.raw_ph = 7.35 + 0.15 * Math.sin(t / 400) + nz(t, S_PH, 0.01)

    // ── 取水：P-101A 值班，P-101B 低于 45% 助抽且周期性跳闸 ──
    const phase = posMod(t - 25, FAULT_PERIOD)
    const fault = t > 25 && phase < FAULT_LEN ? 1 : 0
    v.p101b_fault = fault
    const valve = cmd('xv101_open', 1)
    v.xv101_open = valve
    v.p101a_run = cmd('p101a_run', 1)
    const leadNeedsHelp = v.raw_tank_level < 45 || (v.p101b_run !== 0 && v.raw_tank_level < 62)
    v.p101b_run = fault ? 0 : cmd('p101b_run', leadNeedsHelp ? 1 : 0)
    const pumps = v.p101a_run + v.p101b_run
    v.intake_flow = Math.max(0, (1180 * pumps + nz(t, S_INTAKE, 8)) * valve)

    // ── 处理量把原水池守在 60% 附近 ──
    const treat = Math.max(0, 1500 + 45 * (v.raw_tank_level - 55))
    v.raw_tank_level = clamp(v.raw_tank_level + ((v.intake_flow - treat) / 2400) * dt * 0.25, 3, 99)

    // ── 化学处理 ──
    v.coag_pump_run = cmd('coag_pump_run', treat > 50 ? 1 : 0)
    v.coag_dose = (16 + 0.65 * v.raw_turbidity + nz(t, S_COAGDOSE, 0.2)) * v.coag_pump_run
    v.coag_tank_level = clamp(v.coag_tank_level - 0.004 * v.coag_pump_run * dt, 8, 100)
    if (v.coag_tank_level < 12) v.coag_tank_level = 92 // delivery
    v.flash_mixer_run = cmd('flash_mixer_run', 1)
    v.flash_mix_level = 78 + 0.004 * (treat - 1600) + 1.5 * Math.sin(t / 40) + nz(t, S_FLASH, 0.2)
    v.clarifier_rake_run = cmd('clarifier_rake_run', 1)
    v.floc_speed = 4.2 + 0.4 * Math.sin(t / 90) + nz(t, S_FLOC, 0.03)
    const dosed = v.coag_pump_run !== 0 && v.flash_mixer_run !== 0
    v.clarifier_turbidity = Math.max(0.2, v.raw_turbidity * (dosed ? 0.11 : 0.55) + nz(t, S_CLART, 0.08))
    v.sludge_pump_run = cmd('sludge_pump_run', t % 180 < 50 ? 1 : 0)

    // ── 过滤：水头损失累积，到 2.45 m 该池反洗 75 s ──
    let washing = false
    for (let i = 0; i < 3; i++) {
      const hl = `filter${i + 1}_headloss`
      const bw = `filter${i + 1}_backwash`
      if (backwashLeft[i]! > 0) {
        backwashLeft[i] = backwashLeft[i]! - dt
        v[hl] = Math.max(0.35, v[hl]! - 0.03 * dt)
        v[bw] = 1
        washing = true
      } else {
        v[bw] = 0
        v[hl] = v[hl]! + 0.0042 * dt * (1 + 0.25 * i)
        if (v[hl]! > 2.45 && !washing && backwashLeft.every((b) => b <= 0)) {
          backwashLeft[i] = 75
        }
      }
      const turb = 0.06 + 0.07 * v[hl]! + v.clarifier_turbidity * 0.02
      v[`filter${i + 1}_turbidity`] = v[bw] !== 0 ? 0 : Math.max(0.02, turb + nz(t, FILT_T_SEED[i]!, 0.005))
    }
    v.backwash_pump_run = cmd('backwash_pump_run', washing ? 1 : 0)
    v.air_blower_run = cmd('air_blower_run', washing && backwashLeft.some((b) => b > 15 && b < 75) ? 1 : 0)
    const online = 3 - backwashLeft.filter((b) => b > 0).length
    v.filtered_flow = Math.max(0, ((treat * online) / 3) * 0.985 + nz(t, S_FILTFLOW, 6))
    v.fcv201_pos = clamp(cmd('fcv201_pos', 30 + 0.012 * v.filtered_flow), 0, 100)

    // ── 送水：管网需求决定几台高位泵运行，清水池缓冲差额 ──
    const demand = (1230 + 260 * Math.sin(t / 220) + nz(t, S_DEMAND, 10)) * (v.clearwell_level < 25 ? 0.6 : 1)
    v.p301a_run = cmd('p301a_run', 1)
    v.p301b_run = cmd('p301b_run', demand > 1150 || v.clearwell_level > 80 ? 1 : 0)
    v.p301c_run = cmd('p301c_run', 0)
    const hlPumps = v.p301a_run + v.p301b_run + v.p301c_run
    v.output_flow = hlPumps ? Math.min(demand, 1050 * hlPumps) + nz(t, S_OUTFLOW, 5) : 0
    v.clearwell_level = clamp(v.clearwell_level + ((v.filtered_flow - v.output_flow) / 3000) * dt * 0.2, 2, 99.5)
    v.p301a_speed = (44 + 4 * Math.sin(t / 220) + nz(t, S_SPEED, 0.1)) * v.p301a_run
    v.distribution_pressure = hlPumps
      ? Math.max(0, 1.1 + 1.55 * hlPumps - 0.00025 * v.output_flow + nz(t, S_PRESS, 0.03))
      : 0.4

    // ── 消毒 ──
    v.cl2_pump_run = cmd('cl2_pump_run', 1)
    v.cl2_dose = (v.cl2_dose_sp + 0.1 * Math.sin(t / 150) + nz(t, S_CL2DOSE, 0.02)) * v.cl2_pump_run
    const target = (1.15 * v.cl2_dose) / 1.7
    v.chlorine_residual += (target - v.chlorine_residual) * 0.01 * dt
    v.treated_ph = 7.6 + 0.08 * Math.sin(t / 300) + nz(t, S_TREATPH, 0.01)
    v.treated_turbidity = ((v.filter1_turbidity + v.filter2_turbidity + v.filter3_turbidity) / Math.max(1, online)) * 0.8

    // ── 电气（**顺序**：必须在 p301a_speed 更新之后）──
    const kw = 75 * pumps + 110 * hlPumps * (0.8 + (0.2 * v.p301a_speed) / 50) + 22 * v.backwash_pump_run
      + 30 * v.air_blower_run + 7.5 * v.flash_mixer_run + 4 * v.sludge_pump_run + 38
    v.power_kw = kw + nz(t, S_POWER, 2)
    v.energy_kwh += (v.power_kw * dt) / 3600 * 60 // 加速：计数器肉眼可见地走
    v.bus_voltage = 400 + 3 * Math.sin(t / 50) + nz(t, S_BUSV, 0.4)
    v.power_factor = 0.93 + 0.02 * Math.sin(t / 120) + nz(t, S_PF, 0.002)
  }

  function reset(): void {
    v = initialState()
    manual = {}
    backwashLeft = [0, 0, 0]
    t = 0
    step(0) // 首拍前读数 = 初态的瞬时量（不推进 t、不积分）
  }

  const known = new Set<string>(TAGS)

  function tagOf(field: string): string | undefined {
    if (!field.startsWith(PREFIX)) return undefined
    const tag = field.slice(PREFIX.length)
    return known.has(tag) ? tag : undefined
  }

  reset()

  return {
    tick(dtSec: number): void {
      if (!Number.isFinite(dtSec) || dtSec <= 0) return
      step(Math.min(dtSec, DT_CAP))
    },

    applyWrite(field: string, value: number): boolean {
      const tag = tagOf(field)
      if (tag === undefined) return false
      const sp = SETPOINTS[tag]
      if (sp) {
        if (Number.isFinite(value)) v[tag] = clamp(value, sp[0], sp[1])
        return true
      }
      if ((WRITABLE as readonly string[]).includes(tag)) {
        // 写进 manual 覆盖表（持久生效直到再次写入）；同时**写入即反馈**——
        // v 立即反映写入值，read 在下一拍（step 重算）之前也能看到（与 physics.ts 泵位手动直通同款约定）。
        manual[tag] = value
        v[tag] = value
        return true
      }
      return false
    },

    read(field: string): number | undefined {
      const tag = tagOf(field)
      if (tag === undefined) return undefined
      return round3(v[tag]!)
    },

    fields(): string[] {
      return TAGS.map((name) => `${PREFIX}${name}`)
    },

    writableFields(): string[] {
      return [...WRITABLE.map((name) => `${PREFIX}${name}`), `${PREFIX}cl2_dose_sp`]
    },

    reset,
  }
}
