/**
 * spec 本机存储（2026-12-08 方案 §7）：`localStorage` 键 `webhmi_twin_specs` = `{ [id]: spec }`。
 *
 * 与 GLB 资产库同款边界：只在本机浏览器、与 GLB 共用 ~5 MB 配额；换机器/清缓存后画面里的
 * `spec:` 键会落 generic + model-missing（可观测，不静默）。真后端资源族 `twin-models`
 * 落地后这里只换存取实现，编译与注册不动。
 *
 * 多标签页：同 id 后写覆盖（方案 §4.5），不做锁。
 */
import {
  SPEC_VERSION, type TwinModelSpec,
} from './spec-types'

export const SPEC_STORE_KEY = 'webhmi_twin_specs'

export interface SpecExportBundle {
  version: typeof SPEC_VERSION
  specs: TwinModelSpec[]
}

function isSpecLike(v: unknown): v is TwinModelSpec {
  if (!v || typeof v !== 'object') return false
  const s = v as Partial<TwinModelSpec>
  return typeof s.id === 'string' && typeof s.name === 'string' && Array.isArray(s.parts)
}

function readAll(): Record<string, TwinModelSpec> {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(SPEC_STORE_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, TwinModelSpec> = {}
    for (const [id, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (isSpecLike(v)) out[id] = { ...v, id }
    }
    return out
  } catch {
    return {}
  }
}

function writeAll(all: Record<string, TwinModelSpec>): void {
  localStorage.setItem(SPEC_STORE_KEY, JSON.stringify(all))
}

/** 我的模型（按最后写入倒序——设计器列表/下拉都用这个顺序） */
export function listSpecs(): TwinModelSpec[] {
  return Object.values(readAll()).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
}

export function getSpec(id: string): TwinModelSpec | null {
  return readAll()[id] ?? null
}

/** 保存（新增或覆盖）。返回落库后的 spec（带 updatedAt） */
export function saveSpec(spec: TwinModelSpec): TwinModelSpec {
  const saved: TwinModelSpec = { ...spec, version: SPEC_VERSION, updatedAt: Date.now() }
  const all = readAll()
  all[saved.id] = saved
  try {
    writeAll(all)
  } catch {
    throw new Error('本机存储已满：删掉一些模型（或 GLB）再试')
  }
  return saved
}

export function deleteSpec(id: string): void {
  const all = readAll()
  if (!all[id]) return
  delete all[id]
  writeAll(all)
}

export function renameSpec(id: string, name: string): TwinModelSpec | null {
  const cur = readAll()[id]
  if (!cur) return null
  const saved = saveSpec({ ...cur, name: name.trim() || cur.name })
  return saved
}

/** 复制成新模型（新 id；名字加「副本」；深拷贝，避免两侧共享部件数组） */
export function copySpec(id: string, newId: string): TwinModelSpec | null {
  const cur = readAll()[id]
  if (!cur) return null
  const copy = JSON.parse(JSON.stringify(cur)) as TwinModelSpec
  copy.id = newId
  copy.name = `${cur.name} 副本`
  return saveSpec(copy)
}

/** 导出（`{version:1, specs:[…]}`；不传 ids = 全部） */
export function exportSpecs(ids?: string[]): string {
  const all = readAll()
  const specs = (ids ?? Object.keys(all)).map((id) => all[id]).filter((s): s is TwinModelSpec => !!s)
  const bundle: SpecExportBundle = { version: SPEC_VERSION, specs }
  return JSON.stringify(bundle, null, 2)
}

/**
 * 导入（同款 bundle；已用 id 后写覆盖）。合法性由 `spec-io` 调用方先行校验。
 * 返回被写入的 spec 列表。
 */
export function importSpecs(bundle: { specs: TwinModelSpec[] }): TwinModelSpec[] {
  const all = readAll()
  const saved: TwinModelSpec[] = []
  for (const s of bundle.specs) {
    if (!isSpecLike(s)) continue
    const one: TwinModelSpec = { ...s, version: SPEC_VERSION, updatedAt: Date.now() }
    all[one.id] = one
    saved.push(one)
  }
  writeAll(all)
  return saved
}

/** 当前画面里哪些图元挂着这个键（设计器删除前提示；跨画面不扫，文档写明） */
export function usedByInDoc(doc: unknown, key: string): string[] {
  const ids: string[] = []
  const json = (doc as { json?: unknown } | null)?.json
  if (!Array.isArray(json)) return ids
  for (const it of json) {
    if (!it || typeof it !== 'object') continue
    const twin3d = (it as { twin3d?: { model?: unknown } }).twin3d
    if (twin3d && twin3d.model === key) ids.push(String((it as { id?: unknown }).id ?? '?'))
  }
  return ids
}
