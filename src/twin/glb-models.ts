/**
 * GLB 模型桥（B2 最小实现，2026-12-08）：把外部建模工具（Sculta / Blender / img2threejs GLB 目标）
 * 产出的 `.glb` 注册成孪生模型键——`registerGlbModel(key, url)`。
 *
 * 设计（对应 docs/plans/2026-12-08-twin-model-authoring.md §7）：
 * - builder 同步返回 `TwinModel`（TwinModel 契约不变：{ group, update?, spinners, lamps, liquids }），
 *   group 里先放一个占位小盒；GLTFLoader 异步加载完成后**换入**真模型（group.clear + add clone）——
 *   加载失败则保留占位盒并 console.warn（设备不可见比报错更糟，灰盒语义由 classify 层管）。
 * - 同一 URL 只加载一次（模块级 Promise 缓存），多实例 clone 共享几何/材质。
 * - 归一化：GLB 原始单位不定（Sculta 按脚本单位），按包围盒最大边缩放到 `targetSize`（米），
 *   中心 x/z 归零、底面贴地（y=0）——与孪生管线"模型落地、占地中心对齐"的约定一致。
 * - 阴影：traverse 设 castShadow/receiveShadow。
 *
 * 已知边界：静态形状（无骨骼动画）；行为件（转动/灯）后续用节点命名约定（spin_/lamp_（命名约定））扩展。
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { registerTwinModel } from '@iotgit/hmi-core/twin'
import type { TwinItem, TwinLive, TwinModel } from '@iotgit/hmi-core/twin'

export interface GlbModelOptions {
  /** 归一化后的最大边长（米）；缺省 3 —— TwinStage 相机 12m 下限内的安全尺寸 */
  targetSize?: number
  /** 加载失败时的占位盒颜色（缺省深灰） */
  placeholderColor?: string
}

const prototypeCache = new Map<string, Promise<THREE.Group>>()

function loadGltfScene(url: string): Promise<THREE.Group> {
  const hit = prototypeCache.get(url)
  if (hit) return hit
  const p = new Promise<THREE.Group>((resolve, reject) => {
    new GLTFLoader().load(
      url,
      (gltf) => resolve(gltf.scene),
      undefined,
      (err) => reject(err instanceof Error ? err : new Error(String(err))),
    )
  })
  prototypeCache.set(url, p)
  return p
}

/** 归一化：最大边 → targetSize；中心 x/z 归零、底面贴地。返回后 scene 可直接 clone 使用 */
function normalize(scene: THREE.Group, targetSize: number): void {
  scene.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(scene)
  const size = box.getSize(new THREE.Vector3())
  const maxDim = Math.max(size.x, size.y, size.z) || 1
  scene.scale.setScalar(targetSize / maxDim)
  scene.updateMatrixWorld(true)
  const box2 = new THREE.Box3().setFromObject(scene)
  const center = box2.getCenter(new THREE.Vector3())
  scene.position.x -= center.x
  scene.position.z -= center.z
  scene.position.y -= box2.min.y
}

/** 把 `.glb` 注册成孪生模型键。loader 失败 → 占位盒 + console.warn，不影响页面运行。 */
export function registerGlbModel(key: string, url: string, opts: GlbModelOptions = {}): void {
  const targetSize = opts.targetSize ?? 3
  registerTwinModel(key, (_item: TwinItem) => {
    const g = new THREE.Group()
    const placeholder = new THREE.Mesh(
      new THREE.BoxGeometry(0.8, 0.8, 0.8),
      new THREE.MeshStandardMaterial({ color: opts.placeholderColor ?? '#3d444c', metalness: 0.1, roughness: 0.6 }),
    )
    placeholder.castShadow = true
    placeholder.receiveShadow = true
    g.add(placeholder)
    const model: TwinModel = {
      group: g,
      spinners: [],
      lamps: [],
      liquids: [],
      update: (_dt: number, _t: number, _live: TwinLive): void => {},
    }
    loadGltfScene(url)
      .then((scene) => {
        normalize(scene, targetSize)
        scene.traverse((o) => {
          const m = o as THREE.Mesh
          if (m.isMesh) {
            m.castShadow = true
            m.receiveShadow = true
          }
        })
        g.clear()
        g.add(scene.clone(true))
      })
      .catch((err) => {
        console.warn(`[twin] GLB 模型 ${key} 加载失败（保留占位盒）：`, String(err).slice(0, 120))
      })
    return model
  })
}
