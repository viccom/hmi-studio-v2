/**
 * GLB 归一化的**枢轴分支**（`glb-models.ts` 的 `normalize`）。
 *
 * 为什么要锁这两条分支：孪生线里内核的朝向组绕**设备放置点**旋转（`facing.rotation.y`，
 * 见 hmi-core `src/twin/scene.ts` 的 `buildItem`）。所以"模型归一化后哪个点落在放置点上"
 * 直接决定设备旋转时是**原地转**还是**甩着转**：
 * - GLB 声明了枢轴（Sculta 写 `node.extras.sculta.pivot`）→ 用作者声明的那个点；
 * - 没声明 / 声明 `origin` / 多个声明 → 回退包围盒底面中心（第三方导入 GLB 的老行为，不能变）。
 *
 * 这里只测纯几何：真渲染要 WebGL（e2e 负责）。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { normalize, pivotKindOf, collectHinges, stepHinges, HINGE_OPEN_RAD } from './glb-models'

/**
 * 造一个"枢轴故意不在包围盒中心"的场景：
 * 声明节点放在 x=0.2，几何偏在它左边 → 枢轴落在包围盒的 +x 边，与包围盒中心可区分。
 */
function sceneWith(pivotKinds: (string | null)[]): THREE.Group {
  const root = new THREE.Group()
  pivotKinds.forEach((kind, index) => {
    const node = new THREE.Group()
    node.position.set(index === 0 ? 0.2 : -0.2, 0, 0)
    if (kind) node.userData = { sculta: { pivot: kind } }
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.2, 0.4))
    mesh.position.set(index === 0 ? -0.2 : 0.2, -0.1, 0)
    node.add(mesh)
    root.add(node)
  })
  return root
}

const bboxOf = (scene: THREE.Group): THREE.Box3 => {
  scene.updateMatrixWorld(true)
  return new THREE.Box3().setFromObject(scene)
}

describe('GLB 归一化的枢轴约定', () => {
  it('声明了枢轴：把作者声明的点摆到放置点（x/z 归零）', () => {
    const scene = sceneWith(['base'])
    normalize(scene, 3)

    const node = scene.children[0] as THREE.Group
    const pivot = node.getWorldPosition(new THREE.Vector3())
    expect(pivot.x).toBeCloseTo(0, 6)
    expect(pivot.z).toBeCloseTo(0, 6)

    // 枢轴在包围盒边上 → 模型整体偏在一侧，证明用的不是包围盒中心
    const box = bboxOf(scene)
    expect(box.getCenter(new THREE.Vector3()).x).not.toBeCloseTo(0, 3)
    // 但底面仍然贴地（y=0 是孪生线的硬不变式，与枢轴无关）
    expect(box.min.y).toBeCloseTo(0, 6)
  })

  it('没声明枢轴：回退包围盒底面中心（第三方 GLB 的老行为）', () => {
    const scene = sceneWith([null])
    normalize(scene, 3)

    const box = bboxOf(scene)
    expect(box.getCenter(new THREE.Vector3()).x).toBeCloseTo(0, 6)
    expect(box.getCenter(new THREE.Vector3()).z).toBeCloseTo(0, 6)
    expect(box.min.y).toBeCloseTo(0, 6)
  })

  it('声明 origin：等于"没声明"，仍走包围盒兜底', () => {
    const scene = sceneWith(['origin'])
    normalize(scene, 3)

    const box = bboxOf(scene)
    expect(box.getCenter(new THREE.Vector3()).x).toBeCloseTo(0, 6)
  })

  it('多个声明（多 part 场景）：设备级锚点有歧义，回退包围盒兜底', () => {
    const scene = sceneWith(['base', 'base'])
    normalize(scene, 3)

    const box = bboxOf(scene)
    expect(box.getCenter(new THREE.Vector3()).x).toBeCloseTo(0, 6)
  })

  it('归一化后最大边 = targetSize', () => {
    const scene = sceneWith(['base'])
    normalize(scene, 3)

    const size = bboxOf(scene).getSize(new THREE.Vector3())
    expect(Math.max(size.x, size.y, size.z)).toBeCloseTo(3, 6)
  })
})

describe('铰链件约定', () => {
  it('pivotKindOf 区分三种语义', () => {
    const node = (pivot?: string) => {
      const g = new THREE.Group()
      if (pivot !== undefined) g.userData = { sculta: { pivot } }
      return g
    }
    expect(pivotKindOf(node('base'))).toBe('anchor')
    expect(pivotKindOf(node('center'))).toBe('anchor')
    expect(pivotKindOf(node('(-0.29, -0.19, 0.94)'))).toBe('hinge')
    expect(pivotKindOf(node('origin'))).toBeNull()
    expect(pivotKindOf(node())).toBeNull()
    expect(pivotKindOf(node('garbage'))).toBeNull()
  })

  it('collectHinges 找出场景里全部铰链件（含嵌套在 group 里的）', () => {
    const root = new THREE.Group()
    const group = new THREE.Group()
    const door = new THREE.Group()
    door.userData = { sculta: { pivot: '(-0.29, -0.19, 0.94)' } }
    group.add(door)
    root.add(group)
    const shell = new THREE.Group()
    shell.userData = { sculta: { pivot: 'origin' } }
    root.add(shell)

    const hinges = collectHinges(root)
    expect(hinges).toHaveLength(1)
    expect(hinges[0].node).toBe(door)
    expect(hinges[0].angle).toBe(0)
  })

  it('stepHinges：选中 → 趋近开门角；取消选中 → 收回 0', () => {
    const root = new THREE.Group()
    const door = new THREE.Group()
    door.userData = { sculta: { pivot: '(0, 0, 0)' } }
    root.add(door)
    const hinges = collectHinges(root)

    stepHinges(hinges, true, 1 / 60)
    // 开门角是负的（往 +z 侧摆），第一帧只走一小步 → 角在 (开门角, 0) 之间
    expect(hinges[0].angle).toBeLessThan(0)
    expect(hinges[0].angle).toBeGreaterThan(HINGE_OPEN_RAD)
    expect(door.rotation.y).toBeCloseTo(hinges[0].angle, 10)

    stepHinges(hinges, true, 1)
    expect(hinges[0].angle).toBeCloseTo(HINGE_OPEN_RAD, 6)

    stepHinges(hinges, false, 1)
    expect(hinges[0].angle).toBeCloseTo(0, 6)
    expect(door.rotation.y).toBeCloseTo(0, 6)
  })
})

interface GlbNode {
  name?: string
  children?: number[]
  translation?: number[]
  extras?: { sculta?: { pivot?: string } }
}

function readGlbJson(path: string): { nodes: GlbNode[] } {
  // vitest 的 cwd = 仓库根（npm scripts 都在根跑）
  const buf = readFileSync(resolve(process.cwd(), 'public/models', path))
  expect(buf.subarray(0, 4).toString('ascii'), 'GLB magic').toBe('glTF')
  const jsonLength = buf.readUInt32LE(12)
  return JSON.parse(buf.subarray(20, 20 + jsonLength).toString('utf8'))
}

describe('GLB 资产契约', () => {
  it('bracket.glb 声明模型级枢轴 base', () => {
    const { nodes } = readGlbJson('bracket.glb')
    expect(nodes).toHaveLength(1)
    expect(nodes[0].extras?.sculta?.pivot).toBe('base')
  })

  it('cabinet.glb：柜门四件声明铰链元组，且节点原点落在铰链点上', () => {
    const { nodes } = readGlbJson('cabinet.glb')
    const hinged = nodes.filter((n) => (n.extras?.sculta?.pivot ?? '').startsWith('('))
    expect(hinged.map((n) => n.name).sort()).toEqual([
      'door_handle',
      'door_label',
      'door_panel',
      'door_plate',
    ])

    for (const node of hinged) {
      const pivot = node.extras!.sculta!.pivot!
      const [x, y, z] = pivot.slice(1, -1).split(',').map((v) => Number(v.trim()))
      // sculta 是 z 朝上、y 朝前；glTF 是 y 朝上、z 朝前（y↔z 换轴 + 取反）
      expect(node.translation![0]).toBeCloseTo(x, 5)
      expect(node.translation![1]).toBeCloseTo(z, 5)
      expect(node.translation![2]).toBeCloseTo(-y, 5)
    }
  })

  it('cabinet.glb：铰链件挂在 hinge 组下，柜体件不带铰链声明', () => {
    const { nodes } = readGlbJson('cabinet.glb')
    const hingeGroup = nodes.find((n) => n.name === 'hinge')
    expect(hingeGroup?.children).toHaveLength(4)
    for (const childIndex of hingeGroup!.children!) {
      expect(nodes[childIndex].extras?.sculta?.pivot).toMatch(/^\(/)
    }
    const shell = nodes.find((n) => n.name === 'cabinet')!
    for (const childIndex of shell.children!) {
      expect(nodes[childIndex].extras?.sculta?.pivot).toBe('origin')
    }
  })
})

describe('cabinet.glb 的柜门开合', () => {
  const loadCabinet = async (): Promise<THREE.Group> => {
    const buf = readFileSync(resolve(process.cwd(), 'public/models', 'cabinet.glb'))
    // 注意：jsdom 环境下 Node 的 ArrayBuffer 与全局 ArrayBuffer 不同 realm，
    // 直接把 Buffer 的底层 buffer 喂给 GLTFLoader 会掉进「当 JSON 解析」的分支。
    // 所以在这里按当前 realm 新建一块再拷进去。
    const ab = new ArrayBuffer(buf.length)
    new Uint8Array(ab).set(buf)
    return new Promise<THREE.Group>((ok, fail) => {
      new GLTFLoader().parse(ab, '', (gltf) => ok(gltf.scene), (err) => fail(err))
    })
  }

  it('柜门绕铰链点转：铰链不动、门把手大幅摆出', async () => {
    const scene = await loadCabinet()
    normalize(scene, 2.2)
    const hinges = collectHinges(scene)
    expect(hinges).toHaveLength(4)

    const handle = scene.getObjectByName('door_handle')!
    const hingeWorld = () => hinges[0].node.getWorldPosition(new THREE.Vector3())
    // 门把手节点的**原点**就在铰链点上（枢轴语义），会动的是它的几何 →
    // 量几何的世界包围盒中心，而不是节点原点。
    const handleWorld = () =>
      new THREE.Box3().setFromObject(handle).getCenter(new THREE.Vector3())

    const hingeBefore = hingeWorld()
    const handleBefore = handleWorld()

    stepHinges(hinges, true, 1)
    scene.updateMatrixWorld(true)

    expect(hingeWorld().distanceTo(hingeBefore)).toBeLessThan(1e-6)
    const swing = handleWorld().distanceTo(handleBefore)
    expect(swing).toBeGreaterThan(0.2)
    expect(handleWorld().z).toBeGreaterThan(handleBefore.z)

    stepHinges(hinges, false, 1)
    scene.updateMatrixWorld(true)
    expect(handleWorld().distanceTo(handleBefore)).toBeLessThan(1e-6)
  })
})
