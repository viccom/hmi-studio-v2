/**
 * 五类阀的 3D 形状必须**互不相同**（2026-12-08）。
 *
 * 背景：此前蝶阀 / 球阀 / 安全阀 / 电磁阀全部映射到 `valve:control`，四者在 3D 里几何完全一致，
 * 而它们的 2D 符号差别很大（蝶盘 / 球体+扳手 / 角式阀体+弹簧 / 线圈方块）——孪生要形似，
 * 这就等于没做。本文件用「几何指纹」（网格数 + 各类几何体计数 + 包围盒）把这条钉死：
 * 任何两个阀的指纹相同 ⇒ 又退回"同形"，用例即红。
 */
import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { buildModel, getTwinModel, isBuiltinModelKey, registerTwinModel } from '@iotgit/hmi-core/twin'
import type { TwinItem } from '@iotgit/hmi-core/twin'
import { classifyTwin } from './classify'
import { registerDemoTwinModels } from './custom-models'
import {
  buildBallValveModel, buildButterflyValveModel, buildSafetyValveModel, buildSolenoidValveModel,
} from './valve-models'

registerDemoTwinModels()

const item = (model: string): TwinItem => ({
  id: 'v1', model, x: 0, z: 0, w: 1.2, d: 0.6, h: 1.2, hx: 0.5, hz: 0.15, top: 1.35, rotY: 0,
  binding: 'state', fields: {}, threshold: 0.5, levelRange: [0, 100], label: 'V',
})

/** 几何指纹：网格总数 + 每种几何体数量 + 包围盒（保留 3 位小数） */
function fingerprint(model: TwinModel): string {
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

type TwinModel = ReturnType<typeof buildModel>

const KEYS = ['valve:gate', 'valve:butterfly', 'valve:ball', 'valve:safety', 'valve:solenoid'] as const

describe('五类阀各有专属 3D 形状', () => {
  it('五个模型键都能解析成构造器（gate 内置，其余来自注册表）', () => {
    expect(isBuiltinModelKey('valve:gate')).toBe(true) // 闸阀用手轮模型，内核自带
    for (const key of ['valve:ball', 'valve:butterfly', 'valve:safety', 'valve:solenoid']) {
      expect(getTwinModel(key), `${key} 未注册`).toBeTypeOf('function')
    }
  })

  it('五个键的几何指纹两两不同（同形即失败）', () => {
    const fps = KEYS.map((k) => ({ key: k, fp: fingerprint(buildModel(item(k))) }))
    const seen = new Map<string, string>()
    for (const { key, fp } of fps) {
      const dup = seen.get(fp)
      expect(dup, `${key} 与 ${dup} 的 3D 几何完全相同（应各自有形）`).toBeUndefined()
      seen.set(fp, key)
    }
  })

  it('每个阀都有可动的抓手（状态灯 + 各自的运动件语义）', () => {
    for (const key of ['valve:ball', 'valve:butterfly', 'valve:safety', 'valve:solenoid']) {
      const m = buildModel(item(key))
      expect(m.lamps.length, `${key} 缺状态灯`).toBeGreaterThan(0)
      expect(m.update, `${key} 缺逐帧更新（开合/吸合动不了）`).toBeTypeOf('function')
    }
  })

  it('开合状态真的改变几何（跑一帧后姿态不同）', () => {
    for (const key of ['valve:ball', 'valve:butterfly', 'valve:safety', 'valve:solenoid'] as const) {
      const m = buildModel(item(key))
      const pose = (): string => {
        const out: number[] = []
        m.group.updateMatrixWorld(true)
        m.group.traverse((o) => {
          // 三个轴都记：安全阀的提升杠杆绕 z 转，只记 x/y 会漏掉它
          if ((o as THREE.Group).isGroup || (o as THREE.Mesh).isMesh) {
            out.push(+o.rotation.x.toFixed(3), +o.rotation.y.toFixed(3), +o.rotation.z.toFixed(3), +o.position.y.toFixed(3))
          }
        })
        return out.join(',')
      }
      const closed = pose()
      // 连续喂"运行"若干帧（各模型用不同平滑系数，给足帧数）
      const live = { state: 'running' as const, running: true, runState: 'running' as const, level: null, value: 100 }
      for (let i = 0; i < 40; i++) m.update!(0.05, i * 0.05, live)
      m.group.updateMatrixWorld(true)
      expect(pose(), `${key} 运行后姿态没变（开合动画没接上）`).not.toBe(closed)
    }
  })
})

describe('图元 → 模型键的映射（分类表与图元定义两处一致）', () => {
  const CASES: Array<[string, string]> = [
    ['ah-gate-valve', 'valve:gate'],
    ['ah-butterfly-valve', 'valve:butterfly'],
    ['ah-ball-valve', 'valve:ball'],
    ['ah-safety-valve', 'valve:safety'],
    ['ah-solenoid-valve', 'valve:solenoid'],
    ['ah-check-valve', 'valve:check'],
  ]

  it('每个阀图元的语义给出自己的模型键', () => {
    for (const [tag, key] of CASES) {
      const cls = classifyTwin({ id: 'x', tag, type: 'svg', props: {} } as never)!
      expect(cls.symbol?.model, `${tag} 的模型键不对`).toBe(key)
    }
  })

  it('五类可动阀的模型键互不重复；止回阀（无执行机构）不与它们同键', () => {
    const keys = CASES.map(([, k]) => k)
    expect(new Set(keys).size, '仍有阀共用同一模型键').toBe(keys.length)
  })
})
