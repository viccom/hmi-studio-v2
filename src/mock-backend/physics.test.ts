// 因果工艺模型契约（src/mock-backend/physics.ts）：Phase 1 的水箱/泵/PID 三件。
// 冻结的不变量：
// 1. 确定性——固定初态、无 Math.random，同初态同命令序列同 dt 序列 → 同水位/流量序列；
// 2. 因果方向——泵开 → 流量向满流量爬坡 → 水位按 (inflow-outflow) 积分上升；泵关 → 流量衰减 → 水位下降；
// 3. PID 回归——auto 模式写 setpoint 后水位向设定值回归并趋稳（带回差地"维持"，不钉绝对值）；
// 4. 量程夹紧——水位永远落在 0–100；
// 5. 未建模字段 read 返回 undefined（不伪造）。
import { describe, it, expect } from 'vitest'
import { createPlantPhysics, type PlantPhysics } from './physics'
import { valueAt, applyCommand, bindPlantPhysics, processDueCommands, isWritableField } from './realtime'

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
  it('modeledFields 恰为四个字段（两个 devid：plant_tank 两点 / plant_pump 两点）；未建模字段 read 返回 undefined', () => {
    const p = createPlantPhysics()
    expect(p.modeledFields()).toEqual(['plant_tank.level', 'plant_pump.flow', 'plant_pump.pump_run', 'plant_tank.setpoint'])
    expect(p.read('dev_pt1.level')).toBeUndefined()
    expect(p.read('plant_tank.oops')).toBeUndefined()
    expect(p.read('plant.oops')).toBeUndefined()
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
    bindPlantPhysics(p)
    try {
      // 未建模前缀不受影响：dev_pt1.level 仍走原曲线（同 t 同值、与绑定无关）
      expect(valueAt('dev_pt1.level', 1234)).toBe(valueAt('dev_pt1.level', 1234))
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
