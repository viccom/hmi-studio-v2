// 仿真曲线契约（src/mock-backend/realtime.ts）：确定性 + 演示剧本的可见区间。
// 冻结的不变量：
// 1. valueAt 对同一 (field, t) 恒等（无随机）——e2e 与 history 回放都靠它；
// 2. 吸水罐液位是演示剧本：4 分钟周期内在 8–92% 之间往复（2D 液柱与 3D 罐体液面都要看得见升降）；
// 3. 命令位优先于曲线：applyCommand 生效后 valueAt 返回命令值（bool 位同样适用）。
import { describe, it, expect } from 'vitest'
import { valueAt, applyCommand, clearCommands, AlarmEngine, PLANT_ALARM_RULES } from './realtime'

describe('仿真曲线：确定性', () => {
  it('确定性 = 相位锁定：同一相位复现同值、半相位不同值（不是"同表达式自比"）', () => {
    // dev_pt1.level 的曲线周期 240s（8–92% 正弦）——t 与 t+240 必同值，t 与 t+120 必不同值。
    // 这两条一起钉住"确定性来自值=f(t) 的锁相"，而不是恒真自比。
    expect(valueAt('dev_pt1.level', 12_345)).toBe(valueAt('dev_pt1.level', 12_345 + 240))
    expect(valueAt('dev_pt1.level', 12_345)).not.toBe(valueAt('dev_pt1.level', 12_345 + 120))
    // 同一 t、不同字段不同值（曲线不是常量函数）
    const at = 12_345
    const vals = ['dev_pt1.level', 'dev_wm1.flow_rate', 'dev_em1.load_status'].map((f) => valueAt(f, at))
    expect(new Set(vals.map((v) => String(v))).size).toBeGreaterThan(1)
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

  it('history 回放：命令只在 t ≥ 生效时刻生效，不回写历史（R8）', () => {
    // 命令登记在"现在"（at = now + 500ms）
    const nowMs = Date.now()
    applyCommand('dev_em1.breaker_status', 0, nowMs)
    const atSec = (nowMs + 500) / 1000
    // 回放过去的时刻：应返回目录缺省（断路器投运位 = 1），而不是命令值 0
    expect(Number(valueAt('dev_em1.breaker_status', atSec - 3600))).toBe(1)
    // 回放生效之后的时刻：命令值 0 生效
    expect(Number(valueAt('dev_em1.breaker_status', atSec + 1))).toBe(0)
    clearCommands() // 不污染后续用例
    expect(Number(valueAt('dev_em1.breaker_status', 0))).toBe(1)
  })
})

// ── Phase 2：AlarmEngine 通用阈值规则（进 tick 的模型量告警；既有剧本窗口不在此路径） ──
// 去抖按**连续越限时长（秒）**而非拍数：拍数语义随 tick 节拍漂移（dev 1s/拍、e2e 0.5s/拍 →
// 同是"3 拍"实际是 3s 与 1.5s），且挡不住模型趋近设定时的一次性越线（实测 SP=84 越线 24s）。
// 时间窗缺省 30s：挡住 24s 的越线，真越限只晚 ~5s 报出（见 recheck：N=25 即可挡住，取 30 留余量）。
describe('AlarmEngine 阈值规则（连续越限时长去抖、恢复自动清除）', () => {
  /** 缺省去抖时长（秒）——与实现常量 DEBOUNCE_SEC 同值，测试用它推进时间 */
  const D = 30
  const mkEngine = (): AlarmEngine => {
    const e = new AlarmEngine()
    for (const r of PLANT_ALARM_RULES) e.addThresholdRule(r)
    return e
  }
  /** 从 t0 起每秒一拍，喂到**累计越限满 secs 秒**为止，返回下一个可用时刻。
   *  首拍 dt=0（建立时间基准，不计入时长），所以覆盖 secs 秒需要 secs+1 拍。 */
  const run = (e: AlarmEngine, t0: number, secs: number, valueOf: (f: string) => number | null): number => {
    for (let i = 0; i <= secs; i++) e.tickRules(t0 + i, valueOf)
    return t0 + secs + 1
  }
  /** 只喂 n 拍（不给首拍补偿）——用于"差一拍不触发"类断言 */
  const ticks = (e: AlarmEngine, t0: number, n: number, valueOf: (f: string) => number | null): number => {
    for (let i = 0; i < n; i++) e.tickRules(t0 + i, valueOf)
    return t0 + n
  }
  const hi = (e: AlarmEngine): boolean => e.list().some((a) => a.key === 'plant_tank.level.hi')
  const lo = (e: AlarmEngine): boolean => e.list().some((a) => a.key === 'plant_tank.level.lo')
  /** 只给液位点位喂值，其余规则取 null——Phase 3 新增规则（dp/余氯/压力）不参与这些液位用例，
   *  否则"所有字段同一个值"会被它们误触发（例如 90 同时越 dp≥70 与余氯≥1.0）。 */
  const onlyLevel = (v: number) => (f: string): number | null => (f === 'plant_tank.level' ? v : null)

  it('缺省规则就位：高/低液位 + 储能低电量 + 净水线四条，key 不与目录 LIMITS 后缀撞车', () => {
    expect(PLANT_ALARM_RULES.map((r) => r.key)).toEqual([
      'plant_tank.level.hi', 'plant_tank.level.lo', 'pv_model.soc.lo',
      'plant_filter.dp.hi', 'plant_clear.chlorine.lo', 'plant_clear.chlorine.hi', 'plant_supply.pressure.lo',
    ])
    for (const r of PLANT_ALARM_RULES) {
      expect(['hh', 'h', 'l', 'll']).not.toContain(r.key.slice(r.key.lastIndexOf('.') + 1))
    }
  })

  it('阈值与算子钉死：hi = level >= 85，lo = level <= 15，soc = <= 15（不是别的数、不是严格不等）', () => {
    const byKey = Object.fromEntries(PLANT_ALARM_RULES.map((r) => [r.key, r]))
    expect(byKey['plant_tank.level.hi']).toMatchObject({ field: 'plant_tank.level', op: '>=', threshold: 85, level: 'warn' })
    expect(byKey['plant_tank.level.lo']).toMatchObject({ field: 'plant_tank.level', op: '<=', threshold: 15, level: 'warn' })
    expect(byKey['pv_model.soc.lo']).toMatchObject({ field: 'pv_model.soc', op: '<=', threshold: 15, level: 'warn' })
    // Phase 3 净水线：压差高 / 余氯双侧 / 供水压力低（阈值与算子按现场设定钉死）
    expect(byKey['plant_filter.dp.hi']).toMatchObject({ field: 'plant_filter.dp', op: '>=', threshold: 70, level: 'warn' })
    expect(byKey['plant_clear.chlorine.lo']).toMatchObject({ field: 'plant_clear.chlorine', op: '<=', threshold: 0.2, level: 'warn' })
    expect(byKey['plant_clear.chlorine.hi']).toMatchObject({ field: 'plant_clear.chlorine', op: '>=', threshold: 1.0, level: 'warn' })
    expect(byKey['plant_supply.pressure.lo']).toMatchObject({ field: 'plant_supply.pressure', op: '<=', threshold: 2.0, level: 'warn' })
  })

  it('阈值是边界值本身：恰好 85 触发 hi、恰好 15 触发 lo（>= / <= 而非 > / <）', () => {
    const e = mkEngine()
    run(e, 1000, D, () => null) // 先空跑建立时间基线
    const vals = new Map<string, number>([['plant_tank.level', 85]])
    run(e, 2000, D, (f) => vals.get(f) ?? null)
    expect(hi(e)).toBe(true)
    vals.set('plant_tank.level', 15)
    run(e, 3000, D + 2, (f) => vals.get(f) ?? null) // +2：跨过 hi 的回差清除
    expect(lo(e)).toBe(true)
  })

  it('差 0.01 不触发：84.99 不报 hi、15.01 不报 lo（阈值没被悄悄放宽）', () => {
    const e = mkEngine()
    const vals = new Map<string, number>([['plant_tank.level', 84.99]])
    run(e, 1000, D + 60, (f) => vals.get(f) ?? null)
    expect(hi(e)).toBe(false)
    vals.set('plant_tank.level', 15.01)
    run(e, 2000, D + 60, (f) => vals.get(f) ?? null)
    expect(lo(e)).toBe(false)
  })

  it('累计越限满去抖时长才 fire；差 1 秒不 fire（按秒计，不按拍数）', () => {
    const e = mkEngine()
    const events: string[] = []
    e.onEvent((ev) => events.push(ev.action))
    const vals = new Map<string, number>([['plant_tank.level', 90]])
    const valueOf = (f: string): number | null => vals.get(f) ?? null
    // 首拍 dt=0 建基准；D 拍只累计 D-1 秒 → 不 fire
    let t = ticks(e, 1000, D, valueOf)
    expect(hi(e)).toBe(false)
    e.tickRules(t, valueOf) // 第 D+1 拍：累计满 D 秒
    const hit = e.list().find((a) => a.key === 'plant_tank.level.hi')
    expect(hit).toBeDefined()
    expect(hit!.level).toBe('warn')
    expect(hit!.source).toBe('plant_tank.level')
    expect(events).toEqual(['fire'])
  })

  it('同一时刻重复 tick 不累计时长（时长按 tSec 推进，不按调用次数）', () => {
    const e = mkEngine()
    const vals = new Map<string, number>([['plant_tank.level', 90]])
    const valueOf = (f: string): number | null => vals.get(f) ?? null
    for (let i = 0; i < 200; i++) e.tickRules(1000, valueOf) // 200 次同刻调用
    expect(hi(e)).toBe(false)
  })

  it('节拍无关：每秒 1 拍与每秒 2 拍，满 30s 都恰好 fire（dev 与 e2e 语义一致）', () => {
    const slow = mkEngine(), fast = mkEngine()
    const valueOf = (): number => 90
    for (let i = 0; i <= D; i++) slow.tickRules(1000 + i, valueOf) // 慢拍：D+1 拍覆盖 D 秒
    for (let i = 0; i <= D * 2; i++) fast.tickRules(1000 + i / 2, valueOf) // 快拍：2D+1 拍覆盖 D 秒
    expect(hi(slow)).toBe(true)
    expect(hi(fast)).toBe(true)
  })

  it('快节拍不提前报：每秒 2 拍喂 29.5s（60 拍）仍不 fire', () => {
    const fast = mkEngine()
    const valueOf = (): number => 90
    for (let i = 0; i < 60; i++) fast.tickRules(1000 + i / 2, valueOf)
    expect(hi(fast)).toBe(false) // 旧"3 拍"语义下这里第 3 拍（1.5s）就报了
  })

  it('短促越线被挡住：越限 24s 后回落 → 不 fire（模型趋近设定时的一次性越线）', () => {
    const e = mkEngine()
    const events: string[] = []
    e.onEvent((ev) => events.push(ev.action))
    let level = 84
    run(e, 1000, 24, (f) => { level = 85.3; return f === 'plant_tank.level' ? level : null })
    expect(hi(e)).toBe(false)
    run(e, 1100, 60, onlyLevel(84))
    expect(hi(e)).toBe(false)
    expect(events).toEqual([])
  })

  it('抖动信号不漏报：越限/回落交替但累计越限占多数 → 仍 fire（M/N 窗口语义）', () => {
    const e = mkEngine()
    // 85.2 ↔ 84.9 交替：旧"连续 N 拍"实现永不 fire（每 2 拍被清零）；时间窗按**累计**越限时长计
    let t = 1000
    for (let i = 0; i < 120; i++) { const v = i % 2 === 0 ? 85.2 : 84.9; e.tickRules(t, () => v); t += 1 }
    expect(hi(e)).toBe(true)
  })

  it('恢复清除带回差：回落到 84.5（阈值 85 − 回差 1 内）不清；回到 83.9 才清', () => {
    const e = mkEngine()
    const events: string[] = []
    e.onEvent((ev) => events.push(ev.action))
    const vals = new Map<string, number>([['plant_tank.level', 90]])
    const valueOf = (f: string): number | null => vals.get(f) ?? null
    run(e, 1000, D, valueOf)
    expect(hi(e)).toBe(true)
    vals.set('plant_tank.level', 84.5)
    e.tickRules(1000 + D + 10, valueOf)
    expect(hi(e)).toBe(true)
    vals.set('plant_tank.level', 84) // 回差边界：恰好 84 仍不清（< 84 才清）
    e.tickRules(1000 + D + 11, valueOf)
    expect(hi(e)).toBe(true)
    vals.set('plant_tank.level', 83.9)
    e.tickRules(1000 + D + 12, valueOf)
    expect(hi(e)).toBe(false)
    expect(events).toEqual(['fire', 'clear'])
  })

  it('低液位与储能低电量同机制触发与清除', () => {
    const e = mkEngine()
    const vals = new Map<string, number>([['plant_tank.level', 10], ['pv_model.soc', 12]])
    const valueOf = (f: string): number | null => vals.get(f) ?? null
    run(e, 2000, D, valueOf)
    expect(lo(e)).toBe(true)
    expect(e.list().some((a) => a.key === 'pv_model.soc.lo')).toBe(true)
    vals.set('pv_model.soc', 60)
    e.tickRules(2000 + D + 10, valueOf)
    expect(e.list().some((a) => a.key === 'pv_model.soc.lo')).toBe(false)
    expect(lo(e)).toBe(true)
  })

  it('取值缺失（null）不触发也不清除：活跃规则保持、去抖时长清零', () => {
    const e = mkEngine()
    const vals = new Map<string, number>([['plant_tank.level', 90]])
    const valueOf = (f: string): number | null => vals.get(f) ?? null
    run(e, 1000, D, valueOf)
    expect(hi(e)).toBe(true)
    vals.delete('plant_tank.level')
    e.tickRules(1000 + D + 10, valueOf)
    expect(hi(e)).toBe(true) // 数据缺失 → 保持
    e.tickRules(1000 + D + 11, valueOf)
    vals.set('plant_tank.level', 90)
    e.tickRules(1000 + D + 12, valueOf)
    expect(hi(e)).toBe(true) // 恢复取值后仍活跃
    vals.set('plant_tank.level', 50)
    e.tickRules(1000 + D + 13, valueOf)
    expect(hi(e)).toBe(false)
  })

  it('未激活时数据缺失会清零去抖：越限 29s → 缺失 1 拍 → 再越限必须重新满 30s', () => {
    const e = mkEngine()
    // 前 30 拍（首拍 dt=0）累计 29s
    let t = ticks(e, 1000, 30, onlyLevel(90))
    expect(hi(e)).toBe(false)
    e.tickRules(t, () => null); t++ // 缺失一拍 → 累计清零（时间基准照常推进）
    // 再喂 29 拍：累计 29s（缺失后首拍 dt=1，不再是 0）→ 仍不 fire
    t = ticks(e, t, 29, onlyLevel(90))
    expect(hi(e)).toBe(false)
    // 第 30 拍累计满 30s → fire
    e.tickRules(t, onlyLevel(90))
    expect(hi(e)).toBe(true)
  })

  it('清除后去抖重新计：不带旧账，下次越限须重新满窗', () => {
    const e = mkEngine()
    run(e, 1000, D, onlyLevel(90))
    expect(hi(e)).toBe(true)
    e.tickRules(1000 + D + 50, onlyLevel(83.9)) // 回差外 → 清除
    expect(hi(e)).toBe(false)
    // 立刻再越限：若清除没重置累计，这一拍（dt 截 5s）就会带着旧账立即 fire
    e.tickRules(1000 + D + 51, onlyLevel(90))
    e.tickRules(1000 + D + 52, onlyLevel(90))
    expect(hi(e)).toBe(false)
  })

  it('长暂停不一次攒够窗口：越限中隔 100s 不评估，回来 dt 截到 5s', () => {
    const e = mkEngine()
    e.tickRules(1000, onlyLevel(90))
    e.tickRules(1100, onlyLevel(90)) // dt=100 → 截 5
    e.tickRules(1101, onlyLevel(90))
    expect(hi(e)).toBe(false) // 累计仅 6s
  })
})
