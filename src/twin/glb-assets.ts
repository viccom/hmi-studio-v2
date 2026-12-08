/**
 * 本机 GLB 资产库（2026-12-08，三条人工路径之二：**在编辑器里导入 GLB 当 3D 模型**）。
 *
 * 为什么放 localStorage 而不是后端资源：
 * - 现有后端资源族只有 screens / scenes / symbols；塞进 `symbols` 会污染"符号模板"列表，
 *   塞进 `screens` 会出现在画面列表——两者都是 UX 回归；
 * - 专用资源族 `twin-models` 是 authoring 方案 §4.1 的正解，但要真后端加端点（本仓做不了）；
 * - 组态作者在自己机器上导入、自己看效果，localStorage 足够，且零迁移成本。
 *
 * 契约：
 * - 资产 = `{ id, name, dataUrl, bytes, savedAt }`，整库存在 `webhmi_twin_glb_assets`；
 * - 模型键 = `glb:<id>`（`glb:` 前缀是保留命名，与内置/注册表键不冲突）；
 * - 单一事实源：键 → 资产 id 的映射只在这一处拼，宿主的模型键下拉与运行期注册都走 `assetKey()`。
 *
 * **已知边界（如实）**：GLB 只带形状，不带 `update` 行为（转动/灯色/液位）；资产只在本机浏览器，
 * 换机器/清缓存后同一画面会落回占位盒（有 `console.warn`）。
 */
import { registerGlbModel } from './glb-models'

export const GLB_KEY_PREFIX = 'glb:'
export const GLB_STORE_KEY = 'webhmi_twin_glb_assets'
/** 单文件上限 4 MB（base64 后 ~5.4 MB，仍在常见 localStorage 5 MB 配额附近，超出由写入错误兜底） */
export const MAX_GLB_BYTES = 4 * 1024 * 1024

export interface GlbAsset {
  id: string
  name: string
  dataUrl: string
  bytes: number
  savedAt: number
}

export function assetKey(id: string): string {
  return GLB_KEY_PREFIX + id
}

/** 从模型键反查资产 id；不是 glb: 键返回 null */
export function assetIdOf(key: string | null | undefined): string | null {
  if (!key || !key.startsWith(GLB_KEY_PREFIX)) return null
  return key.slice(GLB_KEY_PREFIX.length)
}

function readAll(): Record<string, GlbAsset> {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(GLB_STORE_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, GlbAsset> = {}
    for (const [id, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (!v || typeof v !== 'object') continue
      const a = v as Partial<GlbAsset>
      if (typeof a.name !== 'string' || typeof a.dataUrl !== 'string') continue
      out[id] = { id, name: a.name, dataUrl: a.dataUrl, bytes: Number(a.bytes) || 0, savedAt: Number(a.savedAt) || 0 }
    }
    return out
  } catch {
    return {}
  }
}

function writeAll(all: Record<string, GlbAsset>): void {
  localStorage.setItem(GLB_STORE_KEY, JSON.stringify(all))
}

/** 本机资产清单（按导入时间倒序——下拉里最近导入的在前） */
export function listGlbAssets(): GlbAsset[] {
  return Object.values(readAll()).sort((a, b) => b.savedAt - a.savedAt)
}

/** 文件名 → 合法 id 片段（只留小写字母数字与连字符，中文等按 hash 兜底） */
function slugOf(name: string): string {
  const base = name.replace(/\.glb$/i, '').toLowerCase()
  const slug = base.replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32)
  return slug || 'model'
}

function fnv1a(bytes: Uint8Array): string {
  let h = 0x811c9dc5
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i]!
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

/** GLB 文件头必须是 `glTF`（4 字节魔数）——无效文件在入库前就拒掉，别让它变成运行时占位盒 */
export function isGlbMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x67 && bytes[1] === 0x6c && bytes[2] === 0x54 && bytes[3] === 0x46
}

function toBase64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return typeof btoa === 'function' ? btoa(bin) : Buffer.from(bytes).toString('base64')
}

/**
 * 导入一个 `.glb` 文件：校验 → 存本机 → 注册进孪生模型注册表。
 * 抛错信息是给人看的（文件太大 / 不是 GLB / 存储配额满）。
 */
export async function importGlbAsset(file: File): Promise<GlbAsset> {
  if (file.size > MAX_GLB_BYTES) {
    throw new Error(`GLB 太大（${(file.size / 1048576).toFixed(1)} MB），上限 ${MAX_GLB_BYTES / 1048576} MB`)
  }
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (!isGlbMagic(bytes)) throw new Error('不是有效的 GLB 文件（缺少 glTF 文件头）')
  const id = `${slugOf(file.name)}-${fnv1a(bytes)}`
  const asset: GlbAsset = {
    id,
    name: file.name,
    dataUrl: `data:model/gltf-binary;base64,${toBase64(bytes)}`,
    bytes: bytes.length,
    savedAt: Date.now(),
  }
  const all = readAll()
  all[id] = asset
  try {
    writeAll(all)
  } catch {
    throw new Error('本机存储已满：删掉一些导入的 GLB 再试（或换更小的模型）')
  }
  registerGlbModel(assetKey(id), asset.dataUrl)
  return asset
}

/** 删除一个本机资产（键随即消失；已存画面里指向它的实例会落占位盒） */
export function removeGlbAsset(id: string): void {
  const all = readAll()
  if (!all[id]) return
  delete all[id]
  writeAll(all)
}

/** 已注册进孪生注册表的 glb: 键（幂等）——宿主启动时调用一次，编辑器下拉与投影都能解析 */
export function registerSavedGlbAssets(): string[] {
  const keys: string[] = []
  for (const a of listGlbAssets()) {
    registerGlbModel(assetKey(a.id), a.dataUrl)
    keys.push(assetKey(a.id))
  }
  return keys
}
