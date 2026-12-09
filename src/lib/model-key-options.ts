/**
 * 「3D 属性 → 3D 模型」下拉的选项（2026-12-08，人工自建模型的第一条路径：**换用已有模型键**）。
 *
 * 选项来源三处，按"作者最可能想要的顺序"分组：
 * 1. **我导入的 GLB**（`glb:` 键）——本机资产库里最近导入的在前；
 * 2. **内置 / 已注册模型键**——内核 11 键 + 宿主注册（五阀 / 压缩机 / 风机 / Sculta 支架）；
 * 3. 当前图元若已有"目录里没有"的键（插件/手写），单独补一条，避免下拉显示成裸值。
 *
 * 标签给人看：`中文名（键）`；目录没登记的键直接显示键名（`/twin-models` 会把它标 uncatalogued）。
 */
import { BUILTIN_MODEL_KEYS, registeredTwinModelKeys } from '@iotgit/hmi-core/twin'
import { MODEL_CATALOG } from '../twin/model-catalog'
import { assetKey, listGlbAssets } from '../twin/glb-assets'
import { listSpecs } from '../twin/spec-store'
import { specKey } from '../twin/spec-types'

export interface ModelKeyOption {
  key: string
  label: string
  /** 副标题：专属 / 族 / GLB 资产 / 未登记 */
  hint: string
}

export interface ModelKeyGroup {
  label: string
  options: ModelKeyOption[]
}

const HINTS: Record<string, string> = { dedicated: '专属', family: '族' }

/** 一个键的人话标签（弹提示、报告、下拉都用它） */
export function modelKeyLabel(key: string): string {
  const meta = MODEL_CATALOG[key]
  return meta ? `${meta.title}（${key}）` : key
}

function hintOf(key: string): string {
  if (key.startsWith('glb:')) return 'GLB 资产'
  const meta = MODEL_CATALOG[key]
  return meta ? HINTS[meta.kind] ?? '模型' : '未登记'
}

/** 下拉分组；`current` 传入图元当前模型键（可选），用于兜底展示目录外的键 */
export function modelKeyGroups(current?: string | null): ModelKeyGroup[] {
  const groups: ModelKeyGroup[] = []

  const assets = listGlbAssets()
  if (assets.length) {
    groups.push({
      label: '我导入的 GLB',
      options: assets.map((a) => ({ key: assetKey(a.id), label: a.name, hint: `${(a.bytes / 1024).toFixed(0)} KB` })),
    })
  }

  const specs = listSpecs()
  if (specs.length) {
    groups.push({
      label: '我创建的模型',
      options: specs.map((s) => ({ key: specKey(s.id), label: s.name, hint: `${s.parts.length} 个部件` })),
    })
  }

  const keys = [...new Set([...BUILTIN_MODEL_KEYS, ...registeredTwinModelKeys()])]
    .filter((k) => k !== 'generic') // generic 是兜底，不是可选形状
    .sort((a, b) => modelKeyLabel(a).localeCompare(modelKeyLabel(b), 'zh'))

  groups.push({
    label: '内置 / 已注册模型',
    options: keys.map((k) => ({ key: k, label: modelKeyLabel(k), hint: hintOf(k) })),
  })

  const all = new Set(keys)
  if (current && current !== 'generic' && !all.has(current)) {
    groups.push({ label: '当前图元（目录外）', options: [{ key: current, label: current, hint: hintOf(current) }] })
  }
  return groups
}
