/**
 * 光伏电站六件套 3D 模型（2026-12-09）。
 *
 * 锁四件事：
 * 1. 六个键都能解析（内置或注册表），且拿到的是**不同形状**（几何指纹两两不同，
 *    也与既有阀/风机/压缩机不同——同形就等于没做）；
 * 2. 每个模型都有状态灯和 `update`（否则运行时看不出状态）；
 * 3. 电池的 SoC 条必须跟着 `live.level` 缩放（2D 的 SOC 液柱与 3D 是同一个点位）；
 * 4. 目录登记为 dedicated（/twin-models 不标 uncatalogued），图元 twin 元数据指向这些键。
 */
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { getTwinModel, isBuiltinModelKey } from '@iotgit/hmi-core/twin'
import type { TwinItem, TwinLive } from '@iotgit/hmi-core/twin'
import { registerDemoTwinModels } from './custom-models'
import { modelCatalogOf } from './model-catalog'
import { classifyTwin } from './classify'
import {
  buildPvArrayModel, buildPvBatteryModel, buildPvBreakerModel, buildPvBusbarModel,
  buildPvInverterModel, buildPvTransformerModel,
} from './pv-models'

registerDemoTwinModels()

const item = (model: string, over: Partial<TwinItem> = {}): TwinItem => ({
  id: 'pv1', model, x: 0, z: 0, w: 2, d: 2, h: 2, hx: 1, hz: 1, top: 2,
  rotY: 0, binding: 'state', fields: {}, threshold: 0.5, levelRange: [0, 100], label: 'PV', ...over,
})

const live = (over: Partial<TwinLive> = {}): TwinLive =>
  ({ state: 'running', running: true, runState: 'running', level: null, value: null, ...over })

const BUILDERS: Array<[string, (i: TwinItem) => ReturnType<typeof buildPvArrayModel>]> = [
  ['pv-array', buildPvArrayModel],
  ['pv-inverter', buildPvInverterModel],
  ['pv-transformer', buildPvTransformerModel],
  ['pv-breaker', buildPvBreakerModel],
  ['pv-busbar', buildPvBusbarModel],
  ['pv-battery', buildPvBatteryModel],
]

/** 几何指纹：网格数 + 几何体计数 + 包围盒（与 valve-models.test 同法） */
function fingerprint(model: ReturnType<typeof buildPvArrayModel>): string {
  const counts: Record<string, number> = {}
  let meshes = 0
  const box = new THREE.Box3()
  model.group.updateMatrixWorld(true)
  model.group.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    meshes += 1
    const t = m.geometry.type
    counts[t] = (counts[t] ?? 0) + 1
    box.expandByObject(m)
  })
  const size = box.getSize(new THREE.Vector3())
  const sig = Object.keys(counts).sort().map((k) => `${k}x${counts[k]}`).join(',')
  return `${meshes}|${sig}|${size.x.toFixed(3)}x${size.y.toFixed(3)}x${size.z.toFixed(3)}`
}

describe('光伏六件套：注册与形状', () => {
  it('六个键都能解析（注册表优先），且不是内置键（避免遮蔽内核）', () => {
    for (const [key] of BUILDERS) {
      expect(isBuiltinModelKey(key), `${key} 不该是内置键`).toBe(false)
      expect(getTwinModel(key), `${key} 未注册`).toBeTypeOf('function')
    }
  })

  it('六个形状的几何指纹两两不同（同形 = 白做）', () => {
    const fps = BUILDERS.map(([key, build]) => ({ key, fp: fingerprint(build(item(key))) }))
    const seen = new Map<string, string>()
    for (const { key, fp } of fps) {
      expect(seen.get(fp), `${key} 与 ${seen.get(fp)} 同形`).toBeUndefined()
      seen.set(fp, key)
    }
    // 每个指纹都带实体（网格数 > 0，不是空组）
    for (const { fp } of fps) expect(Number(fp.split('|')[0])).toBeGreaterThan(0)
  })

  it('每个模型都有状态灯与 update，喂 40 帧后灯色确实变了', () => {
    for (const [key, build] of BUILDERS) {
      const m = build(item(key))
      expect(m.lamps.length, `${key} 没有状态灯`).toBeGreaterThan(0)
      expect(m.update, `${key} 没有 update`).toBeTypeOf('function')
      m.update!(1 / 60, 0, live())
      const on = (m.lamps[0]!.material as THREE.MeshStandardMaterial).color.getHexString()
      for (let i = 0; i < 40; i++) m.update!(1 / 60, i / 60, live({ state: 'stopped', running: false }))
      const off = (m.lamps[0]!.material as THREE.MeshStandardMaterial).color.getHexString()
      expect(off, `${key} 运行/停机灯色相同`).not.toBe(on)
    }
  })

  it('电池 SoC 条随 live.level 缩放（0.8 → 0.8，0 → 最小可见宽度）', () => {
    const m = buildPvBatteryModel(item('pv-battery'))
    const scales = (): number[] => {
      const out: number[] = []
      m.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) out.push((o as THREE.Mesh).scale.x) })
      return out
    }
    m.update!(1 / 60, 0, live({ level: 0.8 }))
    expect(scales().some((v) => Math.abs(v - 0.8) < 1e-6)).toBe(true)
    m.update!(1 / 60, 0, live({ level: 0 }))
    expect(scales().some((v) => Math.abs(v - 0.001) < 1e-6)).toBe(true)
  })

  it('六个键在模型目录里登记为 dedicated', () => {
    for (const [key] of BUILDERS) {
      const meta = modelCatalogOf(key)
      expect(meta, `${key} 未登记`).toBeDefined()
      expect(meta!.kind).toBe('dedicated')
    }
  })

  it('图元的 twin 元数据指向这些键（分类器读得到）', () => {
    const pairs: Array<[string, string]> = [
      ['ah-solar-array', 'pv-array'], ['ah-inverter', 'pv-inverter'], ['ah-transformer', 'pv-transformer'],
      ['ah-breaker', 'pv-breaker'], ['ah-busbar', 'pv-busbar'], ['ah-battery', 'pv-battery'],
    ]
    for (const [tag, key] of pairs) {
      const cls = classifyTwin({ id: tag, type: 'svg', tag, props: {} } as never)
      expect(cls?.symbol?.model, `${tag} 没指向 ${key}`).toBe(key)
    }
  })
})
