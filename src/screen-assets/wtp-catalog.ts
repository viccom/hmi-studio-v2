/**
 * voltrus WTP 水厂因果模型的设备/点位目录（`physics-wtp.ts` 的字段面，47 点）。
 *
 * 量程/报警限逐行转录上游 `voltrus-scada/scenarios/wtp-hmi/seed.py` 的 `TAGS`
 * （`key: (name, unit, min, max, warn, crit, decimals, low_warn, low_crit)`）：
 * warn → `limits.h`、crit → `limits.hh`、low_warn → `limits.l`、low_crit → `limits.ll`
 * （0 / 缺省 = 无该侧告警）。这些 limits 进 `mock-backend/realtime.ts` 的 SIM_DEVICES 后由
 * AlarmEngine 真实评估（`*.hh` error / `*.h` warn / `*.l` warn / `*.ll` error），
 * `*_fault` 布尔位按名字进故障告警。
 *
 * 与 `vertical-catalog.ts` / `iot-catalog.ts` 分开放的理由同光伏：IOT_DEVICES 被 15 张 iot 画面与
 * 投影基线硬编码引用，WTP 设备只给 WTP 画面与仿真实时值用（realtime.ts 单独并进 SIM_DEVICES）。
 * 值由 `PlantPhysics` 持有的 `createWtpPhysics()` 推进，`realtime.valueAt` 对这些字段优先读模型状态。
 *
 * 本文件必须保持 Node 可导入（`screen-assets/module-graph.test.ts` 门禁：不碰 localStorage/document/window）。
 */
import type { DeviceMeta, Limits, TagMeta } from './iot-catalog'

/** 同 seed.py `tag()`：warn/crit 为 0 = 无高限告警；lw/lc 缺省 = 无低限告警 */
function t(tag: string, label: string, unit = '', lo = 0, hi = 100, warn = 0, crit = 0, dec = 1, lw?: number, lc?: number): TagMeta {
  const limits: Limits = {}
  if (warn) limits.h = warn
  if (crit) limits.hh = crit
  if (lw !== undefined) limits.l = lw
  if (lc !== undefined) limits.ll = lc
  return { tag, label, unit, dec, min: lo, max: hi, ...(Object.keys(limits).length > 0 ? { limits } : {}) }
}

/** 同 seed.py 的 `D`：无单位的 0/1 位（run / status） */
function dig(tag: string, label: string): TagMeta {
  return { tag, label, unit: '', dec: 0, min: 0, max: 1, bool: true }
}

/** 0/1 故障位，1 即 crit（AlarmEngine 按 `*_fault` 名字进 error 告警） */
function fault(tag: string, label: string): TagMeta {
  return { tag, label, unit: '', dec: 0, min: 0, max: 1, bool: true, limits: { hh: 1 } }
}

/** 47 个 WTP 工艺点（顺序 = physics-wtp.ts 的 TAGS = seed.py 的 TAGS） */
export const WTP_TAGS: TagMeta[] = [
  // Intake
  t('intake_flow', 'Raw Water Intake Flow FT-101', 'm³/h', 0, 3000, 0, 0, 0),
  t('raw_tank_level', 'Raw Water Tank T-101 Level', '%', 0, 100, 85, 95, 1, 20, 10),
  dig('p101a_run', 'Intake Pump P-101A'),
  dig('p101b_run', 'Intake Pump P-101B'),
  fault('p101b_fault', 'Intake Pump P-101B Trip'),
  dig('xv101_open', 'Intake Valve XV-101'),
  t('raw_turbidity', 'Raw Water Turbidity AT-102', 'NTU', 0, 40, 25, 32, 1),
  t('raw_ph', 'Raw Water pH AT-101', 'pH', 6, 9, 8.5, 8.8, 2),
  // Coagulation / flocculation / clarification
  t('coag_dose', 'Coagulant Dose', 'mg/L', 0, 60, 45, 55, 1),
  dig('coag_pump_run', 'Coagulant Dosing Pump P-201'),
  t('coag_tank_level', 'Coagulant Tank T-201 Level', '%', 0, 100, 0, 0, 1, 20, 10),
  dig('flash_mixer_run', 'Flash Mixer M-202'),
  t('floc_speed', 'Flocculator Speed', 'rpm', 0, 10, 0, 0, 1),
  t('clarifier_turbidity', 'Settled Water Turbidity AT-203', 'NTU', 0, 10, 4, 6, 2),
  dig('sludge_pump_run', 'Sludge Pump P-204'),
  // Filtration
  t('filter1_headloss', 'Filter F-301 Headloss', 'm', 0, 3, 2.2, 2.6, 2),
  t('filter2_headloss', 'Filter F-302 Headloss', 'm', 0, 3, 2.2, 2.6, 2),
  t('filter3_headloss', 'Filter F-303 Headloss', 'm', 0, 3, 2.2, 2.6, 2),
  t('filter1_turbidity', 'Filter F-301 Effluent Turbidity', 'NTU', 0, 1, 0.3, 0.5, 2),
  t('filter2_turbidity', 'Filter F-302 Effluent Turbidity', 'NTU', 0, 1, 0.3, 0.5, 2),
  t('filter3_turbidity', 'Filter F-303 Effluent Turbidity', 'NTU', 0, 1, 0.3, 0.5, 2),
  dig('filter1_backwash', 'Filter F-301 Backwash'),
  dig('filter2_backwash', 'Filter F-302 Backwash'),
  dig('filter3_backwash', 'Filter F-303 Backwash'),
  dig('backwash_pump_run', 'Backwash Pump P-310'),
  dig('air_blower_run', 'Air Scour Blower B-311'),
  t('filtered_flow', 'Filtered Water Flow FT-320', 'm³/h', 0, 3000, 0, 0, 0),
  t('fcv201_pos', 'Filter Effluent Valve FCV-320', '%', 0, 100, 0, 0, 0),
  // Disinfection / clearwell / distribution
  t('cl2_dose', 'Chlorine Dose', 'mg/L', 0, 5, 0, 0, 2),
  dig('cl2_pump_run', 'Hypochlorite Dosing Pump P-401'),
  t('clearwell_level', 'Clearwell T-401 Level', '%', 0, 100, 90, 97, 1, 25, 15),
  t('chlorine_residual', 'Free Chlorine Residual AT-402', 'mg/L', 0, 4, 2.5, 3.2, 2, 0.5, 0.2),
  t('treated_ph', 'Treated Water pH AT-403', 'pH', 6, 9, 8.3, 8.6, 2),
  t('treated_turbidity', 'Treated Water Turbidity AT-404', 'NTU', 0, 1, 0.3, 0.5, 3),
  dig('p301a_run', 'High-Lift Pump P-501A'),
  dig('p301b_run', 'High-Lift Pump P-501B'),
  dig('p301c_run', 'High-Lift Pump P-501C'),
  t('p301a_speed', 'P-501A VFD Speed', 'Hz', 0, 50, 0, 0, 1),
  t('distribution_pressure', 'Distribution Pressure PT-501', 'bar', 0, 8, 6.0, 6.8, 2, 3.0, 2.0),
  t('output_flow', 'Treated Water Output FT-501', 'm³/h', 0, 3000, 0, 0, 0),
  // Electrical
  t('power_kw', 'Plant Power Demand', 'kW', 0, 800, 650, 750, 0),
  t('energy_kwh', 'Energy Import', 'kWh', 0, 10_000_000, 0, 0, 0),
  t('bus_voltage', 'MCC Bus Voltage', 'V', 360, 440, 0, 0, 1),
  t('power_factor', 'Power Factor', '', 0.7, 1, 0, 0, 3),
  // Added later; kept at the end so earlier addresses stay put
  t('flash_mix_level', 'Flash Mix Tank T-202 Level', '%', 0, 100, 95, 98, 1),
  dig('clarifier_rake_run', 'Clarifier Rake Drive'),
  t('cl2_dose_sp', 'Chlorine Dose Setpoint', 'mg/L', 0, 5, 0, 0, 2),
]

/** WTP-01 市政水厂（50,000 m³/d）：47 点因果模型设备（realtime.ts SIM_DEVICES 展开与 WTP 画面绑定共用） */
export const WTP_DEVICE: DeviceMeta = {
  devid: 'wtp',
  type: 'water',
  area: 'water',
  pos: 'WTP-01',
  title: 'WTP-01 市政水厂因果模型（50,000 m³/d）',
  primary: 'intake_flow',
  tags: WTP_TAGS,
}
