/**
 * voltrus 四个垂直场景因果模型的设备/点位目录（`physics-verticals.ts` 的字段面）。
 *
 * 每行 `t(tag, label, unit, lo, hi, warn, crit, dec, lw, lc)` 的签名与上游
 * `voltrus-scada/scenarios/wtp-hmi/verticals.py` / `line.py` 的 `tag()` 完全同形，量程/报警限逐行转录：
 * warn → `limits.h`、crit → `limits.hh`、lw → `limits.l`、lc → `limits.ll`（0 / 缺省 = 无该侧告警）。
 * 这些 limits 进 `mock-backend/realtime.ts` 的 SIM_DEVICES 后由 AlarmEngine 真实评估
 * （`*.hh` error / `*.h` warn / `*.l` warn / `*.ll` error），`*_fault` 布尔位按名字进故障告警。
 *
 * 与 `iot-catalog.ts` 分开放的理由同光伏：IOT_DEVICES 被 15 张 iot 画面与投影基线硬编码引用，
 * 四个模型设备只给垂直场景画面与仿真实时值用（realtime.ts 单独并进 SIM_DEVICES）。
 * 值由 `PlantPhysics` 持有的 `createVerticalPhysics()` 推进，`realtime.valueAt` 对这些字段优先读模型状态。
 *
 * 本文件必须保持 Node 可导入（`screen-assets/module-graph.test.ts` 门禁：不碰 localStorage/document/window）。
 */
import type { DeviceMeta, Limits, TagMeta } from './iot-catalog'

/** 同 verticals.py `tag()`：warn/crit 为 0 = 无高限告警；lw/lc 缺省 = 无低限告警 */
function t(tag: string, label: string, unit = '', lo = 0, hi = 100, warn = 0, crit = 0, dec = 1, lw?: number, lc?: number): TagMeta {
  const limits: Limits = {}
  if (warn) limits.h = warn
  if (crit) limits.hh = crit
  if (lw !== undefined) limits.l = lw
  if (lc !== undefined) limits.ll = lc
  return { tag, label, unit, dec, min: lo, max: hi, ...(Object.keys(limits).length > 0 ? { limits } : {}) }
}

/** 同 verticals.py `dig()`：无单位的 0/1 位 */
function dig(tag: string, label: string): TagMeta {
  return { tag, label, unit: '', dec: 0, min: 0, max: 1, bool: true }
}

/** 同 verticals.py `fault()`：0/1 故障位，1 即 crit（AlarmEngine 按 `*_fault` 名字进 error 告警） */
function fault(tag: string, label: string): TagMeta {
  return { tag, label, unit: '', dec: 0, min: 0, max: 1, bool: true, limits: { hh: 1 } }
}

// ── genset_model：发电机组机房（verticals.py 第 86–123 行 META）──────────────

const GEN_MODEL_TAGS: TagMeta[] = [
  t('m_v', 'PLN 市电电压 L-L', 'V', 0, 480, 440, 456, 0, 370, 340),
  t('m_hz', 'PLN 市电频率', 'Hz', 0, 55, 0, 0, 2),
  dig('m_ok', 'PLN 市电可用'),
  dig('qm', 'ATS 市电开关 Q-PLN'),
  dig('qg1', 'ATS 发电机开关 Q-G1'),
  t('load_a_kw', 'A 区负荷', 'kW', 0, 500, 0, 0, 0),
  dig('g1_auto', 'GEN-01 DSE7320 自动模式'),
  dig('g1_run', 'GEN-01 发动机运行'),
  t('g1_v', 'GEN-01 电压 L-L', 'V', 0, 480, 0, 0, 0),
  t('g1_hz', 'GEN-01 频率', 'Hz', 0, 55, 0, 0, 2),
  t('g1_kw', 'GEN-01 有功功率', 'kW', 0, 400, 360, 390, 0),
  t('g1_rpm', 'GEN-01 发动机转速', 'RPM', 0, 1800, 0, 0, 0),
  t('g1_oil', 'GEN-01 机油压力', 'kPa', 0, 700, 0, 0, 0),
  t('g1_ct', 'GEN-01 冷却液温度', '°C', 0, 120, 95, 104, 0),
  t('g1_fuel', 'GEN-01 燃油液位', '%', 0, 100, 0, 0, 0, 30, 15),
  t('g1_batt', 'GEN-01 电池电压', 'V', 0, 32, 0, 0, 1, 21, 18),
  t('g1_hours', 'GEN-01 运行小时', 'h', 0, 99_999, 0, 0, 1),
  t('bus_v', '同步母线电压 L-L', 'V', 0, 480, 0, 0, 0),
  t('bus_hz', '同步母线频率', 'Hz', 0, 55, 0, 0, 2),
  t('load_b_kw', 'B 区负荷', 'kW', 0, 1600, 1350, 1500, 0),
  ...[2, 3].flatMap((n): TagMeta[] => [
    dig(`g${n}_run`, `GEN-0${n} 发动机运行`),
    dig(`g${n}_brk`, `GEN-0${n} 断路器 Q-G${n}`),
    t(`g${n}_v`, `GEN-0${n} 电压 L-L`, 'V', 0, 480, 0, 0, 0),
    t(`g${n}_hz`, `GEN-0${n} 频率`, 'Hz', 0, 55, 0, 0, 2),
    // 上游 META 量程 800（负荷分享基数）；B 区峰值 ~990 kW 由 GEN-02 独扛，显示量程放到 1000 kVA 额定
    t(`g${n}_kw`, `GEN-0${n} 有功功率`, 'kW', 0, 1000, 720, 780, 0),
    // share = kw / 800 × 100：GEN-02 独扛峰值时到 ~124%，量程放到 125 才不被截平
    t(`g${n}_share`, `GEN-0${n} 负荷分享（占 800 kW）`, '%', 0, n === 2 ? 125 : 100, 0, 0, 0),
    t(`g${n}_rpm`, `GEN-0${n} 发动机转速`, 'RPM', 0, 1800, 0, 0, 0),
    t(`g${n}_oil`, `GEN-0${n} 机油压力`, 'kPa', 0, 700, 0, 0, 0),
    t(`g${n}_ct`, `GEN-0${n} 冷却液温度`, '°C', 0, 120, 95, 104, 0),
    t(`g${n}_fuel`, `GEN-0${n} 燃油液位`, '%', 0, 100, 0, 0, 0, 30, 15),
    t(`g${n}_batt`, `GEN-0${n} 电池电压`, 'V', 0, 32, 0, 0, 1, 21, 18),
    t(`g${n}_hours`, `GEN-0${n} 运行小时`, 'h', 0, 99_999, 0, 0, 1),
  ]),
  t('sync_slip', '同步表滑差频率', 'Hz', -0.5, 0.5, 0, 0, 2),
  t('sync_phase', '同步表相位角', '°', -180, 180, 0, 0, 0),
  t('sync_dv', '同步表电压差', 'V', 0, 40, 0, 0, 1),
]

/** Genset House：PLN 主电 + DSE7320 MKII AMF（GEN-01）+ 2 × HGM9520N 同步并联（GEN-02/03） */
export const GEN_MODEL_DEVICE: DeviceMeta = {
  devid: 'genset_model',
  type: 'power',
  pos: 'GS-HOUSE',
  title: 'Genset House 因果模型（DSE7320 + 2×HGM9520N）',
  area: 'power',
  primary: 'load_b_kw',
  tags: GEN_MODEL_TAGS,
}

// ── meters_model：MDP-01 电能计量（verticals.py 第 131–159 行 META）──────────

const FEEDER_NAMES = ['F1 UPS-A（IT）', 'F2 UPS-B（IT）', 'F3 冷机 CH-01', 'F4 CRAC/AHU', 'F5 照明与小动力']

const METERS_MODEL_TAGS: TagMeta[] = [
  t('in_v1', '进线电压 L1-N', 'V', 200, 260, 245, 253, 1, 213, 207),
  t('in_v2', '进线电压 L2-N', 'V', 200, 260, 245, 253, 1, 213, 207),
  t('in_v3', '进线电压 L3-N', 'V', 200, 260, 245, 253, 1, 213, 207),
  t('in_i1', '进线电流 L1', 'A', 0, 1600, 0, 0, 0),
  t('in_i2', '进线电流 L2', 'A', 0, 1600, 0, 0, 0),
  t('in_i3', '进线电流 L3', 'A', 0, 1600, 0, 0, 0),
  t('in_kw', '进线有功功率', 'kW', 0, 1000, 0, 0, 1),
  t('in_kvar', '进线无功功率', 'kvar', 0, 600, 0, 0, 1),
  t('in_pf', '进线功率因数', '', 0.7, 1, 0, 0, 3, 0.88, 0.85),
  t('in_hz', '进线频率', 'Hz', 49, 51, 0, 0, 2),
  t('in_thdv', '进线电压 THD', '%', 0, 10, 5, 8, 1),
  t('in_thdi', '进线电流 THD', '%', 0, 40, 20, 25, 1),
  t('in_kwh', '进线正向电能', 'kWh', 0, 99_999_999, 0, 0, 0),
  t('in_dmd', '进线需量（15 min 压缩为 90 s 窗）', 'kW', 0, 700, 560, 600, 0),
  ...FEEDER_NAMES.flatMap((name, i): TagMeta[] => {
    const k = `f${i + 1}`
    return [
      t(`${k}_kw`, `${name} 有功功率`, 'kW', 0, 300, 0, 0, 1),
      t(`${k}_kwh`, `${name} 电能`, 'kWh', 0, 99_999_999, 0, 0, 0),
      t(`${k}_pf`, `${name} 功率因数`, '', 0.6, 1, 0, 0, 3),
      t(`${k}_i`, `${name} 电流（平均）`, 'A', 0, 500, 0, 0, 0),
      t(`${k}_thdi`, `${name} 电流 THD`, '%', 0, 50, 30, 40, 1),
    ]
  }),
  ...[1, 2].flatMap((r): TagMeta[] => {
    const p = `pdu${r}_`
    const rack = `机架 A0${r} PX3`
    return [
      t(`${p}i`, `${rack} 进线电流`, 'A', 0, 32, 25.6, 28.8, 1),
      t(`${p}kw`, `${rack} 有功功率`, 'kW', 0, 7.4, 0, 0, 2),
      t(`${p}kwh`, `${rack} 电能`, 'kWh', 0, 9_999_999, 0, 0, 1),
      t(`${p}v`, `${rack} 进线电压`, 'V', 200, 260, 0, 0, 1),
      t(`${p}temp`, `${rack} 进风温度`, '°C', 15, 35, 27, 32, 1),
      t(`${p}rh`, `${rack} 湿度`, '%RH', 0, 100, 70, 80, 0),
    ]
  }),
  t('it_kw', 'IT 负荷（UPS 输出）', 'kW', 0, 400, 0, 0, 1),
  t('pue', 'PUE', '', 1, 3, 1.9, 2.2, 2),
]

/** MDP-01：PM5560 进线 + 5 × PM5100 馈线 + 2 × Raritan PX3 机架 PDU */
export const METERS_MODEL_DEVICE: DeviceMeta = {
  devid: 'meters_model',
  type: 'power',
  pos: 'MDP-01',
  title: 'MDP-01 电能计量因果模型（PM5560 + 5×PM5100 + 2×PX3）',
  area: 'power',
  primary: 'in_kw',
  tags: METERS_MODEL_TAGS,
}

// ── vsd_model：增压泵站（verticals.py 第 163–182 行 META）────────────────────

const PUMP_SPECS = [
  { model: 'Danfoss VLT FC 302', kw: 37 },
  { model: 'Danfoss VLT FC 302', kw: 37 },
  { model: 'ABB ACS580', kw: 45 },
  { model: 'ABB ACS580', kw: 45 },
]

const VSD_MODEL_TAGS: TagMeta[] = [
  t('lvl', '地面水池 GR-01 液位', '%', 0, 100, 95, 98, 1, 30, 20),
  t('ps', '吸入压力 PT-01', 'bar', 0, 2, 0, 0, 2),
  t('pd', '母管压力 PT-02', 'bar', 0, 8, 5.5, 6.0, 2, 3.9, 3.4),
  t('sp', '母管压力设定', 'bar', 0, 8, 0, 0, 2),
  t('flow', '母管流量 FT-02', 'm³/h', 0, 600, 0, 0, 0),
  t('kw', '泵站功率', 'kW', 0, 200, 0, 0, 1),
  t('sec', '单位能耗', 'kWh/m³', 0, 0.5, 0, 0, 3),
  ...PUMP_SPECS.flatMap(({ model, kw }, i): TagMeta[] => {
    const p = `p${i + 1}_`
    const danfoss = model.startsWith('Danfoss')
    return [
      dig(`${p}run`, `P-0${i + 1} 运行`),
      fault(`${p}fault`, `P-0${i + 1} ${model} 跳闸`),
      t(`${p}hz`, `P-0${i + 1} 输出频率`, 'Hz', 0, 50, 0, 0, 1),
      t(`${p}rpm`, `P-0${i + 1} 电机转速`, 'rpm', 0, 1500, 0, 0, 0),
      t(`${p}amp`, `P-0${i + 1} 电机电流`, 'A', 0, 100, danfoss ? 78 : 92, danfoss ? 85 : 98, 1),
      t(`${p}kw`, `P-0${i + 1} 电机功率`, 'kW', 0, kw, 0, 0, 1),
      t(`${p}temp`, `P-0${i + 1} 散热器温度`, '°C', 0, 100, 75, 85, 0),
      t(`${p}dc`, `P-0${i + 1} 直流母线电压`, 'V', 0, 800, 0, 0, 0),
      t(`${p}code`, `P-0${i + 1} 当前故障码`, '', 0, 9999, 0, 0, 0),
    ]
  }),
]

/** Booster Station：恒压母管 4.5 bar，P-01/02 Danfoss VLT FC 302（37 kW）+ P-03/04 ABB ACS580（45 kW） */
export const VSD_MODEL_DEVICE: DeviceMeta = {
  devid: 'vsd_model',
  type: 'power',
  pos: 'VSD-STN',
  title: 'Booster 泵站因果模型（2×VLT FC 302 + 2×ACS580）',
  area: 'power',
  primary: 'pd',
  tags: VSD_MODEL_TAGS,
}

// ── packaging_model：包装线 Line 2（line.py 第 46–78 行 META）────────────────

const PACK_MACHINES = [
  { k: 'm1', label: 'M1 灌装机', cycleUnit: 'ms', cycleMax: 600 },
  { k: 'm2', label: 'M2 封盖机', cycleUnit: 'ms', cycleMax: 600 },
  { k: 'm3', label: 'M3 贴标机', cycleUnit: 'ms', cycleMax: 600 },
  { k: 'm4', label: 'M4 装箱机', cycleUnit: 's', cycleMax: 15 },
]

const PACKAGING_MODEL_TAGS: TagMeta[] = [
  ...PACK_MACHINES.flatMap(({ k, label, cycleUnit, cycleMax }): TagMeta[] => {
    const m4 = k === 'm4'
    const countUnit = m4 ? '箱' : '个'
    return [
      dig(`${k}_run`, `${label} 运行`),
      fault(`${k}_fault`, `${label} 故障`),
      t(`${k}_code`, `${label} 停机码`, '', 0, 99, 0, 0, 0),
      t(`${k}_speed`, `${label} 速度`, m4 ? 'cpm' : 'bpm', 0, 400, 0, 0, 0),
      // 上游 META：m1–m3 0–400 ms、m4 0–6 s；缓冲快空时速度系数降到 0.35 → 周期最长 566 ms / 13.3 s，量程放宽到覆盖
      t(`${k}_cycle`, `${label} 周期时间`, cycleUnit, 0, cycleMax, 0, 0, m4 ? 2 : 0),
      t(`${k}_good`, `${label} 良品数`, countUnit, 0, 200_000, 0, 0, 0),
      t(`${k}_rej`, `${label} 拒收数`, countUnit, 0, 10_000, 0, 0, 0),
      t(`${k}_oee`, `${label} OEE`, '%', 0, 100, 0, 0, 1, 65, 50),
      t(`${k}_avail`, `${label} 可用率`, '%', 0, 100, 0, 0, 1),
      t(`${k}_perf`, `${label} 性能`, '%', 0, 100, 0, 0, 1),
      t(`${k}_qual`, `${label} 质量`, '%', 0, 100, 0, 0, 1),
      t(`${k}_down`, `${label} 本班停机`, 'min', 0, 480, 0, 0, 1),
      ...(k === 'm1' ? [
        t('m1_bowl', 'M1 灌装碗液位', '%', 0, 100, 0, 0, 1, 40, 25),
        t('m1_temp', 'M1 产品温度', '°C', 0, 40, 28, 32, 1),
      ] : []),
      ...(k === 'm2' ? [t('m2_torque', 'M2 封盖扭矩', 'Ncm', 0, 300, 230, 250, 0)] : []),
      ...(k === 'm3' ? [t('m3_stock', 'M3 标签卷余量', '%', 0, 100, 0, 0, 0, 15, 5)] : []),
    ]
  }),
  dig('g120_run', 'G120 输送带运行'),
  fault('g120_fault', 'G120 输送带故障'),
  t('g120_hz', 'G120 输出频率', 'Hz', 0, 50, 0, 0, 1),
  t('g120_rpm', 'G120 电机转速', 'rpm', 0, 1500, 0, 0, 0),
  t('g120_amp', 'G120 电机电流', 'A', 0, 10, 7.5, 8.5, 2),
  t('g120_torque', 'G120 转矩', '%', 0, 150, 110, 130, 0),
  t('g120_kw', 'G120 功率', 'kW', 0, 4, 0, 0, 2),
  t('line_oee', 'Line 2 线 OEE', '%', 0, 100, 0, 0, 1, 65, 50),
  t('line_output', 'Line 2 本班产出', '瓶', 0, 200_000, 0, 0, 0),
  t('line_plan', 'Line 2 班次计划', '瓶', 0, 200_000, 0, 0, 0),
  t('line_rate', 'Line 2 瞬时产出', 'bpm', 0, 400, 0, 0, 0),
  t('dt_jam', 'Line 2 停机：卡瓶', 'min', 0, 480, 0, 0, 1),
  t('dt_material', 'Line 2 停机：物料缺', 'min', 0, 480, 0, 0, 1),
  t('dt_flow', 'Line 2 停机：饿死/阻塞', 'min', 0, 480, 0, 0, 1),
  t('dt_other', 'Line 2 停机：其他', 'min', 0, 480, 0, 0, 1),
]

/** Line 2：M1 S7-1500（线主站）/ M2 Omron NJ501 / M3 Mitsubishi iQ-R / M4 S7-1200 + Sinamics G120 */
export const PACKAGING_MODEL_DEVICE: DeviceMeta = {
  devid: 'packaging_model',
  type: 'power',
  pos: 'LINE-2',
  title: 'Packaging Line 2 因果模型（S7-1500 / NJ501 / iQ-R / S7-1200）',
  area: 'power',
  primary: 'line_oee',
  tags: PACKAGING_MODEL_TAGS,
}

/** 四个垂直场景模型设备（realtime.ts SIM_DEVICES 展开与垂直画面绑定共用） */
export const VERTICAL_MODEL_DEVICES: DeviceMeta[] = [
  GEN_MODEL_DEVICE, METERS_MODEL_DEVICE, VSD_MODEL_DEVICE, PACKAGING_MODEL_DEVICE,
]
