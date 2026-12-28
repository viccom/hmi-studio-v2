/**
 * voltrus WTP 水厂三件 3D 模型（2026-12-28）。
 *
 * 锁五件事：
 * 1. 三个键都能解析（注册表），且不是内置键（避免遮蔽内核）；
 * 2. 几何指纹两两不同，也与垂直场景四件 / 光伏六件 / 内核内置键不同（同形就等于没做）；
 * 3. 每个模型都有状态灯和 `update`，喂运行 / 停机后灯色确实变了；
 * 4. 重力滤池的水头损失条随 `live.value` 缩放（0–3 m 观测量自归一到 0..1；2.4 → 0.8，0 → 最小可见高度）；
 * 5. 澄清池传动桥在运行态会转（spinners 非空且 rotation.y 变化）；三键在目录里为 dedicated，
 *    三个图元的 twin 节合法且分类器读得到对应模型键。
 */
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { BUILTIN_MODEL_KEYS, buildModel, getTwinModel, isBuiltinModelKey, validateTwinRegisterMeta } from '@iotgit/hmi-core/twin'
import type { TwinItem, TwinLive } from '@iotgit/hmi-core/twin'
import { registerDemoTwinModels } from './custom-models'
import { modelCatalogOf } from './model-catalog'
import { classifyTwin } from './classify'
import { allSymbols } from '../symbols/registry'
import { buildAirBlowerModel, buildClarifierModel, buildGravityFilterModel } from './wtp-models'
import {
  buildConveyorModel, buildGensetModel, buildPowerMeterModel, buildTankHorizontalModel,
} from './vertical-models'
import {
  buildPvArrayModel, buildPvBatteryModel, buildPvBreakerModel, buildPvBusbarModel,
  buildPvInverterModel, buildPvTransformerModel,
} from './pv-models'

registerDemoTwinModels()

const item = (model: string, over: Partial<TwinItem> = {}): TwinItem => ({
  id: 'w1', model, x: 0, z: 0, w: 2, d: 2, h: 2, hx: 1, hz: 1, top: 2,
  rotY: 0, binding: 'state', fields: {}, threshold: 0.5, levelRange: [0, 100], label: 'W', ...over,
})

const live = (over: Partial<TwinLive> = {}): TwinLive =>
  ({ state: 'running', running: true, runState: 'running', level: null, value: null, ...over })

const BUILDERS: Array<[string, (i: TwinItem) => ReturnType<typeof buildClarifierModel>]> = [
  ['clarifier', buildClarifierModel],
  ['gravity-filter', buildGravityFilterModel],
  ['air-blower', buildAirBlowerModel],
]

const OTHER_BUILDERS: Array<[string, (i: TwinItem) => ReturnType<typeof buildGensetModel>]> = [
  ['genset', buildGensetModel],
  ['tank-horizontal', buildTankHorizontalModel],
  ['power-meter', buildPowerMeterModel],
  ['conveyor', buildConveyorModel],
  ['pv-array', buildPvArrayModel],
  ['pv-inverter', buildPvInverterModel],
  ['pv-transformer', buildPvTransformerModel],
  ['pv-breaker', buildPvBreakerModel],
  ['pv-busbar', buildPvBusbarModel],
  ['pv-battery', buildPvBatteryModel],
]

/** 几何指纹：网格数 + 几何体计数 + 包围盒（与 vertical-models.test / pv-models.test 同法） */
function fingerprint(model: ReturnType<typeof buildClarifierModel>): string {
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

describe('水厂三件套：注册与形状', () => {
  it('三个键都能解析（注册表），且不是内置键（避免遮蔽内核）', () => {
    for (const [key] of BUILDERS) {
      expect(isBuiltinModelKey(key), `${key} 不该是内置键`).toBe(false)
      expect(getTwinModel(key), `${key} 未注册`).toBeTypeOf('function')
    }
  })

  it('三个形状的几何指纹两两不同，也与垂直四件 / 光伏六件 / 内核内置键不同', () => {
    const own = BUILDERS.map(([key, build]) => ({ key, fp: fingerprint(build(item(key))) }))
    const seen = new Map<string, string>()
    for (const { key, fp } of own) {
      expect(seen.get(fp), `${key} 与 ${seen.get(fp)} 同形`).toBeUndefined()
      seen.set(fp, key)
      expect(Number(fp.split('|')[0]), `${key} 是空组`).toBeGreaterThan(0)
    }
    const others = [
      ...OTHER_BUILDERS.map(([key, build]) => ({ key, fp: fingerprint(build(item(key))) })),
      ...BUILTIN_MODEL_KEYS.map((key) => ({ key, fp: fingerprint(buildModel(item(key))) })),
    ]
    for (const { key, fp } of others) {
      expect(seen.get(fp), `${key} 与水厂三件的 ${seen.get(fp)} 同形`).toBeUndefined()
      seen.set(fp, key)
    }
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

  it('澄清池传动桥在运行态会转（spinners 非空且 rotation.y 变化）', () => {
    const m = buildClarifierModel(item('clarifier'))
    expect(m.spinners.length, 'clarifier 没有 spinners').toBeGreaterThan(0)
    const before = m.spinners.map((s) => s.rotation.y)
    for (let i = 0; i < 30; i++) m.update!(1 / 60, i / 60, live())
    expect(m.spinners.some((s, i) => Math.abs(s.rotation.y - before[i]!) > 1e-3), 'clarifier 运行态不转').toBe(true)
  })

  it('鼓风机两转子在运行态反向转（spinners 非空且逐件 rotation.z 变化）', () => {
    const m = buildAirBlowerModel(item('air-blower'))
    expect(m.spinners.length, 'air-blower 没有 spinners').toBeGreaterThanOrEqual(2)
    const before = m.spinners.map((s) => s.rotation.z)
    for (let i = 0; i < 30; i++) m.update!(1 / 60, i / 60, live())
    expect(m.spinners.some((s, i) => Math.abs(s.rotation.z - before[i]!) > 1e-3), 'air-blower 运行态不转').toBe(true)
  })

  it('重力滤池水头损失条随 live.value 缩放（2.4 → 0.8，0 → 最小可见高度）', () => {
    const m = buildGravityFilterModel(item('gravity-filter'))
    expect(m.liquids.length, '重力滤池没有登记损失条部件').toBeGreaterThan(0)
    const scales = (): number[] => {
      const out: number[] = []
      m.group.traverse((o) => { if (o === m.liquids[0]) out.push(o.scale.y) })
      return out
    }
    m.update!(1 / 60, 0, live({ value: 2.4 }))
    expect(scales().some((v) => Math.abs(v - 0.8) < 1e-6)).toBe(true)
    m.update!(1 / 60, 0, live({ value: 0 }))
    expect(scales().some((v) => Math.abs(v - 0.001) < 1e-6)).toBe(true)
  })

  it('三个键在模型目录里登记为 dedicated', () => {
    for (const [key] of BUILDERS) {
      const meta = modelCatalogOf(key)
      expect(meta, `${key} 未登记`).toBeDefined()
      expect(meta!.kind).toBe('dedicated')
    }
  })

  it('图元的 twin 节合法，且分类器读得到对应模型键', () => {
    const pairs: Array<[string, string]> = [
      ['ah-clarifier', 'clarifier'], ['ah-gravity-filter', 'gravity-filter'], ['ah-air-blower', 'air-blower'],
    ]
    for (const [tag, key] of pairs) {
      const s = allSymbols().find((x) => x.id === tag)
      expect(s, `${tag} 未注册`).toBeTruthy()
      expect(s!.twin, `${tag} 缺 twin 节`).toBeTruthy()
      expect(validateTwinRegisterMeta(s!.twin), `${tag} 的 twin 节不合法`).toEqual([])
      const cls = classifyTwin({ id: tag, type: 'svg', tag, props: {} } as never)
      expect(cls?.symbol?.model, `${tag} 没指向 ${key}`).toBe(key)
    }
  })
})
