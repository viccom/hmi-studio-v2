// 仿真曲线契约（src/mock-backend/realtime.ts）：确定性 + 演示剧本的可见区间。
// 冻结的不变量：
// 1. valueAt 对同一 (field, t) 恒等（无随机）——e2e 与 history 回放都靠它；
// 2. 吸水罐液位是演示剧本：4 分钟周期内在 8–92% 之间往复（2D 液柱与 3D 罐体液面都要看得见升降）；
// 3. 命令位优先于曲线：applyCommand 生效后 valueAt 返回命令值（bool 位同样适用）。
import { describe, it, expect } from 'vitest'
import { valueAt, applyCommand } from './realtime'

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
