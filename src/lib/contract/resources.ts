/**
 * 资源族存储契约（rs-iot MetaKind 机制：screens / scenes / symbols 三族同构；
 * 实测见 lib/screens.ts F4/P0 文件头与 mock-backend/store.ts M1 注释）：
 * - 列表：GET /api/v1/<plural> → { <plural>: string[] }
 * - 取回：GET /<id> → {id, doc, version}；不存在 404 **纯文本** "resource not found"
 *   （ApiError.body 是字符串——与 409 的 JSON 体不同形）；scenes 族对非 3D 文档 422（mock）
 * - 写入：PUT /<id> 全量 body；可选 ?if_version=n 乐观锁——不符 409 {current_version, message}
 *   （消费端读 body.current_version：store-adapter.ts / EditView 冲突文案）；
 *   判重：同内容重复 PUT 版本号不变、不产生版本行（PutResult.version = 当前 head 版本号）
 * - 删除：DELETE /<id> → {status:'ok'}（rs-iot 幂等；mock 缺资源抛 404 文本——仿真差异）
 * - 版本：GET /<id>/versions → {versions: VersionMeta[]}（seq 降序）；expired = 正文过 TTL
 *   （取回 410；mock 无 TTL 恒 false）；GET /<id>/versions/:seq → VersionDoc（404 文本）
 * - 回滚：POST /<id>/rollback {to_version} + 可选 if_version → PutResult
 *   （回滚前 head 先固化为新版本行——回滚可再回滚；to_version 越界 404）
 * - 变更事件：put/delete/rollback → /api/v1/events 的 `screen` 命名事件（ResourceMutateEvent）；
 *   mock 只对 screens 族发且 resource 固定 "screen"（scenes/symbols 变更不发事件）
 *
 * 实现映射（族 → 客户端面）：
 *   screens → screensApi（lib/screens.ts，全 7 端点 = ResourceStore）
 *   scenes  → sceneStore（modules3d/store.ts，7 端点 + getRaw 原始取回 = SceneStore）
 *   symbols → symbolsApi（lib/symbols-api.ts，仅 CRUD 4 端点 = ResourceCrud——rs-iot P3a 契约；
 *             mock server 路由族虽同构支持 versions，客户端不暴露）
 */

export interface VersionMeta {
  seq: number
  /** 该内容成为 head 的 Unix 秒 */
  ts: number
  /** JWT sub（`hmi-mcp` = AI 写作） */
  author: string
  size: number
  sha: string
  /** 正文已过 TTL（取回将 410）；mock 后端无 TTL 恒 false */
  expired: boolean
}

/** 单版取回（GET /<id>/versions/<seq>）：doc = 当时的完整文档 */
export interface VersionDoc<Doc = unknown> {
  id: string
  seq: number
  ts: number
  author: string
  doc: Doc
}

/** 写入成功响应（version = 本次写入后的版本号；判重命中 = 当前版本号不变） */
export interface PutResult {
  status: string
  version: number
}

/** 409 乐观锁冲突响应体 */
export interface VersionConflict {
  current_version: number
  message?: string
}

/** 取回响应（GET /<id>） */
export interface ResourceDoc<Doc> {
  id: string
  doc: Doc
  version: number
}

/** 资源族 CRUD 面（三族公共下限；symbols 族到此为止——P3a 四端点） */
export interface ResourceCrud<Doc> {
  list(): Promise<string[]>
  get(id: string): Promise<ResourceDoc<Doc>>
  put(id: string, doc: Doc, ifVersion?: number): Promise<PutResult>
  del(id: string): Promise<unknown>
}

/** 资源族完整面（screens/scenes：CRUD + 版本/乐观锁/回滚） */
export interface ResourceStore<Doc> extends ResourceCrud<Doc> {
  /** 版本列表（seq 降序；expired 行只可看正文不可回滚） */
  versions(id: string): Promise<VersionMeta[]>
  /** 单版取回（404 无该版 / 410 正文过期 → ApiError） */
  versionDoc(id: string, seq: number): Promise<VersionDoc<Doc>>
  /** 回滚：toVersion 正文成为新 head；回滚可再回滚 */
  rollback(id: string, toVersion: number, ifVersion?: number): Promise<PutResult>
}

/** scenes 族（sceneStore）：getRaw 原始取回——不校验 $schema，doc 以 unknown 透传（列表页自行过滤） */
export interface SceneStore<Doc> extends ResourceStore<Doc> {
  getRaw(id: string): Promise<ResourceDoc<unknown>>
}

export type ResourceAction = 'put' | 'delete' | 'rollback'

/** 资源变更事件（/api/v1/events 的 `screen` 命名事件；运行页据此提示「画面已更新」） */
export interface ResourceMutateEvent {
  id: string
  /** 资源种类（rs-iot 语义 "screen" | "theme"；mock 固定 "screen"，scenes/symbols 变更不发事件） */
  resource: string
  action: ResourceAction
  version: number
  actor?: string
  ts?: string
}
