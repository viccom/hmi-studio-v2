/**
 * 契约符合性测试（Phase 3）：起 mock server（随机端口）→ 走一遍契约关键路径，
 * 断言响应形状符合 lib/contract 类型（类型符合性由显式返回类型/implements 在编译期锁定，
 * 本测试锁定线上形状与语义：login → devices → screens CRUD+版本 409 → command ack →
 * SSE snapshot+datachange → sim/field 读值）。只加不改既有断言；零运行时行为依赖。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AddressInfo } from 'node:net'
import { createSimServer, SIM_TOKEN } from '../../mock-backend/server'
import { api, ApiError, tokenStore } from '../api'
import { parseFrame } from '../sse'
import { blankScreen, screensApi, type ScreenDoc } from '../screens'
import { buildCommandReq } from '../command'
import type { DatachangeFrame, RtCell, SnapshotFrame } from './frames'
import type { CommandSendOk } from './commands'
import type { PutResult, ResourceStore, VersionConflict } from './resources'
import type { AlarmItem } from './alarms'
import type { DeviceCatalog, RestClient } from './index'

/** 断言 cell 符合契约 RtCell = [Unix秒, 本地时间串, 字符串化 JSON 值] */
function expectCell(field: string, cell: RtCell): void {
  expect(Array.isArray(cell)).toBe(true)
  expect(cell).toHaveLength(3)
  const [ts, local, raw] = cell
  expect(Number.isFinite(ts)).toBe(true)
  expect(typeof local).toBe('string')
  expect(local).not.toBe('')
  expect(typeof raw).toBe('string')
  expect(() => JSON.parse(raw)).not.toThrow() // 值 = 字符串化 JSON（parseCell 的输入域）
  expect(field).toMatch(/.+\..+/) // 寻址唯一格式 `${devid}.${tag}`
}

describe('contract：后端契约符合性（mock server 全链路）', () => {
  const sim = createSimServer({ interval: 200, commandAckMs: 300 })
  let base = ''
  let client: RestClient

  beforeAll(async () => {
    await new Promise<void>((r) => sim.server.listen(0, '127.0.0.1', () => r()))
    const addr = sim.server.address() as AddressInfo
    base = `http://127.0.0.1:${addr.port}`
    client = api({ base })
  }, 30_000)

  afterAll(async () => {
    await sim.close()
  })

  it('login：POST /api/v1/user/login → {status,token,user} + 会话 cookie；token 落 tokenStore', async () => {
    const body = (await client.post('/api/v1/user/login', { user_id: 'contract-tester', pass: 'x' })) as {
      status: string
      token: string
      user: { user_id: string; [k: string]: unknown }
    }
    expect(body.status).toBe('ok')
    expect(body.token).toBe(SIM_TOKEN) // 统一会话：token 镜像 = cookie 值（webhmi_session）
    expect(body.user.user_id).toBe('contract-tester')
    tokenStore.set(SIM_TOKEN)
  })

  it('devices 列表：形状符合 DeviceCatalog（owner_inst 归属 + children 位号级联）', async () => {
    const devices = (await client.get('/api/v1/devices')) as DeviceCatalog
    const ids = Object.keys(devices)
    expect(ids).toContain('dev_wm1')
    // 因果工艺模型拆成两个 devid（一个 devid = 一个物理设备）
    expect(ids).toContain('plant_tank')
    expect(ids).toContain('plant_pump')
    const wm1 = devices['dev_wm1']!
    expect(wm1.owner_inst).toBe('sim-collector-1') // 命令路由：registry 取此字段
    expect(wm1.desc).toBe('1# 远传水表')
    expect(Array.isArray(wm1.children)).toBe(true)
    for (const child of wm1.children ?? []) {
      expect(typeof child.label).toBe('string')
      expect(typeof child.value).toBe('string') // tag 名 → 寻址 `${devid}.${value}`
    }
  })

  it('screens CRUD + 版本/乐观锁 409：screensApi 满足 ResourceStore<ScreenDoc>', async () => {
    // 编译期符合性：显式返回类型已锁；此处再以赋值断言表达
    const sApi: ResourceStore<ScreenDoc> = screensApi(client)

    const ids = await sApi.list()
    expect(Array.isArray(ids)).toBe(true)
    expect(ids).toContain('iot-plant-overview') // seed 画面在场

    const doc1 = blankScreen('contract-test-x')
    const put1 = await sApi.put('contract-test-x', doc1)
    expect(put1 satisfies PutResult).toEqual({ status: 'ok', version: 1 })

    const got = await sApi.get('contract-test-x')
    expect(got).toMatchObject({ id: 'contract-test-x', version: 1 })
    expect(got.doc.name).toBe('contract-test-x') // meta 与 done_json 同体

    // 乐观锁：if_version 命中 → 版本递增；过期 → 409 {current_version, message}
    const doc2: ScreenDoc = { ...blankScreen('contract-test-x'), name: 'contract-test-x-v2' }
    await expect(sApi.put('contract-test-x', doc2, 1)).resolves.toEqual({ status: 'ok', version: 2 })
    const stale = await sApi.put('contract-test-x', doc1, 1).catch((e: unknown) => e)
    expect(stale).toBeInstanceOf(ApiError)
    expect((stale as ApiError).status).toBe(409)
    const conflict = (stale as ApiError).body as VersionConflict
    expect(conflict.current_version).toBe(2)
    expect(typeof conflict.message).toBe('string')

    // 版本面：seq 降序 + 单版取回（expired 恒 false = mock 无 TTL，rs-iot 有）
    const metas = await sApi.versions('contract-test-x')
    expect(metas.map((m) => m.seq)).toEqual([2, 1])
    expect(metas[0]).toMatchObject({ author: 'sim-user', expired: false, size: expect.any(Number), sha: expect.any(String) })
    const vdoc = await sApi.versionDoc('contract-test-x', 1)
    expect(vdoc).toMatchObject({ id: 'contract-test-x', seq: 1 })
    expect(vdoc.doc.name).toBe('contract-test-x')

    // 回滚：to_version 正文成为新 head（回滚前 head 已固化为版本行——回滚可再回滚）
    await expect(sApi.rollback('contract-test-x', 1, 2)).resolves.toEqual({ status: 'ok', version: 3 })
    const rb = await sApi.get('contract-test-x')
    expect(rb.version).toBe(3)
    expect(rb.doc.name).toBe('contract-test-x')

    // 删除 + 404（mock 差异：缺资源 404 **纯文本** body——rs-iot DELETE 幂等）
    await expect(sApi.del('contract-test-x')).resolves.toMatchObject({ status: 'ok' })
    const gone = await sApi.get('contract-test-x').catch((e: unknown) => e)
    expect(gone).toBeInstanceOf(ApiError)
    expect((gone as ApiError).status).toBe(404)
    expect(typeof (gone as ApiError).body).toBe('string') // "resource not found" 纯文本，非 JSON 信封
  })

  it('command ack → SSE snapshot/datachange → sim/field 读值：命令闭环符合 CommandChannel + RtdSource 帧契约', async () => {
    // ---- SSE 订阅先行（连接即 snapshot 全量；之后值变才推 datachange） ----
    const res = await fetch(`${base}/api/v1/rtdatas/subscribe?dev_id=dev_em1&interval=200`, {
      headers: { authorization: `Bearer ${SIM_TOKEN}` }, // rs-iot 认 Authorization/Cookie（SSE 本体走 cookie，测试直用 Bearer）
    })
    expect(res.status).toBe(200)
    const reader = res.body!.getReader()
    const decoder = new TextDecoder()
    let buf = ''
    const frames: Array<{ event: string; data: string }> = []
    let haveSnapshot = false
    let haveDatachange = false
    const deadline = Date.now() + 10_000
    const gotTargetChange = (): boolean =>
      frames.some((f) => f.event === 'datachange' && f.data.includes('breaker_status'))
    const pump = async (): Promise<void> => {
      try {
        while (!(haveSnapshot && gotTargetChange()) && Date.now() < deadline) {
          const { value, done } = await reader.read()
          if (done) return
          buf += decoder.decode(value, { stream: true })
          let i: number
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, i)
            buf = buf.slice(i + 2)
            const ev = /^event: (.+)$/m.exec(block)?.[1]
            const data = /^data: (.*)$/m.exec(block)?.[1]
            if (!ev || data === undefined) continue // `: ping` 注释行被丢弃
            frames.push({ event: ev, data })
            if (ev === 'snapshot') haveSnapshot = true
            if (ev === 'datachange' && data.includes('breaker_status')) haveDatachange = true
          }
        }
      } finally {
        await reader.cancel().catch(() => {})
      }
    }

    // 命令可写位（breaker_status 初值 1 → 写 0）：同一命令同时喂 ack 断言与 datachange 触发
    const ack = (await client.post('/api/v1/command/send', buildCommandReq({
      inst: 'sim-collector-1', devid: 'dev_em1', tag: 'breaker_status', value: 0,
    }))) as CommandSendOk
    expect(ack.status).toBe('ok')
    expect(typeof ack.request_id).toBe('string') // 延迟回执路径（commandAckMs>0）无 acked 字段——契约可选

    // 422 业务拒绝（非可写位）→ CommandSendError 形状（classifyCommandFailure 的透传腿）
    const bad = await client.post('/api/v1/command/send', buildCommandReq({
      inst: 'sim-collector-1', devid: 'dev_wm1', tag: 'flow_rate', value: 1,
    })).catch((e: unknown) => e)
    expect(bad).toBeInstanceOf(ApiError)
    expect((bad as ApiError).status).toBe(422)
    expect((bad as ApiError).body).toMatchObject({ status: 'error', error: expect.any(String) })

    await pump()

    // ---- snapshot 帧：形状 SnapshotFrame（连接即全量）+ FrameParser 解码 ----
    const snapRaw = frames.find((f) => f.event === 'snapshot')!.data
    const snap = JSON.parse(snapRaw) as SnapshotFrame
    expect(typeof snap.dev).toBe('string')
    expect(snap.dev).toBe('dev_em1')
    const snapFields = Object.keys(snap.points)
    expect(snapFields.length).toBeGreaterThan(0)
    for (const [field, cell] of Object.entries(snap.points)) expectCell(field, cell as RtCell)
    const snapPoints = parseFrame('snapshot', snapRaw) // 契约 FrameParser（sse.ts 实现）
    expect(snapPoints.length).toBe(snapFields.length)
    for (const p of snapPoints) {
      expect(typeof p.field).toBe('string')
      expect('value' in p).toBe(true)
    }

    // ---- datachange 帧：形状 DatachangeFrame（值变才推；removed 恒空）----
    const chRaw = frames.filter((f) => f.event === 'datachange' && f.data.includes('breaker_status'))[0]!.data
    const ch = JSON.parse(chRaw) as DatachangeFrame
    expect(ch.removed).toEqual([])
    expect(Number.isFinite(ch.ts)).toBe(true)
    expect(Object.keys(ch.changes)).toContain('dev_em1.breaker_status')
    expectCell('dev_em1.breaker_status', ch.changes['dev_em1.breaker_status'] as RtCell)
    expect(JSON.parse((ch.changes['dev_em1.breaker_status'] as RtCell)[2])).toBe(0) // 命令已生效
    const changePoints = parseFrame('datachange', chRaw)
    expect(changePoints).toContainEqual({ field: 'dev_em1.breaker_status', value: 0 }) // parseCell 归一化 "0"→0

    // ---- sim/field 读值（仿真专用读面，免解析 SSE）----
    const field = (await client.get('/api/v1/sim/field?field=dev_em1.breaker_status')) as { field: string; value: unknown }
    expect(field).toEqual({ field: 'dev_em1.breaker_status', value: 0 })
  }, 30_000)

  it('alarms REST：根数组形状（空 → []）', async () => {
    const alarms = (await client.get('/api/v1/alarms')) as AlarmItem[]
    expect(Array.isArray(alarms)).toBe(true) // 根数组，非信封对象
    for (const a of alarms) {
      expect(typeof a.key).toBe('string')
      expect(typeof a.level).toBe('string') // 宽松 string（线上三档 info/warn/error）
      expect(typeof a.ts).toBe('string')
    }
  })

  it('sim/reset 全量复位：物理回初态 + 命令清空（值回缺省）+ 活动告警清除（e2e 隔离的契约面）', async () => {
    // 1) 制造脏状态：setpoint 改 95（物理偏离初态）、非 modeled 命令位写 0、注入活动告警
    const write = (devid: string, tag: string, value: number) =>
      client.post('/api/v1/command/send', { instance: 'sim-collector-1', devid, cmd: 'write', data: JSON.stringify({ tag, value }) })
    await write('plant_tank', 'setpoint', 95)
    await write('dev_em1', 'breaker_status', 0)
    await client.post('/api/v1/sim/alarm-boost', { seconds: 60 })
    // 等命令生效（ack 300ms + 生效 500ms）
    await new Promise((r) => setTimeout(r, 1200))
    const dirtySp = (await client.get('/api/v1/sim/field?field=plant_tank.setpoint')) as { value: unknown }
    expect(dirtySp.value).toBe(95)
    const dirtyBrk = (await client.get('/api/v1/sim/field?field=dev_em1.breaker_status')) as { value: unknown }
    expect(dirtyBrk.value).toBe(0)
    expect(((await client.get('/api/v1/alarms')) as AlarmItem[]).length).toBeGreaterThan(0)

    // 2) 复位
    const res = (await client.post('/api/v1/sim/reset', {})) as { status: string; cleared_alarms: number; cleared_keys: string[] }
    expect(res.status).toBe('ok')
    expect(res.cleared_alarms).toBeGreaterThan(0)
    expect(res.cleared_keys).toHaveLength(res.cleared_alarms) // 数量与 key 清单一致（调试可追溯）
    expect(res.cleared_keys).toContain('sim.boost.flow.hh')

    // 3) 三件事都回去了
    const sp = (await client.get('/api/v1/sim/field?field=plant_tank.setpoint')) as { value: unknown }
    expect(sp.value).toBe(50) // 物理回初态（初值设定 50）
    const brk = (await client.get('/api/v1/sim/field?field=dev_em1.breaker_status')) as { value: unknown }
    expect(brk.value).toBe(1) // 命令清空 → 回目录缺省（投运位默认 1）
    expect(((await client.get('/api/v1/alarms')) as AlarmItem[]).length).toBe(0)
  })
})
