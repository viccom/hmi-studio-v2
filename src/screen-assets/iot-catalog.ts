/**
 * iot-demo 设备与点位目录（画面生成的单一事实源之一）：10 台设备、按类型的点位表
 * （标签/描述/单位/精度/工程量程），以及**每台设备**的报警限值。
 *
 * 为什么按设备存限值：同型表计的量程/工况不同（wm2 压力基准 0.42 MPa、wm3 0.45 MPa），
 * 统一阈值会让其中若干台长期处于报警态（违背 HP-HMI"正常态灰阶"）。判定端
 * `rs-iot/scripts/limit-alarm/main.lua` 的 RULES 必须与本文件 LIMITS 一致——两处注释互指，
 * 改一处同步另一处（计划文档 §6 已知取舍）。
 *
 * 点位名来自 rs-iot 设备模型（devid + tag），desc/unit 与 `GET /api/v1/devreg` 对齐；
 * 画面只消费 TagMeta，不直接读模型。
 */

export type DeviceType = 'water' | 'gas' | 'power' | 'env' | 'pt'
export type Area = 'water' | 'power' | 'gas' | 'env'

export interface Limits { ll?: number; l?: number; h?: number; hh?: number }

export interface TagMeta {
  tag: string
  /** 中文描述（表头/值块标签） */
  label: string
  unit: string
  /** 小数位 */
  dec: number
  min: number
  max: number
  /** 布尔点位（开关/故障） */
  bool?: boolean
  limits?: Limits
}

export interface DeviceMeta {
  devid: string
  type: DeviceType
  /** ISA-5.1 风格位号 */
  pos: string
  /** 设备名（画面标题/面板标题） */
  title: string
  area: Area
  /** 主测点 tag（faceplate PV / L1 KPI） */
  primary: string
  tags: TagMeta[]
}

// ---- 按设备的报警限值（与 rs-iot/scripts/limit-alarm/main.lua RULES 同步）----
const LIMITS: Record<string, Record<string, Limits>> = {
  dev_wm1: { flow_rate: { h: 31.5, hh: 31.9 }, pressure: { h: 0.428 } },
  dev_wm2: { flow_rate: { h: 36.5, hh: 37 }, pressure: { h: 0.468 } },
  dev_wm3: { flow_rate: { h: 41.5, hh: 42 }, pressure: { h: 0.508 } },
  dev_gm1: { flow_rate: { h: 21.7, hh: 22 }, pressure: { l: 1.75, h: 3.05 } },
  dev_gm2: { flow_rate: { h: 26.5, hh: 27 }, pressure: { l: 1.85, h: 3.55 } },
  dev_em1: { active_power: { h: 51.8, hh: 52 }, thd_voltage: { h: 2.95 } },
  dev_em2: { active_power: { h: 57.8, hh: 58 }, thd_voltage: { h: 3.45 } },
  dev_em3: { active_power: { h: 63.5, hh: 64 }, thd_voltage: { h: 3.95 } },
  dev_env1: { co2: { h: 810, hh: 830 }, temperature: { h: 28.8 } },
  dev_pt1: { pressure_1: { h: 1.69, hh: 1.695 }, vibration: { h: 3.8 } },
}

// ---- 按类型的点位模板（14 / 14 / 20 / 12 / 12）----
// 注：min/max 是**画面显示量程**（HP-HMI 限值带可读性），与 devmodel 的 x_range 可不同——
// 变送器全量程 0–5 MPa 但工况 1.5–1.7，显示 0–2.5 才能看清限值带；模型量程仍以 devmodel 为准。
type TagSpec = Omit<TagMeta, 'limits'> & { tag: string }

const WATER_TAGS: TagSpec[] = [
  { tag: 'flow_rate', label: '瞬时流量', unit: 'm³/h', dec: 2, min: 0, max: 50 },
  { tag: 'total_volume', label: '累计流量', unit: 'm³', dec: 1, min: 0, max: 100000 },
  { tag: 'pressure', label: '管网压力', unit: 'MPa', dec: 3, min: 0, max: 0.8 },
  { tag: 'inlet_press', label: '进水压力', unit: 'MPa', dec: 3, min: 0, max: 0.8 },
  { tag: 'outlet_press', label: '出水压力', unit: 'MPa', dec: 3, min: 0, max: 0.8 },
  { tag: 'temp', label: '水温', unit: '°C', dec: 1, min: -10, max: 60 },
  { tag: 'battery', label: '电池电量', unit: '%', dec: 0, min: 0, max: 100 },
  { tag: 'signal', label: '信号强度', unit: '%', dec: 0, min: 0, max: 100 },
  { tag: 'daily_volume', label: '日累计', unit: 'm³', dec: 2, min: 0, max: 1000 },
  { tag: 'flow_velocity', label: '流速', unit: 'm/s', dec: 2, min: 0, max: 3 },
  { tag: 'valve_status', label: '阀门', unit: '', dec: 0, min: 0, max: 1, bool: true },
  { tag: 'leak_alarm', label: '泄漏报警', unit: '', dec: 0, min: 0, max: 1, bool: true },
  { tag: 'reverse_flow', label: '逆向流', unit: '', dec: 0, min: 0, max: 1, bool: true },
  { tag: 'cover_tamper', label: '开盖防拆', unit: '', dec: 0, min: 0, max: 1, bool: true },
]

const GAS_TAGS: TagSpec[] = [
  { tag: 'flow_rate', label: '瞬时流量', unit: 'm³/h', dec: 2, min: 0, max: 40 },
  { tag: 'volume_total', label: '累计流量', unit: 'm³', dec: 1, min: 0, max: 100000 },
  { tag: 'pressure', label: '管道压力', unit: 'kPa', dec: 2, min: 0, max: 5 },
  { tag: 'temp', label: '温度', unit: '°C', dec: 1, min: -20, max: 60 },
  { tag: 'battery', label: '电池电量', unit: '%', dec: 0, min: 0, max: 100 },
  { tag: 'signal', label: '信号强度', unit: '%', dec: 0, min: 0, max: 100 },
  { tag: 'daily_volume', label: '日累计', unit: 'm³', dec: 2, min: 0, max: 1000 },
  { tag: 'calorific', label: '热值', unit: 'MJ/m³', dec: 1, min: 30, max: 40 },
  { tag: 'valve_status', label: '阀门', unit: '', dec: 0, min: 0, max: 1, bool: true },
  { tag: 'leak_alarm', label: '泄漏报警', unit: '', dec: 0, min: 0, max: 1, bool: true },
  { tag: 'low_battery', label: '低电量', unit: '', dec: 0, min: 0, max: 1, bool: true },
  { tag: 'cover_tamper', label: '开盖防拆', unit: '', dec: 0, min: 0, max: 1, bool: true },
  { tag: 'overpressure', label: '超压', unit: '', dec: 0, min: 0, max: 1, bool: true },
  { tag: 'meter_error', label: '表计故障码', unit: '', dec: 0, min: 0, max: 99 },
]

const POWER_TAGS: TagSpec[] = [
  { tag: 'ua', label: 'A 相电压', unit: 'V', dec: 1, min: 0, max: 300 },
  { tag: 'ub', label: 'B 相电压', unit: 'V', dec: 1, min: 0, max: 300 },
  { tag: 'uc', label: 'C 相电压', unit: 'V', dec: 1, min: 0, max: 300 },
  { tag: 'ia', label: 'A 相电流', unit: 'A', dec: 1, min: 0, max: 200 },
  { tag: 'ib', label: 'B 相电流', unit: 'A', dec: 1, min: 0, max: 200 },
  { tag: 'ic', label: 'C 相电流', unit: 'A', dec: 1, min: 0, max: 200 },
  { tag: 'active_power', label: '有功功率', unit: 'kW', dec: 2, min: -100, max: 100 },
  { tag: 'reactive_power', label: '无功功率', unit: 'kvar', dec: 2, min: -100, max: 100 },
  { tag: 'apparent_power', label: '视在功率', unit: 'kVA', dec: 2, min: 0, max: 150 },
  { tag: 'power_factor', label: '功率因数', unit: '', dec: 3, min: 0, max: 1 },
  { tag: 'frequency', label: '频率', unit: 'Hz', dec: 2, min: 45, max: 55 },
  { tag: 'energy_total', label: '正向有功电能', unit: 'kWh', dec: 1, min: 0, max: 100000 },
  { tag: 'energy_peak', label: '峰段电能', unit: 'kWh', dec: 1, min: 0, max: 100000 },
  { tag: 'energy_valley', label: '谷段电能', unit: 'kWh', dec: 1, min: 0, max: 100000 },
  { tag: 'voltage_l1_l2', label: '线电压 Uab', unit: 'V', dec: 1, min: 0, max: 500 },
  { tag: 'current_neutral', label: '中性线电流', unit: 'A', dec: 2, min: 0, max: 20 },
  { tag: 'thd_voltage', label: '电压谐波', unit: '%', dec: 2, min: 0, max: 10 },
  { tag: 'load_status', label: '负荷投入', unit: '', dec: 0, min: 0, max: 1, bool: true },
  { tag: 'overload_alarm', label: '过载报警', unit: '', dec: 0, min: 0, max: 1, bool: true },
  { tag: 'breaker_status', label: '断路器合闸', unit: '', dec: 0, min: 0, max: 1, bool: true },
]

const ENV_TAGS: TagSpec[] = [
  { tag: 'temperature', label: '温度', unit: '°C', dec: 1, min: -20, max: 60 },
  { tag: 'humidity', label: '湿度', unit: '%RH', dec: 0, min: 0, max: 100 },
  { tag: 'dew_point', label: '露点', unit: '°C', dec: 1, min: -20, max: 40 },
  { tag: 'co2', label: 'CO₂ 浓度', unit: 'ppm', dec: 0, min: 300, max: 1200 },
  { tag: 'pm25', label: 'PM2.5', unit: 'µg/m³', dec: 0, min: 0, max: 500 },
  { tag: 'pm10', label: 'PM10', unit: 'µg/m³', dec: 0, min: 0, max: 1000 },
  { tag: 'air_pressure', label: '大气压', unit: 'hPa', dec: 0, min: 900, max: 1100 },
  { tag: 'light', label: '照度', unit: 'lx', dec: 0, min: 0, max: 2000 },
  { tag: 'noise', label: '噪声', unit: 'dB', dec: 0, min: 30, max: 100 },
  { tag: 'vibration', label: '振动', unit: 'mm/s', dec: 2, min: 0, max: 10 },
  { tag: 'fan_status', label: '风机运行', unit: '', dec: 0, min: 0, max: 1, bool: true },
  { tag: 'alarm', label: '环境报警', unit: '', dec: 0, min: 0, max: 1, bool: true },
]

const PT_TAGS: TagSpec[] = [
  { tag: 'pressure_1', label: '压力1', unit: 'MPa', dec: 3, min: 0, max: 2.5 },
  { tag: 'pressure_2', label: '压力2', unit: 'MPa', dec: 3, min: 0, max: 2.5 },
  { tag: 'pressure_3', label: '压力3', unit: 'MPa', dec: 3, min: 0, max: 2.5 },
  { tag: 'temperature', label: '介质温度', unit: '°C', dec: 1, min: -20, max: 120 },
  { tag: 'level', label: '液位', unit: '%', dec: 0, min: 0, max: 100 },
  { tag: 'flow', label: '流量', unit: 'm³/h', dec: 2, min: 0, max: 100 },
  { tag: 'vibration', label: '振动', unit: 'mm/s', dec: 2, min: 0, max: 10 },
  { tag: 'strain', label: '应变', unit: 'µε', dec: 0, min: 0, max: 1000 },
  { tag: 'battery', label: '电池电量', unit: '%', dec: 0, min: 0, max: 100 },
  { tag: 'signal', label: '信号强度', unit: '%', dec: 0, min: 0, max: 100 },
  { tag: 'valve_open', label: '阀门开', unit: '', dec: 0, min: 0, max: 1, bool: true },
  { tag: 'fault', label: '变送器故障', unit: '', dec: 0, min: 0, max: 1, bool: true },
]

const TYPE_TAGS: Record<DeviceType, TagSpec[]> = {
  water: WATER_TAGS, gas: GAS_TAGS, power: POWER_TAGS, env: ENV_TAGS, pt: PT_TAGS,
}

/** 每类设备的主测点（faceplate PV / L1 KPI）：不要用"首个 tag"——电表首个是 Ua，
 *  操作员要看的基线是 active_power。 */
const PRIMARY: Record<DeviceType, string> = {
  water: 'flow_rate', gas: 'flow_rate', power: 'active_power', env: 'temperature', pt: 'pressure_1',
}

const DEVS: Array<{ devid: string; type: DeviceType; pos: string; title: string; area: Area }> = [
  { devid: 'dev_wm1', type: 'water', pos: 'WM-101', title: '1# 远传水表', area: 'water' },
  { devid: 'dev_wm2', type: 'water', pos: 'WM-102', title: '2# 远传水表', area: 'water' },
  { devid: 'dev_wm3', type: 'water', pos: 'WM-103', title: '3# 远传水表', area: 'water' },
  { devid: 'dev_gm1', type: 'gas', pos: 'GM-201', title: '1# 燃气表', area: 'gas' },
  { devid: 'dev_gm2', type: 'gas', pos: 'GM-202', title: '2# 燃气表', area: 'gas' },
  { devid: 'dev_em1', type: 'power', pos: 'EM-301', title: '1# 三相电表', area: 'power' },
  { devid: 'dev_em2', type: 'power', pos: 'EM-302', title: '2# 三相电表', area: 'power' },
  { devid: 'dev_em3', type: 'power', pos: 'EM-303', title: '3# 三相电表', area: 'power' },
  { devid: 'dev_env1', type: 'env', pos: 'ENV-401', title: '环境监测一体机', area: 'env' },
  { devid: 'dev_pt1', type: 'pt', pos: 'PT-501', title: '压力变送器', area: 'env' },
]

/** 10 台设备（每台带完整点位表 + 限值） */
export const IOT_DEVICES: DeviceMeta[] = DEVS.map((d) => ({
  ...d,
  primary: PRIMARY[d.type],
  tags: TYPE_TAGS[d.type].map((t) => ({
    ...t,
    limits: LIMITS[d.devid]?.[t.tag],
  })),
}))

export const DEVICE_BY_ID: Record<string, DeviceMeta> = Object.fromEntries(
  IOT_DEVICES.map((d) => [d.devid, d]),
)

/** 取单点元数据（找不到抛错——生成器硬编码了 tag 名，静默缺行比崩溃更难查） */
export function tagOf(devid: string, tag: string): TagMeta {
  const dev = DEVICE_BY_ID[devid]
  if (!dev) throw new Error(`iot-catalog: 未知设备 ${devid}`)
  const t = dev.tags.find((x) => x.tag === tag)
  if (!t) throw new Error(`iot-catalog: ${devid} 无点位 ${tag}`)
  return t
}

/** 区域设备清单（L2/ L1 卡用） */
export function devidsOfArea(area: Area): string[] {
  return IOT_DEVICES.filter((d) => d.area === area).map((d) => d.devid)
}

/** faceplate slug：按设备（每台设备限值不同，一张面板对应一台） */
export function faceplateSlug(devid: string): string {
  return `iot-faceplate-${devid.replace(/^dev_/, '')}`
}

// ── 光伏电站（2026-12-09）──────────────────────────────────────────────────
//
// 与上面的 IOT_DEVICES 分开放：那 10 台设备被 iot-screens 的 15 张画面与 28 份投影基线
// 硬编码引用（计数/坐标/fp 都写死），往里加设备会连环打红；光伏这一组只给
// `screen-assets/solar-pv.ts` 与仿真实时值用（`mock-backend/realtime.ts` 单独并进 SIM_DEVICES）。
//
// 命名跟画面绑定契约走：`bind_id = <devid>.<tag>`，tag 名决定仿真曲线形态——
// `energy` 前缀 = 累计量（单调爬升），`load_status`/`fault` 是布尔位（前者默认投运=1）。

const PV_INVERTER_TAGS: TagMeta[] = [
  { tag: 'kw', label: '有功功率', unit: 'kW', dec: 1, min: 0, max: 115 },
  { tag: 'energy_today', label: '今日发电量', unit: 'kWh', dec: 0, min: 0, max: 900 },
  { tag: 'vdc', label: '直流电压', unit: 'V', dec: 0, min: 0, max: 800 },
  { tag: 'idc', label: '直流电流', unit: 'A', dec: 1, min: 0, max: 150 },
  { tag: 'vac', label: '交流电压', unit: 'V', dec: 0, min: 0, max: 440 },
  { tag: 'temp', label: '机内温度', unit: '°C', dec: 1, min: -10, max: 90 },
  { tag: 'load_status', label: '运行', unit: '', dec: 0, min: 0, max: 1, bool: true },
  { tag: 'fault', label: '故障', unit: '', dec: 0, min: 0, max: 1, bool: true },
]

/** 8 台组串逆变器（每台可独立投影/告警；id = devid = 图元 id） */
export const PV_INVERTER_DEVICES: DeviceMeta[] = Array.from({ length: 8 }, (_, i) => ({
  devid: `pv_inv${i + 1}`,
  type: 'power',
  pos: `INV-0${i + 1}`,
  title: `${i + 1}# 组串逆变器`,
  area: 'power',
  primary: 'kw',
  tags: PV_INVERTER_TAGS,
}))

/** 站点级 + 储能（各一台；站点功率/辐照度有昼夜剧本，见 realtime.valueAt） */
export const PV_PLANT_DEVICE: DeviceMeta = {
  devid: 'pv_plant', type: 'power', pos: 'PLTS', title: '光伏电站（925 kWp）', area: 'power', primary: 'station_kw',
  tags: [
    { tag: 'station_kw', label: '站点功率', unit: 'kW', dec: 1, min: 0, max: 925 },
    { tag: 'energy_today', label: '今日发电量', unit: 'kWh', dec: 0, min: 0, max: 6000 },
    { tag: 'irr', label: '辐照度', unit: 'W/m²', dec: 0, min: 0, max: 1200 },
    { tag: 'pr', label: '性能比 PR', unit: '%', dec: 1, min: 0, max: 100 },
    { tag: 'grid_v', label: '并网点电压', unit: 'V', dec: 0, min: 0, max: 440 },
    { tag: 'grid_hz', label: '电网频率', unit: 'Hz', dec: 2, min: 45, max: 55 },
    { tag: 'tmod', label: '组件温度', unit: '°C', dec: 1, min: -10, max: 90 },
    { tag: 'ambient', label: '环境温度', unit: '°C', dec: 1, min: -10, max: 60 },
    { tag: 'energy_export', label: '上网电量', unit: 'MWh', dec: 1, min: 0, max: 500 },
  ],
}

export const PV_ESS_DEVICE: DeviceMeta = {
  devid: 'pv_ess', type: 'power', pos: 'ESS-01', title: '储能（Victron 61 kWh）', area: 'power', primary: 'soc',
  tags: [
    { tag: 'soc', label: 'SOC', unit: '%', dec: 0, min: 0, max: 100 },
    { tag: 'bat_w', label: '电池功率', unit: 'W', dec: 0, min: -5000, max: 5000 },
    { tag: 'bat_v', label: '电池电压', unit: 'V', dec: 1, min: 40, max: 60 },
    { tag: 'bat_i', label: '电池电流', unit: 'A', dec: 1, min: -120, max: 120 },
    { tag: 'bms_temp', label: 'BMS 温度', unit: '°C', dec: 1, min: 0, max: 60 },
    { tag: 'soh', label: 'SoH', unit: '%', dec: 0, min: 0, max: 100 },
    { tag: 'out_p1', label: 'AC 输出 L1', unit: 'W', dec: 0, min: 0, max: 5000 },
    { tag: 'out_p2', label: 'AC 输出 L2', unit: 'W', dec: 0, min: 0, max: 5000 },
    { tag: 'out_p3', label: 'AC 输出 L3', unit: 'W', dec: 0, min: 0, max: 5000 },
    { tag: 'vebus_state', label: 'VE.Bus 状态', unit: '', dec: 0, min: 0, max: 9 },
    { tag: 'bat_state', label: '电池状态', unit: '', dec: 0, min: 0, max: 2 },
    { tag: 'active_in', label: '当前输入', unit: '', dec: 0, min: 0, max: 240 },
  ],
}

/**
 * 光伏因果模型点位（`pv_model.*`）——物理链：
 * 辐照/组件温度 → 8 台逆变器 DC/AC → 交流汇总 → 厂用电/电池 → 并网点。
 *
 * 与 `PV_DEVICES` 的解析曲线点位并存：
 * - `pv_plant / pv_inv1…8 / pv_ess` 保留给旧画面和旧回归；
 * - `solar-pv` 新画面只绑这里的 `pv_model.*`，由 `PlantPhysics` 推进。
 *
 * 逆变器字段按 `inv1_*`…`inv8_*` 展开，避免一个 devid 下出现无法区分设备的同名 tag；
 * 电池字段是直流侧（SOC/电压/电流/BMS 温度/SoH）与交流侧（Quattro 三相输出/VE.Bus）两组的并集。
 */
const PV_MODEL_INVERTER_TAGS: TagMeta[] = Array.from({ length: 8 }, (_, i) => {
  const n = i + 1
  return [
    { tag: `inv${n}_kw`, label: `${n}# 逆变器 AC 功率`, unit: 'kW', dec: 1, min: 0, max: 115 },
    { tag: `inv${n}_dc_kw`, label: `${n}# 逆变器 DC 功率`, unit: 'kW', dec: 1, min: 0, max: 125 },
    { tag: `inv${n}_energy_today`, label: `${n}# 逆变器今日电量`, unit: 'kWh', dec: 2, min: 0, max: 1000 },
    { tag: `inv${n}_vdc`, label: `${n}# 逆变器直流电压`, unit: 'V', dec: 0, min: 0, max: 900 },
    { tag: `inv${n}_idc`, label: `${n}# 逆变器直流电流`, unit: 'A', dec: 1, min: 0, max: 250 },
    { tag: `inv${n}_vac`, label: `${n}# 逆变器交流电压`, unit: 'V', dec: 0, min: 0, max: 440 },
    { tag: `inv${n}_temp`, label: `${n}# 逆变器温度`, unit: '°C', dec: 1, min: -20, max: 100 },
    { tag: `inv${n}_load_status`, label: `${n}# 逆变器运行`, unit: '', dec: 0, min: 0, max: 1, bool: true },
    { tag: `inv${n}_fault`, label: `${n}# 逆变器故障`, unit: '', dec: 0, min: 0, max: 1, bool: true },
  ]
}).flat()

export const PV_MODEL_DEVICE: DeviceMeta = {
  devid: 'pv_model', type: 'power', pos: 'PV-MODEL', title: '光伏因果模型（925 kWp 光储系统）', area: 'power', primary: 'station_kw',
  tags: [
    // 气象与阵列
    { tag: 'irradiance', label: '板面辐照度', unit: 'W/m²', dec: 0, min: 0, max: 1200 },
    { tag: 'ambient', label: '环境温度', unit: '°C', dec: 1, min: -20, max: 60 },
    { tag: 'cell_temp', label: '组件温度', unit: '°C', dec: 1, min: -20, max: 100 },
    { tag: 'dc_total_kw', label: '阵列直流总功率', unit: 'kW', dec: 1, min: 0, max: 1000 },
    // 逆变/汇流/并网
    { tag: 'ac_total_kw', label: '逆变器交流总功率', unit: 'kW', dec: 1, min: 0, max: 1000 },
    { tag: 'station_kw', label: '站点交流功率（扣厂用电）', unit: 'kW', dec: 1, min: 0, max: 1000 },
    { tag: 'pv_total_kw', label: '站点功率（兼容别名）', unit: 'kW', dec: 1, min: 0, max: 1000 },
    { tag: 'grid_kw', label: '上网功率', unit: 'kW', dec: 1, min: 0, max: 1000 },
    { tag: 'grid_import_kw', label: '购电功率', unit: 'kW', dec: 1, min: 0, max: 1000 },
    { tag: 'aux_kw', label: '厂用电', unit: 'kW', dec: 1, min: 0, max: 20 },
    { tag: 'energy_today', label: '今日发电量', unit: 'kWh', dec: 2, min: 0, max: 8000 },
    { tag: 'energy_export', label: '今日上网电量', unit: 'MWh', dec: 2, min: 0, max: 500 },
    { tag: 'pr', label: '日累计 PR', unit: '%', dec: 1, min: 0, max: 100 },
    { tag: 'grid_v', label: '并网点电压', unit: 'V', dec: 0, min: 0, max: 440 },
    { tag: 'grid_hz', label: '电网频率', unit: 'Hz', dec: 2, min: 45, max: 55 },
    // 8 台组串逆变器
    ...PV_MODEL_INVERTER_TAGS,
    // 储能直流侧
    { tag: 'soc', label: '储能 SOC', unit: '%', dec: 2, min: 0, max: 100 },
    { tag: 'battery_power_w', label: '电池功率（+充电/−放电）', unit: 'W', dec: 0, min: -20000, max: 20000 },
    { tag: 'battery_v', label: '电池电压', unit: 'V', dec: 2, min: 40, max: 60 },
    { tag: 'battery_i', label: '电池电流（+充电）', unit: 'A', dec: 1, min: -300, max: 300 },
    { tag: 'bms_temp', label: 'BMS 温度', unit: '°C', dec: 1, min: -20, max: 80 },
    { tag: 'soh', label: '电池 SoH', unit: '%', dec: 0, min: 0, max: 100 },
    { tag: 'bat_state', label: '电池状态（0 空闲/1 充电/2 放电）', unit: '', dec: 0, min: 0, max: 2 },
    // 储能交流侧（Quattro / VE.Bus）
    { tag: 'out_p1', label: 'AC 输出 L1', unit: 'W', dec: 0, min: 0, max: 5000 },
    { tag: 'out_p2', label: 'AC 输出 L2', unit: 'W', dec: 0, min: 0, max: 5000 },
    { tag: 'out_p3', label: 'AC 输出 L3', unit: 'W', dec: 0, min: 0, max: 5000 },
    { tag: 'vebus_state', label: 'VE.Bus 状态', unit: '', dec: 0, min: 0, max: 9 },
    { tag: 'active_in', label: '当前输入（0 市电/240 断开）', unit: '', dec: 0, min: 0, max: 240 },
    { tag: 'ess_online', label: '储能系统在线', unit: '', dec: 0, min: 0, max: 1, bool: true },
  ],
}

/** 光伏全部设备（画面生成器与仿真点位表共用） */
export const PV_DEVICES: DeviceMeta[] = [PV_PLANT_DEVICE, ...PV_INVERTER_DEVICES, PV_ESS_DEVICE]
