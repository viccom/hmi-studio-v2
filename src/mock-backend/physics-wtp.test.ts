// voltrus WTP 水厂工艺因果模型契约（src/mock-backend/physics-wtp.ts）。
// 逐行移植上游 `voltrus-scada/scenarios/wtp-hmi/plant-sim.py` 的 `class Plant`（47 工艺点）。
// 冻结的不变量：
// 1. 确定性——无 Math.random / Date.now；同初始态同 dt 序列 → 同轨迹；reset 回初态；
//    tick(≤0/NaN) 忽略、>30 s 截断；构造/reset 末尾 tick(0) 保证首拍前可读；
// 2. 取水：P-101A 值班、P-101B 在 (t−25)%300 ∈ [0,110) 跳闸 110 s；原水池液位按 (取水−处理) 积分；
// 3. 过滤：水头损失累积，>2.45 m 触发该池 75 s 反洗（同一拍只允许一池启动），反洗中 headloss 回落、
//    出水浊度 0、反洗泵=1；反洗中段风扫=1，末段 15 s 风扫先停；
// 4. 化学：加药泵停 → coag_dose=0、clarifier_turbidity 升到 ~0.55×raw；coag_tank_level<12 时跳回 92；
// 5. 余氯设定值闭环：写 cl2_dose_sp=3 → cl2_dose 跟到 ~3、chlorine_residual 一阶爬升；写 6 夹到 5；
// 6. 送水：高位泵台数决定 output_flow 与 distribution_pressure；全停 → 压力 0.4 bar；
// 7. 电气：power_kw 与泵台数同向（全停 ~48、全开 ~520）；energy_kwh 单调增；bus_voltage∈[360,440]、pf∈[0.7,1]；
// 8. 目录一致性：WTP_DEVICE/WTP_TAGS 的 tag 全名序列 === fields()（47 个、无重复）；writableFields 15 个；
//    30 个采样时刻（含反洗窗 / 故障窗）全部有值且落在目录量程内（headloss 的"显示量程"另见下注）；
// 9. realtime 接入：wtp 以 sim-collector-wtp 并入 SIM_DEVICES；绑定后 valueAt 读模型；
//    isWritableField 只认 15 个可写位；命令经 processDueCommands 落进模型。
//
// **headloss 的目录 max=3 是显示量程，不是物理上界**（忠实上游：hl 无 clamp，且"一池反洗时另一池不能启动"
// 会让被挡住的池继续累积）。长跑（>~1000 s）时 filter3_headloss 可到 ~3.1——这是上游 plant-sim.py 的
// 真实行为，本模型不额外夹紧（夹紧会让"反洗排队"的因果消失）。因此量程契约只在覆盖反洗/故障窗的
// 采样地平线内断言（0–150 s，见用例）。
import { describe, it, expect } from 'vitest'
import { createWtpPhysics, type WtpPhysics } from './physics-wtp'
import { createPlantPhysics, type PlantPhysics } from './physics'
import { SIM_DEVICES, bindPlantPhysics, isWritableField, valueAt, applyCommand, clearCommands, processDueCommands } from './realtime'
import { WTP_DEVICE, WTP_TAGS } from '../screen-assets/wtp-catalog'
import type { TagMeta } from '../screen-assets/iot-catalog'

/** 以固定 dt 推进（模型要求 tick 用真实 dt；等步长即可锁确定性） */
function run(p: WtpPhysics, steps: number, dt = 0.5): void {
  for (let i = 0; i < steps; i++) p.tick(dt)
}

/** 推进到累计 t 秒（从 0 起，dt 固定） */
function toT(p: WtpPhysics, t: number, dt = 0.5): void {
  run(p, Math.round(t / dt), dt)
}

const catalogByName = new Map<string, TagMeta>(WTP_TAGS.map((x) => [`wtp.${x.tag}`, x]))

describe('WTP 模型：确定性 / reset / 接口', () => {
  it('两个实例跑同一（不等长）dt 序列 → 全部 47 字段逐值相同', () => {
    const a = createWtpPhysics()
    const b = createWtpPhysics()
    const dts = [0.5, 1, 0.25, 2, 0.5, 3, 5, 0.1]
    for (let i = 0; i < 500; i++) { const d = dts[i % dts.length]!; a.tick(d); b.tick(d) }
    const fa = a.fields()
    expect(fa).toHaveLength(47)
    for (const f of fa) expect(b.read(f), f).toEqual(a.read(f))
  })

  it('tick(≤0 / NaN) 忽略；>30 s 截断（不跳大步）', () => {
    const p = createWtpPhysics()
    toT(p, 10)
    const before = p.read('wtp.energy_kwh')!
    p.tick(0); p.tick(-5); p.tick(Number.NaN)
    expect(p.read('wtp.energy_kwh')).toBe(before) // 不推进
    p.tick(1e6) // 截断到 30 s：能量只按 30 s 增量
    const after = p.read('wtp.energy_kwh')!
    expect(after - before).toBeLessThan((800 * 30) / 3600 * 60) // 满功率 800 kW × 30 s 的上界
  })

  it('reset() 回固定初态（energy_kwh=184220 / clearwell=64 / filter2_headloss=2.25 / 清空 manual 与反洗计时）', () => {
    const p = createWtpPhysics()
    p.applyWrite('wtp.p101a_run', 0)
    p.applyWrite('wtp.cl2_dose_sp', 4)
    toT(p, 400)
    p.reset()
    expect(p.read('wtp.energy_kwh')).toBe(184_220)
    expect(p.read('wtp.clearwell_level')).toBe(64)
    expect(p.read('wtp.filter2_headloss')).toBe(2.25)
    expect(p.read('wtp.filter1_headloss')).toBe(0.9)
    expect(p.read('wtp.filter3_headloss')).toBe(1.5)
    expect(p.read('wtp.raw_tank_level')).toBe(58)
    expect(p.read('wtp.coag_tank_level')).toBe(71)
    expect(p.read('wtp.chlorine_residual')).toBe(1.15)
    expect(p.read('wtp.cl2_dose_sp')).toBe(1.7)
    expect(p.read('wtp.p101a_run')).toBe(1) // manual 清空 → 回 auto（值班泵）
    expect(p.read('wtp.filter1_backwash')).toBe(0)
    expect(p.read('wtp.filter2_backwash')).toBe(0)
  })

  it('接口：fields() 47 个带前缀全名；writableFields() 恰 15 个；未建模字段 read → undefined；applyWrite 未命中 false', () => {
    const p = createWtpPhysics()
    expect(p.fields()).toHaveLength(47)
    expect(new Set(p.fields()).size).toBe(47) // 无重复
    expect(p.writableFields()).toHaveLength(15)
    for (const f of p.writableFields()) expect(p.fields()).toContain(f)
    expect(p.read('wtp.oops')).toBeUndefined()
    expect(p.read('wtp_model.intake_flow')).toBeUndefined()
    expect(p.read('intake_flow')).toBeUndefined() // 缺前缀
    expect(p.applyWrite('wtp.oops', 1)).toBe(false)
    expect(p.applyWrite('intake_flow', 1)).toBe(false) // 缺前缀
    // 反洗位不可写（上游反洗由水头损失自动触发）
    expect(p.applyWrite('wtp.filter1_backwash', 1)).toBe(false)
  })
})

describe('WTP 模型：取水（P-101A 值班 / P-101B 周期跳闸 / 液位积分）', () => {
  it('P-101B 每 300 s 跳闸 110 s：(t−25)%300 ∈ [0,110) → fault=1；窗内它停、窗外它按需运行', () => {
    const p = createWtpPhysics()
    const faultAt = (t: number): number => {
      const q = createWtpPhysics()
      toT(q, t)
      return q.read('wtp.p101b_fault')!
    }
    expect(faultAt(10)).toBe(0) // 25 s 前不跳
    expect(faultAt(100)).toBe(1) // 窗 25–135
    expect(faultAt(200)).toBe(0)
    expect(faultAt(300)).toBe(0) // (300−25)%300=275
    expect(faultAt(350)).toBe(1) // 窗 325–435
    expect(faultAt(440)).toBe(0)
    // 跳闸窗外、原水池偏低时 P-101B 顶上助抽（lead_needs_help）
    const q = createWtpPhysics()
    q.applyWrite('wtp.p101a_run', 0) // 只留 P-101B
    toT(q, 200) // 到 200 s（窗外 135–325）
    expect(q.read('wtp.p101b_fault')).toBe(0)
    expect(q.read('wtp.p101b_run')).toBe(1) // 水位已掉到 45 以下 → 助抽
    expect(q.read('wtp.intake_flow')!).toBeGreaterThan(500)
  })

  it('intake_flow>0（值班泵在）与 raw_turbidity / raw_ph 跟随缓摆', () => {
    const p = createWtpPhysics()
    toT(p, 60)
    expect(p.read('wtp.intake_flow')!).toBeGreaterThan(0)
    expect(p.read('wtp.raw_turbidity')!).toBeGreaterThan(0)
    expect(p.read('wtp.raw_turbidity')!).toBeLessThan(40)
    expect(p.read('wtp.raw_ph')!).toBeGreaterThan(6)
    expect(p.read('wtp.raw_ph')!).toBeLessThan(9)
  })

  it('写 p101a_run=0 → 值班泵停：intake_flow 归 ~0（只剩噪声）、raw_tank_level 由升转降', () => {
    const p = createWtpPhysics()
    expect(p.applyWrite('wtp.p101a_run', 0)).toBe(true)
    expect(p.read('wtp.p101a_run')).toBe(0)
    toT(p, 20) // 10 s（P-101B 尚不需助抽：水位 >45）
    expect(p.read('wtp.p101b_run')).toBe(0)
    expect(p.read('wtp.intake_flow')!).toBeLessThan(30) // 只剩噪声 ±8，远低于 1180×(1~2)
    const l1 = p.read('wtp.raw_tank_level')!
    toT(p, 220) // 再 200 s
    expect(p.read('wtp.raw_tank_level')!).toBeLessThan(l1) // 处理量 > 取水 → 液位转降
    expect(p.read('wtp.raw_tank_level')!).toBeGreaterThanOrEqual(3) // 夹紧下界
  })

  it('写 xv101_open=0 → 进水阀关：intake_flow 归 0', () => {
    const p = createWtpPhysics()
    p.applyWrite('wtp.xv101_open', 0)
    toT(p, 20)
    expect(p.read('wtp.xv101_open')).toBe(0)
    expect(p.read('wtp.intake_flow')).toBe(0)
  })
})

describe('WTP 模型：过滤反洗（水头损失累积 / 75 s 反洗 / 出水浊度归零）', () => {
  it('初态 filter2_headloss=2.25 → ~39 s 首次越过 2.45 触发该池反洗，反洗泵=1、出水浊度=0', () => {
    const q = createWtpPhysics()
    let trig = -1
    for (let i = 1; i <= 200; i++) {
      q.tick(0.5)
      if (q.read('wtp.filter2_backwash') === 1) { trig = i * 0.5; break }
    }
    expect(trig).toBeGreaterThan(30)
    expect(trig).toBeLessThan(50)
    expect(q.read('wtp.filter2_backwash')).toBe(1)
    expect(q.read('wtp.backwash_pump_run')).toBe(1)
    expect(q.read('wtp.filter2_turbidity')).toBe(0) // 反洗中出水浊度 0
    // filter1（初值 0.9）远未到阈值：同一时刻不应也在反洗（同一拍只允许一池启动）
    expect(q.read('wtp.filter1_backwash')).toBe(0)
  })

  it('反洗持续 75 s：中段 headloss 回落、末段 headloss ~0.35；反洗中段风扫=1，末段 15 s 先停', () => {
    const p = createWtpPhysics()
    // 推进到 f2 反洗刚开始
    for (let i = 1; i <= 400; i++) { p.tick(0.5); if (p.read('wtp.filter2_backwash') === 1) break }
    const hlStart = p.read('wtp.filter2_headloss')!
    expect(hlStart).toBeGreaterThan(2.4)
    expect(hlStart).toBeLessThan(2.5)
    expect(p.read('wtp.air_blower_run')).toBe(1) // 反洗起始（left≈75 在 (15,75) 内）
    run(p, 40) // +20 s
    expect(p.read('wtp.filter2_headloss')!).toBeLessThan(hlStart) // 回落
    expect(p.read('wtp.filter2_turbidity')).toBe(0)
    expect(p.read('wtp.air_blower_run')).toBe(1) // 中段风扫在
    run(p, 90) // +45 s → 共 65 s：进入末段（left<15）
    expect(p.read('wtp.air_blower_run')).toBe(0) // 风扫先停
    expect(p.read('wtp.backwash_pump_run')).toBe(1) // 反洗泵仍在
    run(p, 22) // +11 s → 共 76 s：反洗结束
    expect(p.read('wtp.filter2_backwash')).toBe(0)
    expect(p.read('wtp.backwash_pump_run')).toBe(0)
    expect(p.read('wtp.filter2_headloss')!).toBeLessThan(0.5) // 回落到 ~0.35 附近
    expect(p.read('wtp.filter2_headloss')!).toBeGreaterThan(0.3)
  })

  it('同一拍只允许一池启动：反洗中的池会挡住另一池（washing 顺序语义）', () => {
    const p = createWtpPhysics()
    // 到 f2 反洗刚开始（39 s）
    for (let i = 1; i <= 400; i++) { p.tick(0.5); if (p.read('wtp.filter2_backwash') === 1) break }
    run(p, 4) // +2 s
    const active = ['wtp.filter1_backwash', 'wtp.filter2_backwash', 'wtp.filter3_backwash']
      .filter((f) => p.read(f) === 1)
    expect(active).toHaveLength(1) // 同时最多一池
    expect(p.read('wtp.filter2_backwash')).toBe(1)
  })
})

describe('WTP 模型：化学（加药 → 沉淀池浊度 / 药箱低位补货）', () => {
  it('加药泵停 → coag_dose=0、clarifier_turbidity 升到 ~0.55×raw（对照加药开时 ~0.11×raw）', () => {
    const off = createWtpPhysics()
    off.applyWrite('wtp.coag_pump_run', 0)
    run(off, 40) // 20 s
    expect(off.read('wtp.coag_dose')).toBe(0)
    const raw = off.read('wtp.raw_turbidity')!
    expect(off.read('wtp.clarifier_turbidity')!).toBeCloseTo(raw * 0.55, 0)

    const on = createWtpPhysics()
    run(on, 40)
    expect(on.read('wtp.coag_dose')!).toBeGreaterThan(0)
    const raw2 = on.read('wtp.raw_turbidity')!
    expect(on.read('wtp.clarifier_turbidity')!).toBeCloseTo(raw2 * 0.11, 0)
    expect(on.read('wtp.clarifier_turbidity')!).toBeLessThan(off.read('wtp.clarifier_turbidity')!)
  })

  it('coag_tank_level 随加药消耗，<12 时跳回 92（长跑观测）', () => {
    const p = createWtpPhysics()
    let refilled = false
    let minSeen = 100
    for (let i = 0; i < 32_000; i++) {
      p.tick(0.5)
      const lv = p.read('wtp.coag_tank_level')!
      minSeen = Math.min(minSeen, lv)
      if (lv > 90) { refilled = true; break }
    }
    expect(refilled, '长跑未观测到药箱低位补货').toBe(true)
    expect(minSeen).toBeGreaterThanOrEqual(12) // 到 12 即跳回 92，从不低于 12
    expect(p.read('wtp.coag_tank_level')!).toBeGreaterThan(90)
  })

  it('floc_speed / flash_mix_level / sludge_pump_run 在目录量程内摆动', () => {
    const p = createWtpPhysics()
    let minSludge = 1, maxSludge = 0
    for (let i = 0; i < 800; i++) {
      p.tick(0.5)
      minSludge = Math.min(minSludge, p.read('wtp.sludge_pump_run')!)
      maxSludge = Math.max(maxSludge, p.read('wtp.sludge_pump_run')!)
    }
    expect(minSludge).toBe(0) // (t%180)>=50 时停
    expect(maxSludge).toBe(1) // (t%180)<50 时开
    expect(p.read('wtp.floc_speed')!).toBeGreaterThan(3)
    expect(p.read('wtp.floc_speed')!).toBeLessThan(6)
    expect(p.read('wtp.flash_mix_level')!).toBeGreaterThan(70)
    expect(p.read('wtp.flash_mix_level')!).toBeLessThan(90)
  })
})

describe('WTP 模型：余氯设定值闭环（写 cl2_dose_sp）', () => {
  it('写 cl2_dose_sp=3.0 → cl2_dose 跟到 ~3.0、chlorine_residual 一阶爬升到 ~2.08', () => {
    const p = createWtpPhysics()
    toT(p, 60)
    const r0 = p.read('wtp.chlorine_residual')!
    expect(p.applyWrite('wtp.cl2_dose_sp', 3.0)).toBe(true)
    expect(p.read('wtp.cl2_dose_sp')).toBe(3)
    run(p, 4) // +2 s
    expect(p.read('wtp.cl2_dose')!).toBeGreaterThan(2.85)
    expect(p.read('wtp.cl2_dose')!).toBeLessThan(3.15)
    run(p, 400) // +200 s
    const r1 = p.read('wtp.chlorine_residual')!
    expect(r1).toBeGreaterThan(r0) // 爬升
    run(p, 4000) // +2000 s → 趋稳
    const r2 = p.read('wtp.chlorine_residual')!
    expect(r2).toBeGreaterThan(1.9)
    expect(r2).toBeLessThan(2.25) // 稳态 = 1.15×dose/1.7 ≈ 2.08
    expect(r2).toBeGreaterThanOrEqual(r1) // 朝着稳态走
  })

  it('写 cl2_dose_sp 超量程被夹到 5；写负值夹到 0', () => {
    const p = createWtpPhysics()
    p.applyWrite('wtp.cl2_dose_sp', 6.0)
    expect(p.read('wtp.cl2_dose_sp')).toBe(5)
    p.applyWrite('wtp.cl2_dose_sp', -1)
    expect(p.read('wtp.cl2_dose_sp')).toBe(0)
  })

  it('加氯泵停 → cl2_dose=0、余氯只衰减（不被推高）', () => {
    const p = createWtpPhysics()
    p.applyWrite('wtp.cl2_dose_sp', 3.0)
    toT(p, 400) // 余氯先爬起
    const before = p.read('wtp.chlorine_residual')!
    expect(before).toBeGreaterThan(1.5)
    p.applyWrite('wtp.cl2_pump_run', 0)
    toT(p, 3000)
    expect(p.read('wtp.cl2_dose')).toBe(0)
    expect(p.read('wtp.chlorine_residual')!).toBeLessThan(before) // 衰减
  })
})

describe('WTP 模型：送水（高位泵 / 流量 / 压力）', () => {
  it('高位泵全停 → output_flow=0、distribution_pressure=0.4 bar', () => {
    const p = createWtpPhysics()
    p.applyWrite('wtp.p301a_run', 0)
    p.applyWrite('wtp.p301b_run', 0)
    p.applyWrite('wtp.p301c_run', 0)
    run(p, 4)
    expect(p.read('wtp.output_flow')).toBe(0)
    expect(p.read('wtp.distribution_pressure')).toBe(0.4)
  })

  it('写 p301b_run=1 → output_flow>0、压力>0；再加 p301c_run=1 → 压力更高', () => {
    const p = createWtpPhysics()
    p.applyWrite('wtp.p301a_run', 0)
    p.applyWrite('wtp.p301b_run', 0)
    p.applyWrite('wtp.p301c_run', 0)
    run(p, 4)
    expect(p.read('wtp.distribution_pressure')).toBe(0.4)
    p.applyWrite('wtp.p301b_run', 1)
    run(p, 2)
    expect(p.read('wtp.output_flow')!).toBeGreaterThan(0)
    const p1 = p.read('wtp.distribution_pressure')!
    expect(p1).toBeGreaterThan(0.4)
    p.applyWrite('wtp.p301c_run', 1)
    run(p, 2)
    expect(p.read('wtp.distribution_pressure')!).toBeGreaterThan(p1) // 多一台 → 压力更高
    p.applyWrite('wtp.p301b_run', 0)
    p.applyWrite('wtp.p301c_run', 0)
    run(p, 2)
    expect(p.read('wtp.distribution_pressure')).toBe(0.4) // 回 0.4 bar
    expect(p.read('wtp.output_flow')).toBe(0)
  })

  it('p301a_speed 随运行位（停 → 0 Hz）；fcv201_pos 跟 filtered_flow', () => {
    const p = createWtpPhysics()
    run(p, 4)
    expect(p.read('wtp.p301a_speed')!).toBeGreaterThan(40) // 值班泵在 ~44 Hz
    p.applyWrite('wtp.p301a_run', 0)
    run(p, 4)
    expect(p.read('wtp.p301a_speed')).toBe(0)
    expect(p.read('wtp.fcv201_pos')!).toBeGreaterThan(0)
    // 写 fcv201_pos 直通
    p.applyWrite('wtp.fcv201_pos', 20)
    run(p, 2)
    expect(p.read('wtp.fcv201_pos')).toBe(20)
  })
})

describe('WTP 模型：电气（功率 / 电量 / 母线电压 / 功率因数）', () => {
  it('power_kw 与泵台数同向：高位泵全停 ~48 kW（=38+搅拌+污泥+噪声），全开明显更大', () => {
    const off = createWtpPhysics()
    off.applyWrite('wtp.p101a_run', 0)
    off.applyWrite('wtp.p101b_run', 0)
    off.applyWrite('wtp.p301a_run', 0)
    off.applyWrite('wtp.p301b_run', 0)
    off.applyWrite('wtp.p301c_run', 0)
    run(off, 4)
    // 38（基础）+ 7.5（搅拌）+ 4（污泥，t<50 时）+ 噪声；关掉搅拌与污泥看更纯的下界
    const base = off.read('wtp.power_kw')!
    expect(base).toBeGreaterThan(38)
    expect(base).toBeLessThan(70)

    const on = createWtpPhysics()
    on.applyWrite('wtp.p101a_run', 1)
    on.applyWrite('wtp.p101b_run', 1)
    on.applyWrite('wtp.p301a_run', 1)
    on.applyWrite('wtp.p301b_run', 1)
    on.applyWrite('wtp.p301c_run', 1)
    run(on, 4)
    expect(on.read('wtp.power_kw')!).toBeGreaterThan(base + 200)
  })

  it('energy_kwh 单调递增（×60 加速）', () => {
    const p = createWtpPhysics()
    const e0 = p.read('wtp.energy_kwh')!
    let prev = e0
    for (let i = 0; i < 200; i++) {
      p.tick(0.5)
      const e = p.read('wtp.energy_kwh')!
      expect(e).toBeGreaterThanOrEqual(prev)
      prev = e
    }
    expect(prev).toBeGreaterThan(e0)
  })

  it('bus_voltage ∈ [360,440]、power_factor ∈ [0.7,1]', () => {
    const p = createWtpPhysics()
    for (let i = 0; i < 600; i++) {
      p.tick(0.5)
      expect(p.read('wtp.bus_voltage')!).toBeGreaterThanOrEqual(360)
      expect(p.read('wtp.bus_voltage')!).toBeLessThanOrEqual(440)
      expect(p.read('wtp.power_factor')!).toBeGreaterThanOrEqual(0.7)
      expect(p.read('wtp.power_factor')!).toBeLessThanOrEqual(1)
    }
  })
})

describe('WTP 模型：目录一致性（wtp-catalog ↔ physics-wtp）', () => {
  it('WTP_TAGS 全名集合 === fields() 集合且顺序一致、47 个、无重复', () => {
    const p = createWtpPhysics()
    const expected = WTP_TAGS.map((x) => `${WTP_DEVICE.devid}.${x.tag}`)
    expect(expected).toHaveLength(47)
    expect(new Set(expected).size).toBe(47)
    expect(p.fields()).toEqual(expected) // 顺序也一致
    expect(WTP_DEVICE.devid).toBe('wtp')
    expect(WTP_DEVICE.primary).toBe('intake_flow')
    expect(WTP_TAGS.map((x) => x.tag)).toContain(WTP_DEVICE.primary)
  })

  it('writableFields() 恰 15 个且都在目录内；= 14 个 run/位置 + cl2_dose_sp（不含反洗位）', () => {
    const p = createWtpPhysics()
    const wf = p.writableFields()
    expect(wf).toHaveLength(15)
    for (const f of wf) expect(catalogByName.has(f), f).toBe(true)
    expect(wf).toContain('wtp.cl2_dose_sp')
    expect(wf).toContain('wtp.p101a_run')
    expect(wf).toContain('wtp.fcv201_pos')
    expect(wf).not.toContain('wtp.filter1_backwash') // 反洗位不可写
    expect(wf).not.toContain('wtp.filter2_backwash')
    expect(wf).not.toContain('wtp.filter3_backwash')
    // 可写位在目录里的类型：run/位置位是 bool，cl2_dose_sp 是数值
    expect(catalogByName.get('wtp.p101a_run')!.bool).toBe(true)
    expect(catalogByName.get('wtp.cl2_dose_sp')!.bool).toBeUndefined()
  })

  it('采样 30 个时刻（含反洗窗 / 故障窗）全部有值且落在目录 [min,max]', () => {
    const p = createWtpPhysics()
    // 0–150 s：覆盖故障窗 25–135 与 f2 反洗窗 39–114；headloss 尚在显示量程内（见文件头注）
    for (let s = 1; s <= 30; s++) {
      toT(p, s * 5)
      for (const f of p.fields()) {
        const v = p.read(f)
        const m = catalogByName.get(f)!
        expect(v, `${f} 在 t=${s * 5}s 应有值`).not.toBeUndefined()
        expect(v!, `${f} 在 t=${s * 5}s 下界`).toBeGreaterThanOrEqual(m.min)
        expect(v!, `${f} 在 t=${s * 5}s 上界`).toBeLessThanOrEqual(m.max)
      }
    }
  })

  it('目录初值：p101b_fault 用 fault()（crit=1）；布尔点 bool=true；关键量程/报警限照抄 seed.py', () => {
    expect(catalogByName.get('wtp.p101b_fault')!.limits).toEqual({ hh: 1 })
    expect(catalogByName.get('wtp.p101b_fault')!.bool).toBe(true)
    expect(catalogByName.get('wtp.filter1_backwash')!.bool).toBe(true)
    expect(catalogByName.get('wtp.raw_tank_level')!.limits).toEqual({ h: 85, hh: 95, l: 20, ll: 10 })
    expect(catalogByName.get('wtp.clearwell_level')!.limits).toEqual({ h: 90, hh: 97, l: 25, ll: 15 })
    expect(catalogByName.get('wtp.chlorine_residual')!.limits).toEqual({ h: 2.5, hh: 3.2, l: 0.5, ll: 0.2 })
    expect(catalogByName.get('wtp.distribution_pressure')!.limits).toEqual({ h: 6.0, hh: 6.8, l: 3.0, ll: 2.0 })
    expect(catalogByName.get('wtp.filter2_headloss')!.limits).toEqual({ h: 2.2, hh: 2.6 })
    expect(catalogByName.get('wtp.power_factor')!.max).toBe(1)
    expect(catalogByName.get('wtp.power_factor')!.min).toBe(0.7)
  })
})

describe('WTP 模型：PlantPhysics 接入（Phase 5）', () => {
  it('modeledFields 前 23 + 210 + 47：wtp 段在 vertical 之后；read 兜底；tick 推进；reset 同步；可写位生效', () => {
    const p: PlantPhysics = createPlantPhysics()
    const mf = p.modeledFields()
    expect(mf).toHaveLength(23 + 210 + 47)
    expect(mf.slice(23 + 210)).toEqual(WTP_TAGS.map((x) => `wtp.${x.tag}`))
    expect(p.read('wtp.intake_flow')!).toBeGreaterThan(0)
    expect(p.read('wtp.clearwell_level')).toBe(64)
    expect(p.read('plant_tank.level')).toBe(50) // 既有字段不受影响
    expect(p.read('genset_model.g1_fuel')).toBe(64) // Phase 4 不受影响
    // 写位经 applyWrite 落模型
    expect(p.applyWrite('wtp.p101a_run', 0)).toBe(true)
    expect(p.applyWrite('wtp.cl2_dose_sp', 3)).toBe(true)
    expect(p.applyWrite('wtp.filter1_backwash', 1)).toBe(false) // 反洗位不可写
    for (let i = 0; i < 400; i++) p.tick(1)
    expect(p.read('wtp.p101a_run')).toBe(0)
    expect(p.read('wtp.cl2_dose_sp')).toBe(3)
    expect(p.read('wtp.energy_kwh')!).toBeGreaterThan(184_220) // 积分推进
    p.reset()
    expect(p.read('wtp.energy_kwh')).toBe(184_220)
    expect(p.read('wtp.p101a_run')).toBe(1)
    expect(p.read('plant_tank.level')).toBe(50) // reset 同步其他线
  })
})

describe('WTP 模型：realtime 接入（Phase 5）', () => {
  it('wtp 以 sim-collector-wtp 并入 SIM_DEVICES（tags 即目录）；未绑定走目录曲线非 null', () => {
    const sd = SIM_DEVICES.find((x) => x.devid === 'wtp')
    expect(sd).toBeDefined()
    expect(sd!.ownerInst).toBe('sim-collector-wtp')
    expect(sd!.desc).toBe(WTP_DEVICE.title)
    expect(sd!.tags).toBe(WTP_DEVICE.tags)
    expect(valueAt('wtp.intake_flow', 100)).not.toBeNull()
  })

  it('绑定后 valueAt 读模型；isWritableField 只认 15 个可写位；未建模 → null', () => {
    const p = createPlantPhysics()
    const unbind = bindPlantPhysics(p)
    try {
      expect(valueAt('wtp.intake_flow', 100)).toBeGreaterThan(0)
      expect(valueAt('wtp.cl2_dose_sp', 100)).toBe(1.7)
      expect(valueAt('wtp.clearwell_level', 100)).toBe(64)
      expect(isWritableField('wtp.p101a_run')).toBe(true)
      expect(isWritableField('wtp.cl2_dose_sp')).toBe(true)
      expect(isWritableField('wtp.intake_flow')).toBe(false)
      expect(isWritableField('wtp.filter1_backwash')).toBe(false)
      expect(isWritableField('wtp.raw_tank_level')).toBe(false)
      expect(valueAt('wtp.oops', 100)).toBeNull()
    } finally {
      unbind()
    }
  })

  it('可写位一致性：realtime.WTP_WRITABLE 与模型 writableFields() 同一集合（modeledSet 靠它直接落 applyWrite）', () => {
    const p = createWtpPhysics()
    const wf = p.writableFields()
    for (const f of wf) expect(isWritableField(f), `${f} 应可写`).toBe(true)
    for (const f of p.fields()) if (!wf.includes(f)) expect(isWritableField(f), `${f} 不应可写`).toBe(false)
  })

  it('命令经 applyCommand + processDueCommands 落进模型（wtp 字段名与模型同形，无需映射）', () => {
    const p = createPlantPhysics()
    const unbind = bindPlantPhysics(p)
    try {
      expect(valueAt('wtp.p101a_run', 0)).toBe(1) // 初态值班泵在
      applyCommand('wtp.p101a_run', 0, Date.now())
      expect(valueAt('wtp.p101a_run', 0)).toBe(1) // 未到生效时刻不落
      processDueCommands(Date.now() + 600)
      expect(valueAt('wtp.p101a_run', 0)).toBe(0) // 生效后读模型 = 0
      // 写设定值同理
      applyCommand('wtp.cl2_dose_sp', 4.5, Date.now())
      processDueCommands(Date.now() + 600)
      expect(valueAt('wtp.cl2_dose_sp', 0)).toBe(4.5)
    } finally {
      clearCommands()
      unbind()
    }
  })
})
