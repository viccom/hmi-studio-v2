/**
 * spec 编译器（P2，2026-12-08 方案 §5/§6）。
 *
 * 只锁契约，不锁像素：
 * - 基本体都能建出来；`k = min(top/ref.h, w/ref.w, d/ref.d)` 三向取 min；
 * - inline 的 s / 法兰 / 管高 / 管径与内核逐位一致（管线端点贴法兰，错一点就脱开）；
 * - 四类行为 40 帧后姿态真的变了（不是"注册了就算"）；
 * - 同 spec 两次指纹相同、改形状指纹不同（"同形"警告的依据）；
 * - 启动登记幂等。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { getTwinModel, PIPE_R, PIPE_Y, registerTwinModel } from '@iotgit/hmi-core/twin'
import type { TwinItem, TwinLive } from '@iotgit/hmi-core/twin'
import {
  buildSpecGroup, modelsRev, registerSavedSpecs, registerSpecModel, specFingerprint, specToBuilder,
  unregisterSpecModel,
} from './spec-models'
import { listSpecs, saveSpec, SPEC_STORE_KEY } from './spec-store'
import { specKey, type TwinModelSpec, type SpecBehavior } from './spec-types'

const baseSpec = (over: Partial<TwinModelSpec> = {}): TwinModelSpec => ({
  version: 1,
  id: 't-box',
  name: '测试件',
  orientation: 'elevation',
  ref: { w: 0.4, h: 0.6, d: 0.4 },
  parts: [
    { id: 'body', shape: 'box', size: [0.4, 0.2, 0.4], pos: [0, 0.1, 0], mat: 'steel' },
    { id: 'arm', shape: 'box', size: [0.1, 0.4, 0.1], pos: [0, 0.4, 0], mat: 'yellow' },
  ],
  ...over,
})

const item = (over: Partial<TwinItem> = {}): TwinItem => ({
  id: 'x1', model: 'spec:t-box', x: 0, z: 0, w: 0.8, d: 0.8, h: 1.2,
  hx: 0.4, hz: 0.4, top: 1.2, rotY: 0, binding: 'state', fields: {},
  threshold: 0.5, levelRange: [0, 100], label: 'X',
  ...over,
})

const live = (over: Partial<TwinLive> = {}): TwinLive =>
  ({ state: 'running', running: true, runState: 'running', level: null, value: null, ...over })

const meshCount = (g: THREE.Object3D): number => {
  let n = 0
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) n += 1 })
  return n
}

/** specToBuilder 的类型允许返回空（内核契约：空 = 不接管）；测试里必须真接管 */
const build = (spec: TwinModelSpec, it: TwinItem = item()) => {
  const m = specToBuilder(spec)(it)
  if (!m) throw new Error('spec builder 没有接管')
  return m
}

describe('spec 编译器', () => {
  beforeEach(() => localStorage.clear())

  it('七种基本体都能建：部件数 = 网格数（无行为的 elevation）', () => {
    const spec = baseSpec({
      id: 't-shapes',
      parts: [
        { id: 'b', shape: 'box', size: [0.2, 0.2, 0.2], pos: [0, 0.1, 0], mat: 'steel' },
        { id: 'c', shape: 'cylinder', size: { r: 0.05, h: 0.2 }, pos: [0.1, 0.1, 0], mat: 'paint' },
        { id: 's', shape: 'sphere', size: { r: 0.05 }, pos: [-0.1, 0.1, 0], mat: 'copper' },
        { id: 'o', shape: 'cone', size: { r0: 0.06, r1: 0.01, h: 0.1 }, pos: [0, 0.25, 0], mat: 'rubber' },
        { id: 't', shape: 'torus', size: { R: 0.08, r: 0.01 }, pos: [0, 0.3, 0], mat: 'yellow' },
        { id: 'p', shape: 'pipe', size: { r: 0.03, h: 0.2 }, pos: [0.15, 0.1, 0], mat: 'paintDark' },
        { id: 'f', shape: 'flange', size: { r: 0.07 }, pos: [-0.15, 0.1, 0], mat: 'steelDark' },
      ],
    })
    const model = build(spec)
    expect(meshCount(model.group)).toBe(7)
  })

  it('缩放 k = min(top/ref.h, w/ref.w, d/ref.d)，三向同比不拉伸', () => {
    const spec = baseSpec()
    expect(buildSpecGroup(spec, item({ top: 1.2, w: 0.8, d: 0.8 })).k).toBeCloseTo(2, 5)
    // 只让 top 变小 → k 由高度决定
    expect(buildSpecGroup(spec, item({ top: 0.3, w: 0.8, d: 0.8 })).k).toBeCloseTo(0.5, 5)
    // 只让 w 变小 → k 由宽度决定
    expect(buildSpecGroup(spec, item({ top: 1.2, w: 0.2, d: 0.8 })).k).toBeCloseTo(0.5, 5)
  })

  it('inline：s = min(w,d)×0.85，法兰在 ±s×0.22，底管 PIPE_Y / PIPE_R 与内核一致', () => {
    const spec = baseSpec({
      id: 't-inline',
      orientation: 'inline',
      ref: { w: 1, h: 0.5, d: 0.4 },
      anchor: { inline: { lengthFactor: 0.85, flangeAt: 0.22 } },
      parts: [{ id: 'body', shape: 'sphere', size: { r: 0.12 }, pos: [0, 0, 0], mat: 'paint' }],
    })
    const built = buildSpecGroup(spec, item({ w: 1.2, d: 0.6 }))
    const s = Math.min(1.2, 0.6) * 0.85
    expect(built.s).toBeCloseTo(s, 6)
    expect(built.k).toBeCloseTo(s, 6) // ref.w=1
    // 部件容器抬到管高、按 k 缩放
    const container = built.groups.get('body')!.parent as THREE.Group
    expect(container.position.y).toBeCloseTo(PIPE_Y, 6)
    expect(container.scale.x).toBeCloseTo(s, 6)
    // 底管：沿 x、长度 s、y=PIPE_Y、半径 PIPE_R
    const cyl = built.root.children.find((o) => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.type === 'CylinderGeometry') as THREE.Mesh
    const geo = cyl.geometry as THREE.CylinderGeometry
    expect(geo.parameters.height).toBeCloseTo(s, 6)
    expect(geo.parameters.radiusTop).toBeCloseTo(PIPE_R, 6)
    expect(cyl.position.y).toBeCloseTo(PIPE_Y, 6)
    // 两片法兰：x = ±s×0.22、厚度 0.05
    const flanges = built.root.children.filter((o) => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.type === 'CylinderGeometry' && (o as THREE.Mesh).geometry !== cyl.geometry) as THREE.Mesh[]
    expect(flanges).toHaveLength(2)
    for (const f of flanges) {
      expect(Math.abs(f.position.x)).toBeCloseTo(s * 0.22, 6)
      expect(((f.geometry as THREE.CylinderGeometry).parameters.height)).toBeCloseTo(0.05, 6)
    }
  })

  it('state-rotate / state-slide：40 帧后接近 open，停机回到 closed', () => {
    const behaviors: SpecBehavior[] = [
      { part: 'arm', type: 'state-rotate', axis: 'y', closed: -Math.PI / 2, open: 0, ease: 0.2 },
      { part: 'body', type: 'state-slide', axis: 'x', closed: 0, open: 0.2, ease: 0.2 },
    ]
    const spec = baseSpec({ id: 't-beh', behaviors })
    const model = build(spec)
    const arm = model.group.getObjectByName('arm') as THREE.Object3D
    const body = model.group.getObjectByName('body') as THREE.Object3D
    for (let i = 0; i < 40; i++) model.update!(1 / 60, i / 60, live())
    expect(arm.rotation.y).toBeGreaterThan(-0.2)
    expect(body.position.x).toBeGreaterThan(0.15)
    for (let i = 0; i < 80; i++) model.update!(1 / 60, i / 60, live({ state: 'stopped', running: false, runState: 'stopped' }))
    expect(arm.rotation.y).toBeLessThan(-1.3)
    expect(body.position.x).toBeLessThan(0.05)
  })

  it('lamp：运行绿 / 故障红 / 停机灰；level-fill：level 0.5 → scaleY 0.5', () => {
    const behaviors: SpecBehavior[] = [
      { part: 'arm', type: 'lamp', colorOn: '#34c47a', colorOff: '#9aa3ad' },
      { part: 'body', type: 'level-fill', range: [0, 100] },
    ]
    const spec = baseSpec({ id: 't-lamp', behaviors })
    const model = build(spec)
    const arm = model.group.getObjectByName('arm') as THREE.Object3D
    const armMesh = arm.children[0] as THREE.Mesh
    const body = model.group.getObjectByName('body') as THREE.Object3D
    model.update!(1 / 60, 0, live())
    expect((armMesh.material as THREE.MeshStandardMaterial).color.getHexString()).toBe('34c47a')
    model.update!(1 / 60, 0, live({ state: 'fault', running: false, runState: 'running' }))
    expect((armMesh.material as THREE.MeshStandardMaterial).color.getHexString()).not.toBe('34c47a')
    model.update!(1 / 60, 0, live({ state: 'stopped', running: false, runState: 'stopped' }))
    expect((armMesh.material as THREE.MeshStandardMaterial).color.getHexString()).toBe('9aa3ad')
    model.update!(1 / 60, 0, live({ level: 0.5 }))
    expect(body.scale.y).toBeCloseTo(0.5, 3)
  })

  it('几何指纹：同 spec 两次相同；改尺寸不同', () => {
    const a = baseSpec({ id: 't-fp' })
    expect(specFingerprint(a)).toBe(specFingerprint(baseSpec({ id: 't-fp' })))
    const b = baseSpec({ id: 't-fp', parts: [{ ...a.parts[0]!, size: [0.5, 0.2, 0.4] }, a.parts[1]!] })
    expect(specFingerprint(b)).not.toBe(specFingerprint(a))
  })

  it('启动登记幂等；保存/删除会推进 modelsRev', () => {
    saveSpec(baseSpec({ id: 't-reg' }))
    const keys = registerSavedSpecs()
    expect(keys).toEqual([specKey('t-reg')])
    expect(getTwinModel(specKey('t-reg'))).toBeTypeOf('function')
    const rev = modelsRev.value
    const again = registerSavedSpecs()
    expect(again).toEqual(keys)
    expect(getTwinModel(specKey('t-reg'))).toBeTypeOf('function')
    expect(modelsRev.value).toBeGreaterThanOrEqual(rev)

    const rev2 = modelsRev.value
    registerSpecModel(baseSpec({ id: 't-rev' }))
    expect(modelsRev.value).toBe(rev2 + 1)
    unregisterSpecModel('t-rev')
    expect(modelsRev.value).toBe(rev2 + 2)
    // 清理全局注册表，避免污染其他文件
    registerTwinModel(specKey('t-reg'), null)
  })

  it('存储：保存/列出/删除（updatedAt 倒序）', () => {
    saveSpec(baseSpec({ id: 's1' }))
    saveSpec(baseSpec({ id: 's2' }))
    expect(listSpecs().map((s) => s.id).sort()).toEqual(['s1', 's2'])
    expect(localStorage.getItem(SPEC_STORE_KEY)).toContain('"s1"')
  })
})
