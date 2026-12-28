/**
 * 实时值与告警仿真（docs/plans/2026-12-07-sim-backend.md M2）。
 *
 * 确定性：值 = f(t, field)——同一时刻永远同一值（无 Math.random；每 field 的相位/噪声种子
 * 来自 field 名的 FNV 哈希）。这让 history/batch 能按同一公式回放历史，且 e2e 可断言"有数"。
 * 例外（因果工艺模型，physics.ts）：`plant_tank.*` / `plant_pump.*` 与 Phase 3 净水线
 * （`plant_filter.*` / `plant_clear.*` / `plant_dose.*` / `plant_supply.*`）读绑定物理实例的状态积分
 * （命令 → 流量爬坡 → 过滤/液位/余氯/压力响应），bindPlantPhysics 绑定后由 valueAt 优先取用——
 * 不是 t 的函数。Phase 2 光伏子模型 `pv_model.*` 同规则第二优先（含 8 台逆变器与电池）；
 * Phase 4 voltrus 四个垂直场景因果模型（`genset_model.*` / `meters_model.*` / `vsd_model.*` /
 * `packaging_model.*`，physics-verticals.ts，经 PlantPhysics.modeledFields 追加）同规则由同一绑定实例读出。
 * Phase 5 voltrus WTP 水厂工艺因果模型（`wtp.*`，47 点，physics-wtp.ts，同样经 modeledFields 追加在
 * vertical 段之后）同规则由同一绑定实例读出；15 个可写位（14 run/位置 + 氯设定值）在 WTP_WRITABLE。
 * 另加通用阈值规则（ThresholdRule/PLANT_ALARM_RULES + AlarmEngine.tickRules），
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
import { IOT_DEVICES, PV_DEVICES, PV_MODEL_DEVICE, type DeviceMeta, type TagMeta } from '../screen-assets/iot-catalog'
import { VERTICAL_MODEL_DEVICES } from '../screen-assets/vertical-catalog'
import { WTP_DEVICE } from '../screen-assets/wtp-catalog'
// 线上形状与消费侧共用契约定义（Phase 3 contract/）：mock 漂移在编译期报错，而不是等前端解析端炸
import type { RtCell } from '../lib/contract/frames'
import type { AlarmItem } from '../lib/contract/alarms'
import type { PlantPhysics } from './physics'

export interface SimDevice {
  devid: string
  ownerInst: string
  desc: string
  tags: TagMeta[]
}

/** SSE cell 的**序列化前形态**（内部对象；线上形状是 contract/frames.ts 的 `RtCell` 三元组，
 *  在 snapshotPoints/pushDatachanges 里由 `[ts, local, raw]` 组装）。 */
export interface Cell {
  ts: number
  local: string
  /** JSON.stringify 后的值（rs-iot 帧形状：值一律字符串化） */
  raw: string
}

const PERIOD = 300
/** `plant_demo.<tag>` → physics.ts 的 `read(field)` 字段名（同一份权威状态，不复制积分） */
const PLANT_DEMO_FIELDS: Record<string, string> = {
  tank_level: 'plant_tank.level', tank_setpoint: 'plant_tank.setpoint',
  pump_run: 'plant_pump.pump_run',
  pump_flow: 'plant_pump.flow', pump_mode: 'plant_pump.mode',
  pump_power_kw: 'plant_pump.power_kw', pump_energy_kwh: 'plant_pump.energy_kwh',
  filter_dp: 'plant_filter.dp', filter_flow: 'plant_filter.flow',
  filter_throughput_kl: 'plant_filter.throughput_kl', filter_backwash: 'plant_filter.backwash',
  filter_backwashing: 'plant_filter.backwash',
  clear_level: 'plant_clear.level', clear_chlorine: 'plant_clear.chlorine',
  dose_speed: 'plant_dose.dose_speed', dose_flow: 'plant_dose.dose_flow',
  supply_speed: 'plant_supply.speed',
  supply_setpoint: 'plant_supply.setpoint', supply_mode: 'plant_supply.mode',
  supply_pressure: 'plant_supply.pressure', supply_flow: 'plant_supply.flow',
  supply_demand: 'plant_supply.demand', supply_power_kw: 'plant_supply.power_kw',
  supply_energy_kwh: 'plant_supply.energy_kwh',
}
const PLANT_DEMO_TAGS: TagMeta[] = [
  { tag: 'tank_level', label: 'TK-101 液位', unit: '%', dec: 1, min: 0, max: 100 },
  { tag: 'tank_setpoint', label: 'TK-101 水位设定', unit: '%', dec: 1, min: 0, max: 100 },
  { tag: 'pump_run', label: 'P-101 泵运行', unit: '', dec: 0, min: 0, max: 1, bool: true },
  { tag: 'pump_flow', label: 'P-101 泵流量', unit: 'LPM', dec: 1, min: 0, max: 150 },
  { tag: 'pump_mode', label: 'P-101 控制模式', unit: '', dec: 0, min: 0, max: 1 },
  { tag: 'pump_power_kw', label: 'P-101 泵功率', unit: 'kW', dec: 2, min: 0, max: 5 },
  { tag: 'pump_energy_kwh', label: 'P-101 当日电量', unit: 'kWh', dec: 2, min: 0, max: 1000 },
  { tag: 'filter_dp', label: '过滤压差', unit: 'kPa', dec: 1, min: 0, max: 120 },
  { tag: 'filter_flow', label: '滤池出水', unit: 'LPM', dec: 1, min: 0, max: 40 },
  { tag: 'filter_throughput_kl', label: '累积处理水量', unit: 'kL', dec: 3, min: 0, max: 1e6 },
  { tag: 'filter_backwash', label: '反洗命令', unit: '', dec: 0, min: 0, max: 1, bool: true },
  { tag: 'filter_backwashing', label: '滤池实际反洗状态', unit: '', dec: 0, min: 0, max: 1, bool: true },
  { tag: 'clear_level', label: 'TK-102 液位', unit: '%', dec: 1, min: 0, max: 100 },
  { tag: 'clear_chlorine', label: '余氯', unit: 'mg/L', dec: 2, min: 0, max: 5 },
  { tag: 'dose_speed', label: '加药速度', unit: '%', dec: 0, min: 0, max: 100 },
  { tag: 'dose_flow', label: '加药流量', unit: 'LPM', dec: 2, min: 0, max: 1 },
  { tag: 'supply_speed', label: 'P-102 供水泵速度', unit: '%', dec: 0, min: 0, max: 100 },
  { tag: 'supply_setpoint', label: 'P-102 压力设定', unit: 'bar', dec: 2, min: 0, max: 6 },
  { tag: 'supply_mode', label: 'P-102 控制模式', unit: '', dec: 0, min: 0, max: 1 },
  { tag: 'supply_pressure', label: '供水压力', unit: 'bar', dec: 2, min: 0, max: 6 },
  { tag: 'supply_flow', label: '供水流量', unit: 'LPM', dec: 1, min: 0, max: 120 },
  { tag: 'supply_demand', label: '管网需求（模型）', unit: 'LPM', dec: 1, min: 0, max: 100 },
  { tag: 'supply_power_kw', label: 'P-102 功率', unit: 'kW', dec: 2, min: 0, max: 10 },
  { tag: 'supply_energy_kwh', label: 'P-102 当日电量', unit: 'kWh', dec: 2, min: 0, max: 1000 },
]

export const SIM_DEVICES: SimDevice[] = [
  ...IOT_DEVICES.map((d: DeviceMeta) => ({ devid: d.devid, ownerInst: 'sim-collector-1', desc: d.title, tags: d.tags })),
  // 光伏电站（2026-12-09）：站点 / 8 台组串逆变器 / 储能——只并进仿真设备表，不进 iot-catalog 的 IOT_DEVICES
  // （那 10 台被 15 张 iot 画面与 28 份投影基线硬编码引用）。
  ...PV_DEVICES.map((d: DeviceMeta) => ({ devid: d.devid, ownerInst: 'sim-collector-pv', desc: d.title, tags: d.tags })),
  // voltrus 四个垂直场景因果模型（Phase 4，physics-verticals.ts）：genset_model / meters_model / vsd_model /
  // packaging_model。只并进仿真设备表（目录单源于 screen-assets/vertical-catalog.ts，不进 IOT_DEVICES/PV_DEVICES）；
  // 值由绑定的 PlantPhysics 持有（modeledFields 追加了它们的字段全名 → valueAt 优先读模型，不走解析曲线），
  // 目录里的报警限由 AlarmEngine.tick 真实评估（GS 燃油/冷却液、PDU 进风、母管压力、OEE 等）。
  ...VERTICAL_MODEL_DEVICES.map((d: DeviceMeta) => ({ devid: d.devid, ownerInst: 'sim-collector-vertical', desc: d.title, tags: d.tags })),
  // voltrus WTP 水厂工艺因果模型（Phase 5，physics-wtp.ts，47 点）。只并进仿真设备表（目录单源于
  // screen-assets/wtp-catalog.ts，不进 IOT_DEVICES/PV_DEVICES）；值由绑定的 PlantPhysics 持有
  // （modeledFields 追加了 wtp.* 字段全名 → valueAt 优先读模型，不走解析曲线），
  // 目录里的报警限由 AlarmEngine.tick 真实评估（原水浊度/pH、滤池水头损失、出水浊度、余氯、电量等）。
  { devid: WTP_DEVICE.devid, ownerInst: 'sim-collector-wtp', desc: WTP_DEVICE.title, tags: WTP_DEVICE.tags },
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
      // 控制模式（只读派生位）：0=自动（PI 接管）/1=手动（泵位直通）。
      // pump_run 是"泵实际状态"（auto 下随 PWM 通断），不能用它判断是否手动——见 physics.ts F_MODE 注释
      { tag: 'mode', label: '控制模式', unit: '', dec: 0, min: 0, max: 1 },
      // 能耗（Phase 3 净水线）：运行时 2.2 kW、当日累计电量（跨零点归零，与光伏同一天时钟）
      { tag: 'power_kw', label: '泵功率', unit: 'kW', dec: 2, min: 0, max: 5 },
      { tag: 'energy_kwh', label: '泵当日电量', unit: 'kWh', dec: 2, min: 0, max: 1000 },
    ],
  },
  // ── 净水工艺线（Phase 3，physics.ts 同一实例）：过滤 → 清水池 → 供水 + 加药 ──
  // 一个 devid = 一个物理对象；四个设备各自承载自己的量，因果链跨 devid 由模型内部积分。
  {
    devid: 'plant_filter',
    ownerInst: 'sim-collector-1',
    desc: '滤池 FIL-101（压差累积 / 水头损失 / 反洗）',
    tags: [
      { tag: 'dp', label: '过滤压差', unit: 'kPa', dec: 1, min: 0, max: 120 },
      { tag: 'flow', label: '滤池出水', unit: 'LPM', dec: 1, min: 0, max: 40 },
      { tag: 'throughput_kl', label: '累积处理水量', unit: 'kL', dec: 3, min: 0, max: 1e6 },
      { tag: 'backwash', label: '反洗', unit: '', dec: 0, min: 0, max: 1, bool: true },
    ],
  },
  {
    devid: 'plant_clear',
    ownerInst: 'sim-collector-1',
    desc: '清水池 TK-102（液位积分 / 余氯 CSTR）',
    tags: [
      { tag: 'level', label: '清水池液位', unit: '%', dec: 1, min: 0, max: 100 },
      { tag: 'chlorine', label: '余氯', unit: 'mg/L', dec: 2, min: 0, max: 5 },
    ],
  },
  {
    devid: 'plant_dose',
    ownerInst: 'sim-collector-1',
    desc: '加药泵 DOS-101（加药速度 → 投加流量 → 余氯目标）',
    tags: [
      { tag: 'dose_speed', label: '加药速度', unit: '%', dec: 0, min: 0, max: 100 },
      { tag: 'dose_flow', label: '加药流量', unit: 'LPM', dec: 2, min: 0, max: 1 },
    ],
  },
  {
    devid: 'plant_supply',
    ownerInst: 'sim-collector-1',
    desc: '供水泵 P-102（昼夜需求 / PI 恒压 / 能耗）',
    tags: [
      { tag: 'speed', label: '供水泵速度', unit: '%', dec: 0, min: 0, max: 100 },
      { tag: 'setpoint', label: '压力设定', unit: 'bar', dec: 2, min: 0, max: 6 },
      { tag: 'mode', label: '控制模式', unit: '', dec: 0, min: 0, max: 1 },
      { tag: 'pressure', label: '供水压力', unit: 'bar', dec: 2, min: 0, max: 6 },
      { tag: 'flow', label: '供水流量', unit: 'LPM', dec: 1, min: 0, max: 120 },
      // 需求是只读派生量（昼夜曲线，不是独立设备）：画面第 6 块读数用它，与供水流量对照看"供不应求"
      { tag: 'demand', label: '管网需求（模型）', unit: 'LPM', dec: 1, min: 0, max: 100 },
      { tag: 'power_kw', label: '供水泵功率', unit: 'kW', dec: 2, min: 0, max: 10 },
      { tag: 'energy_kwh', label: '供水泵当日电量', unit: 'kWh', dec: 2, min: 0, max: 1000 },
    ],
  },
  // 光伏因果模型（Phase 2，physics.ts 同一实例）：辐照/温度 → 8 台逆变器 → 交流汇总 →
  // 电池 SOC/电压/电流 → 并网交换。点位目录单源于 iot-catalog 的 PV_MODEL_DEVICE，
  // 与 PV_DEVICES 的旧解析曲线并存；solar-pv 新画面只绑定 PV_MODEL_DEVICE。
  { devid: PV_MODEL_DEVICE.devid, ownerInst: 'sim-collector-pv', desc: PV_MODEL_DEVICE.title, tags: PV_MODEL_DEVICE.tags },
  // 单设备净水因果投影（与 simulator-v2 的 examples/plant-demo.yaml 同形）：画面上的六个位号
  // 仍是孪生投影 id，但读/写都落在这一台设备上。值由同一份 PlantPhysics 提供，
  // 字段映射见 PLANT_DEMO_FIELDS；这样 hmi 自带的零后端 demo 与 simulator-v2 演示包
  // 共用同一张 plant-demo 画面，不会出现两套绑定。
  {
    devid: 'plant_demo',
    ownerInst: 'sim-collector-1',
    desc: '净水工艺因果模型（六台设备共用一份工艺状态）',
    tags: PLANT_DEMO_TAGS,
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
  'plant_pump.pump_run', 'plant_tank.setpoint',
  // 净水工艺线（Phase 3）：反洗位 / 加药速度 / 供水速度 / 供水压力设定
  'plant_filter.backwash', 'plant_dose.dose_speed', 'plant_supply.speed', 'plant_supply.setpoint'])

/** `plant_demo.<tag>` 写命令 → physics.ts 的 applyWrite 字段名 */
const PLANT_DEMO_WRITABLE: Record<string, string> = {
  'plant_demo.pump_run': 'plant_pump.pump_run',
  'plant_demo.tank_setpoint': 'plant_tank.setpoint',
  'plant_demo.filter_backwash': 'plant_filter.backwash',
  'plant_demo.dose_speed': 'plant_dose.dose_speed',
  'plant_demo.supply_speed': 'plant_supply.speed',
  'plant_demo.supply_setpoint': 'plant_supply.setpoint',
}

/**
 * WTP 水厂工艺模型（Phase 5）的 15 个可写位全名（`wtp.*`）：14 个 run/位置位 + 氯设定值。
 * **不需要** `PLANT_DEMO_WRITABLE` 式映射——wtp 字段名与模型字段名**同形**（`wtp.<tag>`），
 * `processDueCommands` 靠 `modeledSet.has(field)` 直接落 `applyWrite`，无需重写字段名。
 * （`wtp.filter1_backwash` 这类反洗位**不在**名单里：上游反洗由水头损失自动触发，不开写口。）
 */
const WTP_WRITABLE = new Set<string>([
  'wtp.clarifier_rake_run', 'wtp.p101a_run', 'wtp.p101b_run', 'wtp.xv101_open', 'wtp.coag_pump_run',
  'wtp.flash_mixer_run', 'wtp.sludge_pump_run', 'wtp.cl2_pump_run', 'wtp.p301a_run', 'wtp.p301b_run',
  'wtp.p301c_run', 'wtp.air_blower_run', 'wtp.backwash_pump_run', 'wtp.fcv201_pos', 'wtp.cl2_dose_sp',
])

export function isWritableField(field: string): boolean {
  return WRITABLE.has(field) || field in PLANT_DEMO_WRITABLE || WTP_WRITABLE.has(field)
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

/** 清空全部已登记命令（仿真复位用——命令位的"当前值"回到目录缺省，未到期的命令一并作废） */
export function clearCommands(): void {
  commands.clear()
}

// ── 因果物理实例绑定（Phase 1，physics.ts） ─────────────────────────────────
// server.ts 起服务时 bind 权威实例（命令落这里、SSE 拍 tick 推进）；
// 浏览器侧 sim-curve.ts bind 一个无命令的预览实例（同一模型代码，避免"两套曲线"回归）。
// Phase 2：同一实例还携带光伏子模型（modeledPvFields），绑定后一并登记到 pvModeledSet。
//
// **单例语义（2026-12 审查 R5）**：绑定是模块级单例——同一 JS 环境只能有一个权威模型。
// 这是有意的（valueAt 是模块级纯函数，调用面很广，改成显式传参是横切重构），但"后来者静默
// 顶掉前一个"很危险：两个 server 实例同进程 / 浏览器侧 preview 与 server 同环境时，
// 读写会串到别人的模型上。缓解措施（不改调用面）：
// - bindPlantPhysics 返回**解绑令牌**：调用方 close 时只解自己的绑（不再手工比较实例引用）；
// - 顶掉已有绑定时打一条 warn（不再静默）；同实例重复绑定不告警。
let plantPhysics: PlantPhysics | null = null
let modeledSet = new Set<string>()
let pvModeledSet = new Set<string>()

/**
 * 绑定因果物理实例；传 null 解绑。返回**解绑令牌**：调用 `token()` 只在自己仍是当前绑定时解绑
 * （防止 A.close() 把 B 的绑定拆掉）。设置第二个不同实例时会在控制台 warn（静默串线 → 可见）。
 */
export function bindPlantPhysics(inst: PlantPhysics | null): () => void {
  if (inst !== null && plantPhysics !== null && plantPhysics !== inst) {
    console.warn('[sim-backend] 因果物理实例被重复绑定：后绑者顶掉前绑者（同一环境只应有一个权威实例）')
  }
  plantPhysics = inst
  modeledSet = inst ? new Set(inst.modeledFields()) : new Set()
  pvModeledSet = inst ? new Set(inst.modeledPvFields()) : new Set()
  const bound = inst
  return () => { if (plantPhysics === bound) bindPlantPhysics(null) }
}

/** 当前绑定的物理实例（诊断/测试用；解绑请用 bindPlantPhysics 返回的令牌） */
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
    if (nowMs < c.at) continue
    const mapped = PLANT_DEMO_WRITABLE[field]
    if (mapped) {
      plantPhysics.applyWrite(mapped, c.value)
      commands.delete(field)
      continue
    }
    // Phase 5：wtp.* 字段**在这里直接兑现**——wtp 字段名与模型字段名同形（`wtp.<tag>`），
    // 已在 modeledSet 里（modeledFields 追加），无需 PLANT_DEMO_WRITABLE 式重写；applyWrite 命中
    // 15 个可写位返回 true（其余 wtp 读取位不会进 commands，因为 isWritableField 拦在写入口）。
    if (!modeledSet.has(field)) continue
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
  // 单设备净水因果投影：读值转发到同一份 physics 状态。
  const demoField = field.startsWith('plant_demo.') ? PLANT_DEMO_FIELDS[field.slice('plant_demo.'.length)] : undefined
  if (demoField) {
    const v = plantPhysics?.read(demoField)
    if (v !== undefined) return v
  }
  // 命令位：写入后按命令值（生效延迟后）。
  // 判断用**回放时刻 tSec** 而非墙钟（2026-12 审查 R8）：history/batch 会以任意 t 调 valueAt，
  // 用 Date.now() 会让"写过命令之后，查任何历史时刻都返回命令值"（1 小时前、365 天后全是新值）。
  // 实时路径 t = now，两者等价；回放路径命令只在 t ≥ 生效时刻时生效。
  if (isWritableField(field)) {
    const c = commands.get(field)
    if (c && tSec * 1000 >= c.at) return c.value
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

/** dev_id 列表 → 该批设备全部点位的 snapshot points（连接即全量，rs-iot 同语义）。
 *  返回类型用契约 `RtCell`（contract/frames.ts）——线上形状与消费侧共用一份定义，
 *  mock 内部若把 cell 改成四段/非字符串值会在编译期报错，而不是等前端解析端炸。 */
export function snapshotPoints(devs: string[], tSec: number, nowMs = Date.now()): Record<string, RtCell> {
  const wanted = new Set(devs)
  const out: Record<string, RtCell> = {}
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
 * 读当前值，**累计越限时长满 debounce 秒**才 fire，回落到阈值 ∓ hysteresis 以内自动 clear。
 *
 * 去抖语义（2026-12-11 审查后由"连续 N 拍"改为"累计 N 秒"，R1/R4 合并修复）：
 * - 按**秒**不按拍：拍数语义随 tick 节拍漂移（dev 1s/拍、e2e 0.5s/拍 → 同是"3 拍"实际差一倍）；
 * - 按**累计**不按连续：越限秒数累加、回落**不清零**——"连续 N 拍"对 85.2↔84.9 这类抖动信号
 *   永远攒不满（每 2 拍被清零 → 真实越限 50% 的时间却永不告警）；累计语义下抖动仍能报出。
 *   代价是偶发单拍越限也会慢慢攒（每 100s 越限 1s 要 3000s 才报）——属"间歇越限累计到一定程度
 *   值得报警"的合理语义；
 * - 时间窗缺省 30s：挡住模型趋近设定时的一次性越线（实测 SP=84 越线 24s），真越限只晚 ~5s 报出。
 *   **设定值离阈值 <1.5% 属边缘操作**——稳态会落在告警回差带内，告警持续到设定值调离。
 */
export interface ThresholdRule {
  /** 告警 key（不得与目录 `${field}.{hh|h|l|ll}` 形态撞车——用 hi/lo 等自有后缀） */
  key: string
  field: string
  op: '>=' | '<=' | '>' | '<'
  threshold: number
  level: 'info' | 'warn' | 'error'
  message: string
  /** 累计越限时长去抖，单位**秒**（缺省 DEBOUNCE_SEC = 30）。注意：2026-12-11 前是"连续拍数"，语义已变 */
  debounce?: number
  /** 恢复回差（越限方向内缩，缺省 1） */
  hysteresis?: number
}

/** 缺省去抖时长（秒）——见 ThresholdRule 头注释：挡 24s 一次性越线，真越限晚 ~5s */
export const DEBOUNCE_SEC = 30

/**
 * Phase 2 缺省规则：水箱高/低液位 + 储能低电量（文案只作提示，e2e 断言 key 存在性）。
 *
 * **已知行为（非缺陷，2026-12 审查 R6 复核结论）**：`pv_model.soc.lo` 在 dev:sim 整夜挂着时会
 * 常亮约 5 小时（18:00 起 6.9h 首次越限、7.6h 触底 10%、到日出充电才回升）。储能按 4 kW 厂用电
 * 放电，61 kWh 容量约 7.6h 见底——**电池耗尽后低电量告警持续是忠实行为**，不该为了"看起来干净"
 * 去改物理或抬高阈值（抬高会让该告警永无触发场景）。要看告警演示用 `plant_tank.level.hi`。
 */
export const PLANT_ALARM_RULES: ThresholdRule[] = [
  { key: 'plant_tank.level.hi', field: 'plant_tank.level', op: '>=', threshold: 85, level: 'warn', message: '水箱液位高（≥85%）' },
  { key: 'plant_tank.level.lo', field: 'plant_tank.level', op: '<=', threshold: 15, level: 'warn', message: '水箱液位低（≤15%）' },
  { key: 'pv_model.soc.lo', field: 'pv_model.soc', op: '<=', threshold: 15, level: 'warn', message: '储能低电量（SOC≤15%）' },
  // Phase 3 净水线：滤池堵塞 / 余氯双侧 / 供水压力低（de-bounce 与 hysteresis 走缺省）
  { key: 'plant_filter.dp.hi', field: 'plant_filter.dp', op: '>=', threshold: 70, level: 'warn', message: '过滤压差高，请反洗' },
  { key: 'plant_clear.chlorine.lo', field: 'plant_clear.chlorine', op: '<=', threshold: 0.2, level: 'warn', message: '余氯偏低' },
  { key: 'plant_clear.chlorine.hi', field: 'plant_clear.chlorine', op: '>=', threshold: 1.0, level: 'warn', message: '余氯偏高' },
  { key: 'plant_supply.pressure.lo', field: 'plant_supply.pressure', op: '<=', threshold: 2.0, level: 'warn', message: '供水压力低' },
]

export class AlarmEngine {
  private actives = new Map<string, ActiveAlarm>()
  private listeners = new Set<(e: { action: 'fire' | 'clear'; key: string; level?: string; source?: string; message?: string; ts?: string }) => void>()
  /** Phase 2 阈值规则与其去抖状态：ruleOverSec = key → 累计越限秒数（回落不清零）；
   *  ruleLastT = key → 上次评估时刻（秒）——同一时刻重复 tick 不累计时长 */
  private rules: ThresholdRule[] = []
  private ruleOverSec = new Map<string, number>()
  private ruleLastT = new Map<string, number>()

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
      const isFaultName = tag.tag === 'fault' || tag.tag === 'alarm' ||
        tag.tag.endsWith('_alarm') || tag.tag.endsWith('_fault')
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
   * 累计越限满 debounce **秒**才 fire；恢复 = 回落到阈值 ∓ hysteresis 以内即 clear。
   * 取值缺失（null/非数值）不触发也不清除：数据缺失时告警状态保持、去抖累计清零。
   *
   * 时长计法：dt = 本次 tSec − 上次评估 tSec，本次越限则累加 dt（**按值采样时刻归属**，边界拍有
   * ±1 拍误差）。首次评估 dt 记 0（无基准）；同一时刻重复 tick dt=0 不累计——时长只随 tSec 走，
   * 不随调用次数走。回落**不清零**累计（见 ThresholdRule 头注释的抖动语义）。
   */
  tickRules(tSec: number, valueOf: (field: string) => number | string | boolean | null): void {
    const iso = new Date(tSec * 1000).toISOString()
    for (const rule of this.rules) {
      const lastT = this.ruleLastT.get(rule.key)
      // dt 上限 5s：与 server 物理拍的截断同口径，长暂停后不一次攒够窗口
      const dt = lastT === undefined ? 0 : Math.min(5, Math.max(0, tSec - lastT))
      this.ruleLastT.set(rule.key, tSec)

      const raw = valueOf(rule.field)
      const v = typeof raw === 'number' ? raw : Number(raw)
      if (raw === null || raw === undefined || typeof raw === 'boolean' || !Number.isFinite(v)) {
        this.ruleOverSec.set(rule.key, 0)
        continue
      }
      const hit = rule.op === '>=' ? v >= rule.threshold
        : rule.op === '<=' ? v <= rule.threshold
          : rule.op === '>' ? v > rule.threshold
            : v < rule.threshold
      const active = this.actives.get(rule.key)
      if (hit) {
        const over = (this.ruleOverSec.get(rule.key) ?? 0) + dt
        this.ruleOverSec.set(rule.key, over)
        if (!active && over >= (rule.debounce ?? DEBOUNCE_SEC)) {
          this.actives.set(rule.key, { key: rule.key, level: rule.level, source: rule.field, message: rule.message, ts: iso, count: 1 })
          for (const fn of this.listeners) fn({ action: 'fire', key: rule.key, level: rule.level, source: rule.field, message: rule.message, ts: iso })
        } else if (active) {
          active.count += 1
        }
        continue
      }
      if (active) {
        const hyst = rule.hysteresis ?? 1
        const inside = rule.op === '>=' || rule.op === '>' ? v < rule.threshold - hyst : v > rule.threshold + hyst
        if (inside) {
          this.actives.delete(rule.key)
          this.ruleOverSec.set(rule.key, 0) // 清除后重新计：不带旧账，下次越限须重新满窗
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

  /** REST 快照（ts 倒序）；人工 DELETE 即 clear（rs-iot 无 confirm 语义）。
   *  返回类型用契约 `AlarmItem`——mock 的 ActiveAlarm（level 收窄为三档）必须可赋给它，
   *  字段漂移（少 source / ts 不是字符串）在编译期报错。 */
  list(): AlarmItem[] {
    return [...this.actives.values()].sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts))
  }

  clear(key: string): boolean {
    if (!this.actives.delete(key)) return false
    for (const fn of this.listeners) fn({ action: 'clear', key })
    return true
  }

  /**
   * 全量复位（仿真控制面 `POST /api/v1/sim/reset` 用——e2e 用例间隔离）：
   * 清空全部活动告警（逐条发 clear 事件，SSE 端横幅收敛）与阈值规则的去抖累计/时间基准。
   * 规则清单本身保留（addThresholdRule 注册的不动）。返回被清除的 key。
   */
  resetAll(): string[] {
    const keys = [...this.actives.keys()]
    for (const k of keys) this.clear(k)
    this.ruleOverSec.clear()
    this.ruleLastT.clear()
    return keys
  }
}
