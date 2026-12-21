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
 *   底面贴地（y=0）——与孪生管线"模型落地"的约定一致。
 * - **枢轴约定（2026-12-14）**：GLB 若声明了枢轴（Sculta 写 `node.extras.sculta.pivot`，
 *   取值 `base` / `center` / `(x, y, z)`；声明了枢轴时**节点原点即枢轴点**），分两种含义：
 *   - `base` / `center` = **模型级枢轴**：放在**顶层节点**上时，归一化把该点摆到设备的放置点
 *     （x/z 归零）——内核的朝向组绕放置点转，于是设备绕作者指定的轴原地转。
 *   - `(x, y, z)` = **铰链件**：节点原点就落在那个世界点上（例如柜门铰链），
 *     宿主把它当"可摆动的件"，绕自身竖直轴开合（见 `HINGE_OPEN_RAD`）。
 *   未声明（或声明为 `origin`，含义是"没有可信枢轴"）→ 按包围盒底面中心兜底，
 *   用户自己导入的第三方 GLB 行为不变。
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

/** 铰链件开门角度（弧度，绕竖直轴）。负号 = 往 +z 侧开——柜门正面朝 +z，正对镜头 */
export const HINGE_OPEN_RAD = -1.25

/**
 * 当前选中的孪生设备 id。宿主在 3D 里点选时同步进来（`setGlbSelection`），
 * 铰链件据此开门——"点开柜门看里面"是这台引擎升级最直观的观感。
 */
let selectedTwinId: string | null = null

/** 宿主同步当前选中 id（选中变化时调一次即可） */
export function setGlbSelection(id: string | null): void {
  selectedTwinId = id
}

const prototypeCache = new Map<string, Promise<THREE.Group>>()

/** 把 public/models 下的 GLB 文件名解析成当前构建基路径下的 URL（dev '/'，部署 '/hmi/'）。 */
export function modelAssetUrl(file: string, baseUrl: string = import.meta.env.BASE_URL ?? '/'): string {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
  return `${base}models/${file.replace(/^\/+/, '')}`
}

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

/**
 * 节点声明的枢轴含义：
 * - `anchor`：模型级枢轴（`base` / `center`）——整台设备绕它转；
 * - `hinge`：铰链件（`(x, y, z)` 世界点）——这一件自己绕该点开合；
 * - `null`：没声明（或声明 `origin`，含义是"作者没挑过枢轴"）。
 */
export function pivotKindOf(node: THREE.Object3D): 'anchor' | 'hinge' | null {
  const raw = node.userData?.sculta?.pivot
  if (typeof raw !== 'string') return null
  const text = raw.trim()
  if (text === 'origin') return null
  if (text === 'base' || text === 'center') return 'anchor'
  if (text.startsWith('(')) return 'hinge'
  return null
}

/**
 * 模型级枢轴点（模型局部坐标，已含归一化缩放）。
 *
 * 只看**顶层节点**：嵌套在 group 里的声明是那一组自己的枢轴（多半是铰链），
 * 拿它当整台设备的锚点会把设备摆歪。
 * 顶层有多个声明时也不选——设备级锚点有歧义，宁可回退包围盒也不要挑一个随意的。
 */
function declaredAnchor(scene: THREE.Object3D): THREE.Vector3 | null {
  const hits: THREE.Vector3[] = []
  for (const child of scene.children) {
    if (pivotKindOf(child) !== 'anchor') continue
    hits.push(child.getWorldPosition(new THREE.Vector3()))
  }
  return hits.length === 1 ? hits[0] : null
}

/** 铰链件（节点原点落在作者指定的世界点上）——宿主按铰链件开合它们 */
export interface GlbHinge {
  node: THREE.Object3D
  /** 当前开合角（弧度），每帧向目标角缓动 */
  angle: number
}

/** 在一棵场景里找出全部铰链件 */
export function collectHinges(root: THREE.Object3D): GlbHinge[] {
  const hinges: GlbHinge[] = []
  root.traverse((o) => {
    if (pivotKindOf(o) === 'hinge') hinges.push({ node: o, angle: 0 })
  })
  return hinges
}

/**
 * 铰链件开合一步：向目标角缓动（`dt` 越大越快，但有上限——避免掉帧时瞬跳）。
 * 抽成纯函数是为了能直接单测"选中 → 摆开 / 取消选中 → 收回"。
 */
export function stepHinges(hinges: GlbHinge[], open: boolean, dt: number): void {
  const k = Math.min(1, dt * 6)
  for (const h of hinges) {
    h.angle += ((open ? HINGE_OPEN_RAD : 0) - h.angle) * k
    h.node.rotation.y = h.angle
  }
}

/**
 * 归一化：最大边 → targetSize；底面贴地；水平锚点 = 作者声明的枢轴（没有则包围盒中心）。
 * 返回后 scene 可直接 clone 使用。导出来是为了单测直接锁这两条分支。
 */
export function normalize(scene: THREE.Group, targetSize: number): void {
  scene.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(scene)
  const size = box.getSize(new THREE.Vector3())
  const maxDim = Math.max(size.x, size.y, size.z) || 1
  scene.scale.setScalar(targetSize / maxDim)
  scene.updateMatrixWorld(true)
  const box2 = new THREE.Box3().setFromObject(scene)
  const center = box2.getCenter(new THREE.Vector3())
  const anchor = declaredAnchor(scene)
  scene.position.x -= anchor ? anchor.x : center.x
  scene.position.z -= anchor ? anchor.z : center.z
  scene.position.y -= box2.min.y
}

/** 把 `.glb` 注册成孪生模型键。loader 失败 → 占位盒 + console.warn，不影响页面运行。 */
export function registerGlbModel(key: string, url: string, opts: GlbModelOptions = {}): void {
  const targetSize = opts.targetSize ?? 3
  registerTwinModel(key, (_item: TwinItem) => {
    const g = new THREE.Group()
    // 铰链件在 GLB 异步加载完成后才找得到（每台设备一份克隆，故按实例收集）
    const hinges: GlbHinge[] = []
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
      /**
       * 铰链件开合：选中这台设备 → 门绕铰链摆开（缓动，不是瞬跳）；
       * 取消选中 → 收回。`hinge.angle` 是每台设备自己的状态。
       */
      update: (dt: number, _t: number, _live: TwinLive): void => {
        if (!hinges.length) return
        stepHinges(hinges, selectedTwinId === _item.id, dt)
      },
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
        const clone = scene.clone(true)
        g.add(clone)
        hinges.length = 0
        hinges.push(...collectHinges(clone))
      })
      .catch((err) => {
        console.warn(`[twin] GLB 模型 ${key} 加载失败（保留占位盒）：`, String(err).slice(0, 120))
      })
    return model
  })
}
