// voltrus 四个垂直场景因果模型契约（src/mock-backend/physics-verticals.ts）。
// 冻结的不变量（对应上游 verticals.py / line.py 的因果链 / 周期剧本 / 阈值 / 趋势）：
// 1. 确定性——无 Math.random / Date.now；同初始态同 dt 序列 → 同轨迹；reset 回初态；tick(≤0/NaN) 忽略、>30 s 截断；
// 2. genset：PLN 720 s 周期 c∈[480,630) 失电 → DSE7320 AMF（485 s 起动、485–489 起动马达电池跌、500–660 带载）；
//    市电回来后 30 s 返回延迟 Q-PLN 回合、GEN-01 冷机；GEN-03 按 B 区负荷 start(12 s)→sync→load(15 s)→run→unload→cool→off，
//    同步表只在 sync 时非 0；燃油随运行下降（<18 回 92）、小时数随运行增加；
// 3. meters：f3 冷机随 chiller_stage 波动且 THD-I 明显高于 IT 馈线；进线 = 馈线和 × 1.015；PUE > 1；
//    电量单调累计（×20 加速）；A02 PDU 随 GPU job 起伏、A01 平稳；
// 4. vsd：P-02 在 540 s 周期 c∈[300,420) 跳闸（fault=1、code 13、hz=0），备用泵顶上（flow>0），
//    母管压力下探后回升；液位夹 5–99；
// 5. packaging：各机按窗口故障（m1 300–335 code 31、m2 120–160 code 32、m3 200–255 code 32），
//    缓冲区级联出 20（阻塞）/10（饿死）并分摊到 dt_* 桶；line_oee∈[0,100]、line_output 只增、
//    G120 随缓冲充满度调频、封盖扭矩随磨损上升、标签换卷回 100；班次 8 h 轮转清零；
// 6. 目录一致性：VERTICAL_MODEL_DEVICES 的 tag 全名序列 === fields()；每个字段初态与推进后都有值且落在目录量程内；
//    PlantPhysics 接入（modeledFields 追加 / read 兜底 / reset 同步 / applyWrite false）；realtime 绑定后 valueAt 读模型。
import { describe, it, expect } from 'vitest'
import { createVerticalPhysics, type VerticalPhysics } from './physics-verticals'
import { createPlantPhysics, type PlantPhysics } from './physics'
import { SIM_DEVICES, bindPlantPhysics, isWritableField, valueAt } from './realtime'
import { VERTICAL_MODEL_DEVICES } from '../screen-assets/vertical-catalog'
import type { TagMeta } from '../screen-assets/iot-catalog'

/** 以固定 dt 推进 seconds 秒；每步之后回调 probe(t)（t = 累计秒） */
function advance(seconds: number, dt: number, probe?: (t: number) => void): void {
  const steps = Math.round(seconds / dt)
  for (let i = 1; i <= steps; i++) {
    PROBE_TARGET.tick(dt)
    probe?.(i * dt)
  }
}

/** advance() 推进的目标实例（每个用例开头用 use() 设定，避免把实例层层传参） */
let PROBE_TARGET: VerticalPhysics
function use(p: VerticalPhysics): VerticalPhysics {
  PROBE_TARGET = p
  return p
}

const rd = (p: VerticalPhysics, f: string): number => {
  const v = p.read(f)
  expect(v, `${f} 应有值`).not.toBeUndefined()
  return v as number
}

const catalogTags = new Map<string, TagMeta>()
const catalogFields: string[] = []
for (const d of VERTICAL_MODEL_DEVICES) {
  for (const tg of d.tags) {
    const f = `${d.devid}.${tg.tag}`
    catalogTags.set(f, tg)
    catalogFields.push(f)
  }
}

describe('垂直模型：确定性 / reset / 接口', () => {
  it('两个实例跑同一（不等长）dt 序列 → 全部 210 个字段逐值相同', () => {
    const a = createVerticalPhysics()
    const b = createVerticalPhysics()
    const dts = [0.5, 1, 0.25, 2, 0.5, 3]
    for (let i = 0; i < 600; i++) {
      const dt = dts[i % dts.length]!
      a.tick(dt)
      b.tick(dt)
    }
    for (const f of catalogFields) expect(b.read(f), f).toEqual(a.read(f))
  })

  it('reset() 回初态：全部字段与全新实例逐值相同（GEN-02 常运 1500 rpm、燃油 64/78/71、PDU 初温、班次 2400 s 起）', () => {
    const p = use(createVerticalPhysics())
    advance(1500, 1)
    expect(rd(p, 'genset_model.g1_fuel')).toBeLessThan(64)
    p.reset()
    const fresh = createVerticalPhysics()
    for (const f of catalogFields) expect(p.read(f), f).toEqual(fresh.read(f))
    expect(rd(p, 'genset_model.g1_fuel')).toBe(64)
    expect(rd(p, 'genset_model.g1_hours')).toBe(1268.4)
    expect(rd(p, 'genset_model.g2_hours')).toBe(12483.7)
    expect(rd(p, 'genset_model.g3_hours')).toBe(11906.2)
    expect(rd(p, 'genset_model.g2_rpm')!).toBeGreaterThan(1490)
    expect(rd(p, 'genset_model.g1_ct')).toBe(42)
    expect(rd(p, 'genset_model.g2_ct')).toBe(84)
    expect(rd(p, 'genset_model.g3_ct')).toBe(40)
    expect(rd(p, 'genset_model.g3_run')).toBe(0)
    expect(rd(p, 'genset_model.g2_run')).toBe(1)
    expect(rd(p, 'meters_model.in_kwh')).toBe(4812330)
    expect(rd(p, 'meters_model.f3_kwh')).toBe(1120655)
    expect(rd(p, 'meters_model.pdu1_kwh')).toBe(38214.6)
    expect(rd(p, 'meters_model.pdu2_kwh')).toBe(51087.3)
    expect(rd(p, 'vsd_model.lvl')!).toBeCloseTo(68, 0)
    expect(rd(p, 'vsd_model.sp')).toBe(4.5)
    expect(rd(p, 'vsd_model.pd')!).toBeCloseTo(4.5, 1)
    expect(rd(p, 'vsd_model.p1_temp')).toBe(40)
    expect(rd(p, 'vsd_model.p1_dc')!).toBeGreaterThan(559) // 562 ± 噪声 0.8
    expect(rd(p, 'vsd_model.p1_dc')!).toBeLessThan(563)
    expect(rd(p, 'packaging_model.m1_bowl')!).toBeCloseTo(62, 0)
    expect(rd(p, 'packaging_model.m3_stock')!).toBeCloseTo(71, 0)
    expect(rd(p, 'packaging_model.line_plan')).toBe(122400)
    // 班次像已跑 2400 s：产出不是 0，m1 可用率 ≈ 91%、m2 ≈ 93%
    expect(rd(p, 'packaging_model.line_output')!).toBeGreaterThan(10000)
    expect(rd(p, 'packaging_model.m1_avail')!).toBeCloseTo(91, 0)
    expect(rd(p, 'packaging_model.m2_avail')!).toBeCloseTo(93, 0)
  })

  it('tick(≤0 / NaN) 忽略；>30 s 截断到 30（tick(100) 与 tick(30) 同态）', () => {
    const p = createVerticalPhysics()
    const fresh = createVerticalPhysics()
    p.tick(0)
    p.tick(-5)
    p.tick(Number.NaN)
    for (const f of catalogFields) expect(p.read(f), f).toEqual(fresh.read(f))
    const a = createVerticalPhysics()
    const b = createVerticalPhysics()
    a.tick(100)
    b.tick(30)
    for (const f of catalogFields) expect(a.read(f), f).toEqual(b.read(f))
  })

  it('接口：fields() 带前缀全名共 210 个；未建模字段 read → undefined；applyWrite 一律 false（暂无可写点）', () => {
    const p = createVerticalPhysics()
    expect(p.fields()).toHaveLength(210)
    expect(p.fields().every((f) => /^(genset|meters|vsd|packaging)_model\.[a-z0-9_]+$/.test(f))).toBe(true)
    expect(p.read('genset_model.oops')).toBeUndefined()
    expect(p.read('genset_model.')).toBeUndefined()
    expect(p.read('g1_kw')).toBeUndefined()
    expect(p.read('plant_tank.level')).toBeUndefined()
    expect(p.read('')).toBeUndefined()
    expect(p.applyWrite('vsd_model.sp', 5)).toBe(false)
    expect(p.applyWrite('genset_model.qg1', 1)).toBe(false)
    expect(p.applyWrite('nope', 1)).toBe(false)
    expect(rd(p, 'vsd_model.sp')).toBe(4.5)
  })
})

describe('genset_model：PLN 失电 → DSE7320 AMF', () => {
  it('初态主电在（m_ok=1、qm=1、m_v≈400）；c∈[480,630) 失电 → m_ok/m_v/m_hz 归 0；485–489 s 起动马达（电池 ≈22.4、未着车）', () => {
    const p = use(createVerticalPhysics())
    expect(rd(p, 'genset_model.m_ok')).toBe(1)
    expect(rd(p, 'genset_model.qm')).toBe(1)
    expect(rd(p, 'genset_model.qg1')).toBe(0)
    expect(rd(p, 'genset_model.g1_auto')).toBe(1)
    expect(rd(p, 'genset_model.g1_run')).toBe(0)
    expect(rd(p, 'genset_model.m_v')!).toBeGreaterThan(390)
    expect(rd(p, 'genset_model.m_hz')!).toBeCloseTo(50, 1)
    let sawMainsLost = false
    let sawCrankLowBatt = false
    let sawOnLoad = false
    advance(520, 0.5, (t) => {
      const c = t % 720
      if (c >= 480 && c < 630) {
        sawMainsLost = true
        expect(rd(p, 'genset_model.m_ok')).toBe(0)
        expect(rd(p, 'genset_model.m_v')).toBe(0)
        expect(rd(p, 'genset_model.m_hz')).toBe(0)
        expect(rd(p, 'genset_model.qm')).toBe(0)
      }
      if (c < 480) {
        expect(rd(p, 'genset_model.qm')).toBe(1)
        expect(rd(p, 'genset_model.qg1')).toBe(0)
        expect(rd(p, 'genset_model.g1_run')).toBe(0)
        expect(rd(p, 'genset_model.load_a_kw')!).toBeGreaterThan(200) // 市电供电时 A 区负荷照常
      }
      if (c >= 485 && c < 489) {
        sawCrankLowBatt = true
        expect(rd(p, 'genset_model.g1_batt')!).toBeLessThan(23)
        expect(rd(p, 'genset_model.g1_rpm')!).toBeLessThan(300)
        expect(rd(p, 'genset_model.g1_run')).toBe(0)
        expect(rd(p, 'genset_model.qg1')).toBe(0)
        expect(rd(p, 'genset_model.load_a_kw')).toBe(0) // 市电没、发电机未带载：A 区断电
      }
      if (c >= 500 && c < 660) {
        sawOnLoad = true
        expect(rd(p, 'genset_model.qg1')).toBe(1)
        expect(rd(p, 'genset_model.g1_run')).toBe(1)
        expect(rd(p, 'genset_model.g1_kw')!).toBeGreaterThan(0)
      }
    })
    expect(sawMainsLost).toBe(true)
    expect(sawCrankLowBatt).toBe(true)
    expect(sawOnLoad).toBe(true)
    // 终态 t=520：带载中
    expect(rd(p, 'genset_model.qg1')).toBe(1)
    expect(rd(p, 'genset_model.qm')).toBe(0)
    expect(rd(p, 'genset_model.g1_run')).toBe(1)
    const kw = rd(p, 'genset_model.g1_kw')
    expect(kw).toBeGreaterThan(0)
    expect(kw).toBeLessThan(300)
    expect(rd(p, 'genset_model.load_a_kw')!).toBeCloseTo(kw, 2) // g1_kw = load_a_kw（带载时发电机扛起全部 A 区）
    expect(rd(p, 'genset_model.g1_rpm')!).toBeGreaterThan(1450)
    expect(rd(p, 'genset_model.g1_v')!).toBeGreaterThan(385)
    expect(rd(p, 'genset_model.g1_hz')!).toBeGreaterThan(49.5) // 50 ± 噪声 0.1
    expect(rd(p, 'genset_model.g1_hz')!).toBeLessThan(50.5)
    expect(rd(p, 'genset_model.g1_oil')!).toBeGreaterThan(300)
    expect(rd(p, 'genset_model.g1_ct')!).toBeGreaterThan(42)
    expect(rd(p, 'genset_model.g1_batt')!).toBeGreaterThan(27)
  })

  it('带载初瞬跌落（c 500–502：电压 −14 / 频率 −0.4）→ 恢复；市电 630 回来后 30 s 返回延迟 → 660 Q-PLN 合、GEN-01 冷机、720 停机', () => {
    const p = use(createVerticalPhysics())
    advance(500.5, 0.5)
    expect(rd(p, 'genset_model.g1_v')!).toBeLessThan(390)
    expect(rd(p, 'genset_model.g1_hz')!).toBeLessThan(49.8)
    advance(3, 0.5)
    expect(rd(p, 'genset_model.g1_v')!).toBeGreaterThan(395)
    expect(rd(p, 'genset_model.g1_hz')!).toBeGreaterThan(49.8)
    advance(196.5, 0.5) // → 700 s：市电已回（630）、Q-PLN 已合（660）、GEN-01 冷机中
    expect(rd(p, 'genset_model.m_ok')).toBe(1)
    expect(rd(p, 'genset_model.m_v')!).toBeGreaterThan(390)
    expect(rd(p, 'genset_model.qm')).toBe(1)
    expect(rd(p, 'genset_model.qg1')).toBe(0)
    expect(rd(p, 'genset_model.g1_run')).toBe(1)
    expect(rd(p, 'genset_model.g1_kw')).toBe(0)
    expect(rd(p, 'genset_model.g1_ct')!).toBeGreaterThan(75) // 带载后冷却液 ≈78+
    advance(23, 0.5) // → 723 s：冷机结束停机，转速按 600 rpm/s 惯性回落到 0
    expect(rd(p, 'genset_model.g1_run')).toBe(0)
    expect(rd(p, 'genset_model.g1_rpm')!).toBe(0)
    expect(rd(p, 'genset_model.g1_oil')).toBe(0)
  })

  it('B 区：GEN-02 常运并网（v/hz 跟母线）；GEN-03 按负荷 off→start→sync→load→run（g3_run/g3_brk、同步表非 0 出现过）→ 负荷跌回 <520 后 unload→cool→off', () => {
    const p = use(createVerticalPhysics())
    let sawRun = false
    let sawBrk = false
    let sawSync = false
    let sawSlipDv = false
    let sawOffAfterBrk = false
    let maxShare3 = 0
    let maxG3Kw = 0
    let maxG3Ct = 0
    advance(1400, 1, () => {
      expect(rd(p, 'genset_model.g2_run')).toBe(1)
      expect(rd(p, 'genset_model.g2_brk')).toBe(1)
      expect(rd(p, 'genset_model.g2_hz')!).toBeCloseTo(rd(p, 'genset_model.bus_hz')!, 1)
      expect(rd(p, 'genset_model.g2_v')!).toBeCloseTo(rd(p, 'genset_model.bus_v')!, 0)
      const g3run = rd(p, 'genset_model.g3_run')
      const g3brk = rd(p, 'genset_model.g3_brk')
      if (g3run === 1) sawRun = true
      if (g3brk === 1) sawBrk = true
      if (sawBrk && g3run === 0) sawOffAfterBrk = true
      const slip = rd(p, 'genset_model.sync_slip')
      const phase = rd(p, 'genset_model.sync_phase')
      const dv = rd(p, 'genset_model.sync_dv')
      if (slip !== 0 || phase !== 0 || dv !== 0) {
        sawSync = true
        expect(Math.abs(phase)).toBeLessThanOrEqual(180)
        expect(slip).toBeGreaterThan(0)
        if (slip > 0.05 && dv > 1) sawSlipDv = true
      }
      // 同步表只在 sync 阶段非 0；sync 阶段 GEN-03 必然未并网
      if (slip !== 0) expect(g3brk).toBe(0)
      maxShare3 = Math.max(maxShare3, rd(p, 'genset_model.g3_share'))
      maxG3Kw = Math.max(maxG3Kw, rd(p, 'genset_model.g3_kw'))
      maxG3Ct = Math.max(maxG3Ct, rd(p, 'genset_model.g3_ct'))
      // 并网时两台机组承担全部 B 区负荷（±噪声各类 ±3 kW）；未并网时 GEN-03 有功为 0
      if (g3brk === 1) {
        expect(Math.abs(rd(p, 'genset_model.g2_kw') + rd(p, 'genset_model.g3_kw') - rd(p, 'genset_model.load_b_kw'))).toBeLessThan(8)
        expect(rd(p, 'genset_model.g3_hz')!).toBeCloseTo(rd(p, 'genset_model.bus_hz')!, 1)
      } else {
        expect(rd(p, 'genset_model.g3_kw')).toBe(0)
        expect(Math.abs(rd(p, 'genset_model.g2_kw') - rd(p, 'genset_model.load_b_kw'))).toBeLessThan(5)
      }
    })
    expect(sawRun).toBe(true)
    expect(sawBrk).toBe(true)
    expect(sawSync).toBe(true)
    expect(sawSlipDv).toBe(true)
    expect(sawOffAfterBrk).toBe(true) // 负荷 <520 且 run>60 s → unload → cool → off
    expect(maxShare3).toBeGreaterThan(40) // load 期 share 线性升到 0.5（占 800 kW 额定 ≈ 50–60%）
    expect(maxG3Kw).toBeGreaterThan(300)
    expect(maxG3Ct).toBeGreaterThan(95) // "散热器该清洗"：带一半负荷冷却液爬过 95 °C
  })

  it('燃油随运行下降、小时数随运行增加（GEN-01 只在失电期间跑，GEN-02 常运）；油位 <18 回 92（补油）', () => {
    const p = use(createVerticalPhysics())
    const g1h0 = rd(p, 'genset_model.g1_hours')
    const g2h0 = rd(p, 'genset_model.g2_hours')
    advance(700, 1)
    expect(rd(p, 'genset_model.g1_fuel')!).toBeLessThan(64)
    expect(rd(p, 'genset_model.g1_hours')!).toBeGreaterThan(g1h0)
    expect(rd(p, 'genset_model.g2_fuel')!).toBeLessThan(78)
    expect(rd(p, 'genset_model.g2_hours')!).toBeGreaterThan(g2h0)
    expect(rd(p, 'genset_model.g3_hours')!).toBeGreaterThan(11906.2) // GEN-03 本周期起过
    // 补油：GEN-01 每周期跑 ~235 s、耗 ~0.03%/s → 跑够 ~1800 s 运行时间后油位穿 18 → 回 92
    let minFuel = 100
    let sawRefill = false
    let prev = rd(p, 'genset_model.g1_fuel')
    advance(9000, 5, () => {
      const f = rd(p, 'genset_model.g1_fuel')
      if (f > prev + 30) sawRefill = true
      prev = f
      minFuel = Math.min(minFuel, f)
      expect(f).toBeGreaterThanOrEqual(18)
    })
    expect(sawRefill).toBe(true)
    expect(minFuel).toBeLessThan(20)
  })
})

describe('meters_model：MDP-01 馈线 → 进线 → 需量 / PDU → PUE', () => {
  it('f3 冷机随 chiller_stage 在 ~100–142 kW 波动、THD-I 明显高于 IT 馈线 f1；进线 = 馈线和 × 1.015；pue > 1；in_kwh 单调递增（×20 加速）', () => {
    const p = use(createVerticalPhysics())
    let f3min = Infinity
    let f3max = -Infinity
    let prevKwh = rd(p, 'meters_model.in_kwh')
    let increasing = true
    advance(1500, 1, () => {
      const f3 = rd(p, 'meters_model.f3_kw')
      f3min = Math.min(f3min, f3)
      f3max = Math.max(f3max, f3)
      expect(rd(p, 'meters_model.f3_thdi')!).toBeGreaterThan(rd(p, 'meters_model.f1_thdi')! + 10)
      expect(rd(p, 'meters_model.f3_pf')!).toBeLessThan(rd(p, 'meters_model.f1_pf')!) // 冷机功率因数低
      expect(rd(p, 'meters_model.in_thdv')!).toBeGreaterThan(2.4) // THD-V 随冷机级数抬升
      expect(rd(p, 'meters_model.in_thdv')!).toBeLessThan(4.1)
      expect(rd(p, 'meters_model.pue')!).toBeGreaterThan(1)
      expect(rd(p, 'meters_model.pue')!).toBeLessThan(2.5)
      const kwh = rd(p, 'meters_model.in_kwh')
      if (kwh < prevKwh) increasing = false
      prevKwh = kwh
      const sum = ['f1', 'f2', 'f3', 'f4', 'f5'].reduce((s, k) => s + rd(p, `meters_model.${k}_kw`), 0)
      expect(rd(p, 'meters_model.in_kw')!).toBeCloseTo(sum * 1.015, 0)
      expect(rd(p, 'meters_model.in_pf')!).toBeCloseTo(rd(p, 'meters_model.in_kw')! / Math.hypot(rd(p, 'meters_model.in_kw')!, rd(p, 'meters_model.in_kvar')!), 2)
      expect(rd(p, 'meters_model.it_kw')!).toBeCloseTo((rd(p, 'meters_model.f1_kw') + rd(p, 'meters_model.f2_kw')) * 0.955, 1)
      expect(rd(p, 'meters_model.pue')!).toBeCloseTo(rd(p, 'meters_model.in_kw')! / rd(p, 'meters_model.it_kw')!, 2)
      // 三相电流：L1 偏高 3%、L2/L3 偏低 2%/1%，平均值 ≈ 进线功率 / (√3·400·pf)
      expect(rd(p, 'meters_model.in_i1')!).toBeGreaterThan(rd(p, 'meters_model.in_i2')!)
      expect(rd(p, 'meters_model.in_i2')!).toBeLessThan(rd(p, 'meters_model.in_i3')!)
      // 每条馈线电量与进线电量同步累加
      expect(rd(p, 'meters_model.f3_kwh')!).toBeGreaterThan(1120655)
    })
    expect(f3max - f3min).toBeGreaterThan(30)
    expect(f3min).toBeGreaterThan(95)
    expect(f3max).toBeLessThan(145)
    expect(increasing).toBe(true)
    expect(prevKwh - 4812330).toBeGreaterThan(3000) // 1500 s × ~480 kW × 20 / 3600 ≈ 4000 kWh
    expect(prevKwh - 4812330).toBeLessThan(6000)
    // 90 s 滑窗需量：介于本段进线功率的极值之间，且不等于瞬时值（是窗口均值）
    const dmd = rd(p, 'meters_model.in_dmd')
    expect(dmd).toBeGreaterThan(400)
    expect(dmd).toBeLessThan(600)
  })

  it('机架 PDU：A02 的 GPU 批处理 job 推高进风温度与电流（周期 75 s × 2π），A01 基本平稳；电量累加', () => {
    const p = use(createVerticalPhysics())
    let i2min = Infinity
    let i2max = -Infinity
    let t2min = Infinity
    let t2max = -Infinity
    let i1min = Infinity
    let i1max = -Infinity
    let t1max = -Infinity
    advance(600, 1, () => {
      const i2 = rd(p, 'meters_model.pdu2_i')
      const t2 = rd(p, 'meters_model.pdu2_temp')
      const i1 = rd(p, 'meters_model.pdu1_i')
      i2min = Math.min(i2min, i2); i2max = Math.max(i2max, i2)
      t2min = Math.min(t2min, t2); t2max = Math.max(t2max, t2)
      i1min = Math.min(i1min, i1); i1max = Math.max(i1max, i1)
      t1max = Math.max(t1max, rd(p, 'meters_model.pdu1_temp'))
      expect(rd(p, 'meters_model.pdu2_kw')!).toBeCloseTo((rd(p, 'meters_model.pdu2_v') * i2 * 0.97) / 1000, 2)
      expect(rd(p, 'meters_model.pdu2_v')!).toBeGreaterThan(228)
      expect(rd(p, 'meters_model.pdu2_v')!).toBeLessThan(233)
      expect(rd(p, 'meters_model.pdu2_rh')!).toBeGreaterThan(45)
      expect(rd(p, 'meters_model.pdu2_rh')!).toBeLessThan(60)
    })
    expect(i2max - i2min).toBeGreaterThan(8) // job 0→1：+9.5 A
    expect(t2max - t2min).toBeGreaterThan(1.5) // 目标 +2.6 °C
    expect(i1max - i1min).toBeLessThan(2.5) // A01 只有 ±0.8 A 慢摆 + 噪声
    expect(t2max).toBeGreaterThan(t1max + 1) // A02 进风比 A01 热
    expect(rd(p, 'meters_model.pdu2_kwh')!).toBeGreaterThan(51087.3)
    expect(rd(p, 'meters_model.pdu1_kwh')!).toBeGreaterThan(38214.6)
  })
})

describe('vsd_model：增压泵站（恒压 4.5 bar）', () => {
  it('P-02 在 c∈[300,420) 过流跳闸（fault=1、code 13、hz=0），备用泵 P-04 顶上（flow>0、有 run=1）；母管压力下探后回升；液位夹 5–99', () => {
    const p = use(createVerticalPhysics())
    let minPd = Infinity
    let minPdT = 0
    let pdAt299 = 0
    let pdAt415 = 0
    let sawP4Run = false
    let sawOtherRun = false
    let minTripPd = Infinity
    advance(415, 0.5, (t) => {
      const c = t % 540
      const pd = rd(p, 'vsd_model.pd')
      if (pd < minPd) { minPd = pd; minPdT = t }
      if (t === 299.5) pdAt299 = pd
      if (t === 415) pdAt415 = pd
      expect(rd(p, 'vsd_model.sp')).toBe(4.5)
      expect(rd(p, 'vsd_model.flow')!).toBeGreaterThan(0)
      expect(rd(p, 'vsd_model.lvl')!).toBeGreaterThanOrEqual(5)
      expect(rd(p, 'vsd_model.lvl')!).toBeLessThanOrEqual(99)
      // 因果：流量 = 需求 × min(1, pd/sp)；单泵 hz 在 duty 时 30–50
      expect(rd(p, 'vsd_model.sec')!).toBeCloseTo(rd(p, 'vsd_model.kw')! / rd(p, 'vsd_model.flow')!, 2)
      for (const k of ['p1', 'p2', 'p3', 'p4']) {
        const hz = rd(p, `vsd_model.${k}_hz`)
        expect(hz).toBeGreaterThanOrEqual(0)
        expect(hz).toBeLessThanOrEqual(50)
        expect(rd(p, `vsd_model.${k}_rpm`)!).toBeCloseTo(hz * 29.6, 1)
        const kw = rd(p, `vsd_model.${k}_kw`)
        const run = rd(p, `vsd_model.${k}_run`)
        expect(run).toBe(hz > 0.5 ? 1 : 0)
        if (hz <= 0.5) expect(kw).toBe(0)
        else expect(kw).toBeGreaterThan(1)
      }
      if (c >= 300 && c < 420) {
        expect(rd(p, 'vsd_model.p2_fault')).toBe(1)
        expect(rd(p, 'vsd_model.p2_code')).toBe(13)
        expect(rd(p, 'vsd_model.p2_hz')).toBe(0)
        expect(rd(p, 'vsd_model.p2_run')).toBe(0)
        expect(rd(p, 'vsd_model.p2_kw')).toBe(0)
        expect(rd(p, 'vsd_model.p2_rpm')).toBe(0)
        if (rd(p, 'vsd_model.p4_run') === 1) sawP4Run = true
        if (['p1', 'p3'].some((k) => rd(p, `vsd_model.${k}_run`) === 1)) sawOtherRun = true
        minTripPd = Math.min(minTripPd, pd)
      } else {
        expect(rd(p, 'vsd_model.p2_fault')).toBe(0)
        expect(rd(p, 'vsd_model.p2_code')).toBe(0)
      }
      for (const k of ['p1', 'p3', 'p4']) expect(rd(p, `vsd_model.${k}_fault`)).toBe(0)
    })
    expect(sawOtherRun).toBe(true)
    expect(sawP4Run).toBe(true) // P-02 跳闸 → P-04 从备用顶上
    expect(minPd).toBeLessThan(4.0) // 起动时 duty 泵都 <28 Hz → 目标 sp − 0.45×lag
    expect(minPdT).toBeLessThan(20)
    expect(pdAt299).toBeGreaterThan(4.3) // 跳闸前已回到设定附近
    expect(minTripPd).toBeLessThan(pdAt299 - 0.2) // 跳闸瞬间替泵没起来 → 下探
    expect(pdAt415).toBeGreaterThan(minTripPd + 0.3) // 替泵起来 → 回升
    expect(pdAt415).toBeGreaterThan(4.3)
  })

  it('泵功率 ∝ hz³（相似律）+ 1.2 kW 辅机；散热器温度向 36 + 0.9×kw 缓动；直流母线 ≈ 561 − 0.15×kw', () => {
    const p = use(createVerticalPhysics())
    advance(60, 1)
    const hz = rd(p, 'vsd_model.p1_hz')
    const kw = rd(p, 'vsd_model.p1_kw')
    expect(hz).toBeGreaterThan(30)
    expect(kw).toBeCloseTo(37 * 0.82 * (hz / 50) ** 3 + 1.2, 1)
    expect(rd(p, 'vsd_model.p1_amp')!).toBeCloseTo((kw * 1000) / (Math.sqrt(3) * 400 * 0.86 * 0.94) + 9, 0)
    expect(rd(p, 'vsd_model.p1_dc')!).toBeCloseTo(561 - 0.15 * kw, 0)
    expect(rd(p, 'vsd_model.p1_temp')!).toBeGreaterThan(40)
    expect(rd(p, 'vsd_model.p1_temp')!).toBeLessThan(36 + 0.9 * kw)
    expect(rd(p, 'vsd_model.ps')!).toBeGreaterThan(0.5) // 0.35 + 0.006×液位 − 0.0003×流量
    expect(rd(p, 'vsd_model.ps')!).toBeLessThan(0.8)
  })
})

describe('packaging_model：包装线 Line 2', () => {
  it('故障窗口：m1 (300,335) code 31、m2 (120,160) code 32、m3 (200,255) code 32（fault=1、run=0）；级联出 20 阻塞 / 10 饿死并分摊到 dt_* 桶', () => {
    const p = use(createVerticalPhysics())
    const codes = { m1: new Set<number>(), m2: new Set<number>(), m3: new Set<number>(), m4: new Set<number>() }
    let sawM1Jam = false
    let sawM2Mat = false
    let sawM3Mat = false
    let sawBlockedUpstreamOfFault = false
    const dt0 = { jam: rd(p, 'packaging_model.dt_jam'), mat: rd(p, 'packaging_model.dt_material'), flow: rd(p, 'packaging_model.dt_flow') }
    advance(400, 0.5, (t) => {
      const c = { m1: rd(p, 'packaging_model.m1_code'), m2: rd(p, 'packaging_model.m2_code'), m3: rd(p, 'packaging_model.m3_code'), m4: rd(p, 'packaging_model.m4_code') }
      for (const k of ['m1', 'm2', 'm3', 'm4'] as const) {
        codes[k].add(c[k])
        const run = rd(p, `packaging_model.${k}_run`)
        const flt = rd(p, `packaging_model.${k}_fault`)
        const speed = rd(p, `packaging_model.${k}_speed`)
        expect(run).toBe(c[k] === 0 ? 1 : 0)
        expect(flt).toBe(c[k] === 31 || c[k] === 32 || c[k] === 41 ? 1 : 0)
        if (c[k] !== 0) expect(speed).toBe(0) // 任何停机码下速度为 0
        else expect(speed).toBeGreaterThan(k === 'm4' ? 4 : 100) // m4 单位是箱/分（瓶速 / 24；最低 336×0.92×0.35/24 ≈ 4.5）
        // 周期时间：m1–m3 毫秒 = 60000 / bpm；m4 秒 = 60 / cpm
        if (speed > 1) {
          expect(rd(p, `packaging_model.${k}_cycle`)!).toBeCloseTo(k === 'm4' ? 60 / speed : 60000 / speed, 2)
        } else {
          expect(rd(p, `packaging_model.${k}_cycle`)).toBe(0)
        }
      }
      if (t > 300 && t < 335) { if (c.m1 === 31) sawM1Jam = true; if (c.m2 === 10) sawBlockedUpstreamOfFault = true }
      if (t > 120 && t < 160) { if (c.m2 === 32) sawM2Mat = true; if (c.m1 === 20) sawBlockedUpstreamOfFault = true }
      if (t > 200 && t < 255) { if (c.m3 === 32) sawM3Mat = true; if (c.m2 === 20) sawBlockedUpstreamOfFault = true }
      // OEE 三因子 ∈ [0,100]，OEE = A×P×Q
      for (const k of ['m1', 'm2', 'm3', 'm4'] as const) {
        const a = rd(p, `packaging_model.${k}_avail`)
        const pf = rd(p, `packaging_model.${k}_perf`)
        const q = rd(p, `packaging_model.${k}_qual`)
        for (const x of [a, pf, q]) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(100) }
        expect(rd(p, `packaging_model.${k}_oee`)!).toBeCloseTo((a * pf * q) / 10000, 1)
        expect(Number.isInteger(rd(p, `packaging_model.${k}_good`)), k).toBe(true)
        expect(Number.isInteger(rd(p, `packaging_model.${k}_rej`)), k).toBe(true)
      }
    })
    expect(sawM1Jam).toBe(true)
    expect(sawM2Mat).toBe(true)
    expect(sawM3Mat).toBe(true)
    expect(sawBlockedUpstreamOfFault).toBe(true) // 下游停机 → 上游缓冲满 → 阻塞；上游停机 → 下游饿死
    expect(codes.m1.has(20)).toBe(true)
    expect(codes.m2.has(10)).toBe(true)
    expect(codes.m3.has(10)).toBe(true)
    expect(codes.m4.has(10)).toBe(true)
    expect(codes.m1.has(10)).toBe(false) // m1 是线头，没有上游，永不饿死
    expect(codes.m4.has(20)).toBe(false) // m4 是线尾，没有下游缓冲，永不阻塞
    // 停机分桶：卡瓶（31）/ 物料（32）/ 饿死阻塞（10、20）各自累加
    expect(rd(p, 'packaging_model.dt_jam')).toBeGreaterThan(dt0.jam)
    expect(rd(p, 'packaging_model.dt_material')).toBeGreaterThan(dt0.mat)
    expect(rd(p, 'packaging_model.dt_flow')).toBeGreaterThan(dt0.flow)
    expect(rd(p, 'packaging_model.dt_jam') + rd(p, 'packaging_model.dt_material') + rd(p, 'packaging_model.dt_flow') + rd(p, 'packaging_model.dt_other')!)
      .toBeCloseTo(['m1', 'm2', 'm3', 'm4'].reduce((s, k) => s + rd(p, `packaging_model.${k}_down`), 0), 1)
  })

  it('line_output 只增且等于 m4_good × 24；line_plan 恒 122400；line_rate = m4 瞬时产出×60；G120 随缓冲充满度调频（30–50 Hz）', () => {
    const p = use(createVerticalPhysics())
    let prev = rd(p, 'packaging_model.line_output')
    let sawG120Run = false
    let hzMin = Infinity
    let hzMax = -Infinity
    const out0 = prev
    advance(400, 0.5, (t) => {
      const o = rd(p, 'packaging_model.line_output')
      expect(o).toBeGreaterThanOrEqual(prev)
      prev = o
      expect(o).toBe(rd(p, 'packaging_model.m4_good') * 24)
      expect(rd(p, 'packaging_model.line_plan')).toBe(122400)
      const rate = rd(p, 'packaging_model.line_rate')
      expect(rate).toBeGreaterThanOrEqual(0)
      expect(rate).toBeLessThanOrEqual(400)
      const hz = rd(p, 'packaging_model.g120_hz')
      hzMin = Math.min(hzMin, hz)
      hzMax = Math.max(hzMax, hz)
      const run = rd(p, 'packaging_model.g120_run')
      expect(run).toBe(hz > 1 ? 1 : 0)
      expect(rd(p, 'packaging_model.g120_rpm')!).toBeCloseTo(hz * 28.8, 1)
      expect(rd(p, 'packaging_model.g120_fault')).toBe(0)
      if (run === 1) {
        sawG120Run = true
        expect(hz).toBeGreaterThan(1)
        expect(hz).toBeLessThan(50)
        expect(rd(p, 'packaging_model.g120_amp')!).toBeGreaterThan(4)
        expect(rd(p, 'packaging_model.g120_amp')!).toBeLessThan(7)
        // 转矩 = 负荷% × run（负荷 0.55–0.9 → 55–90%）；功率 = 2.2 × 负荷 × hz / 50（负荷 = 转矩 / 100）
        const torque = rd(p, 'packaging_model.g120_torque')
        expect(torque).toBeGreaterThan(50)
        expect(torque).toBeLessThan(95)
        expect(rd(p, 'packaging_model.g120_kw')!).toBeCloseTo((2.2 * (torque / 100) * hz) / 50, 1)
      } else {
        expect(rd(p, 'packaging_model.g120_torque')).toBe(0)
        expect(rd(p, 'packaging_model.g120_amp')).toBe(0)
      }
      const oee = rd(p, 'packaging_model.line_oee')
      expect(oee).toBeGreaterThanOrEqual(0)
      expect(oee).toBeLessThanOrEqual(100)
      // 线 OEE = min(100, 产出 ÷ (班次已跑秒数 × 300 bpm 理想产出))；班次从 2400 s 起
      expect(oee).toBeCloseTo(Math.min(100, (o / ((2400 + t) * 5)) * 100), 2)
    })
    expect(prev).toBeGreaterThan(out0 + 1000) // 400 s 又产出 1000+ 瓶
    expect(sawG120Run).toBe(true)
    // 输送带稳态频率 = 32 + 14 × buf[2]/BUFFER[2]（0.5 满 → 39；线停时随 conv=0 衰减到 0，故只钉峰值）
    expect(hzMax).toBeGreaterThan(36)
    expect(hzMax).toBeLessThan(46.5)
  })

  it('封盖扭矩随磨损斜坡上升（120 s 换夹头后 180 → 600 s 时 235 Ncm），停机时 0；标签余量运行中下降、换卷（code 32）回 100；灌装碗 20–90', () => {
    const p = use(createVerticalPhysics())
    advance(200, 0.5)
    const tq200 = rd(p, 'packaging_model.m2_torque')
    expect(rd(p, 'packaging_model.m2_run')).toBe(1)
    expect(tq200).toBeGreaterThan(185)
    expect(tq200).toBeLessThan(195) // wear = (200−120)/480 = 0.167 → 189 ± 噪声
    advance(200, 0.5) // → 400 s
    expect(rd(p, 'packaging_model.m2_run')).toBe(1)
    const tq400 = rd(p, 'packaging_model.m2_torque')
    expect(tq400).toBeGreaterThan(205)
    expect(tq400).toBeLessThan(220) // wear = 0.583 → 212
    expect(tq400).toBeGreaterThan(tq200 + 15)
    // 物料停机期间扭矩为 0（m2 120–160 窗口已过，用 m3 的 200–255 窗口看级联：m2 被阻塞时扭矩 0）
    const q = use(createVerticalPhysics())
    let sawZeroWhileStopped = false
    advance(260, 0.5, () => {
      if (rd(q, 'packaging_model.m2_run') === 0 && rd(q, 'packaging_model.m2_torque') !== 0) throw new Error('停机时扭矩应为 0')
      if (rd(q, 'packaging_model.m2_run') === 0) sawZeroWhileStopped = true
    })
    expect(sawZeroWhileStopped).toBe(true)
    // 标签余量
    const s = use(createVerticalPhysics())
    let stockBefore = 71
    let sawReelChange = false
    advance(260, 0.5, (t) => {
      const st = rd(s, 'packaging_model.m3_stock')
      if (t <= 190) stockBefore = st
      if (t > 200 && t < 255) {
        expect(rd(s, 'packaging_model.m3_code')).toBe(32)
        expect(st).toBeCloseTo(100, 1) // 换卷
        sawReelChange = true
      }
      expect(st).toBeGreaterThanOrEqual(0)
      expect(st).toBeLessThanOrEqual(100)
      expect(rd(s, 'packaging_model.m1_bowl')!).toBeGreaterThanOrEqual(20)
      expect(rd(s, 'packaging_model.m1_bowl')!).toBeLessThanOrEqual(90)
      expect(rd(s, 'packaging_model.m1_temp')!).toBeGreaterThan(20)
      expect(rd(s, 'packaging_model.m1_temp')!).toBeLessThan(23)
    })
    expect(stockBefore).toBeLessThan(71) // 运行 190 s 消耗 ≈ 2.2%
    expect(stockBefore).toBeGreaterThan(66)
    expect(sawReelChange).toBe(true)
  })

  it('班次 8 h 确定性轮转：跨过班次边界时计数清零重来（不读墙钟）；计数只增、拒收/良品整数', () => {
    const p = use(createVerticalPhysics())
    advance(26350, 5) // 班次从 2400 s 起 → 26400 s 处跨班
    const before = rd(p, 'packaging_model.m1_good')
    expect(before).toBeGreaterThan(50000)
    expect(rd(p, 'packaging_model.m4_good')).toBeGreaterThan(2000)
    let sawReset = false
    let prevGood = before
    advance(100, 5, () => {
      const g = rd(p, 'packaging_model.m1_good')
      if (g < prevGood) sawReset = true
      prevGood = g
      const oee = rd(p, 'packaging_model.line_oee')
      expect(oee).toBeGreaterThanOrEqual(0)
      expect(oee).toBeLessThanOrEqual(100)
      expect(Number.isInteger(rd(p, 'packaging_model.m1_good'))).toBe(true)
      expect(Number.isInteger(rd(p, 'packaging_model.m1_rej'))).toBe(true)
      expect(rd(p, 'packaging_model.line_output')).toBe(rd(p, 'packaging_model.m4_good') * 24)
    })
    expect(sawReset).toBe(true)
    expect(prevGood).toBeLessThan(before)
    expect(prevGood).toBeGreaterThan(0)
  })
})

describe('目录一致性与接入（vertical-catalog ↔ physics-verticals ↔ PlantPhysics ↔ realtime）', () => {
  it('四台设备 devid 固定、type power、tag 全名序列 === fields()（顺序一致）；无重复 tag；每个 tag 带 label/unit/dec/min/max', () => {
    expect(VERTICAL_MODEL_DEVICES.map((d) => d.devid)).toEqual(['genset_model', 'meters_model', 'vsd_model', 'packaging_model'])
    expect(VERTICAL_MODEL_DEVICES.map((d) => d.tags.length)).toEqual([47, 53, 43, 67])
    for (const d of VERTICAL_MODEL_DEVICES) {
      expect(d.type).toBe('power')
      expect(d.area).toBe('power')
      expect(d.title).toContain('因果模型')
      expect(d.tags.some((tg) => tg.tag === d.primary)).toBe(true)
      expect(new Set(d.tags.map((tg) => tg.tag)).size).toBe(d.tags.length)
      for (const tg of d.tags) {
        expect(tg.label.length, tg.tag).toBeGreaterThan(0)
        expect(tg.dec, tg.tag).toBeGreaterThanOrEqual(0)
        expect(tg.max, tg.tag).toBeGreaterThanOrEqual(tg.min)
        if (tg.limits) {
          const { h, hh, l, ll } = tg.limits
          if (h !== undefined && hh !== undefined) expect(hh, tg.tag).toBeGreaterThan(h)
          if (l !== undefined && ll !== undefined) expect(ll, tg.tag).toBeLessThan(l)
          if (h !== undefined) expect(h, tg.tag).toBeGreaterThan(tg.min)
          if (l !== undefined) expect(l, tg.tag).toBeLessThan(tg.max)
        }
      }
    }
    const fields = createVerticalPhysics().fields()
    expect(fields).toEqual(catalogFields)
    expect(new Set(fields).size).toBe(210)
  })

  it('布尔位（run/fault/ok/qm/qg1/auto/brk）目录标 bool，模型只产 0/1；故障位名以 _fault 结尾（AlarmEngine 识别）', () => {
    const p = use(createVerticalPhysics())
    const bools = catalogFields.filter((f) => catalogTags.get(f)!.bool)
    expect(bools.length).toBe(9 + 8 + 10) // genset 9（m_ok/qm/qg1/g1_auto/g1_run/g2_run/g2_brk/g3_run/g3_brk）/ vsd 8 / packaging 10；meters 无布尔位
    const faults = bools.filter((f) => f.endsWith('_fault'))
    expect(faults).toEqual([
      'vsd_model.p1_fault', 'vsd_model.p2_fault', 'vsd_model.p3_fault', 'vsd_model.p4_fault',
      'packaging_model.m1_fault', 'packaging_model.m2_fault', 'packaging_model.m3_fault', 'packaging_model.m4_fault', 'packaging_model.g120_fault',
    ])
    for (const f of faults) expect(catalogTags.get(f)!.limits?.hh, f).toBe(1)
    advance(1400, 1, () => {
      for (const f of bools) expect([0, 1], f).toContain(rd(p, f))
    })
  })

  it('每个字段初态与推进 2000 s（覆盖各周期剧本）期间都有值、有限，且落在目录 [min, max] 内', () => {
    const p = use(createVerticalPhysics())
    const checkAll = (when: string): void => {
      for (const f of catalogFields) {
        const v = p.read(f)
        expect(v, `${f} @${when}`).not.toBeUndefined()
        expect(Number.isFinite(v!), `${f} @${when}`).toBe(true)
        const tg = catalogTags.get(f)!
        expect(v!, `${f} @${when}`).toBeGreaterThanOrEqual(tg.min)
        expect(v!, `${f} @${when}`).toBeLessThanOrEqual(tg.max)
      }
    }
    checkAll('初态')
    for (let i = 0; i < 20; i++) {
      advance(100, 1)
      checkAll(`t=${(i + 1) * 100}`)
    }
    // 跳闸窗口与故障窗口里再各查一次（极值多发生在剧本窗口内）
    use(createVerticalPhysics())
    advance(310, 0.5)
    checkAll('p2 跳闸中')
    advance(130, 0.5) // → 440
    checkAll('p2 复电后')
    advance(350, 0.5) // → 790：覆盖 m1 300–335、m2 120–160/600–640、m3 200–255、m4 420–465 与 PLN 480–630 失电
    checkAll('多故障后')
  })

  it('PlantPhysics 接入：modeledFields 前 23 项不变 + 追加 210 个垂直字段（+ Phase 5 WTP 47 段在后）；read 兜底读模型；tick 推进；reset 同步回初态；applyWrite false', () => {
    const p: PlantPhysics = createPlantPhysics({ pvStartDaySec: 43200 })
    const mf = p.modeledFields()
    expect(mf.slice(0, 23)).toContain('plant_tank.level')
    // Phase 5（physics-wtp.ts）在四个垂直场景模型之后追加了 wtp.* 47 段；本段只断言垂直 210 段
    expect(mf.slice(23, 23 + 210)).toEqual(catalogFields)
    expect(mf).toHaveLength(23 + 210 + 47)
    expect(p.read('vsd_model.pd')!).toBeCloseTo(4.5, 1)
    expect(p.read('genset_model.g1_fuel')).toBe(64)
    expect(p.read('packaging_model.m1_good')!).toBeGreaterThan(10000)
    expect(p.read('plant_tank.level')).toBe(50) // 既有字段不受影响
    expect(p.read('pv_model.irradiance')).toBe(1000)
    expect(p.read('genset_model.oops')).toBeUndefined()
    expect(p.applyWrite('genset_model.qg1', 1)).toBe(false)
    expect(p.applyWrite('vsd_model.sp', 3)).toBe(false)
    expect(p.read('vsd_model.sp')).toBe(4.5)
    for (let i = 0; i < 520; i++) p.tick(1)
    expect(p.read('genset_model.g1_kw')!).toBeGreaterThan(0) // 与直接跑 createVerticalPhysics 同剧本
    expect(p.read('plant_tank.level')!).toBeGreaterThan(47) // 水箱仍由 PI 守着
    p.reset()
    expect(p.read('genset_model.g1_fuel')).toBe(64)
    expect(p.read('genset_model.g1_kw')).toBe(0)
    expect(p.read('vsd_model.pd')!).toBeCloseTo(4.5, 1)
    expect(p.read('packaging_model.line_output')!).toBeGreaterThan(10000)
    expect(p.read('plant_tank.level')).toBe(50)
  })

  it('realtime：四台设备以 sim-collector-vertical 并入 SIM_DEVICES（tags 即目录）；绑定后 valueAt 优先读模型数值；未知 tag 为 null；字段不可写', () => {
    for (const d of VERTICAL_MODEL_DEVICES) {
      const sd = SIM_DEVICES.find((x) => x.devid === d.devid)
      expect(sd, d.devid).toBeDefined()
      expect(sd!.ownerInst).toBe('sim-collector-vertical')
      expect(sd!.desc).toBe(d.title)
      expect(sd!.tags).toBe(d.tags)
    }
    // 未绑定：走目录通用曲线（不崩、非 null）——证明设备已进目录
    expect(valueAt('genset_model.m_v', 100)).not.toBeNull()
    const p = createPlantPhysics({ pvStartDaySec: 43200 })
    for (let i = 0; i < 520; i++) p.tick(1)
    const unbind = bindPlantPhysics(p)
    try {
      expect(valueAt('genset_model.m_v', 100)).toBe(0) // 520 s：主电失电中
      expect(valueAt('genset_model.g1_kw', 100)).toBe(p.read('genset_model.g1_kw'))
      expect(Number(valueAt('genset_model.g1_kw', 100))).toBeGreaterThan(0)
      expect(typeof valueAt('meters_model.pue', 100)).toBe('number')
      expect(Number(valueAt('meters_model.pue', 100))).toBeGreaterThan(1)
      expect(typeof valueAt('vsd_model.pd', 100)).toBe('number')
      expect(typeof valueAt('packaging_model.line_oee', 100)).toBe('number')
      expect(valueAt('genset_model.oops', 100)).toBeNull()
      expect(Math.abs(Number(valueAt('plant_tank.level', 100)) - 50)).toBeLessThan(3) // 既有字段照旧（PI 守 50）
      for (const d of VERTICAL_MODEL_DEVICES) for (const tg of d.tags) expect(isWritableField(`${d.devid}.${tg.tag}`), tg.tag).toBe(false)
    } finally {
      unbind()
    }
    expect(valueAt('genset_model.g1_kw', 100)).not.toBe(p.read('genset_model.g1_kw')) // 解绑后回目录曲线
  })
})
