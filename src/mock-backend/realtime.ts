/**
 * 实时值与告警仿真（docs/plans/2026-12-07-sim-backend.md M2）。
 *
 * 确定性：值 = f(t, field)——同一时刻永远同一值（无 Math.random；每 field 的相位/噪声种子
 * 来自 field 名的 FNV 哈希）。这让 history/batch 能按同一公式回放历史，且 e2e 可断言"有数"。
 * 例外（Phase 1 因果工艺模型，physics.ts）：`plant_tank.*` / `plant_pump.*` 四个字段读绑定物理实例的状态积分
 * （命令 → 流量爬坡 → 水位响应），bindPlantPhysics 绑定后由 valueAt 优先取用——不是 t 的函数。
 * Phase 2：同一实例的光伏子模型 `pv_model.*` 四个字段（辐照钟形 → 功率 → SOC/今日电量积分）
 * 同规则第二优先；另加通用阈值规则（ThresholdRule/PLANT_ALARM_RULES + AlarmEngine.tickRules），
 * 由 server tick 在 alarms.tick 旁评估——既有 flow_rate/co2/fault 剧本窗口原样保留。
 * 数据形状对齐 lib/sse.ts 实测帧（snapshot.points / datachange.changes 的 cell =
 * [ts, localTime, JSON字符串]）与 lib/alarms.ts 的告警条目/事件形状。
 *
 * 告警剧本（周期 300 s，由目录 LIMITS 真实评估——不是写死的假告警）：
 * - 120–150 s：dev_wm1.flow_rate 抬升越过 hh → key `dev_wm1.flow_rate.hh`（error/P1）；
 *   窗口结束回落 + 迟滞 → 后端发 clear（运行页横幅收敛）。
 * - 240–260 s：dev_pt1.fault 置真 → key `dev_pt1.fault`（error）。
 * 命令位（bool 控制类）：面板 $rsiot.send 写入后跟随（500 ms 生效延迟，演示"下发→反馈"先后）；
 * 其余点位 = 自动曲线，命令写入会被忽略（回执仍成功——仿真不模拟"拒绝"，剧本化失败留给后续）。
 */
import { IOT_DEVICES, PV_DEVICES, type DeviceMeta, type TagMeta } from '../screen-assets/iot-catalog'
import type { PlantPhysics } from './physics'

export interface SimDevice {
  devid: string
  ownerInst: string
  desc: string
  tags: TagMeta[]
}

export interface Cell {
  ts: number
  local: string
  /** JSON.stringify 后的值（rs-iot 帧形状：值一律字符串化） */
  raw: string
}

const PERIOD = 300
export const SIM_DEVICES: SimDevice[] = [
  ...IOT_DEVICES.map((d: DeviceMeta) => ({ devid: d.devid, ownerInst: 'sim-collector-1', desc: d.title, tags: d.tags })),
  // 光伏电站（2026-12-09）：站点 / 8 台组串逆变器 / 储能——只并进仿真设备表，不进 iot-catalog 的 IOT_DEVICES
  // （那 10 台被 15 张 iot 画面与 28 份投影基线硬编码引用）。
  ...PV_DEVICES.map((d: DeviceMeta) => ({ devid: d.devid, ownerInst: 'sim-collector-pv', desc: d.title, tags: d.tags })),
  // rs-iot 系统设备（self_monitor 实例）——e2e 老用例订阅 dev_id=rsiot，给两个静态点
  {
    devid: 'rsiot',
    ownerInst: 'self',
    desc: '采集器自身',
    tags: [
      { tag: 'uptime_s', label: '运行时长秒', unit: 's', dec: 0, min: 0, max: 1e9 },
      { tag: 'cpu_percent', label: 'CPU 占用', unit: '%', dec: 1, min: 0, max: 100 },
      // 演示画面 A/B（demo-screen）绑的报警位：周期窗口内为 1（与告警剧本不同 key，互不串台）
      { tag: 'alarm_active', label: '系统报警激活', unit: '', dec: 0, min: 0, max: 1, bool: true },
    ],
  },
  // 因果工艺模型（Phase 1，physics.ts）：值来自状态积分（命令 → 流量爬坡 → 水位响应），
  // 不是 t 的解析式——server.ts 启动 bind 权威实例、sim-curve.ts（浏览器预览）bind 无命令实例，
  // valueAt 对这四个字段优先读绑定实例（见下）。不动 dev_pt1 等任何既有字段的行为。
  // **一个 devid = 一个物理对象**（孪生纪律：设备图元 id = devid）：水箱与泵拆成两个设备，
  // 目录字段 = `${devid}.${tag}` → plant_tank.level / plant_tank.setpoint /
  // plant_pump.pump_run / plant_pump.flow。
  {
    devid: 'plant_tank',
    ownerInst: 'sim-collector-1',
    desc: '水箱 TK-101（液位积分 / PID 控水位）',
    tags: [
      { tag: 'level', label: '水箱液位', unit: '%', dec: 1, min: 0, max: 100 },
      { tag: 'setpoint', label: '水位设定', unit: '%', dec: 1, min: 0, max: 100 },
    ],
  },
  {
    devid: 'plant_pump',
    ownerInst: 'sim-collector-1',
    desc: '泵 P-101（布尔执行器 → 流量爬坡）',
    tags: [
      { tag: 'pump_run', label: '泵运行', unit: '', dec: 0, min: 0, max: 1, bool: true },
      { tag: 'flow', label: '泵流量', unit: 'LPM', dec: 1, min: 0, max: 150 },
    ],
  },
  // 光伏因果模型（Phase 2，physics.ts 同一实例）：辐照钟形 → 逆变器功率 → SOC/今日电量积分。
  // 落点与 plant 同款：独立 devid 只进 SIM_DEVICES，不动 iot-catalog 的 PV_DEVICES——
  // pv_plant/pv_ess 被 solar-pv 画面与 e2e 投影断言引用（station_kw/irr/soc 等既有字段保留解析曲线），
  // 新 tag 挂这里即"新增不迁移"，3D 投影设备数（24）也不受影响。
  {
    devid: 'pv_model',
    ownerInst: 'sim-collector-pv',
    desc: '光伏因果模型（辐照→功率→储能 SOC/今日电量）',
    tags: [
      { tag: 'irradiance', label: '辐照度（模型）', unit: 'W/m²', dec: 0, min: 0, max: 1200 },
      { tag: 'pv_total_kw', label: '站点总功率（模型）', unit: 'kW', dec: 1, min: 0, max: 925 },
      { tag: 'soc', label: '储能 SOC（模型）', unit: '%', dec: 2, min: 0, max: 100 },
      { tag: 'energy_today', label: '今日发电量（模型）', unit: 'kWh', dec: 2, min: 0, max: 8000 },
    ],
  },
]

const ALL = new Map<string, { dev: SimDevice; tag: TagMeta }>()
for (const dev of SIM_DEVICES) for (const tag of dev.tags) ALL.set(`${dev.devid}.${tag.tag}`, { dev, tag })

/** 命令可写位：目录里的 bool 控制类（负荷/断路器/风机/阀门）；报警/状态反馈位不可写 */
// 可写（面板下发后跟随）的布尔控制位。注意 dev_gm1.valve_pos 目前不在目录里：留着不碍事
// （valueAt 对未知 field 直接返回 null，命令只在目录里存在的点位上生效）
const WRITABLE = new Set(['dev_em1.load_status', 'dev_em1.breaker_status', 'dev_em2.load_status',
  'dev_em2.breaker_status', 'dev_em3.load_status', 'dev_em3.breaker_status',
  'dev_env1.fan_status', 'dev_pt1.valve_open', 'dev_wm1.valve_status', 'dev_gm1.valve_pos',
  // 因果工艺模型（physics.ts）：泵手动位与水位设定位——经 processDueCommands 落进绑定实例
  'plant_pump.pump_run', 'plant_tank.setpoint'])

export function isWritableField(field: string): boolean {
  return WRITABLE.has(field)
}

function fnv1a(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h
}

/** 写入的命令位（field → {value, at}）；at = 生效时刻（500ms 延迟跟随） */
const commands = new Map<string, { value: number; at: number }>()
export function applyCommand(field: string, value: number, nowMs = Date.now()): void {
  commands.set(field, { value, at: nowMs + 500 })
}

// ── 因果物理实例绑定（Phase 1，physics.ts） ─────────────────────────────────
// server.ts 起服务时 bind 权威实例（命令落这里、SSE 拍 tick 推进）；
// 浏览器侧 sim-curve.ts bind 一个无命令的预览实例（同一模型代码，避免"两套曲线"回归）。
// Phase 2：同一实例还携带光伏子模型（modeledPvFields），绑定后一并登记到 pvModeledSet。
let plantPhysics: PlantPhysics | null = null
let modeledSet = new Set<string>()
let pvModeledSet = new Set<string>()

/** 绑定/解绑（null）因果物理实例；绑定后 valueAt 对 modeledFields/modeledPvFields 优先读实例状态 */
export function bindPlantPhysics(inst: PlantPhysics | null): void {
  plantPhysics = inst
  modeledSet = inst ? new Set(inst.modeledFields()) : new Set()
  pvModeledSet = inst ? new Set(inst.modeledPvFields()) : new Set()
}

/** 当前绑定的物理实例（server.close 只在绑定的仍是自己时解绑） */
export function boundPlantPhysics(): PlantPhysics | null {
  return plantPhysics
}

/**
 * 把到生效时刻的 plant 命令兑现进绑定实例（server tick 每拍先调）。
 * applyCommand 只登记（500ms 生效语义不变）；modeled 字段的兑现入口在这里，
 * 不在 valueAt 里——history 回放会以任意 t 调 valueAt，读函数必须无副作用。
 */
export function processDueCommands(nowMs = Date.now()): void {
  if (!plantPhysics) return
  for (const [field, c] of commands) {
    if (!modeledSet.has(field) || nowMs < c.at) continue
    plantPhysics.applyWrite(field, c.value)
    commands.delete(field)
  }
}

function localTime(ms: number): string {
  const d = new Date(ms)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

/**
 * 点位在时刻 t（Unix **秒**，可为小数）的确定性值。
 * 曲线：量程中位 + 幅度 sin（field 哈希定相位）叠加慢漂移；energy 类单调爬升（累计量语义）。
 */
export function valueAt(field: string, tSec: number): number | string | boolean | null {
  const hit = ALL.get(field)
  if (!hit) return null
  const { tag } = hit
  // 因果工艺模型（physics.ts）优先：绑定实例的字段读状态积分，不走解析曲线。
  // 已知限制（Phase 1）：t 对这些字段无效——history 回放 plant_tank/plant_pump 只能取"当前"权威状态。
  // Phase 2：pv_model.*（光伏子模型，同一实例）同规则第二优先。
  if (modeledSet.has(field) || pvModeledSet.has(field)) {
    const v = plantPhysics?.read(field)
    if (v !== undefined) return v
  }
  // 命令位：写入后按命令值（生效延迟后）
  if (isWritableField(field)) {
    const c = commands.get(field)
    if (c && Date.now() >= c.at) return c.value
  }
  const seed = fnv1a(field)
  const phase = ((seed & 0xffff) / 0xffff) * Math.PI * 2
  const slow = ((seed >>> 16) & 0xff) / 255
  if (tag.bool) {
    // 反馈/报警位：默认 0；fault 类按剧本窗口
    if (field === 'dev_pt1.fault') {
      const c = tSec % PERIOD
      return c >= 240 && c < 260 ? 1 : 0
    }
    if (field === 'rsiot.alarm_active') {
      // 演示画面 A 的报警二值色：wm1 流量越限窗口同步（画面联动剧本）
      const c = tSec % PERIOD
      return c >= 120 && c < 150 ? 1 : 0
    }
    if (field === 'dev_em1.overload_alarm' || field === 'dev_em2.overload_alarm') {
      const c = tSec % PERIOD
      return c >= 120 && c < 150 ? 1 : 0
    }
    // 断路器/负荷/风机/阀门：默认投运=1（现场语义：停役才 0）。
    // `valve_status` 与 `valve_open` 同族（水表/燃气表的"阀门"位，标签就叫"阀门"）——此前漏了它，
    // 结果绑它的图元运行页恒显"停止/关"（2026-12-08 按注释意图补齐）。
    // 报警/异常类（leak_alarm / reverse_flow / cover_tamper / overload_alarm / *_fault / alarm）不在名单里 → 默认 0。
    return tag.tag === 'breaker_status' || tag.tag === 'load_status' || tag.tag === 'valve_open' ||
      tag.tag === 'valve_status' || tag.tag === 'fan_status'
      ? 1
      : 0
  }
  /**
   * 正常态必须落在报警限值的安全区内（目录注释的设计前提：HP-HMI 正常态灰阶——
   * 恒定报警的画面没法演示）。有告警限值的数值点：中心取安全区中点、幅度 18%；
   * 无限值：量程中位、12–22%。告警只由剧本窗口产生。
   */
  const lim = tag.limits
  const hiSafe = lim ? [lim.h, lim.hh].filter((x): x is number => x !== undefined).sort((a, b) => a - b)[0] : undefined
  const loSafe = lim ? [lim.l, lim.ll].filter((x): x is number => x !== undefined).sort((a, b) => b - a)[0] : undefined
  const lo = Math.max(tag.min, loSafe ?? tag.min)
  const hi = Math.min(tag.max, hiSafe ?? tag.max)
  const hasSafe = hiSafe !== undefined || loSafe !== undefined
  const center = hasSafe && hi > lo ? (lo + hi) / 2 : (tag.min + tag.max) / 2
  const span = hasSafe && hi > lo ? hi - lo : tag.max - tag.min
  const amp = span * (hasSafe ? 0.18 : 0.12 + 0.1 * slow)
  const wobble = Math.sin(tSec / (37 + 40 * slow) + phase) * amp + Math.sin(tSec / 7.3 + phase * 2) * amp * 0.25
  let v = center + wobble
  // 累计电能/流量：单调递增（BI 累计模式与趋势图的"爬升"形态需要它）
  if (tag.tag.startsWith('energy') || tag.tag.startsWith('total')) {
    v = ((tSec / 86400) * ((tag.max - tag.min) / 6) + ((seed & 0xff) / 255) * tag.max * 0.3) % (tag.max + 1)
  }
  // 告警剧本：wm1 流量 120–150s 越 hh（31.9）→ 运行页横幅 / L1 红态的可见来源
  if (field === 'dev_wm1.flow_rate') {
    const c = tSec % PERIOD
    if (c >= 120 && c < 150) v = 32.2 + Math.sin(tSec / 3) * 0.2
  }
  // 告警剧本：env1 CO₂ 240–265s 越 hh（830）
  if (field === 'dev_env1.co2') {
    const c = tSec % PERIOD
    if (c >= 240 && c < 265) v = 845 + Math.sin(tSec / 4) * 6
  }
  // 演示剧本：吸水罐液位在 8–92% 之间缓慢往复（周期 240s）——2D 液柱与 3D 罐体液面
  // 都看得见明显升降。默认曲线只有安全区中位 ±12–22%，罐子看着几乎不动。
  if (field === 'dev_pt1.level') {
    v = 50 + 42 * Math.sin((tSec * Math.PI * 2) / 240)
  }
  // 光伏剧本（2026-12-09）：站点功率/辐照度按 240 s 一个"昼夜"钟形，夜间归零——
  // 趋势图能看出日夜，3D 里 8 台逆变器的运行灯也跟着熄/亮，而不是一条永远平的中位线。
  if (field === 'pv_plant.station_kw' || field === 'pv_plant.irr') {
    const day = Math.max(0, Math.sin(((tSec % 240) / 240) * Math.PI))
    v = field === 'pv_plant.station_kw' ? 925 * day : 1050 * day
  }
  const dec = Math.min(100, Math.max(0, Math.trunc(tag.dec)))
  return Number(clamp(v, tag.min, tag.max).toFixed(dec))
}

/** 帧 cell：snapshot/datachange 共用（值字符串化 JSON） */
export function cellAt(field: string, tSec: number, nowMs = Date.now()): Cell | undefined {
  const v = valueAt(field, tSec)
  if (v === null) return undefined
  return { ts: Math.floor(tSec), local: localTime(nowMs), raw: JSON.stringify(v) }
}

/** dev_id 列表 → 该批设备全部点位的 snapshot points（连接即全量，rs-iot 同语义） */
export function snapshotPoints(devs: string[], tSec: number, nowMs = Date.now()): Record<string, [number, string, string]> {
  const wanted = new Set(devs)
  const out: Record<string, [number, string, string]> = {}
  for (const [field] of ALL) {
    const dev = field.slice(0, field.indexOf('.'))
    if (!wanted.has(dev)) continue
    const c = cellAt(field, tSec, nowMs)
    if (c) out[field] = [c.ts, c.local, c.raw]
  }
  return out
}

// ── 告警评估（对 LIMITS 的真实评估 + 迟滞） ────────────────────────────────

export interface SimAlarm {
  key: string
  level: 'info' | 'warn' | 'error'
  source: string
  message: string
  ts: string
}

interface ActiveAlarm extends SimAlarm { count: number }

/**
 * 通用阈值规则（Phase 2）：进 tick 的模型量告警——与目录 LIMITS 剧本（tick 对 catalog 点位的
 * 真实评估）互补，只增不改（flow_rate/co2/fault 剧本窗口原样保留）。规则按 field 从取值函数
 * 读当前值，连续 debounce 拍越限才 fire（去抖防边界抖动），回落到阈值 ∓ hysteresis 以内自动 clear。
 */
export interface ThresholdRule {
  /** 告警 key（不得与目录 `${field}.{hh|h|l|ll}` 形态撞车——用 hi/lo 等自有后缀） */
  key: string
  field: string
  op: '>=' | '<=' | '>' | '<'
  threshold: number
  level: 'info' | 'warn' | 'error'
  message: string
  /** 连续越限拍数去抖（缺省 3） */
  debounce?: number
  /** 恢复回差（越限方向内缩，缺省 1） */
  hysteresis?: number
}

/** Phase 2 缺省规则：水箱高/低液位 + 储能低电量（文案只作提示，e2e 断言 key 存在性） */
export const PLANT_ALARM_RULES: ThresholdRule[] = [
  { key: 'plant_tank.level.hi', field: 'plant_tank.level', op: '>=', threshold: 85, level: 'warn', message: '水箱液位高（≥85%）' },
  { key: 'plant_tank.level.lo', field: 'plant_tank.level', op: '<=', threshold: 15, level: 'warn', message: '水箱液位低（≤15%）' },
  { key: 'pv_model.soc.lo', field: 'pv_model.soc', op: '<=', threshold: 15, level: 'warn', message: '储能低电量（SOC≤15%）' },
]

export class AlarmEngine {
  private actives = new Map<string, ActiveAlarm>()
  private listeners = new Set<(e: { action: 'fire' | 'clear'; key: string; level?: string; source?: string; message?: string; ts?: string }) => void>()
  /** Phase 2 阈值规则与其去抖状态（key → 连续越限拍数） */
  private rules: ThresholdRule[] = []
  private ruleStreak = new Map<string, number>()

  onEvent(fn: (e: { action: 'fire' | 'clear'; key: string; level?: string; source?: string; message?: string; ts?: string }) => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  /** 每拍评估全部带限值的数值点位（h=warn，hh=error；ll/l 同理向下）。迟滞 = 量程 1%。 */
  tick(tSec: number): void {
    const iso = new Date(tSec * 1000).toISOString()
    const seen = new Set<string>()
    for (const [field, { tag }] of ALL) {
      if (tag.bool || !tag.limits) continue
      const v = Number(valueAt(field, tSec))
      if (!Number.isFinite(v)) continue
      const band = (tag.max - tag.min) * 0.01
      const raise = (key: string, level: 'warn' | 'error', msg: string): void => {
        seen.add(key)
        const prev = this.actives.get(key)
        if (prev) { prev.count += 1; return }
        this.actives.set(key, { key, level, source: field, message: msg, ts: iso, count: 1 })
        for (const fn of this.listeners) fn({ action: 'fire', key, level, source: field, message: msg, ts: iso })
      }
      const drop = (key: string): void => {
        if (!seen.has(key) && this.actives.has(key)) {
          this.actives.delete(key)
          for (const fn of this.listeners) fn({ action: 'clear', key })
        }
      }
      if (tag.limits?.hh !== undefined && v > tag.limits.hh) raise(`${field}.hh`, 'error', `${tag.label} 高高限（${tag.limits.hh}${tag.unit}）`)
      else if (tag.limits?.h !== undefined && v > tag.limits.h) raise(`${field}.h`, 'warn', `${tag.label} 越上限（${tag.limits.h}${tag.unit}）`)
      else if (tag.limits?.l !== undefined && v < tag.limits.l) raise(`${field}.l`, 'warn', `${tag.label} 越下限（${tag.limits.l}${tag.unit}）`)
      else if (tag.limits?.ll !== undefined && v < tag.limits.ll) raise(`${field}.ll`, 'error', `${tag.label} 低低限（${tag.limits.ll}${tag.unit}）`)
      // 迟滞回落：越过限值又回到（限值 ∓ 带宽）以内才清
      for (const suffix of ['hh', 'h', 'l', 'll'] as const) {
        const key = `${field}.${suffix}`
        const lim = tag.limits?.[suffix]
        if (lim === undefined) continue
        const backInside = (suffix === 'hh' || suffix === 'h') ? v < lim - band : v > lim + band
        if (backInside) drop(key)
      }
    }
    // 布尔故障位 → error 告警
    for (const [field, { tag }] of ALL) {
      if (!tag.bool) continue
      const isFaultName = tag.tag === 'fault' || tag.tag === 'alarm' || tag.tag.endsWith('_alarm')
      if (!isFaultName) continue
      const key = `${field}`
      const on = Number(valueAt(field, tSec)) > 0
      if (on) {
        const prev = this.actives.get(key)
        seen.add(key)
        if (prev) { prev.count += 1; continue }
        this.actives.set(key, { key, level: 'error', source: field, message: `${tag.label}`, ts: new Date(tSec * 1000).toISOString(), count: 1 })
        for (const fn of this.listeners) fn({ action: 'fire', key, level: 'error', source: field, message: tag.label, ts: new Date(tSec * 1000).toISOString() })
      } else if (!seen.has(key) && this.actives.has(key)) {
        this.actives.delete(key)
        for (const fn of this.listeners) fn({ action: 'clear', key })
      }
    }
  }

  /** 注册一条阈值规则（server 启动时装配；事件形状与 tick/注入路径完全一致） */
  addThresholdRule(rule: ThresholdRule): void {
    this.rules.push(rule)
  }

  /**
   * 逐拍评估阈值规则（server tick 在 alarms.tick 旁调用；取值函数注入——模型量不经目录曲线）。
   * 连续 debounce 拍越限才 fire；恢复 = 回落到阈值 ∓ hysteresis 以内即 clear。
   * 取值缺失（null/非数值）不触发也不清除：数据缺失时告警状态保持、去抖清零。
   */
  tickRules(tSec: number, valueOf: (field: string) => number | string | boolean | null): void {
    const iso = new Date(tSec * 1000).toISOString()
    for (const rule of this.rules) {
      const raw = valueOf(rule.field)
      const v = typeof raw === 'number' ? raw : Number(raw)
      if (raw === null || raw === undefined || typeof raw === 'boolean' || !Number.isFinite(v)) {
        this.ruleStreak.set(rule.key, 0)
        continue
      }
      const hit = rule.op === '>=' ? v >= rule.threshold
        : rule.op === '<=' ? v <= rule.threshold
          : rule.op === '>' ? v > rule.threshold
            : v < rule.threshold
      const active = this.actives.get(rule.key)
      if (hit) {
        const streak = (this.ruleStreak.get(rule.key) ?? 0) + 1
        this.ruleStreak.set(rule.key, streak)
        if (!active && streak >= (rule.debounce ?? 3)) {
          this.actives.set(rule.key, { key: rule.key, level: rule.level, source: rule.field, message: rule.message, ts: iso, count: 1 })
          for (const fn of this.listeners) fn({ action: 'fire', key: rule.key, level: rule.level, source: rule.field, message: rule.message, ts: iso })
        } else if (active) {
          active.count += 1
        }
        continue
      }
      this.ruleStreak.set(rule.key, 0)
      if (active) {
        const hyst = rule.hysteresis ?? 1
        const inside = rule.op === '>=' || rule.op === '>' ? v < rule.threshold - hyst : v > rule.threshold + hyst
        if (inside) {
          this.actives.delete(rule.key)
          for (const fn of this.listeners) fn({ action: 'clear', key: rule.key })
        }
      }
    }
  }

  /** 注入一条告警（e2e/演示控制面用；与 tick 的剧本路径等价） */
  injectFire(key: string, level: 'info' | 'warn' | 'error', source: string, message: string, ts: string): void {
    if (this.actives.has(key)) return
    this.actives.set(key, { key, level, source, message, ts, count: 1 })
    for (const fn of this.listeners) fn({ action: 'fire', key, level, source, message, ts })
  }

  /** REST 快照（ts 倒序）；人工 DELETE 即 clear（rs-iot 无 confirm 语义） */
  list(): Array<ActiveAlarm> {
    return [...this.actives.values()].sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts))
  }

  clear(key: string): boolean {
    if (!this.actives.delete(key)) return false
    for (const fn of this.listeners) fn({ action: 'clear', key })
    return true
  }
}
