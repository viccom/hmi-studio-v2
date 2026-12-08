/**
 * 风力发电机 3D 模型（`wt-turbine`，2026-12-08）。
 *
 * 几何来自 img2threejs 管线的真实重建（research/turbine-run，Tier-1 IoU 0.886、
 * 8 pass 全 continue、GLB 已产出）——本文件是该产物的孪生形态：按内核
 * `mesh`/`MAT` 构件重写，尺寸随实例的 `item.top` 缩放（authored 比例：
 * 塔筒 78 m、叶轮半径 38 m、叶根弦 3.6 → 尖 0.5 m）。
 *
 * 行为：`update(dt, t, live)` 里 `live.running`（run 位 > 阈值）驱动叶轮旋转，
 * 停机时角速度平滑衰减到 0（惰性滑停，比硬停更像真机）。
 */
import * as THREE from 'three'
import { registerTwinModel } from '@iotgit/hmi-core/twin'
import type { TwinItem, TwinLive, TwinModel } from '@iotgit/hmi-core/twin'

/** authored 总高（塔筒 78 + 机舱段），k = item.top / 80 为全局缩放 */
const AUTHORED_H = 80

function buildWhite(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: new THREE.Color().setStyle('#eef1f4', THREE.SRGBColorSpace), metalness: 0, roughness: 0.42 })
}

export function buildWtTurbineModel(item: TwinItem): TwinModel {
  const g = new THREE.Group()
  const white = buildWhite()
  const grey = new THREE.MeshStandardMaterial({ color: new THREE.Color().setStyle('#d9dde2', THREE.SRGBColorSpace), metalness: 0, roughness: 0.6 })
  const k = Math.max(0.02, item.top) / AUTHORED_H

  const mesh = (geo: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D): THREE.Mesh => {
    const mm = new THREE.Mesh(geo, m)
    mm.castShadow = true
    mm.receiveShadow = true
    parent.add(mm)
    return mm
  }

  // 塔筒：底 r2.1 → 顶 r1.3，高 78（锥台），Y 居中 39
  const tower = mesh(new THREE.CylinderGeometry(1.3 * k, 2.1 * k, 78 * k, 32, 12), white, g)
  tower.position.y = 39 * k

  // 塔顶法兰
  const flange = mesh(new THREE.CylinderGeometry(1.45 * k, 1.45 * k, 0.5 * k, 32), white, g)
  flange.position.y = 78 * k

  // 机舱：3.2 × 3.2 × 8.5，中心 y78.2，向 -Z 偏（尾部），轮毂从 +Z 前端伸出
  const nacelle = mesh(new THREE.BoxGeometry(3.2 * k, 3.2 * k, 8.5 * k, 2, 2, 4), white, g)
  nacelle.position.set(0, 78.2 * k, -1.2 * k)
  const tail = mesh(new THREE.BoxGeometry(2.7 * k, 2.7 * k, 1.6 * k), white, g)
  tail.position.set(0, 78.2 * k, -5.6 * k)

  // 叶轮组（枢轴在轮心，phase：一叶朝上；update 里随 run 位旋转）
  const rotor = new THREE.Group()
  rotor.name = 'rotor'
  rotor.position.set(0, 78.2 * k, 3.6 * k)
  g.add(rotor)
  const hub = mesh(new THREE.SphereGeometry(1.5 * k, 28, 20), white, rotor)
  hub.scale.set(1, 1, 0.85)
  const cover = mesh(new THREE.SphereGeometry(1.05 * k, 24, 16), white, rotor)
  cover.position.z = 0.9 * k
  cover.scale.set(1, 1, 0.6)

  // 叶片：变弦长薄板 loft（14 站），根弦 3.6 → 尖 0.5，厚 0.5 → 0.14，前缘弯 + 展向扭转
  const buildBlade = (): THREE.Mesh => {
    const N = 14
    const positions: number[] = []
    const idx: number[] = []
    const ring: Array<[number, number, number, number, number]> = []
    for (let i = 0; i <= N; i++) {
      const t = i / N
      const y = (-1.2 + t * 38) * k
      const chord = (3.6 - 2.4 * Math.pow(t, 0.8) - 0.7 * t * t) * k
      const thick = (0.5 + (0.14 - 0.5) * Math.pow(t, 0.9)) * k
      const xoff = 1.8 * Math.pow(t, 1.5) * k
      const twist = 8 * t * (Math.PI / 180)
      ring.push([y, chord, thick, xoff, twist])
    }
    const R = 4
    for (const [y, chord, thick, xoff, twist] of ring) {
      const cx = xoff
      const cos = Math.cos(twist)
      const sin = Math.sin(twist)
      const rot = (px: number, pz: number): [number, number] => [cx + px * cos - pz * sin, px * sin + pz * cos]
      const [x1, z1] = rot(-chord / 2, 0)
      const [x2, z2] = rot(chord / 2, 0)
      const [x3, z3] = rot(-chord / 2 + 0.06 * k, thick / 2)
      const [x4, z4] = rot(chord / 2 - 0.06 * k, -thick / 2)
      positions.push(x1, y, z1, x2, y, z2, x3, y, z3, x4, y, z4)
    }
    for (let i = 0; i < ring.length - 1; i++) {
      const a = i * R
      const b = (i + 1) * R
      for (let kk = 0; kk < R; kk++) {
        const k2 = (kk + 1) % R
        idx.push(a + kk, b + kk, b + k2, a + kk, b + k2, a + k2)
      }
    }
    const tipBase = (ring.length - 1) * R
    idx.push(tipBase + 0, tipBase + 1, tipBase + 2, tipBase + 0, tipBase + 2, tipBase + 3)
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geo.setIndex(idx)
    geo.computeVertexNormals()
    return new THREE.Mesh(geo, white)
  }
  for (let i = 0; i < 3; i++) {
    const holder = new THREE.Group()
    holder.rotation.z = (i * 120 * Math.PI) / 180
    const b = buildBlade()
    b.name = 'blade_' + i
    holder.add(b)
    rotor.add(holder)
  }
  const rootFair = mesh(new THREE.CylinderGeometry(0.8 * k, 0.85 * k, 4.5 * k, 20), white, rotor)
  rootFair.position.y = 1.1 * k

  // 塔底设备小屋（贴塔旁落地）
  const hut = mesh(new THREE.BoxGeometry(6 * k, 3.2 * k, 4 * k), grey, g)
  hut.position.set(6.2 * k, 1.6 * k, 1.2 * k)

  // 叶轮转速（rad/s）：运行 → 渐升到 1.2；停机 → 惰性滑停
  let omega = 0
  const model: TwinModel = {
    group: g,
    spinners: [],
    lamps: [],
    liquids: [],
    update: (dt: number, _t: number, live: TwinLive) => {
      const target = live.state === 'running' || live.running ? 1.2 : 0
      omega += (target - omega) * Math.min(1, dt * 1.5)
      rotor.rotation.z -= omega * dt
    },
  }
  void item
  return model
}

let registered = false

/** 幂等注册（registerDemoTwinModels 统一调用） */
export function registerWtTurbine(): void {
  if (registered) return
  registered = true
  registerTwinModel('wt-turbine', buildWtTurbineModel)
}
