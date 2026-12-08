/**
 * spec → 内核模型构造器（2026-12-08 方案 §6，B1 的数据层）。
 *
 * `specToBuilder(spec)` 用内核导出的 `mesh / MAT / pipeStub / flange / lamp` 拼装；
 * 四类行为（开合转 / 滑块 / 状态灯 / 液位）由一个通用解释器生成 `update(dt,t,live)`。
 *
 * 两条尺度契约（改了会让管线脱开 / 形状被拉伸）：
 * - elevation / plan：`k = min(top/ref.h, w/ref.w, d/ref.d)`，**整体均匀缩放**；
 * - inline：`s = min(w,d) × anchor.lengthFactor`，部件按 `s/ref.w` 缩放并抬到 `PIPE_Y`，
 *   底管 `pipeStub(-s/2, s/2)`、法兰 `±s×flangeAt` 由编译器自动补（spec 不用手写）。
 *
 * 注册：模型键 `spec:<id>`；`registerSavedSpecs()` 在 ViewView / TwinPane / TwinModelsView 启动时调用。
 * 注册表优先于内置键——`spec:` 前缀是硬要求，裸键会遮蔽内置模型。
 */
import * as THREE from 'three'
import { shallowRef } from 'vue'
import { MAT, PIPE_R, PIPE_Y, STATE_COLOR, flange, lamp, mesh, pipeStub, registerTwinModel } from '@iotgit/hmi-core/twin'
import type { Parts, TwinItem, TwinLive, TwinModel, TwinModelBuilder } from '@iotgit/hmi-core/twin'
import { listSpecs } from './spec-store'
import {
  specKey, type SpecAxis, type SpecPart, type SpecPartSize, type TwinModelSpec,
} from './spec-types'

/** 注册表版本号（方案 §4.4）：spec 增删改后 +1，宿主把 `MtTwinViewer` 的 :key 带上它强制重建 */
export const modelsRev = shallowRef(0)

export function bumpModelsRev(): void {
  modelsRev.value += 1
}

const num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d)
const segsOf = (v: unknown, d = 32): number => Math.max(3, Math.min(128, Math.round(num(v, d))))
const sizeObj = (size: SpecPartSize | [number, number, number]): SpecPartSize =>
  (Array.isArray(size) ? {} : size) as SpecPartSize

/** 轴向 → 欧拉角（圆柱/管段/法兰的"轴向"是几何自带方向，要用旋转表达） */
function axisEuler(axis: SpecAxis): [number, number, number] {
  return axis === 'x' ? [0, 0, Math.PI / 2] : axis === 'z' ? [Math.PI / 2, 0, 0] : [0, 0, 0]
}

const axisOf = (part: SpecPart): SpecAxis => sizeObj(part.size).axis ?? (part.shape === 'flange' ? 'x' : 'y')

/** 一个部件的基本体（校验的包围盒与编译共用同一份几何，避免"校验通过但形状不同"） */
export function partGeometry(part: SpecPart): THREE.BufferGeometry {
  const o = sizeObj(part.size)
  switch (part.shape) {
    case 'box': {
      const s = Array.isArray(part.size) ? part.size : [num(o.r), num(o.h), num(o.r)]
      return new THREE.BoxGeometry(num(s[0], 1), num(s[1], 1), num(s[2], 1))
    }
    case 'cylinder':
    case 'pipe': {
      const r = num(o.r, 0)
      return new THREE.CylinderGeometry(r, r, num(o.h, 0), segsOf(o.segs))
    }
    case 'sphere':
      return new THREE.SphereGeometry(num(o.r, 0), 24, 16)
    case 'cone':
      return new THREE.CylinderGeometry(num(o.r1, 0), num(o.r0, 0), num(o.h, 0), segsOf(o.segs))
    case 'torus':
      return new THREE.TorusGeometry(num(o.R, 0), num(o.r, 0), 12, 32)
    case 'flange':
      // 厚度取内核 flange() 的约定：0.05
      return new THREE.CylinderGeometry(num(o.r, 0), num(o.r, 0), 0.05, 20)
  }
}

interface BuiltSpec {
  root: THREE.Group
  /** 部件 id → 该件的组（旋转/滑动/液位作用在它上面） */
  groups: Map<string, THREE.Group>
  /** 部件 id → 该件的网格（灯行为换材质） */
  meshes: Map<string, THREE.Mesh>
  /** 缩放系数 k（测试核对 62/38 式契约用） */
  k: number
  /** inline 的沿管长度 s；非 inline 为 0 */
  s: number
}

/** 按 spec 的层级建出部件树（不挂行为） */
function buildParts(spec: TwinModelSpec): BuiltSpec {
  const groups = new Map<string, THREE.Group>()
  const meshes = new Map<string, THREE.Mesh>()
  const container = new THREE.Group()
  for (const part of spec.parts) {
    const g = new THREE.Group()
    g.name = part.id
    g.position.set(num(part.pos?.[0]), num(part.pos?.[1]), num(part.pos?.[2]))
    const rot = part.rot ?? axisEuler(axisOf(part))
    g.rotation.set(num(rot[0]), num(rot[1]), num(rot[2]))
    const m = mesh(g, partGeometry(part), MAT[part.mat] ?? MAT.steel)
    groups.set(part.id, g)
    meshes.set(part.id, m)
  }
  for (const part of spec.parts) {
    const g = groups.get(part.id)!
    const parent = part.parent ? groups.get(part.parent) : undefined
    ;(parent ?? container).add(g)
  }
  return { root: container, groups, meshes, k: 1, s: 0 }
}

/** 编译出最终挂到场景里的组：尺度、inline 底管/法兰 */
export function buildSpecGroup(spec: TwinModelSpec, item?: TwinItem): BuiltSpec {
  const built = buildParts(spec)
  const ref = { w: num(spec.ref?.w, 1), h: num(spec.ref?.h, 1), d: num(spec.ref?.d, 1) }
  const root = new THREE.Group()
  root.add(built.root)
  let k = 1
  let s = 0
  if (spec.orientation === 'inline') {
    const lf = num(spec.anchor?.inline?.lengthFactor, 0.85)
    const fa = num(spec.anchor?.inline?.flangeAt, 0.22)
    s = item ? Math.min(item.w, item.d) * lf : ref.w * 0.85
    k = s / Math.max(1e-6, ref.w)
    // 底管 + 两端法兰：管线端点就贴这两片（内核约定，spec 不用手写）
    pipeStub(root, -s / 2, s / 2)
    flange(root, -s * fa)
    flange(root, s * fa)
    built.root.position.y = PIPE_Y
  } else if (item) {
    k = Math.min(
      item.top / Math.max(1e-6, ref.h),
      item.w / Math.max(1e-6, ref.w),
      item.d / Math.max(1e-6, ref.d),
    )
  }
  built.root.scale.setScalar(k)
  built.k = k
  built.s = s
  return { ...built, root }
}

const isRunning = (live: TwinLive): boolean => live.running || live.state === 'running'

function stateLampColor(live: TwinLive, colorOn: string, colorOff: string): { color: string; intensity: number } {
  if (live.state === 'fault') return { color: STATE_COLOR.fault, intensity: 1.8 }
  if (isRunning(live)) return { color: colorOn, intensity: 1.6 }
  return { color: colorOff, intensity: 0.1 }
}

/** 四类行为的解释器：每类返回一个 `(dt,t,live)`；未匹配的部件跳过（校验已拦） */
function compileBehaviors(spec: TwinModelSpec, built: BuiltSpec): Array<(dt: number, t: number, live: TwinLive) => void> {
  const updates: Array<(dt: number, t: number, live: TwinLive) => void> = []
  for (const b of spec.behaviors ?? []) {
    const g = built.groups.get(b.part)
    const m = built.meshes.get(b.part)
    if (!g) continue
    if (b.type === 'state-rotate') {
      const ease = Math.min(0.9, Math.max(0.01, num((b as { ease?: number }).ease, 0.15)))
      g.rotation[b.axis] = num(b.closed)
      updates.push((_dt, _t, live) => {
        const target = isRunning(live) ? num(b.open) : num(b.closed)
        g.rotation[b.axis] += (target - g.rotation[b.axis]) * ease
      })
    } else if (b.type === 'state-slide') {
      const ease = Math.min(0.9, Math.max(0.01, num((b as { ease?: number }).ease, 0.15)))
      g.position[b.axis] = num(b.closed)
      updates.push((_dt, _t, live) => {
        const target = isRunning(live) ? num(b.open) : num(b.closed)
        g.position[b.axis] += (target - g.position[b.axis]) * ease
      })
    } else if (b.type === 'lamp') {
      if (!m) continue
      updates.push((_dt, _t, live) => {
        const { color, intensity } = stateLampColor(live, b.colorOn, b.colorOff ?? '#9aa3ad')
        m.material = lamp(color, intensity)
      })
    } else {
      const lo = num(b.range?.[0], 0)
      const hi = Math.max(lo + 1e-6, num(b.range?.[1], 100))
      updates.push((_dt, _t, live) => {
        const pct = typeof live.level === 'number' ? live.level * 100 : 0
        g.scale.y = Math.max(0.02, Math.min(1, (pct - lo) / (hi - lo)))
      })
    }
  }
  return updates
}

/** spec → 内核构造器（注册进 `registerTwinModel`） */
export function specToBuilder(spec: TwinModelSpec): TwinModelBuilder {
  return (item: TwinItem): TwinModel => {
    const built = buildSpecGroup(spec, item)
    const parts: Parts = { spinners: [], lamps: [], liquids: [] }
    for (const b of spec.behaviors ?? []) {
      // 登记给诊断/测试用（内核运行只看 update）；灯与液位各自落在对应槽
      if (b.type === 'lamp') {
        const m = built.meshes.get(b.part)
        if (m) parts.lamps.push(m)
      } else if (b.type === 'level-fill') {
        const g = built.groups.get(b.part)
        if (g) parts.liquids.push(g)
      }
    }
    const updates = compileBehaviors(spec, built)
    return {
      group: built.root,
      spinners: parts.spinners,
      lamps: parts.lamps,
      liquids: parts.liquids,
      update: updates.length ? (dt, t, live) => { for (const u of updates) u(dt, t, live) } : undefined,
    }
  }
}

/** 几何指纹：网格数 + 各类几何体计数 + 包围盒（保留 3 位小数，与 valve-models.test 同法） */
export function specFingerprint(spec: TwinModelSpec): string {
  const { root } = buildSpecGroup(spec)
  const counts: Record<string, number> = {}
  let meshes = 0
  const box = new THREE.Box3()
  root.updateMatrixWorld(true)
  root.traverse((o) => {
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

/** spec 部件的实际包围盒尺寸（校验「ref 与实际偏差 >10%」用；不含 inline 的自动底管） */
export function specPartBounds(spec: TwinModelSpec): { w: number; h: number; d: number } {
  const { root } = buildParts(spec)
  const box = new THREE.Box3()
  root.updateMatrixWorld(true)
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (m.isMesh) box.expandByObject(m)
  })
  if (box.isEmpty()) return { w: 0, h: 0, d: 0 }
  const size = box.getSize(new THREE.Vector3())
  return { w: size.x, h: size.y, d: size.z }
}

/** 注册 / 覆盖一个 spec 的模型键（保存后调用；+modelsRev 让既有场景重建） */
export function registerSpecModel(spec: TwinModelSpec): string {
  const key = specKey(spec.id)
  registerTwinModel(key, specToBuilder(spec))
  bumpModelsRev()
  return key
}

/** 注销（删除模型时调用） */
export function unregisterSpecModel(id: string): void {
  registerTwinModel(specKey(id), null)
  bumpModelsRev()
}

/** 启动登记本机所有 spec（幂等）；返回登记的键 */
export function registerSavedSpecs(): string[] {
  const keys: string[] = []
  for (const spec of listSpecs()) {
    registerTwinModel(specKey(spec.id), specToBuilder(spec))
    keys.push(specKey(spec.id))
  }
  if (keys.length) bumpModelsRev()
  return keys
}
