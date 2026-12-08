/**
 * 模型键下拉选项（2026-12-08）：作者要在编辑器里"选一个已有形状"。
 * 锁三件事：分组顺序（我导入的 GLB 在前）、内置/注册键都列出且不带 generic、
 * 目录外键兜底出现（否则插件键在下拉里显示成裸值）。
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { modelKeyGroups, modelKeyLabel } from './model-key-options'
import { registerDemoTwinModels } from '../twin/custom-models'
import { assetKey, importGlbAsset } from '../twin/glb-assets'
import { saveSpec } from '../twin/spec-store'

registerDemoTwinModels()

const groups = () => modelKeyGroups(null)
const keysIn = (g: ReturnType<typeof groups>) => g.flatMap((x) => x.options.map((o) => o.key))

describe('3D 模型键下拉', () => {
  beforeEach(() => localStorage.clear())

  it('内置与已注册键都在，且 generic 不作为可选项', () => {
    const keys = keysIn(groups())
    for (const k of ['pump', 'tank', 'valve:ball', 'valve:butterfly', 'wt-turbine', 'compressor', 'forma-bracket']) {
      expect(keys, `缺 ${k}`).toContain(k)
    }
    expect(keys).not.toContain('generic')
  })

  it('标签是人话：目录里有的带中文名，没登记的显示键名', () => {
    expect(modelKeyLabel('valve:ball')).toBe('球阀（valve:ball）')
    expect(modelKeyLabel('pack-unknown-key')).toBe('pack-unknown-key')
  })

  it('导入了 GLB → 第一组是「我导入的 GLB」，键带 glb: 前缀', () => {
    return importGlbAsset({ name: 'bracket.glb', size: 8, arrayBuffer: async () => new Uint8Array([0x67, 0x6c, 0x54, 0x46, 1, 2, 3, 4]).buffer } as unknown as File)
      .then((a) => {
        const g = groups()
        expect(g[0]!.label).toBe('我导入的 GLB')
        expect(g[0]!.options[0]!.key).toBe(assetKey(a.id))
      })
  })

  it('当前图元是目录外的键（插件写的）→ 兜底单独一组，不漏显示', () => {
    const g = modelKeyGroups('pack-compressor')
    const keys = keysIn(g)
    expect(keys).toContain('pack-compressor')
    expect(g.at(-1)!.label).toContain('目录外')
    // 已在列表里的键不会重复兜底
    expect(keysIn(modelKeyGroups('pump')).filter((k) => k === 'pump')).toHaveLength(1)
  })

  it('我创建的模型（spec:）：排在 GLB 之后、内置之前，标签用模型名', () => {
    saveSpec({
      version: 1, id: 'my-valve', name: '我的阀', orientation: 'elevation',
      ref: { w: 1, h: 1, d: 1 },
      parts: [{ id: 'b', shape: 'box', size: [1, 1, 1], pos: [0, 0, 0], mat: 'steel' }],
    })
    const g = modelKeyGroups(null)
    const at = g.findIndex((x) => x.label === '我创建的模型')
    const builtinAt = g.findIndex((x) => x.label === '内置 / 已注册模型')
    expect(at).toBe(builtinAt - 1)
    expect(g[at]!.options[0]).toMatchObject({ key: 'spec:my-valve', label: '我的阀' })
  })
})
