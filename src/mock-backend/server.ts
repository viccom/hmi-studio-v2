/**
 * 仿真后端服务（docs/plans/2026-12-07-sim-backend.md M1–M4）：零依赖 node http，
 * 实现 src/lib 消费面要求的全部 rs-iot 端点子集，端口缺省 127.0.0.1:21000。
 *
 * 端点契约（逐形状对齐消费端；rs-iot 侧的实证注释在 lib 各文件头）：
 * - POST /api/v1/user/login      {user_id,pass} 任意非空 → {status:'ok',token,user} + Set-Cookie；错 → 401 纯文本
 * - POST /api/v1/user/logout|session → 200 {}（尽力而为路径）
 * - GET  /api/v1/devices         → { <devid>: {owner_inst,children:[{label,value,type}],desc} }（device-tree/registry 消费）
 * - GET  /api/v1/devreg          → { <devid>: {desc,devid,effective:{tag:{desc,unit,...}}} }
 * - screens/scenes/symbols 同构族：list/get/put/del/versions/versionDoc/rollback（409 乐观锁）
 * - GET  /api/v1/rtdatas/subscribe?dev_id=a,b&interval=ms  SSE：event:snapshot（连接即全量）+ event:datachange
 * - GET  /api/v1/events?types=alarm,screen                SSE：命名事件 alarm / screen
 * - GET  /api/v1/alarms          → 根数组 []；DELETE /api/v1/alarms?key= → 清除
 * - POST /api/v1/command/send    {instance,devid,cmd:'write',data:'{"tag","value"}'} → 200 {status:'ok'}（延迟剧本回执）
 * - POST /api/v1/history/batch   {queries:[{dev_id,tag,start,end,agg?,interval?}]} → {results:[{dev_id,tag,points,count}]}
 *
 * 仿真控制面（仅 mock 有，rs-iot 无；e2e/演示用）：
 * - GET  /api/v1/health          → {status:'ok',mode:'sim'}
 * - GET  /api/v1/sim/field?field= → {field,value}（免解析 SSE 读当前值；未知字段 404）
 * - POST /api/v1/sim/alarm-boost {seconds?} → 注入一批活动告警（等价剧本窗口命中）
 * - POST /api/v1/sim/reset       → 全量复位：物理模型回初态 + 清命令 + 清活动告警（e2e 用例间隔离）
 *
 * 鉴权：REST 认 `Authorization: Bearer sim-*` 或 cookie `webhmi_session`（SSE 依赖后者）；
 * 未带凭证 → 401（api.ts 的 onUnauthorized 链、probeUnauthorized 语义都成立）。
 */
import http from 'node:http'
import { MockDb, HttpError } from './store'
import { SIM_DEVICES, snapshotPoints, cellAt, valueAt, applyCommand, clearCommands, processDueCommands, bindPlantPhysics, boundPlantPhysics, isWritableField, AlarmEngine, PLANT_ALARM_RULES } from './realtime'
import { createPlantPhysics } from './physics'
import { seedAll } from './seed'

export const SIM_TOKEN = 'hmi-sim-dev-token-7f3a'
export const SESSION_COOKIE = 'webhmi_session'

export interface SimServerOptions {
  port?: number
  /** 数据推送间隔（毫秒，缺省 1000——e2e 可传 200 加速） */
  interval?: number
  /** 命令回执延迟（毫秒，缺省 300；演示"下发→回执→值变化"链路） */
  commandAckMs?: number
}

interface SseClient {
  res: http.ServerResponse
  types: Set<string>
}

const sec = (): number => Math.floor(Date.now() / 1000)

function send(res: http.ServerResponse, status: number, body: unknown, json = true): void {
  if (!json) {
    res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' })
    res.end(String(body))
    return
  }
  const text = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(text) })
  res.end(text)
}

async function readBody(req: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(c as Buffer)
  const raw = Buffer.concat(chunks).toString('utf8')
  if (!raw) return undefined
  try { return JSON.parse(raw) } catch { return raw }
}

function authed(req: http.IncomingMessage): boolean {
  const auth = req.headers.authorization ?? ''
  if (auth.startsWith(`Bearer ${SIM_TOKEN}`)) return true
  // cookie 名容忍多种形态：login 下发的 webhmi_session、e2e 手工注入的 token——判值不判名
  const cookie = req.headers.cookie ?? ''
  return cookie.split(';').some((kv) => kv.trim().endsWith(`=${SIM_TOKEN}`))
}

export function createSimServer(opts: SimServerOptions = {}): {
  server: http.Server
  db: MockDb
  alarms: AlarmEngine
  /** 立即向所有 datachange 订阅者推一帧（命令生效后用） */
  nudge: () => void
  close: () => Promise<void>
} {
  const db = new MockDb()
  const alarms = new AlarmEngine()
  seedAll(db)
  // 阈值规则（Phase 2）：水箱高/低液位 + 储能低电量——事件形状与目录剧本完全一致
  for (const r of PLANT_ALARM_RULES) alarms.addThresholdRule(r)

  // 因果工艺模型（Phase 1）：服务进程里的权威实例——命令（plant_pump.pump_run / plant_tank.setpoint）落这里，
  // SSE 每拍 tick 推进；realtime.valueAt 经 bindPlantPhysics 读它的状态。
  // 拿**解绑令牌**：close 时只解自己的绑（同进程多 server 时不会拆掉后来者的绑定）。
  const physics = createPlantPhysics()
  const unbindPhysics = bindPlantPhysics(physics)

  const clients = new Set<SseClient>()
  const lastSent = new Map<string, string>() // field → 上次推送的 raw 值

  const broadcast = (type: string, payload: unknown, filter?: (c: SseClient) => boolean): void => {
    const data = `event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`
    for (const c of clients) {
      if (!c.types.has(type)) continue
      if (filter && !filter(c)) continue
      c.res.write(data)
    }
  }

  /** 一帧数据变化：对每路 rtdata 订阅按其 dev_id 过滤（rs-iot 语义：连接只收订阅设备） */
  const pushDatachanges = (): void => {
    const t = Date.now() / 1000
    const byDev = new Map<string, Record<string, [number, string, string]>>()
    for (const [field] of lastSent) {
      const c = cellAt(field, t)
      if (!c) continue
      // raw 已是 JSON 字符串（"32.01" / "1" / "\"RUN\""）——直接比较；再 stringify 会多一层引号恒不等
      if (c.raw === lastSent.get(field)) continue
      lastSent.set(field, c.raw)
      const dev = field.slice(0, field.indexOf('.'))
      const map = byDev.get(dev) ?? {}
      map[field] = [c.ts, c.local, c.raw]
      byDev.set(dev, map)
    }
    if (byDev.size === 0) return
    const ts = sec()
    for (const c of clients) {
      if (!c.types.has('datachange')) continue
      const devs = (c as SseClient & { devs?: Set<string> }).devs
      const changes: Record<string, [number, string, string]> = {}
      for (const [dev, fields] of byDev) {
        if (devs && !devs.has(dev)) continue
        Object.assign(changes, fields)
      }
      if (Object.keys(changes).length) c.res.write(`event: datachange\ndata: ${JSON.stringify({ changes, removed: [], ts })}\n\n`)
    }
  }

  // 立即向所有 datachange 订阅者推一帧（复位/命令生效后用）。
  // 2026-12 审查（R7）：原实现只置 nudgePending 标志、由 tick 末尾消费——但 tick 在消费前已无条件
  // 推过一帧且两次之间状态不变，第二次恒为空转（与接口注释"立即推"不符）。改为直接推：
  // 先兑现到期的 modeled 命令（让本帧反映刚生效的命令），再推 datachange。
  const nudge = (): void => {
    processDueCommands(Date.now())
    pushDatachanges()
  }

  // SSE 拍即物理拍：dt 用真实时钟差值（dev 1s / e2e 500ms 两种 interval 都成立），截到 5 s
  // 防长暂停后跳大步。顺序：先兑现到点的 plant 命令 → tick 推进物理 → 目录剧本告警 +
  // Phase 2 阈值规则（取值经 valueAt 优先读物理状态）→ 再推数据帧（帧反映新状态）。
  let lastTickMs = Date.now()
  const timer = setInterval(() => {
    const nowMs = Date.now()
    processDueCommands(nowMs)
    physics.tick(Math.min(5, Math.max(0, (nowMs - lastTickMs) / 1000)))
    lastTickMs = nowMs
    const t = sec()
    alarms.tick(t)
    alarms.tickRules(t, (f) => valueAt(f, t))
    pushDatachanges()
  }, opts.interval ?? 1000)

  // 告警 fire/clear → `alarm` 命名事件
  alarms.onEvent((e) => broadcast('alarm', { kind: 'alarm', ...e }))
  // 文档变更 → `screen` 命名事件（resource 归一：scenes→"scene"? rs-iot 的 resource 字段
  // 语义是 "screen" | "theme"——scenes 也按画面对待会让运行页误提示；seed 与实测对齐：
  // 仅 screens 发 screen 帧，resource 固定 "screen"）
  db.onScreenEvent((e) => {
    if (e.resource !== 'screens') return
    broadcast('screen', { id: e.id, resource: 'screen', action: e.action, version: e.version, actor: e.actor, ts: e.ts })
  })

  const server = http.createServer((req, res) => {
    void handle(req, res).catch((e: unknown) => {
      if (e instanceof HttpError) return send(res, e.status, e.body, typeof e.body !== 'string')
      send(res, 500, { status: 'error', error: String(e) })
    })
  })

  async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const u = new URL(req.url ?? '/', 'http://sim.local')
    const p = u.pathname
    const method = req.method ?? 'GET'

    if (p === '/api/v1/health' && method === 'GET') return send(res, 200, { status: 'ok', mode: 'sim' })

    // CORS/dev 直连兜底（同源 vite proxy 下用不到；5294 直连 21000 的调试场景可用）
    res.setHeader('access-control-allow-origin', req.headers.origin ?? '')
    res.setHeader('access-control-allow-credentials', 'true')
    res.setHeader('access-control-allow-headers', 'authorization,content-type')
    res.setHeader('access-control-allow-methods', 'GET,POST,PUT,DELETE,OPTIONS')
    if (method === 'OPTIONS') { res.writeHead(204); res.end(); return }

    // ---- 鉴权面 ----
    if (method === 'POST' && p === '/api/v1/user/login') {
      const body = (await readBody(req)) as { user_id?: string; pass?: string } | undefined
      if (!body || typeof body.user_id !== 'string' || !body.user_id || typeof body.pass !== 'string' || !body.pass) {
        return send(res, 401, 'invalid user or password', false)
      }
      res.setHeader('set-cookie', `${SESSION_COOKIE}=${SIM_TOKEN}; HttpOnly; Path=/; SameSite=Lax`)
      return send(res, 200, { status: 'ok', token: SIM_TOKEN, user: { user_id: body.user_id, name: '仿真用户', role: 'admin' } })
    }
    if (p === '/api/v1/user/logout' || p === '/api/v1/user/session') {
      if (p === '/api/v1/user/logout') res.setHeader('set-cookie', `${SESSION_COOKIE}=; HttpOnly; Path=/; Max-Age=0`)
      return send(res, 200, { status: 'ok' })
    }
    // 其余全部要凭证（SSE 靠 cookie、REST 双通道——与 rs-iot 实测一致）
    if (!authed(req)) return send(res, 401, { status: 'error', error: 'unauthorized' })

    // ---- 资源族 ----
    const family = /^\/api\/v1\/(screens|scenes|symbols)(?:\/([^/]+))?(\/versions(?:\/\d+)?|\/rollback)?$/.exec(p)
    if (family) {
      const [, plural, rawId, sub] = family
      const id = rawId ? decodeURIComponent(rawId) : undefined
      const ifV = u.searchParams.has('if_version') ? Number(u.searchParams.get('if_version')) : undefined
      if (!id) {
        if (method === 'GET') return send(res, 200, { [plural]: db.family(plural).ids() })
        return send(res, 405, { status: 'error', error: 'method not allowed' })
      }
      if (sub === '/versions' && method === 'GET') return send(res, 200, { versions: db.family(plural).versionMetas(id) })
      const vm = /^\/versions\/(\d+)$/.exec(sub ?? '')
      if (vm && method === 'GET') return send(res, 200, db.family(plural).versionDoc(id, Number(vm[1])))
      if (sub === '/rollback' && method === 'POST') {
        const body = (await readBody(req)) as { to_version?: number }
        if (typeof body?.to_version !== 'number') return send(res, 400, { status: 'error', error: 'to_version required' })
        return send(res, 200, db.rollbackDoc(plural, id, body.to_version, ifV, 'sim-user'))
      }
      if (!sub) {
        if (method === 'GET') {
          const r = db.getDoc(plural, id)
          if (plural === 'scenes') {
            const schema = (r.doc as { $schema?: string }).$schema
            if (schema !== 'agent-hmi.scene3d/1') return send(res, 422, { status: 'error', error: 'not a scene3d doc' })
          }
          return send(res, 200, r)
        }
        if (method === 'PUT') {
          const body = (await readBody(req)) as Record<string, unknown>
          if (!body || typeof body !== 'object') return send(res, 400, { status: 'error', error: 'doc body required' })
          return send(res, 200, db.putDoc(plural, id, body, ifV, 'sim-user'))
        }
        if (method === 'DELETE') {
          db.deleteDoc(plural, id)
          return send(res, 200, { status: 'ok' })
        }
      }
      return send(res, 405, { status: 'error', error: 'method not allowed' })
    }

    // ---- 目录面 ----
    if (p === '/api/v1/devices' && method === 'GET') {
      const out: Record<string, unknown> = {}
      for (const d of SIM_DEVICES) {
        out[d.devid] = {
          owner_inst: d.ownerInst,
          desc: d.desc,
          type: 'sim',
          children: d.tags.map((t) => ({ label: t.label, value: t.tag, type: t.bool ? 'bool' : 'number' })),
        }
      }
      return send(res, 200, out)
    }
    if (p === '/api/v1/devreg' && method === 'GET') {
      const out: Record<string, unknown> = {}
      for (const d of SIM_DEVICES) {
        out[d.devid] = {
          desc: d.desc,
          devid: d.devid,
          effective: Object.fromEntries(d.tags.map((t) => [t.tag, { desc: t.label, unit: t.unit || null, dec: t.dec, min: t.min, max: t.max, bool: !!t.bool }])),
        }
      }
      return send(res, 200, out)
    }

    // ---- SSE ----
    if (p === '/api/v1/rtdatas/subscribe' && method === 'GET') {
      const devs = new Set((u.searchParams.get('dev_id') ?? '').split(',').map((s) => s.trim()).filter(Boolean))
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
      const client = Object.assign({ res, types: new Set(['snapshot', 'datachange']) } as SseClient, { devs })
      clients.add(client)
      const t = Date.now() / 1000
      const points = snapshotPoints([...devs], t)
      for (const [f, cell] of Object.entries(points)) lastSent.set(f, cell[2])
      res.write(`event: snapshot\ndata: ${JSON.stringify({ dev: [...devs].join(','), points })}\n\n`)
      const ping = setInterval(() => res.write(': ping\n\n'), 15_000)
      req.on('close', () => { clearInterval(ping); clients.delete(client) })
      return
    }
    if (p === '/api/v1/events' && method === 'GET') {
      const types = new Set((u.searchParams.get('types') ?? 'alarm').split(',').map((s) => s.trim()).filter(Boolean))
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
      const client: SseClient = { res, types }
      clients.add(client)
      const ping = setInterval(() => res.write(': ping\n\n'), 15_000)
      req.on('close', () => { clearInterval(ping); clients.delete(client) })
      return
    }

    // ---- 告警 ----
    if (p === '/api/v1/alarms' && method === 'GET') return send(res, 200, alarms.list())
    if (p === '/api/v1/alarms' && method === 'DELETE') {
      const key = u.searchParams.get('key') ?? ''
      alarms.clear(key)
      return send(res, 200, { status: 'ok' })
    }

    // ---- 读取某点位当前仿真值（命令闭环 e2e 断言用；免解析 SSE） ----
    if (p === '/api/v1/sim/field' && method === 'GET') {
      const field = u.searchParams.get('field') ?? ''
      const v = valueAt(field, Date.now() / 1000)
      if (v === null) return send(res, 404, { status: 'error', error: `no such field: ${field}` })
      return send(res, 200, { field, value: v })
    }

    // ---- 仿真控制（仅 e2e/演示用：把告警剧本手动拉起来，不等 300s 周期窗口） ----
    if (p === '/api/v1/sim/alarm-boost' && method === 'POST') {
      const body = (await readBody(req)) as { seconds?: number } | undefined
      const secs = Math.max(1, Math.min(3600, Number(body?.seconds ?? 0)))
      // 直接注入一批活动告警并广播 fire（等价于剧本窗口命中）
      const iso = new Date().toISOString()
      const inject = [
        { key: 'sim.boost.flow.hh', level: 'error' as const, source: 'dev_wm1.flow_rate', message: `仿真注入：瞬时流量高高限（${secs}s 后自动清除）` },
        { key: 'sim.boost.temp.h', level: 'warn' as const, source: 'dev_env1.temperature', message: '仿真注入：温度越上限' },
      ]
      for (const a of inject) alarms.injectFire(a.key, a.level, a.source, a.message, iso)
      if (secs > 0) setTimeout(() => { for (const a of inject) alarms.clear(a.key) }, secs * 1000)
      return send(res, 200, { status: 'ok', injected: inject.length })
    }

    // ---- 仿真全量复位（e2e 用例间隔离）：有状态的因果模型会被前序用例改写（setpoint/pump_run/
    //      液位积分），复用同一服务进程时后序用例的前置断言会红。复位三件事：物理模型回初态、
    //      清全部已登记命令（含未到期的）、清活动告警与阈值规则的去抖累计 ----
    if (p === '/api/v1/sim/reset' && method === 'POST') {
      const wasBound = boundPlantPhysics() === physics
      physics.reset()
      clearCommands()
      const cleared = alarms.resetAll()
      // 复位后立刻推一帧：连接中的客户端马上看到初态，不必等下一拍
      lastTickMs = Date.now()
      nudge()
      return send(res, 200, { status: 'ok', cleared_alarms: cleared.length, cleared_keys: cleared, physics_bound: wasBound })
    }

    // ---- 命令 ----
    if (p === '/api/v1/command/send' && method === 'POST') {
      const body = (await readBody(req)) as { instance?: string; devid?: string; cmd?: string; data?: string } | undefined
      if (!body?.devid || body.cmd !== 'write') return send(res, 422, { status: 'error', error: 'invalid command request' })
      const known = SIM_DEVICES.find((d) => d.devid === body.devid)
      if (!known) return send(res, 404, 'instance not running', false)
      let parsed: { tag?: string; value?: unknown } = {}
      try { parsed = JSON.parse(body.data ?? '{}') as typeof parsed } catch { return send(res, 422, { status: 'error', error: 'bad data json' }) }
      const field = `${body.devid}.${parsed.tag ?? ''}`
      if (!isWritableField(field)) return send(res, 422, { status: 'error', error: `tag ${String(parsed.tag)} 非可写位` })
      const ackMs = opts.commandAckMs ?? 300
      if (ackMs <= 0) {
        applyCommand(field, Number(parsed.value))
        nudge()
        return send(res, 200, { status: 'ok', request_id: `sim-${Date.now()}`, acked: true })
      }
      // 模拟 rs-iot 插件写回执窗口：延迟 acked（bridge 的 15s 超时语义照常成立）
      setTimeout(() => { applyCommand(field, Number(parsed.value)); nudge() }, ackMs)
      return send(res, 200, { status: 'ok', request_id: `sim-${Date.now()}` })
    }

    // ---- 历史批量（同一确定性曲线回放；agg 简单实现均值/极值/末值/计数） ----
    if (p === '/api/v1/history/batch' && method === 'POST') {
      const body = (await readBody(req)) as { queries?: Array<{ dev_id?: string; tag?: string; start?: number; end?: number; agg?: string; interval?: number }> }
      const results = (body?.queries ?? []).map((q) => {
        const field = `${q.dev_id ?? ''}.${q.tag ?? ''}`
        const start = q.start ?? sec() - 3600
        const end = q.end ?? sec()
        const probe = valueAt(field, start)
        if (probe === null) return { dev_id: q.dev_id, tag: q.tag, error: 'no such point' }
        if (q.agg && q.interval) {
          const buckets: Array<{ ts: number; value: unknown }> = []
          for (let b = start; b < end; b += Math.max(1, q.interval)) {
            const samples: number[] = []
            for (let s = b; s < Math.min(b + q.interval, end); s += Math.max(1, (end - start) / 240)) {
              const v = Number(valueAt(field, s))
              if (Number.isFinite(v)) samples.push(v)
            }
            if (!samples.length) continue
            const agg = q.agg === 'max' ? Math.max(...samples)
              : q.agg === 'min' ? Math.min(...samples)
                : q.agg === 'sum' ? samples.reduce((x, y) => x + y, 0)
                  : q.agg === 'count' ? samples.length
                    : q.agg === 'last' ? samples[samples.length - 1]!
                      : samples.reduce((x, y) => x + y, 0) / samples.length
            buckets.push({ ts: Math.round(b), value: Number(Number(agg).toFixed(3)) })
          }
          return { dev_id: q.dev_id, tag: q.tag, points: buckets, count: buckets.length }
        }
        // raw：等距采样 ≤200 点
        const step = Math.max(1, Math.floor((end - start) / 200))
        const points: Array<{ ts: number; value: unknown }> = []
        for (let s = start; s <= end; s += step) points.push({ ts: s, value: valueAt(field, s) })
        return { dev_id: q.dev_id, tag: q.tag, points, count: points.length }
      })
      return send(res, 200, { results })
    }

    send(res, 404, 'route not found', false)
  }

  // rtdata 每路连接记得自己的 devs（闭包内类型扩展：对象上挂 devs 字段）
  const close = async (): Promise<void> => {
    clearInterval(timer)
    unbindPhysics() // 只解自己的绑（令牌内自带"仍是当前绑定"判断）
    for (const c of clients) c.res.end()
    clients.clear()
    await new Promise<void>((r) => server.close(() => r()))
  }

  return { server, db, alarms, nudge, close }
}

export function startSimServer(opts: SimServerOptions = {}): Promise<http.Server> {
  const { server } = createSimServer(opts)
  const port = opts.port ?? 21000
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolve(server))
  })
}

/** 独立进程入口：node --experimental-strip-types src/mock-backend/server.ts */
const invokedDirectly = (() => {
  try { return process.argv[1] !== undefined && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').slice(-2).join('/')) } catch { return false }
})()
if (invokedDirectly) {
  startSimServer().then((s) => {
    const a = s.address()
    console.log(`[sim-backend] listening on http://${typeof a === 'object' && a ? `${a.address}:${a.port}` : String(a)}`)
  })
}
