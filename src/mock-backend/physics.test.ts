// 因果工艺模型契约（src/mock-backend/physics.ts）：Phase 1 的水箱/泵/PID 三件。
// 冻结的不变量：
// 1. 确定性——固定初态、无 Math.random，同初态同命令序列同 dt 序列 → 同水位/流量序列；
// 2. 因果方向——泵开 → 流量向满流量爬坡 → 水位按 (inflow-outflow) 积分上升；泵关 → 流量衰减 → 水位下降；
// 3. PID 回归——auto 模式写 setpoint 后水位向设定值回归并趋稳（带回差地"维持"，不钉绝对值）；
// 4. 量程夹紧——水位永远落在 0–100；
// 5. 未建模字段 read 返回 undefined（不伪造）。
import { describe, it, expect, vi } from 'vitest'
import { createPlantPhysics, type PlantPhysics } from './physics'
import { valueAt, applyCommand, bindPlantPhysics, boundPlantPhysics, processDueCommands, isWritableField } from './realtime'

/** 固定步长推进（模型要求 tick 用真实 dt；测试里用等步长即可锁确定性） */
function run(p: PlantPhysics, steps: number, dt = 0.5): void {
  for (let i = 0; i < steps; i++) p.tick(dt)
}

describe('物理模型：确定性', () => {
  it('同初态同命令序列 → 同水位/流量序列', () => {
    const a = createPlantPhysics()
    const b = createPlantPhysics()
    const track = (p: PlantPhysics): Array<[number, number, number]> => {
      const out: Array<[number, number, number]> = []
      for (let i = 0; i < 40; i++) {
        p.tick(0.5)
        if (i === 10) p.applyWrite('plant_tank.setpoint', 65)
        if (i === 20) p.applyWrite('plant_pump.pump_run', 1)
        out.push([p.read('plant_tank.level')!, p.read('plant_pump.flow')!, p.read('plant_pump.pump_run')!])
      }
      return out
    }
    expect(track(b)).toEqual(track(a))
  })

  it('reset() 回到固定初态（水位 50 / 流量 0 / 泵停 / 设定 50）', () => {
    const p = createPlantPhysics()
    p.applyWrite('plant_pump.pump_run', 1)
    run(p, 60)
    p.reset()
    expect(p.read('plant_tank.level')).toBe(50)
    expect(p.read('plant_pump.flow')).toBe(0)
    expect(p.read('plant_pump.pump_run')).toBe(0)
    expect(p.read('plant_tank.setpoint')).toBe(50)
  })
})

describe('物理模型：泵（布尔执行器 → 流量爬坡）', () => {
  it('泵开 → 流量爬升（方向与幅度范围），水位积分上升', () => {
    const p = createPlantPhysics()
    expect(p.applyWrite('plant_pump.pump_run', 1)).toBe(true)
    let prevFlow = p.read('plant_pump.flow')!
    let rose = false
    for (let i = 0; i < 40; i++) {
      p.tick(0.5)
      const f = p.read('plant_pump.flow')!
      expect(f).toBeGreaterThanOrEqual(prevFlow) // 爬坡不回抖
      prevFlow = f
      if (f > 60) rose = true
    }
    expect(rose).toBe(true) // 20 s 内爬过 60 LPM（满流量 120 的半程）
    expect(p.read('plant_pump.pump_run')).toBe(1)
    // 满流量 120 > 恒定外排 40 → 净流入 → 水位从 50 上升（幅度范围：20 s 净 0.167%/s 量级）
    expect(p.read('plant_tank.level')!).toBeGreaterThan(51)
    expect(p.read('plant_tank.level')!).toBeLessThanOrEqual(100)
  })

  it('泵关 → 流量衰减、水位下降（外排持续）', () => {
    const p = createPlantPhysics()
    p.applyWrite('plant_pump.pump_run', 1)
    run(p, 60) // 先拉起流量与水位
    p.applyWrite('plant_pump.pump_run', 0)
    const levelAtStop = p.read('plant_tank.level')!
    let prevFlow = p.read('plant_pump.flow')!
    for (let i = 0; i < 40; i++) {
      p.tick(0.5)
      const f = p.read('plant_pump.flow')!
      expect(f).toBeLessThanOrEqual(prevFlow)
      prevFlow = f
    }
    expect(p.read('plant_tank.level')!).toBeLessThan(levelAtStop)
  })

  it('水位夹紧在 0–100（长时间单向积分不越界）', () => {
    const p = createPlantPhysics()
    p.applyWrite('plant_pump.pump_run', 1)
    run(p, 2000)
    expect(p.read('plant_tank.level')).toBeLessThanOrEqual(100)
    p.applyWrite('plant_pump.pump_run', 0)
    run(p, 4000)
    expect(p.read('plant_tank.level')).toBeGreaterThanOrEqual(0)
  })
})

describe('物理模型：PID（auto 调泵维持设定水位）', () => {
  it('auto + setpoint=70 → 水位向设定回归并趋稳在设定附近', () => {
    const p = createPlantPhysics() // 初态 auto、水位 50、设定 50
    p.applyWrite('plant_tank.setpoint', 70)
    run(p, 240) // 120 s：从 50 向 70 爬（0.167%/s 量级 → 到位附近）
    const mid = p.read('plant_tank.level')!
    expect(mid).toBeGreaterThan(60)
    expect(mid).toBeLessThan(90)
    run(p, 240) // 再 120 s：趋稳带——围绕 70 的 ±6%（PID 有小超调后收敛）
    const settled = p.read('plant_tank.level')!
    expect(settled).toBeGreaterThanOrEqual(64)
    expect(settled).toBeLessThanOrEqual(76)
  })

  it('auto 初态（不写任何命令）水位守在初设 50 附近（±3% 带）', () => {
    const p = createPlantPhysics()
    run(p, 600) // 300 s 稳态运行
    const v = p.read('plant_tank.level')!
    expect(v).toBeGreaterThanOrEqual(47)
    expect(v).toBeLessThanOrEqual(53)
  })
})

describe('物理模型：字段面', () => {
  it('modeledFields 含 Phase 1 五字段 + Phase 3 净水线 18 字段；未建模字段 read 返回 undefined', () => {
    const p = createPlantPhysics()
    // Phase 1 五字段顺序不变（既有绑定/测试依赖），Phase 3 字段追加在后
    expect(p.modeledFields().slice(0, 5)).toEqual([
      'plant_tank.level', 'plant_pump.flow', 'plant_pump.pump_run', 'plant_tank.setpoint', 'plant_pump.mode',
    ])
    expect(p.modeledFields()).toEqual([
      'plant_tank.level', 'plant_pump.flow', 'plant_pump.pump_run', 'plant_tank.setpoint', 'plant_pump.mode',
      'plant_filter.dp', 'plant_filter.flow', 'plant_filter.throughput_kl', 'plant_filter.backwash',
      'plant_clear.level', 'plant_clear.chlorine',
      'plant_dose.dose_speed', 'plant_dose.dose_flow',
      'plant_supply.speed', 'plant_supply.setpoint', 'plant_supply.mode', 'plant_supply.pressure',
      'plant_supply.flow', 'plant_supply.demand', 'plant_supply.power_kw', 'plant_supply.energy_kwh',
      'plant_pump.power_kw', 'plant_pump.energy_kwh',
    ])
    expect(p.read('dev_pt1.level')).toBeUndefined()
    expect(p.read('plant_tank.oops')).toBeUndefined()
    expect(p.read('plant.oops')).toBeUndefined()
    expect(p.read('plant_filter.oops')).toBeUndefined()
  })

  it('控制模式 mode：初态 auto(0) → 写 pump_run 进手动(1) 且粘滞 → 写 setpoint 回 auto(0)（R2/R3）', () => {
    const p = createPlantPhysics()
    expect(p.read('plant_pump.mode')).toBe(0) // 初态 auto
    p.tick(1)
    expect(p.read('plant_pump.mode')).toBe(0)
    p.applyWrite('plant_pump.pump_run', 1)
    expect(p.read('plant_pump.mode')).toBe(1) // 写泵位即进手动
    // 手动粘滞：长期 tick 也不回 auto（这正是"泵停水位仍降、且没人接手"的机制）
    for (let i = 0; i < 600; i++) p.tick(1)
    expect(p.read('plant_pump.mode')).toBe(1)
    expect(p.read('plant_pump.pump_run')).toBe(1) // 手动直通：泵位恒为写入值
    p.applyWrite('plant_tank.setpoint', 50)
    expect(p.read('plant_pump.mode')).toBe(0) // 写 setpoint 即交回 PI
  })

  it('mode 是只读派生位：applyWrite(mode) 返回 false（不是可写位）', () => {
    const p = createPlantPhysics()
    expect(p.applyWrite('plant_pump.mode', 1)).toBe(false)
    expect(p.read('plant_pump.mode')).toBe(0) // 没被改动
  })

  it('applyWrite 未知字段返回 false；setpoint 写入夹在 0–100', () => {
    const p = createPlantPhysics()
    expect(p.applyWrite('dev_pt1.level', 80)).toBe(false)
    expect(p.applyWrite('plant_tank.setpoint', 250)).toBe(true)
    expect(p.read('plant_tank.setpoint')).toBe(100)
    p.applyWrite('plant_tank.setpoint', -5)
    expect(p.read('plant_tank.setpoint')).toBe(0)
  })

  it('setpoint 写入切回 auto（手动开泵后：设定 100 → 泵位恒 1；设定 0 → 泵位恒 0）', () => {
    const p = createPlantPhysics()
    p.applyWrite('plant_pump.pump_run', 1)
    run(p, 20) // 手动中：泵位恒 1
    expect(p.read('plant_pump.pump_run')).toBe(1)
    p.applyWrite('plant_tank.setpoint', 100) // 回 auto：偏差饱和 → 占空比 1 → 泵位恒 1
    run(p, 60)
    expect(p.read('plant_pump.pump_run')).toBe(1)
    p.applyWrite('plant_tank.setpoint', 0) // 偏差恒负 → 占空比 0 → 泵位恒 0（水位向外排衰减）
    run(p, 60)
    expect(p.read('plant_pump.pump_run')).toBe(0)
  })
})

// ── Phase 2：光伏因果模型（辐照钟形 → 逆变器功率 → SOC/今日电量积分） ──────────
// 冻结的不变量（与水箱模型并存于同一实例，互不反馈）：
// 1. 辐照是外部驱动 f(当日秒)：正午 1000、夜间 0、早晚余弦过渡；确定性由注入 pvStartDaySec 保证；
// 2. 功率因果链：每台 = 铭牌 × irr/1000 × 0.97（irr<50 → 0），站内 = 8×单机 − 厂用电（夹 ≥0）；
// 3. 积分状态：白天充电/夜间放电、SOC 夹 10–95；energy_today 对站内功率积分、跨零点归零。
const PV_KW_NOON = 8 * 115 * 0.97 - 4 // 正午站内净功率（8×铭牌×derating − 厂用电）

describe('光伏模型：辐照（外部驱动，f(当日秒)）', () => {
  const irrAt = (daySec: number): number => createPlantPhysics({ pvStartDaySec: daySec }).read('pv_model.irradiance')!

  it('正午峰值 1000 W/m²、午夜 0', () => {
    expect(irrAt(43200)).toBe(1000)
    expect(irrAt(0)).toBe(0)
  })

  it('早晚余弦过渡：清晨爬升、日落后归零（不硬开关）', () => {
    const dawn1 = irrAt(22800) // 06:20 刚日出
    const dawn2 = irrAt(27000) // 07:30
    const dusk = irrAt(61200) // 17:00
    expect(dawn1).toBeGreaterThan(0)
    expect(dawn1).toBeLessThan(dawn2)
    expect(dawn2).toBeLessThan(irrAt(43200))
    expect(dusk).toBeGreaterThan(0)
    expect(dusk).toBeLessThan(dawn2)
    expect(irrAt(67200)).toBe(0) // 18:40 已日落
  })
})

describe('光伏模型：功率因果链（Σ逆变器 − 厂用电）', () => {
  it('正午：站内总功率 = 8×铭牌×0.97 − 厂用电', () => {
    const p = createPlantPhysics({ pvStartDaySec: 43200 })
    expect(p.read('pv_model.pv_total_kw')!).toBeCloseTo(PV_KW_NOON, 0)
  })

  it('午后 16:00：功率随 irr 余弦折算（约半发）', () => {
    // irr(16:00) = 1000·cos(π/3) = 500 → 8×115×0.5×0.97 − 4 ≈ 442
    const p = createPlantPhysics({ pvStartDaySec: 57600 })
    expect(p.read('pv_model.pv_total_kw')!).toBeCloseTo(8 * 115 * 0.5 * 0.97 - 4, 0)
  })

  it('irr < 50 W/m² 逆变器不出力 → 总功率 0（清晨弱辐照与夜间同）', () => {
    const p = createPlantPhysics({ pvStartDaySec: 21700 }) // 06:01:40，irr ≈ 7
    expect(p.read('pv_model.irradiance')!).toBeGreaterThan(0)
    expect(p.read('pv_model.irradiance')!).toBeLessThan(50)
    expect(p.read('pv_model.pv_total_kw')).toBe(0)
    expect(createPlantPhysics({ pvStartDaySec: 0 }).read('pv_model.pv_total_kw')).toBe(0)
  })
})

describe('光伏模型：积分状态（SOC / energy_today）', () => {
  it('白天 energy_today 单调增（正午满发约 296 kWh / 20 min）', () => {
    const p = createPlantPhysics({ pvStartDaySec: 36000 }) // 10:00
    let prev = p.read('pv_model.energy_today')!
    for (let i = 0; i < 120; i++) {
      p.tick(10)
      const v = p.read('pv_model.energy_today')!
      expect(v).toBeGreaterThanOrEqual(prev)
      prev = v
    }
    expect(prev).toBeGreaterThan(200)
  })

  it('夜间 energy_today 无增量（辐照 0 → 功率 0）', () => {
    const p = createPlantPhysics({ pvStartDaySec: 0 })
    for (let i = 0; i < 60; i++) p.tick(10)
    expect(p.read('pv_model.energy_today')).toBe(0)
  })

  it('夜间 SOC 放电（储能顶厂用电），白天余量充电（限充 12 kW）', () => {
    const night = createPlantPhysics({ pvStartDaySec: 0, pvInitialSoc: 60 })
    for (let i = 0; i < 600; i++) night.tick(1) // 夜间 10 min
    // ΔSOC = −4 kW × (1/6 h) / 61 kWh × 100 ≈ −1.09%
    expect(night.read('pv_model.soc')!).toBeCloseTo(60 - (4 / 6 / 61) * 100, 1)
    expect(night.read('pv_model.soc')!).toBeLessThan(60)
    const day = createPlantPhysics({ pvStartDaySec: 43200, pvInitialSoc: 60 })
    for (let i = 0; i < 600; i++) day.tick(1)
    expect(day.read('pv_model.soc')!).toBeCloseTo(60 + (12 / 6 / 61) * 100, 1)
  })

  it('SOC 夹紧 10–95：满充不再升、放空不再降', () => {
    const day = createPlantPhysics({ pvStartDaySec: 43200, pvInitialSoc: 94 })
    for (let i = 0; i < 600; i++) day.tick(1)
    expect(day.read('pv_model.soc')).toBe(95)
    const night = createPlantPhysics({ pvStartDaySec: 0, pvInitialSoc: 11 })
    for (let i = 0; i < 600; i++) night.tick(1)
    expect(night.read('pv_model.soc')).toBe(10)
  })

  it('跨零点：energy_today 归零（夜间不再增长）', () => {
    const p = createPlantPhysics({ pvStartDaySec: 40000 }) // 11:06
    for (let i = 0; i < 500; i++) p.tick(30) // +15000 s → 15:16，午后仍在发电
    expect(p.read('pv_model.energy_today')!).toBeGreaterThan(50)
    for (let i = 0; i < 1600; i++) p.tick(30) // 再 +48000 s → 跨过次日零点至 04:36
    expect(p.read('pv_model.energy_today')).toBe(0)
    expect(p.read('pv_model.irradiance')).toBe(0) // 04:36 仍是夜间
  })
})

describe('光伏模型：字段面与确定性', () => {
  it('modeledPvFields 恰为四个 pv_model 字段；与水箱字段互不重叠', () => {
    const p = createPlantPhysics()
    expect(p.modeledPvFields()).toEqual(['pv_model.irradiance', 'pv_model.pv_total_kw', 'pv_model.soc', 'pv_model.energy_today'])
    expect(p.modeledFields().some((f) => p.modeledPvFields().includes(f))).toBe(false)
    expect(p.read('pv_model.oops')).toBeUndefined()
  })

  it('同 pvStartDaySec 同 dt 序列 → 同 SOC/电量轨迹；reset 回光伏初态', () => {
    const mk = (): PlantPhysics => createPlantPhysics({ pvStartDaySec: 43200, pvInitialSoc: 55 })
    const a = mk()
    const b = mk()
    for (let i = 0; i < 100; i++) { a.tick(5); b.tick(5) }
    expect(b.read('pv_model.soc')).toEqual(a.read('pv_model.soc'))
    expect(b.read('pv_model.energy_today')).toEqual(a.read('pv_model.energy_today'))
    a.tick(3600)
    a.reset()
    expect(a.read('pv_model.soc')).toBe(55)
    expect(a.read('pv_model.energy_today')).toBe(0)
    expect(a.read('pv_model.irradiance')).toBe(1000)
    expect(a.read('pv_model.pv_total_kw')!).toBeCloseTo(PV_KW_NOON, 0)
  })
})

describe('realtime 绑定：pv_model 字段（Phase 2）', () => {
  it('绑定后 valueAt 优先读光伏模型状态；pv_model 字段非可写位', () => {
    const p = createPlantPhysics({ pvStartDaySec: 43200, pvInitialSoc: 60 })
    bindPlantPhysics(p)
    try {
      expect(valueAt('pv_model.irradiance', 0)).toBe(1000)
      expect(valueAt('pv_model.soc', 0)).toBe(60)
      expect(valueAt('pv_model.pv_total_kw', 0)).toBeCloseTo(PV_KW_NOON, 0)
      expect(isWritableField('pv_model.soc')).toBe(false)
      expect(isWritableField('pv_model.energy_today')).toBe(false)
    } finally {
      bindPlantPhysics(null)
    }
  })
})

// ── 接线契约：valueAt 对 modeledFields 优先读绑定实例（导出签名不变） ──────────
describe('realtime 绑定：modeledFields 优先', () => {
  it('绑定后 valueAt 读物理状态；命令经 processDueCommands 在生效时刻落进模型', () => {
    const p = createPlantPhysics()
    // 基线：绑定**之前**的解析式取值（未建模字段）
    const before = valueAt('dev_pt1.level', 1234)
    expect(before).not.toBeNull()
    bindPlantPhysics(p)
    try {
      // 未建模字段不受绑定影响：绑定前后同 t 必须同值（这才是"绑定不影响原曲线"的证明）
      expect(valueAt('dev_pt1.level', 1234)).toBe(before)
      // 绑定实例的当前状态直接可见（水位初值 50）
      expect(valueAt('plant_tank.level', 9999)).toBe(50)
      // 命令：at = now+500 → 未到生效时刻不落模型；到点后落模型（500ms 生效语义保留）
      applyCommand('plant_pump.pump_run', 1, Date.now())
      expect(valueAt('plant_pump.pump_run', 0)).toBe(0)
      processDueCommands(Date.now() + 501)
      expect(valueAt('plant_pump.pump_run', 0)).toBe(1)
      expect(isWritableField('plant_pump.pump_run')).toBe(true)
      expect(isWritableField('plant_tank.setpoint')).toBe(true)
      expect(isWritableField('plant_tank.level')).toBe(false)
    } finally {
      bindPlantPhysics(null)
    }
  })

  it('未绑定时 plant_tank 数值字段回退目录曲线（不崩、返回数值）；绑定后与目录曲线不同源', () => {
    // 无绑定：走通用正弦（有数值即可，具体形态不是本契约重点）
    const unbound = valueAt('plant_tank.level', 100)
    expect(unbound).not.toBeNull()
    const p = createPlantPhysics()
    p.applyWrite('plant_pump.pump_run', 1)
    for (let i = 0; i < 30; i++) p.tick(0.5)
    bindPlantPhysics(p)
    try {
      expect(valueAt('plant_tank.level', 100)).not.toBe(unbound)
    } finally {
      bindPlantPhysics(null)
    }
  })
})

// ── 控制回路结构（机制级：钉住一阶惯性 / PI 各项 / PWM / 抗饱和 / 速率常数）──────────
// 2026-12 审查用变异实测（52 个变异体）发现控制回路的 8 个变异全部存活——原用例只验
// "水位最终落在带内"，不验**怎么**到的。本节按机制逐项钉住，每个用例对应一个可被杀死的变异。
describe('控制回路结构（杀变异：一阶惯性 / PI 各项 / PWM / 抗饱和）', () => {
  const L = 'plant_tank.level'
  const F = 'plant_pump.flow'
  const P = 'plant_pump.pump_run'
  const S = 'plant_tank.setpoint'

  it('泵流量是一阶惯性爬坡（tau=3s）：0.5s 未到位、3s 约 63%、10s 接近满流量', () => {
    const p = createPlantPhysics()
    p.applyWrite(P, 1)
    p.tick(0.5)
    const f05 = p.read(F)!
    expect(f05).toBeGreaterThan(5) // 在爬（不是 0）
    expect(f05).toBeLessThan(40) // 但远未到位 —— 瞬时赋值变异(flow=120)会让这里 >100
    p.tick(2.5) // 累计 3s ≈ tau → 1-e^-1 = 63%×120 ≈ 76
    const f3 = p.read(F)!
    expect(f3).toBeGreaterThan(55)
    expect(f3).toBeLessThan(100)
    for (let i = 0; i < 7; i++) p.tick(1) // 累计 10s ≈ 3.3τ → 96%
    expect(p.read(F)!).toBeGreaterThan(105)
    expect(p.read(F)!).toBeLessThanOrEqual(120)
  })

  it('PI 的 I 项必需：稳态无静差（纯 P 会因 KP 有限而留下 ~1.7% 稳态落差）', () => {
    const p = createPlantPhysics()
    p.applyWrite(S, 70)
    for (let i = 0; i < 1200; i++) p.tick(1)
    // 纯 P：平衡需 flow=drain=40 → u=1/3 → err=u/KP=1.67 → 稳态 ≈68.3
    // 有 I：稳态贴 70（容差 1.0 足以区分）
    expect(Math.abs(p.read(L)! - 70)).toBeLessThan(1)
  })

  it('KI 作用方向：调高设定值后积分累积推动水位越过 70（不是只有 P 的短促响应）', () => {
    const p = createPlantPhysics()
    p.applyWrite(S, 70)
    for (let i = 0; i < 300; i++) p.tick(1)
    const l1 = p.read(L)!
    for (let i = 0; i < 300; i++) p.tick(1)
    const l2 = p.read(L)!
    // 前 300s 已接近，再 300s 应进一步收紧（I 项消除残差）；两者都贴 70
    expect(Math.abs(l1 - 70)).toBeLessThan(3)
    expect(Math.abs(l2 - 70)).toBeLessThan(1)
  })

  it('PWM 占空比通断：auto 稳态下泵位在 60s 内既有 0 也有 1（布尔执行器的连续调节）', () => {
    const p = createPlantPhysics()
    for (let i = 0; i < 300; i++) p.tick(1) // 先到稳态
    const seen = new Set<number>()
    for (let i = 0; i < 60; i++) { p.tick(1); seen.add(p.read(P)!) }
    expect(seen.has(0), '稳态 60s 内泵位从未关断（PWM 失效 → 变成阈值开关）').toBe(true)
    expect(seen.has(1), '稳态 60s 内泵位从未开启').toBe(true)
  })

  it('抗饱和 + 积分限幅：长时间饱和后能及时退出（去掉 frozen 或限幅会让泵永不关）', () => {
    const p = createPlantPhysics()
    p.applyWrite(S, 100) // 大偏差 → 输出饱和 → 长时间运行
    for (let i = 0; i < 900; i++) p.tick(1)
    expect(p.read(L)!).toBeGreaterThan(95) // 已到高位
    p.applyWrite(S, 50) // 掉头：把设定拉回低处
    // 无 windup 抑制时积分项会攒到几千，泵继续全开、水位滞留高位
    let offAt = -1
    for (let i = 1; i <= 300; i++) { p.tick(1); if (p.read(P) === 0) { offAt = i; break } }
    expect(offAt, '设定拉回 50 后 300s 内泵位从未关断（积分饱和未抑制）').toBeGreaterThan(0)
    expect(offAt).toBeLessThan(200) // 且要及时退出，不是拖到窗口末尾
    // 关断后流量惯性衰减完 → 水位必须开始回落（0.083%/s × 180s ≈ 15%）
    for (let i = 0; i < 180; i++) p.tick(1)
    expect(p.read(L)!).toBeLessThan(96)
  })

  it('速率常数：手动满泵净升 ≈ (120−40)/60/8 = 0.167 %/s（钉住满流量/外排/箱容三常数）', () => {
    const p = createPlantPhysics()
    p.applyWrite(P, 1)
    for (let i = 0; i < 30; i++) p.tick(1) // 让流量爬满、避开爬坡段
    const l1 = p.read(L)!
    for (let i = 0; i < 60; i++) p.tick(1)
    const slope = (p.read(L)! - l1) / 60
    expect(slope).toBeGreaterThan(0.13)
    expect(slope).toBeLessThan(0.21)
  })

  it('纯外排下降 ≈ 40/60/8 = 0.083 %/s（泵停、流量衰减完后）', () => {
    const p = createPlantPhysics()
    p.applyWrite(P, 0)
    for (let i = 0; i < 60; i++) p.tick(1) // 流量衰减到 ~0
    const l1 = p.read(L)!
    for (let i = 0; i < 120; i++) p.tick(1)
    const slope = (l1 - p.read(L)!) / 120
    expect(slope).toBeGreaterThan(0.06)
    expect(slope).toBeLessThan(0.11)
  })
})

// ── 绑定单例语义（R5 缓解措施的回归）：解绑令牌 + 竞争绑定告警 ─────────────────
describe('bindPlantPhysics 解绑令牌（防静默串线）', () => {
  it('A 的解绑令牌不会拆掉 B 的绑定（同进程双实例场景）', () => {
    const a = createPlantPhysics()
    const b = createPlantPhysics()
    const unbindA = bindPlantPhysics(a)
    try {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      bindPlantPhysics(b) // 后绑者顶掉前绑者，必须告警（静默串线 → 可见）
      expect(warn).toHaveBeenCalled()
      warn.mockRestore()
      expect(boundPlantPhysics()).toBe(b)
      unbindA() // A 的令牌此时已失效（绑定不是 A）
      expect(boundPlantPhysics()).toBe(b) // B 的绑定还在
    } finally {
      bindPlantPhysics(null)
    }
  })

  it('同实例重复绑定不告警；令牌解绑后回到未绑定（未建模字段回解析曲线）', () => {
    const p = createPlantPhysics()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const token = bindPlantPhysics(p)
    bindPlantPhysics(p)
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
    expect(valueAt('plant_tank.level', 0)).toBe(50) // 绑定态读模型
    token()
    expect(boundPlantPhysics()).toBeNull()
    expect(valueAt('plant_tank.level', 0)).not.toBeNull() // 解绑后回解析曲线（不是 null）
  })
})

// ── Phase 3：净水工艺线（过滤 / 清水池 / 加药 / 供水）────────────────────────
// 冻结的不变量：
// 1. 滤池：dp 随过水量累积（40 LPM → 0.25 kPa/s，含 DEMO_TIME_SCALE 加速）、水头损失让 flow < 进水；
//    反洗 → flow=0、dp 以 2 kPa/s 回落（下限 15）；
// 2. 余氯：CSTR 一阶滞后（tau 30 s）+ 停留时间衰减；加大药 → 余氯升，减药 → 降；
// 3. 供水：压力与速度同向、供不应求时压力跌；功率 ∝ speed³；当日电量积分、跨零点归零；
//    昼夜需求峰 65 LPM / 谷 24.75 LPM；auto PI 恒压收敛到 setpoint；
// 4. 清水池液位按 (滤池出水 − 供水) 积分——与水箱同一 8 L/% 换算。
describe('净水线：滤池 FIL-101（压差累积 / 水头损失 / 反洗）', () => {
  const D = 'plant_filter.dp'
  const FF = 'plant_filter.flow'

  it('初值：dp=15 / 出水=40 / 累积 0 / 未反洗', () => {
    const p = createPlantPhysics()
    expect(p.read(D)).toBe(15)
    expect(p.read(FF)).toBe(40)
    expect(p.read('plant_filter.throughput_kl')).toBe(0)
    expect(p.read('plant_filter.backwash')).toBe(0)
    expect(p.read('plant_dose.dose_speed')).toBe(50)
    expect(p.read('plant_dose.dose_flow')).toBe(0.25)
  })

  it('dp 随过水量累积：40 LPM 下 0.25 kPa/s（10 s +2.5），出水随堵塞下降', () => {
    const p = createPlantPhysics()
    for (let i = 0; i < 20; i++) p.tick(0.5) // 10 s
    expect(p.read(D)!).toBeCloseTo(17.5, 1)
    // 水头损失：dp 越高出水越低（同一拍里也是进水 × 损失系数）
    expect(p.read(FF)!).toBeLessThan(40)
    expect(p.read(FF)!).toBeGreaterThan(38)
    for (let i = 0; i < 460; i++) p.tick(0.5) // 再 230 s → dp ≈ 75
    expect(p.read(D)!).toBeGreaterThan(70)
    expect(p.read(FF)!).toBeLessThan(30)
    // 上限 120：长时间不反洗不越界
    for (let i = 0; i < 4000; i++) p.tick(1)
    expect(p.read(D)).toBe(120)
    expect(p.read(FF)!).toBeCloseTo(40 * 0.6, 1) // 损失系数下限 0.6
  })

  it('反洗：写 backwash=1 → 出水归零、dp 回落；写 0 → 恢复出水', () => {
    const p = createPlantPhysics()
    for (let i = 0; i < 440; i++) p.tick(0.5) // 220 s → dp = 70
    expect(p.read(D)!).toBeCloseTo(70, 1)
    const flowBefore = p.read(FF)!
    expect(p.applyWrite('plant_filter.backwash', 1)).toBe(true)
    expect(p.read('plant_filter.backwash')).toBe(1)
    p.tick(10)
    expect(p.read(FF)).toBe(0)
    expect(p.read(D)!).toBeCloseTo(50, 1) // 70 − 2 kPa/s × 10 s
    expect(flowBefore).toBeGreaterThan(0)
    p.applyWrite('plant_filter.backwash', 0)
    p.tick(1)
    expect(p.read(FF)!).toBeGreaterThan(0)
    // 下限：从干净压差继续反洗不再下降
    p.applyWrite('plant_filter.backwash', 1)
    for (let i = 0; i < 100; i++) p.tick(1)
    expect(p.read(D)).toBe(15)
  })

  it('累积处理水量按进水量积分（kL）：150 s × 40 LPM = 0.1 kL；反洗段不计', () => {
    const p = createPlantPhysics()
    for (let i = 0; i < 300; i++) p.tick(0.5) // 150 s
    expect(p.read('plant_filter.throughput_kl')!).toBeCloseTo(0.1, 3)
    const tp = p.read('plant_filter.throughput_kl')!
    p.applyWrite('plant_filter.backwash', 1)
    for (let i = 0; i < 60; i++) p.tick(1)
    expect(p.read('plant_filter.throughput_kl')).toBe(tp) // 反洗不增量
  })
})

describe('净水线：清水池 TK-102 余氯（CSTR + 停留衰减）', () => {
  const C = 'plant_clear.chlorine'
  const DS = 'plant_dose.dose_speed'

  it('初值 0.4；默认加药 50% 下稳态 = Cin/(1+kτ) ≈ 0.85×投加浓度（衰减不补偿）', () => {
    const p = createPlantPhysics({ pvStartDaySec: 0 })
    expect(p.read(C)).toBe(0.4)
    for (let i = 0; i < 200; i++) p.tick(1) // 200 s（滤池出水 40→~32，投加浓度 0.375→0.47）
    const v = p.read(C)!
    // 稳态比投加浓度低 ~15%（k=ln2/2h×60、τ=30 s → kτ≈0.17）；不把衰减抵消掉
    expect(v).toBeGreaterThan(0.3)
    expect(v).toBeLessThan(0.55)
  })

  it('加大药 → 余氯升；减药 → 余氯降（同一轨迹的两个方向）', () => {
    const hi = createPlantPhysics({ pvStartDaySec: 0 })
    const lo = createPlantPhysics({ pvStartDaySec: 0 })
    for (const p of [hi, lo]) for (let i = 0; i < 120; i++) p.tick(1) // 120 s 同起点
    hi.applyWrite(DS, 100)
    lo.applyWrite(DS, 10)
    for (let i = 0; i < 120; i++) { hi.tick(1); lo.tick(1) }
    expect(hi.read(C)!).toBeGreaterThan(0.6)
    expect(lo.read(C)!).toBeLessThan(0.2)
    expect(hi.read(C)!).toBeGreaterThan(lo.read(C)!)
  })

  it('清水池液位按 (滤池出水 − 供水) 积分：白天供水大于滤池出水时下降', () => {
    // 正午需求 65 LPM > 滤池出水 ~40 → 清水池被抽低
    const p = createPlantPhysics({ pvStartDaySec: 43200 })
    const l0 = p.read('plant_clear.level')!
    expect(l0).toBe(50)
    for (let i = 0; i < 120; i++) p.tick(1)
    expect(p.read('plant_clear.level')!).toBeLessThan(l0)
  })

  it('反洗断流 → 清水池进水为 0、液位继续被供水抽低', () => {
    const p = createPlantPhysics({ pvStartDaySec: 0 }) // 夜间需求 24.75 → 供水小于滤池出水
    for (let i = 0; i < 120; i++) p.tick(1)
    const l1 = p.read('plant_clear.level')!
    p.applyWrite('plant_filter.backwash', 1)
    for (let i = 0; i < 120; i++) p.tick(1)
    expect(p.read('plant_clear.level')!).toBeLessThan(l1)
    expect(p.read('plant_filter.flow')).toBe(0)
  })
})

describe('净水线：供水 P-102（昼夜需求 / 压力 / 功率 / 电量 / PI 恒压）', () => {
  const P = 'plant_supply.pressure'
  const S = 'plant_supply.speed'
  const SP = 'plant_supply.setpoint'
  const DM = 'plant_supply.demand'

  it('昼夜需求曲线：正午峰 40 LPM（= 滤池清洁出力）、午夜谷 24 LPM', () => {
    // 两条硬约束：日峰 ≤ 滤池处理能力 40（否则清水池必然抽干）；日均 ≈ 滤池实际出力 ~32（否则常空/常溢）。
    // 基线 32 × (1±0.25) → 峰 40 / 谷 24；摆动比用户侧小（出厂干管经清水池+管网蓄水后更平坦）。
    expect(createPlantPhysics({ pvStartDaySec: 43200 }).read(DM)).toBe(40)
    expect(createPlantPhysics({ pvStartDaySec: 0 }).read(DM)).toBe(24)
    // 06:00 位于基线 32 处（sin 0）
    expect(createPlantPhysics({ pvStartDaySec: 21600 }).read(DM)).toBe(32)
  })

  it('质量平衡：从日峰起跑 10 分钟清水池不被抽干（峰 40 = 滤池清洁出力）', () => {
    const p = createPlantPhysics({ pvStartDaySec: 43200 })
    let min = 100
    for (let i = 0; i < 600; i++) { p.tick(1); min = Math.min(min, p.read('plant_clear.level')!) }
    expect(min).toBeGreaterThan(30) // 初值 50，峰段 10 分钟只轻微下降
  })

  it('压力与速度同向（手动速度直通）：60% → 2.4 bar、100% → 4.0 bar', () => {
    const p = createPlantPhysics({ pvStartDaySec: 0 })
    p.applyWrite(S, 60)
    p.tick(1)
    expect(p.read(S)).toBe(60)
    expect(p.read(P)!).toBeCloseTo(2.4, 2)
    p.applyWrite(S, 100)
    p.tick(1)
    expect(p.read(P)!).toBeCloseTo(4.0, 2)
  })

  it('供不应求时压力跌：同样 20% 速度，正午（需求 40）压力低于夜间（需求 24）', () => {
    const noon = createPlantPhysics({ pvStartDaySec: 43200 })
    const night = createPlantPhysics({ pvStartDaySec: 0 })
    for (const p of [noon, night]) { p.applyWrite(S, 20); p.tick(1) }
    expect(noon.read(P)!).toBeLessThan(night.read(P)!)
    expect(noon.read(P)!).toBeGreaterThan(0)
    // 缺口压降项确实参与：20% 能力=20 LPM。正午（40）缺 20 → 0.8−0.24=0.56；
    // 夜间（24）缺 4 → 0.8−0.048≈0.75（仍低于满速 0.8，但明显高于正午）
    expect(noon.read(P)!).toBeCloseTo(0.8 - 0.012 * (40 - 20), 2)
    expect(night.read(P)!).toBeCloseTo(0.8 - 0.012 * (24 - 20), 2)
  })

  it('功率 ∝ speed³（相似律）：50% → 0.69 kW、100% → 5.5 kW，比值 ≈ 8', () => {
    const p = createPlantPhysics({ pvStartDaySec: 0 })
    p.applyWrite(S, 50)
    p.tick(1)
    const half = p.read('plant_supply.power_kw')!
    p.applyWrite(S, 100)
    p.tick(1)
    const full = p.read('plant_supply.power_kw')!
    expect(half).toBeCloseTo(5.5 * 0.125, 2)
    expect(full).toBeCloseTo(5.5, 2)
    expect(full / half).toBeCloseTo(8, 1)
  })

  it('当日电量积分、跨零点归零（与光伏同一天时钟）', () => {
    const p = createPlantPhysics({ pvStartDaySec: 86000 }) // 23:53:20，400 s 后跨零点
    p.applyWrite(S, 80)
    for (let i = 0; i < 70; i++) p.tick(5) // 350 s：仍在当日
    const before = p.read('plant_supply.energy_kwh')!
    expect(before).toBeGreaterThan(0.2)
    for (let i = 0; i < 30; i++) p.tick(5) // 再 150 s：跨零点后重新累积
    expect(p.read('plant_supply.energy_kwh')!).toBeLessThan(0.1)
  })

  it('auto PI 恒压：不写命令 → 速度升到 ~87.5%、压力收敛到设定 3.5 bar；写速度进手动、写设定回自动', () => {
    const p = createPlantPhysics({ pvStartDaySec: 0 })
    expect(p.read('plant_supply.mode')).toBe(0)
    for (let i = 0; i < 600; i++) p.tick(1)
    expect(p.read(P)!).toBeCloseTo(3.5, 0)
    expect(Math.abs(p.read(P)! - 3.5)).toBeLessThan(0.15)
    expect(p.read(S)!).toBeGreaterThan(84)
    expect(p.read(S)!).toBeLessThan(92)
    p.applyWrite(S, 60) // 写速度 = 手动
    expect(p.read('plant_supply.mode')).toBe(1)
    p.tick(1)
    expect(p.read(S)).toBe(60)
    p.applyWrite(SP, 3.5) // 写设定 = 回自动（积分清零）
    expect(p.read('plant_supply.mode')).toBe(0)
    p.tick(1)
    expect(p.read(S)!).toBeGreaterThan(60)
  })

  it('设定值夹 0–6 bar；速度夹 0–100%', () => {
    const p = createPlantPhysics({ pvStartDaySec: 0 })
    p.applyWrite(SP, 99)
    expect(p.read(SP)).toBe(6)
    p.applyWrite(S, -20)
    expect(p.read(S)).toBe(0)
    p.applyWrite(S, 150)
    expect(p.read(S)).toBe(100)
  })
})

describe('净水线：真实联锁（加药无水流保护 / 清水池干转保护 / 余氯上限可达）', () => {
  const FF = 'plant_filter.flow'
  const CL = 'plant_clear.chlorine'
  const CLV = 'plant_clear.level'
  const SF = 'plant_supply.flow'
  const SP = 'plant_supply.pressure'
  const DS = 'plant_dose.dose_speed'

  it('加药无水流联锁：反洗（滤池出水 0）时余氯只衰减、不被推高', () => {
    const p = createPlantPhysics({ pvStartDaySec: 0 })
    for (let i = 0; i < 300; i++) p.tick(1) // 稳态（默认加药 50%）
    const base = p.read(CL)!
    expect(base).toBeGreaterThan(0.2)
    p.applyWrite('plant_filter.backwash', 1) // 反洗：滤池出水归零
    p.tick(1)
    expect(p.read(FF)).toBe(0)
    for (let i = 0; i < 120; i++) p.tick(1)
    // 联锁生效：Cin=0 → 余氯单调下降，绝不冲高（旧"投进无流管路"写法会把它推到数 mg/L）
    expect(p.read(CL)!).toBeLessThan(base)
    expect(p.read(CL)!).toBeGreaterThanOrEqual(0)
  })

  it('清水池干转保护：池子见底时供水被切断（滤池堵了没人反洗的真实后果）', () => {
    const p = createPlantPhysics({ pvStartDaySec: 43200 }) // 正午峰
    let everDry = false
    let guardEngaged = false
    let minLevel = 100
    for (let i = 0; i < 40000; i++) {
      p.tick(1)
      const lv = p.read(CLV)!
      minLevel = Math.min(minLevel, lv)
      const flow = p.read(SF)!
      const press = p.read(SP)!
      if (lv <= 0.6) everDry = true
      // 保护介入的证据：低液位时供水流量为 0 且压力为 0（流量与压力成对出现）
      if (lv <= 0.6 && flow === 0 && press === 0) guardEngaged = true
    }
    // 液位永不越界（clamp 生效）
    expect(minLevel).toBeGreaterThanOrEqual(0)
    if (everDry) {
      // 抽干后保护必须介入过（见底—回蓄—再供会快速振荡，故按窗口取证而非单点）
      expect(guardEngaged, '液位已到 0.6% 以下却从未切断供水（干转保护失效）').toBe(true)
    } else {
      // 没跑干说明水量平衡成立——此时供水压力必须始终 > 0
      expect(p.read(SP)!).toBeGreaterThan(0)
    }
  })

  it('余氯上限可达：加药 100% + 滤池堵塞 → C_ss ≥ 1.0（chlorine.hi 不是死规则）', () => {
    const p = createPlantPhysics({ pvStartDaySec: 0 })
    p.applyWrite(DS, 100)
    // 堵滤池：不反洗，让 dp 升到上限（出水降到 24 LPM）
    for (let i = 0; i < 1200; i++) p.tick(1)
    const cin = 40 / Math.max(p.read(FF)!, 1) // 40 mg/min ÷ 出水
    const css = cin / (1 + 0.17) // C_ss = Cin/(1+kτ)，kτ≈0.17
    expect(css).toBeGreaterThanOrEqual(1.0)
    // 实测余氯应朝着这个稳态走（给足滞后时间）
    for (let i = 0; i < 600; i++) p.tick(1)
    expect(p.read(CL)!).toBeGreaterThan(0.9)
  })
})

describe('净水线：进水泵能耗（P-101 power/energy）', () => {
  it('运行时 2.2 kW、停时 0；当日电量只累计运行段', () => {
    const p = createPlantPhysics({ pvStartDaySec: 0 })
    p.applyWrite('plant_pump.pump_run', 1)
    expect(p.read('plant_pump.power_kw')).toBe(2.2)
    for (let i = 0; i < 60; i++) p.tick(1)
    const e1 = p.read('plant_pump.energy_kwh')!
    expect(e1).toBeCloseTo((2.2 * 60) / 3600, 2)
    p.applyWrite('plant_pump.pump_run', 0)
    p.tick(1)
    expect(p.read('plant_pump.power_kw')).toBe(0)
    const e2 = p.read('plant_pump.energy_kwh')!
    for (let i = 0; i < 60; i++) p.tick(1)
    expect(p.read('plant_pump.energy_kwh')).toBe(e2) // 停机不增量
  })
})

describe('净水线：确定性 / reset / 字段面', () => {
  it('同初态同 dt 序列 → 同 dp/余氯/压力轨迹', () => {
    const mk = (): PlantPhysics => createPlantPhysics({ pvStartDaySec: 36000 })
    const a = mk()
    const b = mk()
    for (let i = 0; i < 120; i++) { a.tick(1); b.tick(1) }
    for (const f of ['plant_filter.dp', 'plant_filter.flow', 'plant_clear.chlorine', 'plant_clear.level',
      'plant_supply.pressure', 'plant_supply.flow', 'plant_supply.speed']) {
      expect(b.read(f), f).toEqual(a.read(f))
    }
  })

  it('reset 回净水线初态（dp 15 / 余氯 0.4 / 加药 50 / 供水 auto 80% / 电量 0）', () => {
    const p = createPlantPhysics({ pvStartDaySec: 0 })
    p.applyWrite('plant_filter.backwash', 1)
    p.applyWrite('plant_dose.dose_speed', 90)
    p.applyWrite('plant_supply.speed', 30)
    for (let i = 0; i < 120; i++) p.tick(1)
    p.reset()
    expect(p.read('plant_filter.dp')).toBe(15)
    expect(p.read('plant_filter.flow')).toBe(40)
    expect(p.read('plant_filter.backwash')).toBe(0)
    expect(p.read('plant_filter.throughput_kl')).toBe(0)
    expect(p.read('plant_clear.level')).toBe(50)
    expect(p.read('plant_clear.chlorine')).toBe(0.4)
    expect(p.read('plant_dose.dose_speed')).toBe(50)
    expect(p.read('plant_supply.speed')).toBe(80)
    expect(p.read('plant_supply.mode')).toBe(0)
    expect(p.read('plant_supply.energy_kwh')).toBe(0)
    expect(p.read('plant_pump.energy_kwh')).toBe(0)
  })

  it('新字段也可经 realtime 绑定读出（modeledFields 优先）；可写位全在目录里', () => {
    const p = createPlantPhysics({ pvStartDaySec: 0 })
    bindPlantPhysics(p)
    try {
      expect(valueAt('plant_filter.dp', 0)).toBe(15)
      expect(valueAt('plant_clear.chlorine', 0)).toBe(0.4)
      expect(valueAt('plant_supply.pressure', 0)).toBe(3.2)
      expect(isWritableField('plant_filter.backwash')).toBe(true)
      expect(isWritableField('plant_dose.dose_speed')).toBe(true)
      expect(isWritableField('plant_supply.speed')).toBe(true)
      expect(isWritableField('plant_supply.setpoint')).toBe(true)
    } finally {
      bindPlantPhysics(null)
    }
  })
})

