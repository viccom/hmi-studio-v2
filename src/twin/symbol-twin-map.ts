/**
 * 「3D 模型映射」的全库清单（2026-12-08）。
 *
 * 回答一个原来代码里查不到的问题：**每个 2D 图元到底落到哪个 3D 模型，是专属/共用/灰盒/不进 3D？**
 * 事实来源只有三处，本文件把它们合成一张表（纯函数，可单测）：
 *   ① `classifyTwin` 的判定（symbol / skip / area / link）；
 *   ② 模型键能不能解析（内核内置 `BUILTIN_MODEL_KEYS` / 注册表 `registeredTwinModelKeys()`）；
 *   ③ `model-catalog.ts` 的键类别声明（dedicated = 为该类物件定做 / family = 通用类别形状）。
 *
 * 四类（用户 2026-12-08 定的口径）：
 *   ① 有唯一对应的 3D 模型      —— 键 kind=dedicated
 *   ② 无唯一模型、共用通用类别   —— 键 kind=family
 *   ③ 只能落灰盒                —— model=generic 或键未注册
 *   ④ 不是可映射的图元          —— classify 判 skip / area（连线不是图元，不在此列）
 *
 * 明细里保留 `sharedWith` 与 flags：**共用是不是合理要人判断**（宿主球阀与行业包球阀共用
 * `valve:ball` 是对的；`pi-strainer-y`/`pi-flange` 落在 `valve:check` 就是错配——清单负责暴露）。
 */
import { BUILTIN_MODEL_KEYS, isBuiltinModelKey, hasTwinModel, registeredTwinModelKeys } from '@iotgit/hmi-core/twin'
import { allSymbols } from '../symbols/registry'
import { packSymbols } from '../symbols/pack-symbols'
import { classifyTwin, twinProvenanceOf } from './classify'
import type { TwinProvenance } from './classify'
import { MODEL_CATALOG, modelCatalogOf } from './model-catalog'
import type { TwinModelKind } from './model-catalog'

export type SymbolTwinTier = 1 | 2 | 3 | 4

export type SymbolTwinFlag =
  /** ③ 判成设备但没有语义 → S5 兜底灰盒 */
  | 'grey-box'
  /** ③ 有模型键但注册表里没有（拼写错误 / 插件版本漂移） */
  | 'unregistered-model'
  /** 键能解析，但 model-catalog 没登记（清单要补一行） */
  | 'uncatalogued'
  /** ① 专属键被多个图元用（同类物件共用正常；非同族则是错配，看 sharedWith 判断） */
  | 'dedicated-shared'
  /** ② 族键只有一个图元用（可以考虑升级为专属形状） */
  | 'family-single'

export interface SymbolTwinRow {
  id: string
  title: string
  origin: 'host' | 'pack'
  tier: SymbolTwinTier
  /** classify 实际给出的模型键；不进 3D 的为 null */
  model: string | null
  modelSource: 'builtin' | 'registry' | 'generic' | null
  kind: TwinModelKind | null
  declaredBy: TwinProvenance
  /** 同键的其它图元（不含自己，按 id 排序） */
  sharedWith: string[]
  flags: SymbolTwinFlag[]
  thumbnail: string
}

/** 图元全集：宿主自有 + 行业包（202 个；行业包经左面板注册链来的条目与这里同源） */
export interface SymbolSource {
  id: string
  title: string
  type: string
  origin: 'host' | 'pack'
  thumbnail: string
  /** 图元原始宽高（px）：工具页的 3D 预览按它造 2D 框，保持与符号一致的比例 */
  width?: number
  height?: number
}

export function symbolUniverse(): SymbolSource[] {
  return [
    ...allSymbols().map((s) => ({
      id: s.id, title: s.title, type: String(s.type), origin: 'host' as const,
      thumbnail: s.thumbnail ?? '', width: s.width, height: s.height,
    })),
    ...packSymbols().map((s) => ({
      id: s.id, title: s.title, type: String(s.type), origin: 'pack' as const,
      thumbnail: s.thumbnail ?? '', width: s.width, height: s.height,
    })),
  ]
}

const resolvable = (key: string): boolean => isBuiltinModelKey(key) || hasTwinModel(key)

/** 全库清单（纯函数）。调用前请确保宿主模型已注册（`registerDemoTwinModels()`），否则注册表键会显示"未注册"。 */
export function symbolTwinRows(universe: SymbolSource[] = symbolUniverse()): SymbolTwinRow[] {
  const judged = universe.map((s) => {
    const cls = classifyTwin({ id: s.id, tag: s.id, type: s.type, props: {} } as never)
    const model = cls?.symbol?.model ?? null
    return { source: s, cls, model, declaredBy: twinProvenanceOf(s.id, s.type) }
  })

  // 先统计每个键的使用者，再回填 sharedWith / tier（tier 依赖 kind，kind 依赖键）
  const users = new Map<string, string[]>()
  for (const j of judged) {
    if (!j.model) continue
    const list = users.get(j.model) ?? []
    list.push(j.source.id)
    users.set(j.model, list)
  }

  return judged
    .map(({ source, cls, model, declaredBy }): SymbolTwinRow => {
      const meta = modelCatalogOf(model)
      const kind = meta?.kind ?? null
      const isDevice = Boolean(cls?.symbol)
      const sharedWith = model ? (users.get(model) ?? []).filter((id) => id !== source.id).sort() : []
      const flags: SymbolTwinFlag[] = []
      let tier: SymbolTwinTier

      if (!isDevice) {
        tier = 4
      } else if (!model || model === 'generic' || !resolvable(model)) {
        tier = 3
        flags.push(model === 'generic' ? 'grey-box' : 'unregistered-model')
      } else {
        tier = kind === 'dedicated' ? 1 : 2
        if (!kind) flags.push('uncatalogued')
        if (kind === 'dedicated' && sharedWith.length > 0) flags.push('dedicated-shared')
        if (kind === 'family' && sharedWith.length === 0) flags.push('family-single')
      }

      return {
        id: source.id,
        title: source.title,
        origin: source.origin,
        tier,
        model,
        modelSource: !model ? null : !isDevice ? null : resolvable(model) ? (isBuiltinModelKey(model) ? 'builtin' : 'registry') : 'generic',
        kind,
        declaredBy,
        sharedWith,
        flags,
        thumbnail: source.thumbnail,
      }
    })
    .sort((a, b) => a.tier - b.tier || a.id.localeCompare(b.id))
}

export interface SymbolTwinKeyRow {
  key: string
  title: string
  kind: TwinModelKind | null
  source: 'builtin' | 'registry'
  ids: string[]
}

export interface SymbolTwinSummary {
  total: number
  tiers: Record<SymbolTwinTier, number>
  /** 有图元使用的键，按使用者数量降序 */
  keys: SymbolTwinKeyRow[]
  /** 可解析但没有任何图元使用（例如内核内置 `switch`） */
  unusedKeys: Array<{ key: string; source: 'builtin' | 'registry' }>
}

export function symbolTwinSummary(rows: SymbolTwinRow[]): SymbolTwinSummary {
  const tiers: Record<SymbolTwinTier, number> = { 1: 0, 2: 0, 3: 0, 4: 0 }
  for (const r of rows) tiers[r.tier] += 1

  const byKey = new Map<string, SymbolTwinKeyRow>()
  for (const r of rows) {
    if (!r.model || r.tier >= 3) continue
    const entry = byKey.get(r.model) ?? {
      key: r.model,
      title: modelCatalogOf(r.model)?.title ?? r.model,
      kind: r.kind,
      source: r.modelSource === 'registry' ? 'registry' : 'builtin',
      ids: [],
    }
    entry.ids.push(r.id)
    byKey.set(r.model, entry)
  }
  const keys = [...byKey.values()].sort((a, b) => b.ids.length - a.ids.length || a.key.localeCompare(b.key))

  const all = [
    ...BUILTIN_MODEL_KEYS.map((key) => ({ key, source: 'builtin' as const })),
    ...registeredTwinModelKeys().map((key) => ({ key, source: 'registry' as const })),
  ]
  const unusedKeys = all.filter((k) => !byKey.has(k.key))

  return { total: rows.length, tiers, keys, unusedKeys }
}

/** 目录里登记了、但当前没有任何键使用的条目（防 catalog 长草；`switch` 属预期的"内核保留键"） */
export function catalogKeysWithoutSymbols(): string[] {
  const used = new Set(symbolTwinRows().map((r) => r.model).filter((m): m is string => Boolean(m)))
  return Object.keys(MODEL_CATALOG).filter((k) => !used.has(k))
}
