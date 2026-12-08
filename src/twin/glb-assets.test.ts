/**
 * 本机 GLB 资产库 + 模型键下拉选项（2026-12-08，三条人工自建模型路径之二/三的共用数据层）。
 *
 * 这里只测**纯逻辑**：魔数校验、入库/列表/删除、键命名、下拉分组。
 * 真正把模型渲染出来要 WebGL（e2e 负责），单元测试只锁数据契约。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  assetIdOf, assetKey, GLB_STORE_KEY, importGlbAsset, isGlbMagic, listGlbAssets,
  MAX_GLB_BYTES, registerSavedGlbAssets, removeGlbAsset,
} from './glb-assets'

const glbBytes = (size = 64): Uint8Array => {
  const b = new Uint8Array(size)
  b.set([0x67, 0x6c, 0x54, 0x46]) // 'glTF'
  for (let i = 4; i < size; i++) b[i] = i & 0xff
  return b
}

const fileOf = (name: string, bytes: Uint8Array): File =>
  ({ name, size: bytes.length, arrayBuffer: async () => bytes.buffer }) as unknown as File

describe('GLB 本机资产库', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => { localStorage.clear(); vi.restoreAllMocks() })

  it('魔数校验：glTF 文件头才算 GLB', () => {
    expect(isGlbMagic(glbBytes())).toBe(true)
    expect(isGlbMagic(new Uint8Array([1, 2, 3, 4]))).toBe(false)
    expect(isGlbMagic(new Uint8Array([]))).toBe(false)
  })

  it('导入：入库、列表可见、键 = glb:<id>、可反查、可删除', async () => {
    const a = await importGlbAsset(fileOf('My Bracket.glb', glbBytes()))
    expect(a.id).toMatch(/^my-bracket-[0-9a-f]{8}$/)
    expect(assetKey(a.id)).toBe(`glb:${a.id}`)
    expect(assetIdOf(`glb:${a.id}`)).toBe(a.id)
    expect(assetIdOf('valve:ball')).toBeNull()
    expect(listGlbAssets().map((x) => x.id)).toEqual([a.id])
    // dataUrl 里带完整字节（base64 解回来要与原文件等长）
    const b64 = a.dataUrl.split(',')[1]!
    expect(Buffer.from(b64, 'base64').length).toBe(64)
    removeGlbAsset(a.id)
    expect(listGlbAssets()).toEqual([])
  })

  it('同一文件重复导入 → 同 id（内容 hash），不产生重复项', async () => {
    const f = fileOf('same.glb', glbBytes())
    const a = await importGlbAsset(f)
    const b = await importGlbAsset(f)
    expect(b.id).toBe(a.id)
    expect(listGlbAssets()).toHaveLength(1)
  })

  it('不是 GLB / 超出体积上限 → 明确报错且不入库', async () => {
    await expect(importGlbAsset(fileOf('x.glb', new Uint8Array([1, 2, 3, 4])))).rejects.toThrow(/不是有效的 GLB/)
    const big = new Uint8Array(MAX_GLB_BYTES + 1)
    big.set([0x67, 0x6c, 0x54, 0x46])
    await expect(importGlbAsset(fileOf('big.glb', big))).rejects.toThrow(/上限/)
    expect(listGlbAssets()).toEqual([])
  })

  it('启动注册：把本机资产全部登记成 glb: 模型键（幂等）', async () => {
    const a = await importGlbAsset(fileOf('one.glb', glbBytes(32)))
    const b = await importGlbAsset(fileOf('two.glb', glbBytes(48)))
    const keys = registerSavedGlbAssets()
    expect(keys.sort()).toEqual([assetKey(a.id), assetKey(b.id)].sort())
    expect(registerSavedGlbAssets()).toHaveLength(2) // 再次调用不重复登记
  })

  it('存储损坏时降级为空库而不是抛错', () => {
    localStorage.setItem(GLB_STORE_KEY, '{oops')
    expect(listGlbAssets()).toEqual([])
    localStorage.setItem(GLB_STORE_KEY, '"not-an-object"')
    expect(listGlbAssets()).toEqual([])
  })
})
