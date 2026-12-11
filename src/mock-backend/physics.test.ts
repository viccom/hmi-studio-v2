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
        if (i === 10) p.applyWrite('plant.setpoint', 65)
        if (i === 20) p.applyWrite('plant.pump_run', 1)
        out.push([p.read('plant.level')!, p.read('plant.flow')!, p.read('plant.pump_run')!])
      }
      return out
    }
    expect(track(b)).toEqual(track(a))
  })

  it('reset() 回到固定初态（水位 50 / 流量 0 / 泵停 / 设定 50）', () => {
    const p = createPlantPhysics()
    p.applyWrite('plant.pump_run', 1)
    run(p, 60)
    p.reset()
    expect(p.read('plant.level')).toBe(50)
    expect(p.read('plant.flow')).toBe(0)
    expect(p.read('plant.pump_run')).toBe(0)
    expect(p.read('plant.setpoint')).toBe(50)
  })
})

describe('物理模型：泵（布尔执行器 → 流量爬坡）', () => {
  it('泵开 → 流量爬升（方向与幅度范围），水位积分上升', () => {
    const p = createPlantPhysics()
    expect(p.applyWrite('plant.pump_run', 1)).toBe(true)
    let prevFlow = p.read('plant.flow')!
    let rose = false
    for (let i = 0; i < 40; i++) {
      p.tick(0.5)
      const f = p.read('plant.flow')!
      expect(f).toBeGreaterThanOrEqual(prevFlow) // 爬坡不回抖
      prevFlow = f
      if (f > 60) rose = true
    }
    expect(rose).toBe(true) // 20 s 内爬过 60 LPM（满流量 120 的半程）
    expect(p.read('plant.pump_run')).toBe(1)
    // 满流量 120 > 恒定外排 40 → 净流入 → 水位从 50 上升（幅度范围：20 s 净 0.167%/s 量级）
    expect(p.read('plant.level')!).toBeGreaterThan(51)
    expect(p.read('plant.level')!).toBeLessThanOrEqual(100)
  })

  it('泵关 → 流量衰减、水位下降（外排持续）', () => {
    const p = createPlantPhysics()
    p.applyWrite('plant.pump_run', 1)
    run(p, 60) // 先拉起流量与水位
    p.applyWrite('plant.pump_run', 0)
    const levelAtStop = p.read('plant.level')!
    let prevFlow = p.read('plant.flow')!
    for (let i = 0; i < 40; i++) {
      p.tick(0.5)
      const f = p.read('plant.flow')!
      expect(f).toBeLessThanOrEqual(prevFlow)
      prevFlow = f
    }
    expect(p.read('plant.level')!).toBeLessThan(levelAtStop)
  })

  it('水位夹紧在 0–100（长时间单向积分不越界）', () => {
    const p = createPlantPhysics()
    p.applyWrite('plant.pump_run', 1)
    run(p, 2000)
    expect(p.read('plant.level')).toBeLessThanOrEqual(100)
    p.applyWrite('plant.pump_run', 0)
    run(p, 4000)
    expect(p.read('plant.level')).toBeGreaterThanOrEqual(0)
  })
})

describe('物理模型：PID（auto 调泵维持设定水位）', () => {
  it('auto + setpoint=70 → 水位向设定回归并趋稳在设定附近', () => {
    const p = createPlantPhysics() // 初态 auto、水位 50、设定 50
    p.applyWrite('plant.setpoint', 70)
    run(p, 240) // 120 s：从 50 向 70 爬（0.167%/s 量级 → 到位附近）
    const mid = p.read('plant.level')!
    expect(mid).toBeGreaterThan(60)
    expect(mid).toBeLessThan(90)
    run(p, 240) // 再 120 s：趋稳带——围绕 70 的 ±6%（PID 有小超调后收敛）
    const settled = p.read('plant.level')!
    expect(settled).toBeGreaterThanOrEqual(64)
    expect(settled).toBeLessThanOrEqual(76)
  })

  it('auto 初态（不写任何命令）水位守在初设 50 附近（±3% 带）', () => {
    const p = createPlantPhysics()
    run(p, 600) // 300 s 稳态运行
    const v = p.read('plant.level')!
    expect(v).toBeGreaterThanOrEqual(47)
    expect(v).toBeLessThanOrEqual(53)
  })
})

describe('物理模型：字段面', () => {
  it('modeledFields 恰为四个 plant 字段；未建模字段 read 返回 undefined', () => {
    const p = createPlantPhysics()
    expect(p.modeledFields()).toEqual(['plant.level', 'plant.flow', 'plant.pump_run', 'plant.setpoint'])
    expect(p.read('dev_pt1.level')).toBeUndefined()
    expect(p.read('plant.oops')).toBeUndefined()
  })

  it('applyWrite 未知字段返回 false；setpoint 写入夹在 0–100', () => {
    const p = createPlantPhysics()
    expect(p.applyWrite('dev_pt1.level', 80)).toBe(false)
    expect(p.applyWrite('plant.setpoint', 250)).toBe(true)
    expect(p.read('plant.setpoint')).toBe(100)
    p.applyWrite('plant.setpoint', -5)
    expect(p.read('plant.setpoint')).toBe(0)
  })

  it('setpoint 写入切回 auto（手动开泵后：设定 100 → 泵位恒 1；设定 0 → 泵位恒 0）', () => {
    const p = createPlantPhysics()
    p.applyWrite('plant.pump_run', 1)
    run(p, 20) // 手动中：泵位恒 1
    expect(p.read('plant.pump_run')).toBe(1)
    p.applyWrite('plant.setpoint', 100) // 回 auto：偏差饱和 → 占空比 1 → 泵位恒 1
    run(p, 60)
    expect(p.read('plant.pump_run')).toBe(1)
    p.applyWrite('plant.setpoint', 0) // 偏差恒负 → 占空比 0 → 泵位恒 0（水位向外排衰减）
    run(p, 60)
    expect(p.read('plant.pump_run')).toBe(0)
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
      expect(valueAt('plant.level', 9999)).toBe(50)
      // 命令：at = now+500 → 未到生效时刻不落模型；到点后落模型（500ms 生效语义保留）
      applyCommand('plant.pump_run', 1, Date.now())
      expect(valueAt('plant.pump_run', 0)).toBe(0)
      processDueCommands(Date.now() + 501)
      expect(valueAt('plant.pump_run', 0)).toBe(1)
      expect(isWritableField('plant.pump_run')).toBe(true)
      expect(isWritableField('plant.setpoint')).toBe(true)
      expect(isWritableField('plant.level')).toBe(false)
    } finally {
      bindPlantPhysics(null)
    }
  })

  it('未绑定时 plant 数值字段回退目录曲线（不崩、返回数值）；绑定后与目录曲线不同源', () => {
    // 无绑定：走通用正弦（有数值即可，具体形态不是本契约重点）
    const unbound = valueAt('plant.level', 100)
    expect(unbound).not.toBeNull()
    const p = createPlantPhysics()
    p.applyWrite('plant.pump_run', 1)
    for (let i = 0; i < 30; i++) p.tick(0.5)
    bindPlantPhysics(p)
    try {
      expect(valueAt('plant.level', 100)).not.toBe(unbound)
    } finally {
      bindPlantPhysics(null)
    }
  })
})
