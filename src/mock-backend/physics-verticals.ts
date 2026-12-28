/**
 * voltrus 四个垂直场景的因果物理模型（Phase 4）：发电机组机房 / MDP-01 电能计量 / 增压泵站 / 包装线。
 *
 * 参照上游 voltrus-scada `scenarios/wtp-hmi/verticals.py`（Verticals.genset / meters / booster）与
 * `scenarios/wtp-hmi/line.py`（Line）——**保留它们的因果链 / 周期剧本 / 阈值 / 趋势**，只把
 * `random.gauss` 换成 t 的确定性伪噪声，协议（Modbus / S7 / CIP）细节留给点位目录。
 *
 * 四个独立子模型，字段前缀固定：
 * - `genset_model.`（DSE7320 MKII + 2 × HGM9520N）：PLN 主电 720 s 周期里 c∈[480,630) 失电 →
 *   DSE7320 AMF 时序（485 s 起动延迟、485–489 s 起动马达、10 s 暖机、500–660 s 带载；市电回来后
 *   30 s 返回延迟 + 60 s 冷机）。B 侧两台 1000 kVA 机组：GEN-03 按 B 区负荷起停——
 *   off →(load_b>640) start(12 s) → sync(8 s 后且 |相位|<8°) → load(15 s) → run →(load_b<520 且 run>60 s)
 *   unload(12 s) → cool(45 s) → off；load/unload 期间 share3 在 0↔0.5 间线性过渡，GEN-02 常运吃剩余。
 *   同步表 slip/phase/dv 只在 sync 时非 0。
 * - `meters_model.`（PM5560 + 5 × PM5100 + 2 × PX3）：5 条馈线（f3 冷机随 chiller_stage 波动、
 *   高 THD-I）→ 进线功率/功率因数/三相电压电流/Hz/THD-V/THD-I → 电量累计（×20 演示加速）→
 *   90 s 滑窗需量；2 个机架 PDU（A02 的 GPU 批处理 job 把进风温度推过 80% 限值）；IT 负荷 = (f1+f2)×0.955，PUE = 进线/IT。
 * - `vsd_model.`（2 × VLT FC 302 + 2 × ACS580）：需求曲线 → want 1/2/3 台 → 按 P-01..P-04 顺序选 duty
 *   （P-02 在 540 s 周期的 c∈[300,420) 过流跳闸、被跳过）→ 母管压力向 sp − 0.45×lag 缓动（lag = duty 里
 *   hz<28 的台数：替泵没起来之前压力下探）→ flow = demand×min(1, pd/sp) → 各泵 hz 缓动到
 *   clamp(33+15×q_each/190, 30, 50) → rpm / kW(∝hz³) / 电流 / 散热器温度 / 直流母线；水池液位按 (进水−出水) 积分。
 * - `packaging_model.`（S7-1500 灌装 / NJ501 封盖 / iQ-R 贴标 / S7-1200 装箱 + G120）：4 台机器经 3 个
 *   累积缓冲区串联——下游停机 → 缓冲满 → 上游阻塞（code 20）；上游停机 → 下游饿死（code 10）；
 *   每台各有故障窗口 (period, dur, off, code)；speed 跟随上游缓冲充满度；按班次累计 run/total/rej/down →
 *   OEE = 可用率 × 性能 × 质量；班次 8 h 按内部时钟确定性轮转清零（不读墙钟）。
 *
 * 确定性：**无 Math.random / Date.now**。voltrus 的 `random.gauss(0, s)` 换成 `nz(t, seed, s)`
 * （三路不可通约正弦叠加，幅度 ≈ ±s，每个调用点独立 seed），`random.uniform` 换成 t 的哈希；
 * 同初始态、同 dt 序列 → 完全相同的轨迹（与 physics.ts 的契约一致）。
 *
 * 与 physics.ts 的关系：`createPlantPhysics()` 内部持有一个本实例——tick 同步推进、read 在既有分支
 * 都 miss 时兜底转发、`modeledFields()` 追加字段全名（realtime.valueAt 据此优先读模型）、reset 同步。
 * 本文件零 IO、不 import 目录/时钟/随机数，浏览器预览（lib/sim-curve.ts）同样可用；
 * 字段目录（标签/单位/精度/量程/报警限）单源于 `screen-assets/vertical-catalog.ts`，两边集合由单测钉死。
 */

export interface VerticalPhysics {
  /** 推进 dt 秒（≤ 0 忽略，> 30 s 截断——与 PlantPhysics.DT_CAP 同口径） */
  tick(dtSec: number): void
  /** 命令写入；本阶段四个模型均为只读（暂无可写点），一律 false——保留接口 */
  applyWrite(field: string, value: number): boolean
  /** 当前值（已按 3 位小数舍入；布尔位 0/1；未建模字段 undefined） */
  read(field: string): number | undefined
  /** 建模字段全名清单（`<prefix><tag>`，顺序即目录顺序） */
  fields(): string[]
  /** 回固定初态 */
  reset(): void
}

// ── 工具 ─────────────────────────────────────────────────────────────────────

const DT_CAP = 30

function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x))
}

/** 一阶速率限幅趋近（voltrus `ramp`）：每拍最多走 rate×dt */
function ramp(x: number, target: number, rate: number, dt: number): number {
  return x + clamp(target - x, -rate * dt, rate * dt)
}

/** 3 位小数舍入；`+ 0` 把 −0 归成 0（读数面不该出现 −0） */
function round3(x: number): number {
  return Math.round(x * 1000) / 1000 + 0
}

/** Python 语义的非负取模（JS 的 % 对负数返回负值） */
function posMod(x: number, m: number): number {
  return ((x % m) + m) % m
}

/** 折到 (−180, 180] 区间的角度 */
function wrap180(x: number): number {
  return posMod(x + 180, 360) - 180
}

/**
 * 确定性伪噪声：三路不可通约正弦叠加，均值 0、幅度 ≈ ±amp，连续且无周期重合——
 * 替代 voltrus 的 `random.gauss(0, amp)`。每个调用点用独立 seed，字段间不相关。
 */
function nz(t: number, seed: number, amp: number): number {
  return amp * (
    0.5 * Math.sin(t * 1.618 + seed * 1.3) +
    0.3 * Math.sin(t * 3.732 + seed * 2.9) +
    0.2 * Math.sin(t * 7.113 + seed * 0.7)
  )
}

/** 确定性 [lo, hi) 均匀"随机"（t 的哈希）——替代 `random.uniform(lo, hi)` */
function detUniform(t: number, seed: number, lo: number, hi: number): number {
  const s = Math.sin(t * 12.9898 + seed * 78.233) * 43758.5453
  return lo + (hi - lo) * (s - Math.floor(s))
}

interface SubModel {
  /** 字段前缀（含点），如 'genset_model.' */
  readonly prefix: string
  /** 不含前缀的 tag 清单（顺序即目录顺序） */
  readonly tags: readonly string[]
  /** 推进 dt（秒）；dt = 0 只重算瞬时量（reset 后的首拍前读数） */
  tick(dt: number): void
  /** 未声明的 tag → undefined；已声明但本拍没算出来也 → undefined（不伪造 0） */
  read(tag: string): number | undefined
  reset(): void
}

// ── genset_model：发电机组机房（verticals.py Verticals.genset）──────────────

const GENSET_PREFIX = 'genset_model.'
const GENSET_TAGS = [
  'm_v', 'm_hz', 'm_ok', 'qm', 'qg1', 'load_a_kw',
  'g1_auto', 'g1_run', 'g1_v', 'g1_hz', 'g1_kw', 'g1_rpm', 'g1_oil', 'g1_ct', 'g1_fuel', 'g1_batt', 'g1_hours',
  'bus_v', 'bus_hz', 'load_b_kw',
  'g2_run', 'g2_brk', 'g2_v', 'g2_hz', 'g2_kw', 'g2_share', 'g2_rpm', 'g2_oil', 'g2_ct', 'g2_fuel', 'g2_batt', 'g2_hours',
  'g3_run', 'g3_brk', 'g3_v', 'g3_hz', 'g3_kw', 'g3_share', 'g3_rpm', 'g3_oil', 'g3_ct', 'g3_fuel', 'g3_batt', 'g3_hours',
  'sync_slip', 'sync_phase', 'sync_dv',
]

type G3Phase = 'off' | 'start' | 'sync' | 'load' | 'run' | 'unload' | 'cool'

interface GenState {
  rpm: number
  /** 冷却液温度 °C */
  ct: number
  /** 日用油箱液位 % */
  fuel: number
  /** 运行小时 h */
  hours: number
}

function createGensetModel(): SubModel {
  let t = 0
  let out: Record<string, number> = {}
  let g1: GenState
  let g2: GenState
  let g3: GenState
  let phase: G3Phase
  /** GEN-03 当前阶段已持续时间（s） */
  let tmr: number
  let syncAngle: number

  function reset(): void {
    t = 0
    g1 = { rpm: 0, ct: 42, fuel: 64, hours: 1268.4 }
    g2 = { rpm: 1500, ct: 84, fuel: 78, hours: 12483.7 }
    g3 = { rpm: 0, ct: 40, fuel: 71, hours: 11906.2 }
    phase = 'off'
    tmr = 0
    syncAngle = 140
    tick(0) // 首拍前读数 = 初态的瞬时量（主电在、GEN-02 常运、GEN-03 停）
  }

  function tick(dt: number): void {
    t += dt
    const v: Record<string, number> = {}

    // ── A 区：PLN 主电 + DSE7320 AMF ──
    const c = t % 720
    const mains = !(c >= 480 && c < 630)
    v.m_ok = mains ? 1 : 0
    v.m_v = mains ? 400 + 4 * Math.sin(t / 90) + nz(t, 1, 0.6) : 0
    v.m_hz = mains ? 50 + 0.03 * Math.sin(t / 41) + nz(t, 2, 0.01) : 0
    v.g1_auto = 1
    const sinceFail = c - 480
    const g1Run = c >= 485 && c < 720
    const cranking = c >= 485 && c < 489
    const onLoad = c >= 500 && c < 660
    v.qg1 = onLoad ? 1 : 0
    v.qm = mains && !onLoad ? 1 : 0
    const loadA = 245 + 35 * Math.sin(t / 170) + nz(t, 3, 2)
    v.load_a_kw = v.qm || v.qg1 ? loadA : 0
    v.g1_run = g1Run && !cranking ? 1 : 0
    const rpmTarget = g1Run && !cranking ? 1500 : cranking ? 220 : 0
    g1.rpm = Math.max(0, ramp(g1.rpm, rpmTarget, 600, dt) + (g1Run ? nz(t, 4, 3) : 0))
    const up = g1.rpm > 1400
    // 带载初瞬（since_fail<22）：频率/电压的负载突降跌落
    const dip = onLoad && sinceFail < 22
    v.g1_hz = g1.rpm / 30 + (up ? nz(t, 5, 0.02) : 0) - (dip ? 0.4 : 0)
    v.g1_v = up ? 400 + nz(t, 6, 0.8) - (dip ? 14 : 0) : (g1.rpm / 1500) * 380
    v.g1_kw = onLoad ? loadA : 0
    v.g1_rpm = g1.rpm
    v.g1_oil = g1Run ? (420 - 0.12 * g1.ct + nz(t, 7, 3)) * Math.min(1, g1.rpm / 1500) : 0
    g1.ct = ramp(g1.ct, g1Run ? 78 + 0.04 * v.g1_kw : 42, g1Run ? 0.6 : 0.08, dt)
    v.g1_ct = g1.ct
    v.g1_batt = cranking ? 22.4 + nz(t, 8, 0.1) : (g1Run ? 27.6 : 26.9) + nz(t, 9, 0.03)
    if (g1Run) {
      g1.fuel -= (0.012 + 0.00008 * v.g1_kw) * dt // 加速：日用油箱几分钟内可见下降
      g1.hours += dt / 3600
    }
    if (g1.fuel < 18) g1.fuel = 92 // 从储油罐补油
    v.g1_fuel = g1.fuel
    v.g1_hours = g1.hours

    // ── B 区：两台 1000 kVA 同步并联，GEN-03 按负荷起停 ──
    const loadB = 700 + 230 * Math.sin(t / 260) + 60 * Math.sin(t / 47) + nz(t, 10, 6)
    v.load_b_kw = loadB
    tmr += dt
    const slip = (): number => Math.max(0.04, 0.22 - 0.012 * tmr)
    let ph = phase
    // dt = 0 只做首拍前求值（reset 后读数）：不推进状态机，初态相位 = 上游 __init__ 的 off
    if (dt > 0) {
      if (ph === 'off' && loadB > 640) {
        phase = 'start'; tmr = 0
      } else if (ph === 'start' && tmr > 12) {
        phase = 'sync'; tmr = 0
        syncAngle = detUniform(t, 7, -170, 170)
      } else if (ph === 'sync') {
        syncAngle = wrap180(syncAngle + 360 * slip() * dt)
        if (tmr > 8 && Math.abs(syncAngle) < 8) { phase = 'load'; tmr = 0 }
      } else if (ph === 'load' && tmr > 15) {
        phase = 'run'; tmr = 0
      } else if (ph === 'run' && loadB < 520 && tmr > 60) {
        phase = 'unload'; tmr = 0
      } else if (ph === 'unload' && tmr > 12) {
        phase = 'cool'; tmr = 0
      } else if (ph === 'cool' && tmr > 45) {
        phase = 'off'; tmr = 0
      }
    }
    ph = phase
    const g3Brk = ph === 'load' || ph === 'run' || ph === 'unload'
    let share3 = 0
    if (ph === 'load') share3 = (0.5 * tmr) / 15
    else if (ph === 'run') share3 = 0.5
    else if (ph === 'unload') share3 = 0.5 * (1 - tmr / 12)
    const busHz = 50 + 0.05 * Math.sin(t / 33) + nz(t, 11, 0.01)
    v.bus_hz = busHz
    const busV = 400 + 2 * Math.sin(t / 71) + nz(t, 12, 0.5)
    v.bus_v = busV
    for (const k of [2, 3] as const) {
      const st = k === 2 ? g2 : g3
      const brk = k === 2 ? true : g3Brk
      const share = k === 2 ? 1 - share3 : share3
      const running = k === 2 || ph !== 'off'
      v[`g${k}_run`] = running ? 1 : 0
      v[`g${k}_brk`] = brk ? 1 : 0
      st.rpm = Math.max(0, ramp(st.rpm, running ? 1500 : 0, 300, dt) + (running ? nz(t, 13 + k, 2) : 0))
      const kw = brk ? Math.max(0, loadB * share + nz(t, 15 + k, 3)) : 0
      v[`g${k}_rpm`] = st.rpm
      v[`g${k}_kw`] = kw
      v[`g${k}_share`] = (kw / 800) * 100 // 占 800 kW 额定的百分比
      if (brk) {
        v[`g${k}_hz`] = busHz
        v[`g${k}_v`] = busV + nz(t, 17 + k, 0.4)
      } else {
        // 未并网：频率跟转速（sync 时叠滑差），电压跟转速比例
        v[`g${k}_hz`] = st.rpm / 30 + (ph === 'sync' ? slip() : 0)
        v[`g${k}_v`] = Math.min(1, st.rpm / 1500) * (ph === 'sync' ? 403 : 400) + (running ? nz(t, 19 + k, 0.5) : 0)
      }
      v[`g${k}_oil`] = running ? (450 - 0.15 * st.ct + nz(t, 21 + k, 3)) * Math.min(1, st.rpm / 1500) : 0
      // GEN-03 散热器该清洗了：带一半负荷时冷却液爬过 95 °C
      st.ct = ramp(st.ct, running ? 78 + (k === 2 ? 0.02 : 0.042) * kw : 40, running ? 0.4 : 0.06, dt)
      v[`g${k}_ct`] = st.ct
      v[`g${k}_batt`] = (running ? 27.5 : 26.8) + nz(t, 23 + k, 0.03)
      if (running) {
        st.fuel -= (0.004 + 0.00002 * kw) * dt
        st.hours += dt / 3600
      }
      if (st.fuel < 22) st.fuel = 95
      v[`g${k}_fuel`] = st.fuel
      v[`g${k}_hours`] = st.hours
    }
    const syncing = ph === 'sync'
    v.sync_slip = syncing ? slip() + nz(t, 27, 0.004) : 0
    v.sync_phase = syncing ? syncAngle : 0
    v.sync_dv = syncing ? Math.abs(v.g3_v - busV) : 0
    out = v
  }

  reset()

  return {
    prefix: GENSET_PREFIX,
    tags: GENSET_TAGS,
    tick,
    read: (tag) => (GENSET_TAGS.includes(tag) ? out[tag] : undefined),
    reset,
  }
}

// ── meters_model：MDP-01 电能计量（verticals.py Verticals.meters）────────────

const METERS_PREFIX = 'meters_model.'
const METERS_TAGS = [
  'in_v1', 'in_v2', 'in_v3', 'in_i1', 'in_i2', 'in_i3', 'in_kw', 'in_kvar', 'in_pf', 'in_hz', 'in_thdv', 'in_thdi',
  'in_kwh', 'in_dmd',
  'f1_kw', 'f1_kwh', 'f1_pf', 'f1_i', 'f1_thdi',
  'f2_kw', 'f2_kwh', 'f2_pf', 'f2_i', 'f2_thdi',
  'f3_kw', 'f3_kwh', 'f3_pf', 'f3_i', 'f3_thdi',
  'f4_kw', 'f4_kwh', 'f4_pf', 'f4_i', 'f4_thdi',
  'f5_kw', 'f5_kwh', 'f5_pf', 'f5_i', 'f5_thdi',
  'pdu1_i', 'pdu1_kw', 'pdu1_kwh', 'pdu1_v', 'pdu1_temp', 'pdu1_rh',
  'pdu2_i', 'pdu2_kw', 'pdu2_kwh', 'pdu2_v', 'pdu2_temp', 'pdu2_rh',
  'it_kw', 'pue',
]

/** 馈线：key、有功（kW，不含噪声）、功率因数、THD-I（%）、噪声幅度、噪声 seed */
interface FeederDef {
  k: string
  kw: (t: number, stage: number) => number
  pf: (stage: number) => number
  thdi: (stage: number) => number
  nzAmp: number
  seed: number
}

const FEEDERS: FeederDef[] = [
  { k: 'f1', kw: (t) => 150 + 6 * Math.sin(t / 130), pf: () => 0.985, thdi: () => 4.2, nzAmp: 0.6, seed: 31 },
  { k: 'f2', kw: (t) => 142 + 5 * Math.sin(t / 150 + 1), pf: () => 0.983, thdi: () => 4.6, nzAmp: 0.6, seed: 32 },
  { k: 'f3', kw: (_t, s) => 55 + 85 * s, pf: (s) => 0.86 + 0.04 * s, thdi: (s) => 24 + 10 * s, nzAmp: 1.5, seed: 33 },
  { k: 'f4', kw: (t) => 40 + 5 * Math.sin(t / 95), pf: () => 0.89, thdi: () => 11, nzAmp: 0.6, seed: 34 },
  { k: 'f5', kw: (t) => 21 + 2 * Math.sin(t / 400), pf: () => 0.92, thdi: () => 17, nzAmp: 0.3, seed: 35 },
]
const FEEDER_INIT_KWH = [1_402_118, 1_377_904, 1_120_655, 512_380, 241_906]
/** 电量累计演示加速：×20 让计数器肉眼可见地走 */
const ENERGY_ACCEL = 20
/** 需量滑窗（秒）——voltrus 把 15 min 压缩到 90 s，好跟上冷机的摆动 */
const DMD_WINDOW_SEC = 90
const SQRT3_400 = Math.sqrt(3) * 400

function createMetersModel(): SubModel {
  let t = 0
  let out: Record<string, number> = {}
  let inKwh: number
  let pdu1Kwh: number
  let pdu2Kwh: number
  let pdu1Temp: number
  let pdu2Temp: number
  let fKwh: number[]
  let dmd: Array<{ t: number; kw: number }>

  function reset(): void {
    t = 0
    inKwh = 4_812_330
    pdu1Kwh = 38_214.6
    pdu2Kwh = 51_087.3
    pdu1Temp = 23.2
    pdu2Temp = 23.6
    fKwh = [...FEEDER_INIT_KWH]
    dmd = []
    tick(0)
  }

  function tick(dt: number): void {
    t += dt
    const v: Record<string, number> = {}
    // 冷机 VSD 级数：0.55–1.0 摆动（周期 210 s × 2π）
    const stage = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(t / 210))
    const vLn = [0, 2.1, 4.2].map((ph, i) => 230.5 + 1.2 * Math.sin(t / 200 + ph) + nz(t, 46 + i, 0.15))

    let kwSum = 0
    let kvarSum = 0
    let thdiSum = 0
    FEEDERS.forEach((f, i) => {
      const kw = f.kw(t, stage) + nz(t, f.seed, f.nzAmp)
      const pf = clamp(f.pf(stage) + nz(t, f.seed + 5, 0.002), 0.5, 1)
      const thdi = f.thdi(stage)
      fKwh[i] += ((kw * dt) / 3600) * ENERGY_ACCEL
      v[`${f.k}_kw`] = kw
      v[`${f.k}_kwh`] = fKwh[i]
      v[`${f.k}_pf`] = pf
      v[`${f.k}_i`] = (kw * 1000) / (SQRT3_400 * pf)
      v[`${f.k}_thdi`] = thdi + nz(t, f.seed + 10, 0.2)
      kwSum += kw
      kvarSum += kw * Math.tan(Math.acos(pf))
      thdiSum += thdi * kw
    })
    // 进线 = 馈线之和 × 变压器/线路损耗系数
    const kwIn = kwSum * 1.015
    const kvarIn = kvarSum * 1.02
    const pfIn = kwIn / Math.hypot(kwIn, kvarIn)
    const iAvg = (kwIn * 1000) / (SQRT3_400 * pfIn)
    const iBias = [0.03, -0.02, -0.01]
    for (let ph = 1; ph <= 3; ph++) {
      v[`in_v${ph}`] = vLn[ph - 1]
      v[`in_i${ph}`] = iAvg * (1 + iBias[ph - 1]) + nz(t, 49 + ph, 1.5)
    }
    v.in_kw = kwIn
    v.in_kvar = kvarIn
    v.in_pf = pfIn
    v.in_hz = 50 + 0.03 * Math.sin(t / 45) + nz(t, 52, 0.01)
    v.in_thdv = 2.4 + 1.6 * stage + nz(t, 53, 0.05)
    v.in_thdi = thdiSum / kwSum + nz(t, 54, 0.2)
    inKwh += ((kwIn * dt) / 3600) * ENERGY_ACCEL
    v.in_kwh = inKwh
    // 滑窗需量：保留最近 90 s 的进线功率样本取均值（时间窗而非样本数——dt 可变）
    dmd.push({ t, kw: kwIn })
    while (dmd.length > 0 && t - dmd[0].t > DMD_WINDOW_SEC) dmd.shift()
    v.in_dmd = dmd.reduce((s, x) => s + x.kw, 0) / dmd.length

    // 机架 PDU：A01 存储节点基本平稳；A02 GPU 节点批处理 job（周期 75 s × 2π）把进风推过 80%
    const job = clamp(Math.sin(t / 75) * 1.6 - 0.4, 0, 1)
    for (const r of [1, 2] as const) {
      const base = r === 1 ? 14.2 : 17.5
      const vin = vLn[r - 1] + nz(t, 55 + r, 0.1)
      const amps = base + (r === 2 ? 9.5 * job : 0.8 * Math.sin(t / 60)) + nz(t, 57 + r, 0.1)
      const kw = (vin * amps * 0.97) / 1000
      const kwh = (r === 1 ? pdu1Kwh : pdu2Kwh) + ((kw * dt) / 3600) * ENERGY_ACCEL
      if (r === 1) pdu1Kwh = kwh
      else pdu2Kwh = kwh
      const temp0 = r === 1 ? pdu1Temp : pdu2Temp
      const target = 23.2 + (r === 2 ? 2.6 * job : 0) + 0.3 * Math.sin(t / 300)
      const temp = temp0 + (target - temp0) * 0.02 * dt
      if (r === 1) pdu1Temp = temp
      else pdu2Temp = temp
      v[`pdu${r}_v`] = vin
      v[`pdu${r}_i`] = amps
      v[`pdu${r}_kw`] = kw
      v[`pdu${r}_kwh`] = kwh
      v[`pdu${r}_temp`] = temp
      v[`pdu${r}_rh`] = 52 + 3 * Math.sin(t / 500 + r) + nz(t, 59 + r, 0.2)
    }
    // IT 负荷（UPS 输出）与 PUE
    v.it_kw = (v.f1_kw + v.f2_kw) * 0.955
    v.pue = kwIn / v.it_kw
    out = v
  }

  reset()

  return {
    prefix: METERS_PREFIX,
    tags: METERS_TAGS,
    tick,
    read: (tag) => (METERS_TAGS.includes(tag) ? out[tag] : undefined),
    reset,
  }
}

// ── vsd_model：增压泵站（verticals.py Verticals.booster）────────────────────

const VSD_PREFIX = 'vsd_model.'
const PUMP_TAGS = ['run', 'fault', 'hz', 'rpm', 'amp', 'kw', 'temp', 'dc', 'code'] as const
const VSD_TAGS = ['lvl', 'ps', 'pd', 'sp', 'flow', 'kw', 'sec', ...[1, 2, 3, 4].flatMap((n) => PUMP_TAGS.map((s) => `p${n}_${s}`))]
/** P-01..P-04：型号 / 额定 kW / 跳闸码（Danfoss 13 = 过流，ABB 2310 = 过流） */
const PUMPS = [
  { model: 'Danfoss VLT FC 302', rated: 37, tripCode: 13 },
  { model: 'Danfoss VLT FC 302', rated: 37, tripCode: 13 },
  { model: 'ABB ACS580', rated: 45, tripCode: 2310 },
  { model: 'ABB ACS580', rated: 45, tripCode: 2310 },
]
const VSD_SP = 4.5

function createVsdModel(): SubModel {
  let t = 0
  let out: Record<string, number> = {}
  let hz: number[]
  let temp: number[]
  let lvl: number
  let pd: number

  function reset(): void {
    t = 0
    hz = [0, 0, 0, 0]
    temp = [40, 40, 40, 40]
    lvl = 68
    pd = VSD_SP
    tick(0)
  }

  function tick(dt: number): void {
    t += dt
    const v: Record<string, number> = {}
    const demand = 300 + 120 * Math.sin(t / 240) + 30 * Math.sin(t / 37) + nz(t, 61, 3)
    const c = t % 540
    const p2Trip = c >= 300 && c < 420
    const want = demand < 190 ? 1 : demand < 360 ? 2 : 3
    // 主泵按 P-01、P-02、P-03 顺序，P-04 只在有人跳闸时顶上
    const avail = [0, 1, 2, 3].filter((i) => !(i === 1 && p2Trip))
    const duty = new Set(avail.slice(0, want))
    // 母管压力：duty 里有泵还没升到 28 Hz 时目标压力下探，替泵起来后回升
    let lag = 0
    for (const i of duty) if (hz[i] < 28) lag += 1
    const targetPd = VSD_SP - 0.45 * lag + 0.04 * Math.sin(t / 23)
    pd += (targetPd - pd) * 0.25 * dt + nz(t, 62, 0.006)
    const flow = Math.max(0, demand * Math.min(1, pd / VSD_SP))
    v.flow = flow
    const qEach = flow / Math.max(1, duty.size)
    let totalKw = 0
    PUMPS.forEach((p, i) => {
      const tripped = i === 1 && p2Trip
      const hzTarget = duty.has(i) ? clamp(33 + (15 * qEach) / 190, 30, 50) : 0
      if (tripped) hz[i] = 0 // 跳闸自由停车
      else hz[i] = Math.max(0, ramp(hz[i], hzTarget, 2.5, dt) + (hzTarget ? nz(t, 63 + i, 0.05) : 0))
      const f = hz[i]
      const kw = f > 0.5 ? p.rated * 0.82 * (f / 50) ** 3 + 1.2 : 0
      const kwOut = kw + (kw ? nz(t, 67 + i, 0.1) : 0)
      temp[i] += (36 + 0.9 * kw - temp[i]) * 0.01 * dt
      v[`p${i + 1}_run`] = f > 0.5 ? 1 : 0
      v[`p${i + 1}_fault`] = tripped ? 1 : 0
      v[`p${i + 1}_hz`] = f
      v[`p${i + 1}_rpm`] = f * 29.6
      v[`p${i + 1}_amp`] = kw ? (kw * 1000) / (SQRT3_400 * 0.86 * 0.94) + 9 : 0
      v[`p${i + 1}_kw`] = kwOut
      v[`p${i + 1}_temp`] = temp[i]
      v[`p${i + 1}_dc`] = 561 - 0.15 * kw + nz(t, 71 + i, 0.8)
      v[`p${i + 1}_code`] = tripped ? p.tripCode : 0
      totalKw += kwOut
    })
    v.kw = totalKw
    v.sec = flow > 20 ? totalKw / flow : 0
    // 吸入压力用本拍开始时的液位（显式欧拉），液位再按 (进水 − 出水) 积分
    v.ps = 0.35 + 0.006 * lvl - 0.0003 * flow + nz(t, 75, 0.004)
    const inflow = 300 + 40 * Math.sin(t / 600)
    lvl = clamp(lvl + ((inflow - flow) / 2500) * dt * 0.3, 5, 99)
    v.lvl = lvl
    v.sp = VSD_SP
    v.pd = pd
    out = v
  }

  reset()

  return {
    prefix: VSD_PREFIX,
    tags: VSD_TAGS,
    tick,
    read: (tag) => (VSD_TAGS.includes(tag) ? out[tag] : undefined),
    reset,
  }
}

// ── packaging_model：包装线 Line 2（line.py Line）─────────────────────────────

const PACK_PREFIX = 'packaging_model.'
const MACHINE_TAGS = ['run', 'fault', 'code', 'speed', 'cycle', 'good', 'rej', 'oee', 'avail', 'perf', 'qual', 'down'] as const
const PACK_TAGS = [
  ...MACHINE_TAGS.map((s) => `m1_${s}`), 'm1_bowl', 'm1_temp',
  ...MACHINE_TAGS.map((s) => `m2_${s}`), 'm2_torque',
  ...MACHINE_TAGS.map((s) => `m3_${s}`), 'm3_stock',
  ...MACHINE_TAGS.map((s) => `m4_${s}`),
  'g120_run', 'g120_fault', 'g120_hz', 'g120_rpm', 'g120_amp', 'g120_torque', 'g120_kw',
  'line_oee', 'line_output', 'line_plan', 'line_rate', 'dt_jam', 'dt_material', 'dt_flow', 'dt_other',
]

interface MachineDef {
  k: string
  /** 额定速度（瓶/分；m4 按 24 瓶/箱折算） */
  rated: number
  /** 拒收率 */
  rej: number
  /** 班次起始的可用率 / 性能 */
  a0: number
  p0: number
  /** 故障窗口：周期 / 时长 / 偏移（s）与停机码 */
  period: number
  dur: number
  off: number
  code: number
}

const MACHINES: MachineDef[] = [
  { k: 'm1', rated: 300, rej: 0.003, a0: 0.91, p0: 0.94, period: 660, dur: 35, off: 300, code: 31 },
  { k: 'm2', rated: 330, rej: 0.005, a0: 0.93, p0: 0.92, period: 480, dur: 40, off: 120, code: 32 },
  { k: 'm3', rated: 330, rej: 0.008, a0: 0.88, p0: 0.93, period: 360, dur: 55, off: 200, code: 32 },
  { k: 'm4', rated: 336, rej: 0.002, a0: 0.90, p0: 0.92, period: 540, dur: 45, off: 420, code: 31 },
]
const BOTTLES_PER_CASE = 24
/** M1-M2 / M2-M3 / M3-M4 之间的累积缓冲（瓶） */
const BUFFER = [150, 150, 300]
const SHIFT_PLAN = 8 * 60 * 300 * 0.85
const SHIFT_SEC = 8 * 3600
/** 班次起始已运行秒数（确定性初值：像仿真启动时班次已经跑了一会儿） */
const SHIFT_ELAPSED0 = 2400
/** 灌装碗每 97 s 排空一次的掉量（voltrus 以 1 s 窗口计 4） */
const BOWL_DUMP = 4

interface MachineAcc {
  runS: number
  total: number
  rej: number
  downS: number
}
type CodeBucket = 'dt_jam' | 'dt_material' | 'dt_flow' | 'dt_other'

function createPackagingModel(): SubModel {
  let t = 0
  let out: Record<string, number> = {}
  let elapsed = 0
  let buf: number[]
  let acc: MachineAcc[]
  let codeMin: Record<CodeBucket, number>
  let m1Bowl: number
  let m3Stock: number
  let g120Hz: number

  const per = (m: MachineDef): number => (m.k === 'm4' ? BOTTLES_PER_CASE : 1)

  /** 班次累计器：像线已经跑了 elapsed 秒（按 a0/p0 回填），停机分摊到四个原因桶 */
  function startShift(el: number): void {
    elapsed = el
    acc = MACHINES.map((m) => {
      const run = el * m.a0
      const total = ((run * m.rated) / 60) * m.p0 / per(m)
      return { runS: run, total, rej: total * m.rej, downS: el - run }
    })
    const down = acc.reduce((s, a) => s + a.downS, 0) / 60
    codeMin = { dt_jam: down * 0.31, dt_material: down * 0.38, dt_flow: down * 0.24, dt_other: down * 0.07 }
  }

  function reset(): void {
    t = 0
    buf = BUFFER.map((b) => b * 0.5)
    m1Bowl = 62
    m3Stock = 71
    g120Hz = 0
    startShift(SHIFT_ELAPSED0)
    tick(0)
  }

  /** 单机 KPI：可用率 / 性能 / 质量 / OEE 都从班次累计器派生 */
  function machineOutputs(m: MachineDef, a: MachineAcc, state: number, speed: number): Record<string, number> {
    const p = per(m)
    const planned = Math.max(1, elapsed)
    const avail = Math.min(1, a.runS / planned)
    const perf = Math.min(1, ((a.total * p * 60) / m.rated) / Math.max(1, a.runS))
    const qual = 1 - a.rej / Math.max(1, a.total)
    const speedOut = speed / p
    return {
      [`${m.k}_run`]: state === 0 ? 1 : 0,
      [`${m.k}_fault`]: state === 31 || state === 32 || state === 41 ? 1 : 0,
      [`${m.k}_code`]: state,
      [`${m.k}_speed`]: speedOut,
      [`${m.k}_cycle`]: speed > 1 ? (m.k === 'm4' ? 60 / speedOut : 60000 / speed) : 0,
      [`${m.k}_good`]: Math.trunc(a.total - a.rej),
      [`${m.k}_rej`]: Math.trunc(a.rej),
      [`${m.k}_avail`]: avail * 100,
      [`${m.k}_perf`]: perf * 100,
      [`${m.k}_qual`]: qual * 100,
      [`${m.k}_oee`]: avail * perf * qual * 100,
      [`${m.k}_down`]: a.downS / 60,
    }
  }

  function tick(dt: number): void {
    t += dt
    const v: Record<string, number> = {}
    // 班次时钟：内部确定性累计，每 8 h 回绕 → 计数清零
    const newElapsed = (SHIFT_ELAPSED0 + t) % SHIFT_SEC
    if (newElapsed < elapsed - 60) startShift(0)
    elapsed = newElapsed
    const n = MACHINES.length
    const flows: number[] = new Array<number>(n).fill(0)
    MACHINES.forEach((m, i) => {
      const faulted = t > m.off && posMod(t - m.off, m.period) < m.dur
      const infeed = i > 0 ? buf[i - 1] : Number.POSITIVE_INFINITY
      const outfeedFull = i < n - 1 && buf[i] >= BUFFER[i] * 0.98
      const starved = infeed < 1
      const state = faulted ? m.code : starved ? 10 : outfeedFull ? 20 : 0
      // 下游机器跟随前方缓冲的充满度：半满即满速，低了按 0.35 + 1.3×fill 线性降速
      const fill = i === 0 ? 1 : buf[i - 1] / BUFFER[i - 1]
      const speed = state === 0
        ? m.rated * m.p0 * (i === 0 ? 1 : Math.min(1, 0.35 + 1.3 * fill)) * (1 + nz(t, 80 + i, 0.004))
        : 0
      let bottles = (speed / 60) * dt
      if (i > 0) {
        bottles = Math.min(bottles, buf[i - 1])
        buf[i - 1] -= bottles
      }
      if (i < n - 1) buf[i] += bottles
      flows[i] = bottles
      const a = acc[i]
      if (state === 0) {
        a.runS += dt
      } else {
        a.downS += dt
        const bucket: CodeBucket = state === 31 ? 'dt_jam' : state === 32 ? 'dt_material' : state === 10 || state === 20 ? 'dt_flow' : 'dt_other'
        codeMin[bucket] += dt / 60
      }
      a.total += bottles / per(m)
      a.rej += (bottles / per(m)) * m.rej
      Object.assign(v, machineOutputs(m, a, state, speed))
    })

    // ── 单机细节 ──
    // 灌装碗向 62% 回归，运行中每 97 s 排空一次（掉 4%；按 dt 归一，1 s 窗口内合计仍是 4）
    const dump = v.m1_run === 1 && t % 97 < 1 ? BOWL_DUMP * Math.min(1, dt) : 0
    m1Bowl = clamp(m1Bowl + (62 - m1Bowl) * 0.05 * dt + nz(t, 90, 0.3) - dump, 20, 90)
    v.m1_bowl = m1Bowl
    v.m1_temp = 21.5 + 0.8 * Math.sin(t / 400) + nz(t, 91, 0.03)
    // 封盖扭矩：夹头离合器磨损 → 480 s 斜坡从 180 爬到 235 Ncm；物料停机（换夹头）后回落
    const wear = posMod(t - 120, 480) / 480
    v.m2_torque = v.m2_run === 1 ? 180 + 55 * wear + nz(t, 92, 3) : 0
    // 贴标机标签余量：运行中消耗，code 32（物料停机 = 换卷）回 100
    if (v.m3_run === 1) m3Stock -= 0.012 * dt
    if (v.m3_code === 32) m3Stock = 100
    m3Stock = Math.max(0, m3Stock)
    v.m3_stock = m3Stock
    // Sinamics G120：进装箱机的累积输送带，频率跟随 M3-M4 缓冲充满度
    const conv = v.m3_run === 1 || v.m4_run === 1
    const hzTarget = conv ? 32 + (14 * buf[2]) / BUFFER[2] : 0
    g120Hz += (hzTarget - g120Hz) * Math.min(1, 0.8 * dt)
    const gRun = g120Hz > 1 ? 1 : 0
    const load = 0.55 + (0.35 * buf[2]) / BUFFER[2]
    v.g120_run = gRun
    v.g120_fault = 0
    v.g120_hz = g120Hz
    v.g120_rpm = g120Hz * 28.8
    v.g120_torque = load * 100 * gRun + nz(t, 93, 0.5) * gRun
    v.g120_kw = (2.2 * load * g120Hz) / 50
    v.g120_amp = (2.1 + 4.3 * load) * gRun + nz(t, 94, 0.02) * gRun

    // ── 线主站（灌装机 PLC 里）：本班产出 / 计划 / 瞬时速率 / 线 OEE / 停机分桶 ──
    const lineOut = v.m4_good * BOTTLES_PER_CASE
    v.line_output = lineOut
    v.line_plan = SHIFT_PLAN
    v.line_rate = dt > 0 ? (flows[n - 1] / dt) * 60 : 0
    const ideal = (Math.max(1, elapsed) * 300) / 60
    v.line_oee = Math.min(100, (lineOut / ideal) * 100)
    Object.assign(v, codeMin)
    out = v
  }

  reset()

  return {
    prefix: PACK_PREFIX,
    tags: PACK_TAGS,
    tick,
    read: (tag) => (PACK_TAGS.includes(tag) ? out[tag] : undefined),
    reset,
  }
}

// ── 组合 ─────────────────────────────────────────────────────────────────────

export function createVerticalPhysics(): VerticalPhysics {
  const models = [createGensetModel(), createMetersModel(), createVsdModel(), createPackagingModel()]
  const byPrefix = new Map(models.map((m) => [m.prefix, m] as const))
  const fields = models.flatMap((m) => m.tags.map((tag) => `${m.prefix}${tag}`))

  return {
    tick(dtSec: number): void {
      if (!Number.isFinite(dtSec) || dtSec <= 0) return
      const dt = Math.min(dtSec, DT_CAP)
      for (const m of models) m.tick(dt)
    },
    applyWrite(_field: string, _value: number): boolean {
      // 暂无可写点（四个模型全是只读因果量）；接口保留给后续的ATS/泵/线控制
      return false
    },
    read(field: string): number | undefined {
      const dot = field.indexOf('.')
      if (dot <= 0) return undefined
      const m = byPrefix.get(field.slice(0, dot + 1))
      if (!m) return undefined
      const v = m.read(field.slice(dot + 1))
      return v === undefined ? undefined : round3(v)
    },
    fields(): string[] {
      return [...fields]
    },
    reset(): void {
      for (const m of models) m.reset()
    },
  }
}
