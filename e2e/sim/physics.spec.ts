import { test, expect } from '@playwright/test'
import { loginSim, simApi, resetSimPhysics, type SimApi } from './helpers'

/**
 * 因果工艺模型 e2e（mock-backend 物理引擎 Phase 1，physics.ts）：
 * 登录 → POST /api/v1/command/send 写 plant_pump.pump_run / plant_tank.setpoint →
 * 轮询 /api/v1/sim/field 断言 plant_pump.flow / plant_tank.level 的**因果响应**。
 *
 * 只断言变化方向与幅度范围，不钉绝对值——模型是有状态积分（命令 → 流量爬坡 → 水位响应），
 * 绝对值随时钟漂移。模型节奏（physics.ts 缺省）：满流量 120 LPM、外排 40、爬坡 tau 3 s、
 * 1% 水位 8 L → 满泵净升 ~0.167%/s、纯外排降 ~0.083%/s。
 * 链路时延：命令 ack 300ms + 生效 500ms + SSE 拍 500ms（e2e SIM_INTERVAL=500）。
 *
 * **隔离纪律（2026-12 审查后加）**：因果模型有状态、所有 e2e:sim 用例共享同一服务进程与实例，
 * 用例间**不得依赖执行顺序**。每个用例前 `resetSimPhysics`（起点确定）、`afterEach` 再 reset 一次
 * （断言抛出也不留脏状态——收尾不能靠用例末行）。阈值告警的「升→报→降→清」合并成单条自足用例：
 * 拆成两条时会变成"前一条留下越线状态、后一条才能验证清除"，reset 之后后者会假绿。
 *
 * **一个 devid = 一个物理对象**：水箱与泵是两个设备（plant_tank / plant_pump），
 * 字段名前缀随之拆分——写命令要指对 devid（否则 404：instance not running）。
 */

/** 读某 plant 字段当前值；失败返回 null（交给 expect.poll 重试） */
async function field(api: SimApi, name: string): Promise<number | null> {
  const r = await api.get(`/api/v1/sim/field?field=${name}`)
  if (!r.ok()) return null
  const v = (await r.json() as { value: unknown }).value
  return typeof v === 'number' ? v : null
}

/** 下发一条 plant 命令（走真实 command/send 链路：ack 剧本 + 500ms 生效） */
async function sendCmd(api: SimApi, devid: string, tag: string, value: number): Promise<void> {
  const r = await api.post('/api/v1/command/send', {
    instance: 'sim-collector-1', devid, cmd: 'write',
    data: JSON.stringify({ tag, value }),
  })
  expect(r.status()).toBe(200)
  expect((await r.json() as { status: string }).status).toBe('ok')
}

test.describe('因果工艺模型（水箱/泵/PID）', () => {
  test.beforeEach(async ({ page }) => { await resetSimPhysics(page) })
  test.afterEach(async ({ page }) => { await resetSimPhysics(page) })

  test('目录门禁：plant_tank.level 非可写位 → 422', async ({ page }) => {
    await loginSim(page)
    const api = await simApi(page)
    const r = await api.post('/api/v1/command/send', {
      instance: 'sim-collector-1', devid: 'plant_tank', cmd: 'write',
      data: JSON.stringify({ tag: 'level', value: 80 }),
    })
    expect(r.status()).toBe(422)
  })

  test('auto PID：写 setpoint=70 → 泵位投入、水位向设定方向回归', async ({ page }) => {
    await loginSim(page)
    const api = await simApi(page)
    // reset 保证起点 = 模型初态（level 50 / setpoint 50 / auto）——不再依赖前序用例
    const l0 = await field(api, 'plant_tank.level')
    expect(l0).not.toBeNull()
    expect(l0!).toBeGreaterThan(45)
    expect(l0!).toBeLessThan(55)

    await sendCmd(api, 'plant_tank', 'setpoint', 70)

    // 因果链第一环：PID 偏差饱和 → 占空比 1 → 泵位为 1（生效后一两拍内）
    await expect.poll(async () => await field(api, 'plant_pump.pump_run'), { timeout: 10_000 }).toBe(1)
    // 第二环：流量爬坡方向向上、不超目录量程（120 满流量 + 余量）
    const flow = await field(api, 'plant_pump.flow')
    expect(flow).not.toBeNull()
    await expect.poll(async () => await field(api, 'plant_pump.flow'), { timeout: 30_000 })
      .toBeGreaterThan(60)
    // 第三环：水位被 (inflow-outflow) 推着向 70 回归——升幅 ≥2% 且不冲出量程上半段
    await expect.poll(async () => await field(api, 'plant_tank.level'), { timeout: 60_000 })
      .toBeGreaterThan(l0! + 2)
    const l1 = await field(api, 'plant_tank.level')
    expect(l1!).toBeLessThan(90)
  })

  test('手动泵：写 pump_run=1 → 流量爬到高位、水位上升；写 0 → 流量衰减、水位回落', async ({ page }) => {
    await loginSim(page)
    const api = await simApi(page)
    // 起点由 reset 保证（level 50 / auto）；不用再手工压 setpoint
    const l1 = await field(api, 'plant_tank.level')
    expect(l1).not.toBeNull()
    await sendCmd(api, 'plant_pump', 'pump_run', 1)
    // 手动直通：泵位立即跟随（写入即反馈）
    await expect.poll(async () => await field(api, 'plant_pump.pump_run'), { timeout: 10_000 }).toBe(1)
    // 流量爬坡：满流量 120、tau 3s → 生效后 ~10s 内过 90；量程上限 150 兜底
    await expect.poll(async () => await field(api, 'plant_pump.flow'), { timeout: 30_000 })
      .toBeGreaterThan(90)
    const flowHi = await field(api, 'plant_pump.flow')
    expect(flowHi!).toBeLessThan(150)
    // 水位被净流入顶着上升（≥0.5% 即可见，不钉绝对值）
    await expect.poll(async () => await field(api, 'plant_tank.level'), { timeout: 45_000 })
      .toBeGreaterThan(l1! + 0.5)

    await sendCmd(api, 'plant_pump', 'pump_run', 0)
    // 泵位立断、流量按惯性衰减到 ≈0（外排 40 以下），水位转为下降
    await expect.poll(async () => await field(api, 'plant_pump.pump_run'), { timeout: 10_000 }).toBe(0)
    await expect.poll(async () => await field(api, 'plant_pump.flow'), { timeout: 30_000 })
      .toBeLessThan(10)
    const l2 = await field(api, 'plant_tank.level')
    expect(l2).not.toBeNull()
    await expect.poll(async () => await field(api, 'plant_tank.level'), { timeout: 45_000 })
      .toBeLessThan(l2!)
  })
})

/**
 * 阈值告警进 tick（Phase 2，PLANT_ALARM_RULES + AlarmEngine.tickRules）：
 * 写 setpoint=95 把液位从 ~50 拉过 85 → `plant_tank.level.hi` 告警出现；回 setpoint=50 →
 * 泵停、液位跌出回差（<84）→ 告警自动清除。断言告警 key 存在性，不钉文案全字。
 *
 * **单条自足用例**（2026-12 审查后合并）：物理节奏决定耗时（满泵净升 ~0.167%/s → ~3.5 min 到 85，
 * 去抖累计 30s 才报；纯外排降 ~0.083%/s → 跌出回差 ~20s）。合并原因：拆成「fire」「clear」两条时，
 * clear 用例必须依赖前一条留下的越线状态——加了 reset 隔离后它会在"本来无告警"上空转通过（假绿）。
 */
test.describe('阈值告警进 tick（plant_tank.level.hi）', () => {
  test.beforeEach(async ({ page }) => { await resetSimPhysics(page) })
  test.afterEach(async ({ page }) => { await resetSimPhysics(page) })

  test('setpoint=95 → 液位越 85 → 告警出现；回 setpoint=50 → 跌出回差 → 自动清除', async ({ page }) => {
    test.setTimeout(480_000)
    await loginSim(page)
    const api = await simApi(page)
    const hasHi = async (): Promise<boolean> => {
      const r = await api.get('/api/v1/alarms')
      if (!r.ok()) return false
      return ((await r.json()) as Array<{ key: string }>).some((a) => a.key === 'plant_tank.level.hi')
    }
    // 复位后不应有该告警（前置条件显式化，挡住"假绿"）
    expect(await hasHi()).toBe(false)

    await sendCmd(api, 'plant_tank', 'setpoint', 95)
    await expect.poll(hasHi, { timeout: 420_000 }).toBe(true)

    await sendCmd(api, 'plant_tank', 'setpoint', 50)
    await expect.poll(hasHi, { timeout: 180_000 }).toBe(false)
  })
})
