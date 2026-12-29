/**
 * T8 告警骨架纯逻辑 + 事件流。实测形状（2026-10-25 curl + rs-iot 源码）：
 *   REST GET /api/v1/alarms → [{key, level:'info'|'warn'|'error', source, message, ts, count}]（ts 倒序，空 → []）
 *   SSE  GET /api/v1/events?types=alarm → 命名事件 `alarm`（addEventListener('alarm')），
 *        data {kind:'alarm', action:'fire'|'clear', key, level, source, message, ts}
 * 事件流与数据流（/api/v1/rtdatas/subscribe）是两个端点，后者仅 dev_id/tag/interval 参数
 * ——无法复用同一条连接，告警走第二条 EventSource（routes_rtdata_subscribe.rs SubQuery 实证）。
 * rs-iot 无 confirm 语义：人工清除 = DELETE /api/v1/alarms?key=（后端发 Clear 事件收敛）。
 * 契约标注（Phase 3，类型级零运行时）：条目/事件/解析器/级别枚举类型单源于 lib/contract/alarms.ts
 * ——AlarmItem/AlarmEvent/ScreenEvent 是别名；ScreenEvent 即 contract/resources.ts 的 ResourceMutateEvent
 * （资源族变更事件）；5 档宿主色板 = AlarmPrio（派生档位，非后端字段）。
 */
import type {
  AlarmEvent as ContractAlarmEvent,
  AlarmEventParser,
  AlarmItem as ContractAlarmItem,
  EventStreamHandle,
  ScreenEventParser,
} from './contract/alarms'
import type { ResourceMutateEvent } from './contract/resources'
import type { StreamState } from './contract/rtd'

/** 活动告警条目（契约 AlarmItem；level 线上三档 info/warn/error，类型宽松 string 容错未知档） */
export type AlarmItem = ContractAlarmItem

/** SSE `alarm` 命名事件体（不含帧体外层 kind:'alarm' 字段——parseAlarmEvent 剥除） */
export type AlarmEvent = ContractAlarmEvent

/** 画面/主题变更事件（SSE `screen` 帧，P0 版本管理）：运行页据此提示「画面已更新」
 * ——即契约 ResourceMutateEvent（mock 只对 screens 族发，resource 固定 "screen"） */
export type ScreenEvent = ResourceMutateEvent

/** SSE data 帧 → ScreenEvent；坏 JSON / 缺 id / 未知 action → undefined（静默丢帧，同 parseAlarmEvent） */
export const parseScreenEvent: ScreenEventParser = (raw) => {
  let obj: unknown
  try { obj = JSON.parse(raw) } catch { return undefined }
  if (typeof obj !== 'object' || obj === null) return undefined
  const e = obj as Record<string, unknown>
  if (typeof e.id !== 'string' || !e.id) return undefined
  if (e.action !== 'put' && e.action !== 'delete' && e.action !== 'rollback') return undefined
  return {
    id: e.id,
    resource: typeof e.resource === 'string' ? e.resource : 'screen',
    action: e.action,
    version: typeof e.version === 'number' ? e.version : 0,
    actor: typeof e.actor === 'string' ? e.actor : undefined,
    ts: typeof e.ts === 'string' ? e.ts : undefined,
  }
}

/** SSE data 帧 → AlarmEvent；坏 JSON / 缺 key / 未知 action → undefined（静默丢帧） */
export const parseAlarmEvent: AlarmEventParser = (raw) => {
  let obj: unknown
  try { obj = JSON.parse(raw) } catch { return undefined }
  if (typeof obj !== 'object' || obj === null) return undefined
  const e = obj as Record<string, unknown>
  if (typeof e.key !== 'string' || !e.key) return undefined
  if (e.action !== 'fire' && e.action !== 'clear') return undefined
  return {
    action: e.action,
    key: e.key,
    level: typeof e.level === 'string' ? e.level : undefined,
    source: typeof e.source === 'string' ? e.source : undefined,
    message: typeof e.message === 'string' ? e.message : undefined,
    ts: typeof e.ts === 'string' ? e.ts : undefined,
  }
}

const tsOf = (a: { ts: string }): number => { const t = Date.parse(a.ts); return Number.isNaN(t) ? 0 : t }

/** 双源合并 store：REST 快照（权威重同步）+ SSE fire/clear 增量；「确认」= clear(key) */
export class AlarmStore {
  /** 活动告警（key → item） */
  private actives = new Map<string, AlarmItem>()
  /** 已清除（确认）——最新在前，同 key 去重 */
  private hist: AlarmItem[] = []
  /** 横幅轮播索引（active() 内下标） */
  index = 0

  /** REST 全量重同步：快照即权威（不在快照的旧 active 剔除；不污染历史） */
  applySnapshot(items: AlarmItem[]): void {
    this.actives = new Map(items.map((a) => [a.key, a]))
    this.clampIndex()
  }

  applyEvent(evt: AlarmEvent): void {
    if (evt.action === 'fire') {
      const prev = this.actives.get(evt.key)
      this.actives.set(evt.key, {
        key: evt.key,
        level: evt.level ?? prev?.level ?? 'warn',
        source: evt.source ?? prev?.source ?? '',
        message: evt.message ?? prev?.message ?? '',
        ts: evt.ts ?? prev?.ts ?? '',
        count: (prev?.count ?? 0) + 1,
      })
    } else {
      this.clear(evt.key) // 未知 key 幂等忽略（clear 内守护）
    }
  }

  /** 人工清除（确认）：active 剔除 + 入历史；不在 active（已被 SSE clear 先清）则 no-op */
  clear(key: string): void {
    const a = this.actives.get(key)
    if (!a) return
    this.actives.delete(key)
    this.hist = [a, ...this.hist.filter((h) => h.key !== key)]
    this.clampIndex()
  }

  /** 活动列表：ts 倒序（新告警先见） */
  active(): AlarmItem[] {
    return [...this.actives.values()].sort((x, y) => tsOf(y) - tsOf(x))
  }

  history(): AlarmItem[] { return this.hist }

  /** 轮播推进：空表 no-op，模长回绕 */
  next(): void {
    const n = this.actives.size
    if (n === 0) { this.index = 0; return }
    this.index = (this.index + 1) % n
  }

  current(): AlarmItem | undefined { return this.active()[this.index] }

  private clampIndex(): void {
    const n = this.actives.size
    this.index = n === 0 ? 0 : Math.min(this.index, n - 1)
  }
}

// ---------- 事件流层（浏览器 EventSource，E2E 验证；鉴权形态随部署同 sse.ts） ----------

import { backoff, probeUnauthorized } from './sse'
import { tokenStore } from './api'
import { API_BASE } from './endpoints'

export interface AlarmStreamOptions {
  /** 缺省 endpoints.API_BASE（gateway 部署 '/api/rsiot'——T18） */
  base?: string
  /** 失效探测用 Bearer（probeUnauthorized；SSE 本体走同源 cookie，统一会话） */
  getToken?: () => string | null
  onEvent: (e: AlarmEvent) => void
  /** 画面/主题变更事件（P0：types=alarm,screen 单连接双事件——不新开连接，
   *  EventSource 有连接成本且 probeUnauthorized 失效探测现成复用）；缺省不挂监听 */
  onScreen?: (e: ScreenEvent) => void
  /** auth-failed = 连续失败后探测 401（凭证失效——与 sse.ts 同款语义；画面无绑定点位时
   *  本流是唯一的失效信号源，ViewView 据此走全局登出） */
  onState?: (s: StreamState) => void
}

/** /api/v1/events?types=alarm,screen —— 命名事件 `alarm` + `screen`（P0 单连接双事件）；
 *  错误自管重连（同 sse.ts 退避 + 代际守卫 + 3 连错 probe 401 —— 竞态语义与 sse.ts 的回归锁同款）。
 *  返回类型 = 契约 EventStreamHandle（contract/alarms.ts）。 */
export function createAlarmStream(opts: AlarmStreamOptions): EventStreamHandle {
  let es: EventSource | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let closed = false
  let failures = 0
  let gen = 0
  const bo = backoff()

  /** 告警+画面事件流 URL（P0：types=alarm,screen 一条连接收两类命名事件）：
   *  鉴权走同源 HttpOnly cookie（统一会话，两形态一致）。 */
  const streamUrl = (): string => {
    let url = `${opts.base ?? API_BASE}/api/v1/events?types=alarm,screen`
    // 跨站部署兜底（桌面壳 iframe）：追加镜像 token，见 sse.ts buildSubscribeUrl 注释。
    const token = tokenStore.get()
    if (token) url += `&token=${encodeURIComponent(token)}`
    return url
  }

  const open = (): void => {
    if (closed) return
    es?.close() // 重建前先关旧连接——任何路径二次进入 open 都不产生孤儿
    es = new EventSource(streamUrl())
    es.addEventListener('open', () => { bo.reset(); opts.onState?.('online') })
    es.addEventListener('alarm', (ev) => {
      const e = parseAlarmEvent((ev as MessageEvent).data)
      if (e) opts.onEvent(e)
    })
    if (opts.onScreen) {
      es.addEventListener('screen', (ev) => {
        const e = parseScreenEvent((ev as MessageEvent).data)
        if (e) opts.onScreen!(e)
      })
    }
    es.addEventListener('error', () => {
      es?.close()
      es = undefined
      opts.onState?.('offline')
      failures += 1
      void reconnect()
    })
  }

  const reconnect = async (): Promise<void> => {
    if (closed) return
    if (failures >= 3) {
      const g = gen
      const unauthorized = await probeUnauthorized(streamUrl(), opts.getToken?.() ?? null)
      if (unauthorized) { closed = true; opts.onState?.('auth-failed'); return }
      if (closed || g !== gen) return // 等待期间已 close——旧探测结论作废
    }
    timer = setTimeout(open, bo.next())
  }

  open()
  return {
    close() {
      closed = true
      gen += 1
      clearTimeout(timer)
      es?.close()
      es = undefined
    },
  }
}
