/**
 * 仿真后端的内存存储（docs/plans/2026-12-07-sim-backend.md M1）。
 *
 * 资源族形状逐字段对齐 rs-iot 的契约（消费端 = src/lib/screens.ts、src/lib/symbols-api.ts、
 * src/modules3d/store.ts——三族同构，泛型实现一份）：
 * - 列表：`{ <plural>: string[] }`
 * - 取回：`{ id, doc, version }`；不存在 404（**纯文本** `resource not found`，ApiError.body 是字符串）
 * - 写入：`?if_version=` 乐观锁——不符 409 `{ current_version, message }`（消费端读
 *   `body.current_version`，见 store-adapter.ts 与 EditView 冲突文案）；成功 `{ status:'ok', version }`
 * - 版本历史：GET /:id/versions → `{ versions: ScreenVersionMeta[] }`（seq 降序）；
 *   GET /:id/versions/:seq → `ScreenVersionDoc`（不存在 404 文本）
 * - 回滚：POST /:id/rollback {to_version} + 可选 if_version（同样 409）——回滚前的 head 先存为新版本
 *
 * 与 rs-iot 的取舍差异（仿真用途，均在此文件收口）：
 * - 无 TTL：versions 的 expired 恒 false、正文永不过期（不产 410）。
 * - 判重语义保留：同内容重复 PUT 不产生新版本行（版本面测试不依赖它）。
 * - 内存态：进程重启 = 回到 seed（演示/测试定位，无持久化）。
 */

export interface VersionMeta {
  seq: number
  /** 该内容成为 head 的 Unix 秒 */
  ts: number
  author: string
  size: number
  sha: string
  expired: boolean
}

export interface VersionDoc {
  id: string
  seq: number
  ts: number
  author: string
  doc: unknown
}

export interface StoredResource {
  id: string
  doc: Record<string, unknown>
  version: number
  versions: VersionDoc[]
  meta: VersionMeta[]
}

/** 与 ApiError 对齐的 HTTP 状态错误（server.ts 统一序列化） */
export class HttpError extends Error {
  constructor(readonly status: number, readonly body: unknown, message?: string) {
    super(message ?? `http ${status}`)
  }
}

export const notFound = (what = 'resource not found'): HttpError => new HttpError(404, what)

/** 深拷贝（文档都是 JSON 可序列化形态；不用 structuredClone——jsdom 测试环境没有） */
function jsonClone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T
}

/** FNV-1a 32 位十六进制——sha 只是版本行标识，仿真端不要求与 rs-iot 的 sha256 同值 */
function fnv1a(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

const nowSec = (): number => Math.floor(Date.now() / 1000)

function versionRow(id: string, doc: Record<string, unknown>, seq: number, author: string): VersionMeta {
  const text = JSON.stringify(doc)
  return { seq, ts: nowSec(), author, size: text.length, sha: fnv1a(text), expired: false }
}

export class ResourceStore {
  private map = new Map<string, StoredResource>()

  constructor(readonly plural: string, readonly idPattern: RegExp) {}

  ids(): string[] {
    return [...this.map.keys()].sort()
  }

  has(id: string): boolean {
    return this.map.has(id)
  }

  get(id: string): StoredResource {
    const r = this.map.get(id)
    if (!r) throw notFound()
    return r
  }

  /** 新建/覆盖（head + 版本历史）。`putVersion(id, doc, null, author)` = seed 路径 */
  putVersion(id: string, doc: Record<string, unknown>, ifVersion: number | null | undefined, author: string): { status: string; version: number } {
    const existing = this.map.get(id)
    if (ifVersion !== null && ifVersion !== undefined && (!existing || existing.version !== ifVersion)) {
      throw new HttpError(409, {
        current_version: existing?.version ?? 0,
        message: existing ? `version conflict (current ${existing.version})` : 'resource not found',
      })
    }
    const seq = (existing?.version ?? 0) + 1
    const row: StoredResource = existing ?? { id, doc: {}, version: 0, versions: [], meta: [] }
    // 判重：内容与当前 head 相同 → 版本号不变、不产生版本行（rs-iot P0 同语义）
    if (existing && JSON.stringify(existing.doc) === JSON.stringify(doc)) {
      return { status: 'ok', version: row.version }
    }
    row.doc = jsonClone(doc)
    row.version = seq
    const vdoc: VersionDoc = { id, seq, ts: nowSec(), author, doc: jsonClone(doc) }
    // 版本行：不同内容才新增（同内容重复写沿用最近一次 seq——判重面）
    const last = row.versions[row.versions.length - 1]
    if (!last || JSON.stringify(last.doc) !== JSON.stringify(doc)) {
      row.versions.push(vdoc)
      row.meta.push(versionRow(id, doc, seq, author))
    }
    this.map.set(id, row)
    return { status: 'ok', version: seq }
  }

  remove(id: string): void {
    if (!this.map.delete(id)) throw notFound()
  }

  /** seq 降序（消费端 screens.versions 的既定形状） */
  versionMetas(id: string): VersionMeta[] {
    return [...this.get(id).meta].sort((a, b) => b.seq - a.seq)
  }

  versionDoc(id: string, seq: number): VersionDoc {
    const r = this.get(id)
    const v = r.versions.find((x) => x.seq === seq)
    if (!v) throw new HttpError(404, 'version not found')
    return v
  }

  /** 回滚：toVersion 正文成为 head；回滚前的 head 先固化为新版本行（回滚可再回滚） */
  rollback(id: string, toVersion: number, ifVersion: number | null | undefined, author: string): { status: string; version: number } {
    const r = this.get(id)
    if (toVersion < 1 || toVersion > r.version) throw new HttpError(404, 'version not found')
    const target = r.versions.find((x) => x.seq === toVersion)
    if (!target) throw new HttpError(404, 'version not found')
    return this.putVersion(id, target.doc as Record<string, unknown>, ifVersion ?? r.version, author)
  }
}

/** 四族统一门面（screens / scenes / symbols 同构；scenes 的校验在 server 路由层按 $schema 分流） */
export class MockDb {
  readonly screens = new ResourceStore('screens', /^[a-z0-9][a-z0-9-]*$/)
  readonly scenes = new ResourceStore('scenes', /^[a-z0-9][a-z0-9-]*$/)
  readonly symbols = new ResourceStore('symbols', /^[a-z0-9][a-z0-9-]*$/)

  private validate(s: ResourceStore, id: string): void {
    if (!s.idPattern.test(id)) throw new HttpError(400, { status: 'error', error: `invalid id: ${id}` })
  }

  family(plural: string): ResourceStore {
    const map: Record<string, ResourceStore> = { screens: this.screens, scenes: this.scenes, symbols: this.symbols }
    const s = map[plural]
    if (!s) throw notFound()
    return s
  }

  getDoc(plural: string, id: string): { id: string; doc: Record<string, unknown>; version: number } {
    const s = this.family(plural)
    this.validate(s, id)
    const r = s.get(id)
    return { id, doc: jsonClone(r.doc), version: r.version }
  }

  putDoc(plural: string, id: string, doc: Record<string, unknown>, ifVersion: number | null | undefined, author: string): { status: string; version: number } {
    const s = this.family(plural)
    this.validate(s, id)
    const before = s.has(id) ? s.get(id).version : 0
    const r = s.putVersion(id, doc, ifVersion, author)
    // 画面/场景/符号变更 → `screen` 命名事件（P0 运行页「画面已更新」横幅的数据源）
    if (r.version !== before) this.onMutate(plural, id, 'put', r.version, author)
    return r
  }

  deleteDoc(plural: string, id: string): void {
    const s = this.family(plural)
    this.validate(s, id)
    s.remove(id)
    this.onMutate(plural, id, 'delete', 0, 'sim')
  }

  rollbackDoc(plural: string, id: string, toVersion: number, ifVersion: number | null | undefined, author: string): { status: string; version: number } {
    const s = this.family(plural)
    this.validate(s, id)
    const r = s.rollback(id, toVersion, ifVersion, author)
    this.onMutate(plural, id, 'rollback', r.version, author)
    return r
  }

  // ---- 变更事件总线（server.ts 桥到 /api/v1/events 的 `screen` 命名事件） ----
  private listeners = new Set<(e: ScreenMutateEvent) => void>()
  onScreenEvent(fn: (e: ScreenMutateEvent) => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  private onMutate(resource: string, id: string, action: 'put' | 'delete' | 'rollback', version: number, actor: string): void {
    for (const fn of this.listeners) fn({ id, resource, action, version, actor, ts: new Date().toISOString() })
  }
}

export interface ScreenMutateEvent {
  id: string
  resource: string
  action: 'put' | 'delete' | 'rollback'
  version: number
  actor: string
  ts: string
}
