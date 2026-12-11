// 仿真曲线契约（src/mock-backend/realtime.ts）：确定性 + 演示剧本的可见区间。
// 冻结的不变量：
// 1. valueAt 对同一 (field, t) 恒等（无随机）——e2e 与 history 回放都靠它；
// 2. 吸水罐液位是演示剧本：4 分钟周期内在 8–92% 之间往复（2D 液柱与 3D 罐体液面都要看得见升降）；
// 3. 命令位优先于曲线：applyCommand 生效后 valueAt 返回命令值（bool 位同样适用）。
import { describe, it, expect } from 'vitest'
import { valueAt, applyCommand, AlarmEngine, PLANT_ALARM_RULES } from './realtime'

describe('仿真曲线：确定性', () => {
  it('同一时刻同一字段取值恒等', () => {
    for (const f of ['dev_pt1.level', 'dev_wm1.flow_rate', 'dev_em1.load_status']) {
      expect(valueAt(f, 12_345)).toBe(valueAt(f, 12_345))
    }
  })

  it('未知字段返回 null（不伪造点位）', () => {
    expect(valueAt('dev_none.level', 1)).toBeNull()
  })
})

describe('吸水罐液位演示剧本（8–92% 往复）', () => {
  const levelAt = (t: number): number => Number(valueAt('dev_pt1.level', t))

  it('一个周期内出现接近下限（≤12）与接近上限（≥88）的采样', () => {
    let lo = 100
    let hi = 0
    for (let t = 0; t <= 240; t += 2) {
      const v = levelAt(t)
      lo = Math.min(lo, v)
      hi = Math.max(hi, v)
    }
    expect(lo).toBeLessThanOrEqual(12)
    expect(hi).toBeGreaterThanOrEqual(88)
  })

  it('始终落在 0–100 的量程内（不会越界被 clamp 截平）', () => {
    for (let t = 0; t <= 240; t += 1) {
      const v = levelAt(t)
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThanOrEqual(100)
    }
  })
})

// 布尔"投运位"的初值语义（2026-12-08 按注释意图统一）：默认投运=1，停役/报警类默认 0。
// 起因：白名单原先写了 breaker_status/load_status/valve_open/fan_status，漏了 valve_status，
// 而注释写的是"阀门"——水表/燃气表的阀门位因此恒 0（运行页恒显"停止/关"）。
describe('布尔投运位默认值', () => {
  const ON_FIELDS = [
    'dev_wm1.valve_status', 'dev_gm1.valve_status', 'dev_pt1.valve_open',
    'dev_em1.load_status', 'dev_em2.load_status', 'dev_em1.breaker_status',
    'dev_env1.fan_status',
  ]
  const OFF_FIELDS = [
    'dev_wm1.leak_alarm', 'dev_wm1.reverse_flow', 'dev_wm1.cover_tamper',
    'dev_em1.overload_alarm', 'rsiot.alarm_active',
  ]

  it('投运类点位默认 1（阀门/负荷/断路器/风机）', () => {
    for (const f of ON_FIELDS) expect(Number(valueAt(f, 37)), f).toBe(1)
  })

  it('报警/异常类点位默认 0', () => {
    for (const f of OFF_FIELDS) expect(Number(valueAt(f, 37)), f).toBe(0)
  })

  it('阀门位在整段时间里都是 1（不是只在某个时刻）', () => {
    for (const f of ['dev_wm1.valve_status', 'dev_gm1.valve_status']) {
      for (const t of [0, 60, 120, 200, 299]) expect(Number(valueAt(f, t)), `${f}@${t}`).toBe(1)
    }
  })
})

describe('命令位优先', () => {
  it('写命令并生效后，bool 控制位返回命令值（蝶阀 valve_status 可操作）', () => {
    applyCommand('dev_wm1.valve_status', 1, 0) // at=0 → 立即生效
    expect(Number(valueAt('dev_wm1.valve_status', 1))).toBe(1)
    applyCommand('dev_wm1.valve_status', 0, 0)
    expect(Number(valueAt('dev_wm1.valve_status', 1))).toBe(0)
  })
})

// ── Phase 2：AlarmEngine 通用阈值规则（进 tick 的模型量告警；既有剧本窗口不在此路径） ──
describe('AlarmEngine 阈值规则（连续 3 拍去抖、恢复自动清除）', () => {
  const mkEngine = (): AlarmEngine => {
    const e = new AlarmEngine()
    for (const r of PLANT_ALARM_RULES) e.addThresholdRule(r)
    return e
  }

  it('缺省规则就位：高/低液位 + 储能低电量三条，key 不与目录 LIMITS 后缀撞车', () => {
    expect(PLANT_ALARM_RULES.map((r) => r.key)).toEqual(['plant_tank.level.hi', 'plant_tank.level.lo', 'pv_model.soc.lo'])
    for (const r of PLANT_ALARM_RULES) {
      expect(['hh', 'h', 'l', 'll']).not.toContain(r.key.slice(r.key.lastIndexOf('.') + 1))
    }
  })

  it('连续 3 拍越限才 fire；第 1/2 拍不 fire（去抖）', () => {
    const e = mkEngine()
    const events: string[] = []
    e.onEvent((ev) => events.push(ev.action))
    const vals = new Map<string, number>([['plant_tank.level', 90]])
    const valueOf = (f: string): number | null => vals.get(f) ?? null
    e.tickRules(1000, valueOf)
    e.tickRules(1001, valueOf)
    expect(e.list().find((a) => a.key === 'plant_tank.level.hi')).toBeUndefined()
    e.tickRules(1002, valueOf)
    const hit = e.list().find((a) => a.key === 'plant_tank.level.hi')
    expect(hit).toBeDefined()
    expect(hit!.level).toBe('warn')
    expect(hit!.source).toBe('plant_tank.level')
    expect(events).toEqual(['fire'])
  })

  it('恢复清除带回差：回落到 84.5（阈值 85 − 回差 1 内）不清；回到 50 才清', () => {
    const e = mkEngine()
    const events: string[] = []
    e.onEvent((ev) => events.push(ev.action))
    const vals = new Map<string, number>([['plant_tank.level', 90]])
    const valueOf = (f: string): number | null => vals.get(f) ?? null
    for (let i = 0; i < 3; i++) e.tickRules(1000 + i, valueOf)
    expect(e.list().some((a) => a.key === 'plant_tank.level.hi')).toBe(true)
    vals.set('plant_tank.level', 84.5)
    e.tickRules(1010, valueOf)
    expect(e.list().some((a) => a.key === 'plant_tank.level.hi')).toBe(true)
    vals.set('plant_tank.level', 50)
    e.tickRules(1011, valueOf)
    expect(e.list().some((a) => a.key === 'plant_tank.level.hi')).toBe(false)
    expect(events).toEqual(['fire', 'clear'])
  })

  it('低液位 ≤15 与储能低电量 ≤15 同机制触发与清除', () => {
    const e = mkEngine()
    const vals = new Map<string, number>([['plant_tank.level', 10], ['pv_model.soc', 12]])
    const valueOf = (f: string): number | null => vals.get(f) ?? null
    for (let i = 0; i < 3; i++) e.tickRules(2000 + i, valueOf)
    expect(e.list().some((a) => a.key === 'plant_tank.level.lo')).toBe(true)
    expect(e.list().some((a) => a.key === 'pv_model.soc.lo')).toBe(true)
    vals.set('pv_model.soc', 60)
    e.tickRules(2010, valueOf)
    expect(e.list().some((a) => a.key === 'pv_model.soc.lo')).toBe(false)
    expect(e.list().some((a) => a.key === 'plant_tank.level.lo')).toBe(true)
  })

  it('取值缺失（null）不触发也不清除：活跃规则保持、去抖清零', () => {
    const e = mkEngine()
    const vals = new Map<string, number>([['plant_tank.level', 90]])
    const valueOf = (f: string): number | null => vals.get(f) ?? null
    for (let i = 0; i < 3; i++) e.tickRules(1000 + i, valueOf)
    expect(e.list().some((a) => a.key === 'plant_tank.level.hi')).toBe(true)
    vals.delete('plant_tank.level')
    e.tickRules(1010, valueOf)
    expect(e.list().some((a) => a.key === 'plant_tank.level.hi')).toBe(true) // 数据缺失 → 保持
    e.tickRules(1011, valueOf)
    e.tickRules(1012, valueOf)
    vals.set('plant_tank.level', 90)
    e.tickRules(1013, valueOf)
    expect(e.list().some((a) => a.key === 'plant_tank.level.hi')).toBe(true) // 恢复取值后仍活跃
    e.tickRules(1014, valueOf)
    e.tickRules(1015, valueOf)
    vals.set('plant_tank.level', 50) // 回差内 → 清除
    e.tickRules(1016, valueOf)
    expect(e.list().some((a) => a.key === 'plant_tank.level.hi')).toBe(false)
  })
})
