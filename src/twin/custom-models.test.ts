/**
 * K4 的宿主侧接线（阶段 3 验收："registerTwinModel('my-symbol', fn) 注册的形状能在运行页出现"）。
 * 这里只锁"接线"：启动注册一次、键存在、构造器给出非空 group；渲染由 e2e 覆盖。
 */
import { describe, it, expect } from 'vitest'
import { getTwinModel, hasTwinModel } from '@iotgit/hmi-core/twin'
import type { TwinItem } from '@iotgit/hmi-core/twin'
import { buildCompressorModel, registerDemoTwinModels } from './custom-models'
import { modelAssetUrl } from './glb-models'
import { classifyTwin } from './classify'

describe('K4 宿主侧：compressor 模型', () => {
  it('启动注册后键在注册表里（重复调用幂等）', () => {
    expect(hasTwinModel('compressor')).toBe(false) // 单测进程未跑 main.ts
    registerDemoTwinModels()
    registerDemoTwinModels()
    expect(hasTwinModel('compressor')).toBe(true)
    expect(getTwinModel('compressor')).toBe(buildCompressorModel)
  })

  it('构造器只用 TwinItem 的尺寸给出一组几何（无 three 渲染也要有 children）', () => {
    const item = { w: 1.6, d: 1.2, top: 1.8 } as unknown as TwinItem
    const m = buildCompressorModel(item)
    expect(m.group.children.length).toBeGreaterThan(0)
    expect(m.spinners).toEqual([])
  })

  it('行业包 pi-compressor 的语义指向 compressor 键（宿主注册即生效）', () => {
    const cls = classifyTwin({ id: 'c', tag: 'pi-compressor', type: 'svg', props: {} } as never)!
    expect(cls.symbol!.model).toBe('compressor')
  })

  it('内置 GLB URL 跟随 Vite BASE_URL（/hmi/ 部署不会请求根 /models）', () => {
    expect(modelAssetUrl('cabinet.glb', '/')).toBe('/models/cabinet.glb')
    expect(modelAssetUrl('cabinet.glb', '/hmi/')).toBe('/hmi/models/cabinet.glb')
    expect(modelAssetUrl('/bracket.glb', '/hmi')).toBe('/hmi/models/bracket.glb')
  })
})
