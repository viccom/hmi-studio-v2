/**
 * voltrus WTP 三张水厂画面三件 3D 模型（2026-12-28，「水厂设备」组）：澄清池 / 重力滤池 / 罗茨鼓风机。
 * 全部按 2D 盒子（米）建，形状对齐 2D 符号的辨识特征：
 *
 * | 模型键 | 2D 图元 | 形状特征 |
 * |---|---|---|
 * | `clarifier`      | ah-clarifier      | 混凝土圆池（或方池）+ 中心竖轴 + **横跨池面的传动桥随运行绕 y 缓缓转** + 桥端走道 + 池底两条斜刮泥臂（随桥转）+ 出水堰薄边 + 状态灯 |
 * | `gravity-filter` | ah-gravity-filter | 矩形滤池 + 顶部堰 + 中部深色砂层 + 底部集水管排（4~6 根 Cylinder 沿 x）+ 反洗进水管 + **水头损失条按 live.value / 3 缩放**（底部对齐，登记 liquids）+ 状态灯 |
 * | `air-blower`     | ah-air-blower     | 机座 + 机壳（两个相交 Cylinder 表示罗茨转子腔）+ 电机方块 + 皮带护罩 + 出口消音器（立式 Cylinder）+ 状态灯 + **两转子反向旋转** |
 *
 * 约定与既有模型一致（`pv-models.ts` / `vertical-models.ts`）：材质只用内核 `MAT`（不自造颜色）、
 * 状态灯走 `lamp()` 缓存、`update` 里不改几何、灯色/姿态用缓动或内核 `spinner`。注册由
 * `registerWtpModels()` 统一做（幂等；`custom-models.ts` 的 `registerDemoTwinModels()` 调用）。
 */
import * as THREE from 'three'
import { MAT, STATE_COLOR, lamp, mesh, registerTwinModel, spinner } from '@iotgit/hmi-core/twin'
import type { Parts, TwinItem, TwinLive, TwinModel } from '@iotgit/hmi-core/twin'

const isRunning = (live: TwinLive): boolean => live.running || live.state === 'running'
const stateColor = (live: TwinLive): string =>
  live.state === 'fault' ? STATE_COLOR.fault : isRunning(live) ? STATE_COLOR.running : '#9aa3ad'
const lampOn = (live: TwinLive): number => (live.state === 'fault' ? 1.8 : isRunning(live) ? 1.5 : 0.1)

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))

/** 澄清池：混凝土池 + 中心轴 + 可转传动桥 + 桥端走道 + 池底刮泥臂 + 出水堰 + 灯 */
export function buildClarifierModel(item: TwinItem): TwinModel {
  const g = new THREE.Group()
  const p: Parts = { spinners: [], lamps: [], liquids: [] }
  const W = clamp(item.w * 0.95, 1.6, 9.0)
  const D = clamp(item.d * 0.95, 1.6, 9.0)
  const R = Math.min(W, D) / 2
  const H = clamp(item.top * 0.55, 0.7, 2.2)
  const wall = 0.12

  // 池底 + 混凝土池壁（差集不了：用厚壁环 + 池底代替，罐体深度一眼是池）
  mesh(g, new THREE.CylinderGeometry(R, R * 1.02, wall * 2, 40), MAT.concrete, [0, wall, 0])
  mesh(g, new THREE.CylinderGeometry(R, R, H, 40, 1, true), MAT.concrete, [0, wall + H / 2, 0])
  // 顶部出水堰：池周一圈薄边（沿圆周的一环窄筒）
  mesh(g, new THREE.CylinderGeometry(R * 1.06, R * 1.06, 0.06, 40, 1, true), MAT.steel, [0, wall + H, 0])

  // 中心竖轴 + 中心墩
  const axleH = H + 0.9
  mesh(g, new THREE.CylinderGeometry(0.08, 0.08, axleH, 12), MAT.steelDark, [0, wall + axleH / 2, 0])
  mesh(g, new THREE.CylinderGeometry(0.34, 0.4, 0.3, 16), MAT.concreteLight, [0, wall + 0.15, 0])

  // 传动桥（横跨池面）+ 两端走道 + 两条斜刮泥臂：整组随运行绕 y 缓转
  const bridge = new THREE.Group()
  bridge.position.set(0, wall + H + 0.14, 0)
  g.add(bridge)
  mesh(bridge, new THREE.BoxGeometry(W * 0.96, 0.12, 0.3), MAT.steel, [0, 0, 0])
  for (const sx of [-1, 1]) {
    // 走道：桥两端沿轴向的小平台 + 栏杆
    mesh(bridge, new THREE.BoxGeometry(W * 0.16, 0.06, 0.5), MAT.steelDark, [sx * W * 0.4, 0.09, 0])
    for (const sz of [-1, 1]) {
      mesh(bridge, new THREE.BoxGeometry(W * 0.16, 0.24, 0.03), MAT.yellow, [sx * W * 0.4, 0.21, sz * 0.24])
    }
  }
  mesh(bridge, new THREE.BoxGeometry(0.24, 0.3, 0.24), MAT.steelDark, [0, 0.15, 0])
  // 桥下的斜刮泥臂（沿池底半径的两条斜杆）
  for (const sx of [-1, 1]) {
    mesh(bridge, new THREE.BoxGeometry(W * 0.46, 0.06, 0.12), MAT.steelDark,
      [sx * W * 0.24, -H * 0.52, 0], [0, 0, sx * 0.24])
  }
  p.spinners.push(bridge)

  // 状态灯：桥端走道栏杆上的灯杆
  mesh(g, new THREE.CylinderGeometry(0.02, 0.02, 0.3, 8), MAT.steelDark, [W * 0.42, wall + H + 0.35, 0])
  const status = mesh(g, new THREE.SphereGeometry(0.055, 12, 10), lamp('#9aa3ad', 0.1), [W * 0.42, wall + H + 0.56, 0])
  p.lamps.push(status)

  let running = false
  const spin = spinner(bridge, 'y', 0.45, () => running)
  return {
    group: g, spinners: p.spinners, lamps: p.lamps, liquids: p.liquids,
    update: (dt, _t, live) => {
      running = isRunning(live)
      spin(dt)
      status.material = lamp(stateColor(live), lampOn(live))
    },
  }
}

/** 重力滤池：池体 + 顶部堰 + 中部砂层 + 底部集水管排 + 反洗进水管 + 水头损失条（按 live.value 缩放）+ 灯 */
export function buildGravityFilterModel(item: TwinItem): TwinModel {
  const g = new THREE.Group()
  const p: Parts = { spinners: [], lamps: [], liquids: [] }
  const W = clamp(item.w * 0.95, 1.4, 6.0)
  const D = clamp(item.d * 0.95, 1.4, 6.0)
  const H = clamp(item.top, 1.2, 5.0)

  // 池底 + 池壁（敞口方池）
  mesh(g, new THREE.BoxGeometry(W * 1.04, 0.16, D * 1.04), MAT.concreteLight, [0, 0.08, 0])
  for (const sx of [-1, 1]) {
    mesh(g, new THREE.BoxGeometry(0.12, H, D), MAT.concrete, [sx * W / 2, H / 2, 0])
  }
  for (const sz of [-1, 1]) {
    mesh(g, new THREE.BoxGeometry(W, H, 0.12), MAT.concrete, [0, H / 2, sz * D / 2])
  }
  // 顶部进水渠 / 堰（沿池口一圈薄边）
  mesh(g, new THREE.BoxGeometry(W, 0.06, D * 0.14), MAT.steel, [0, H + 0.03, D * 0.36])
  mesh(g, new THREE.BoxGeometry(W, 0.06, D * 0.14), MAT.steel, [0, H + 0.03, -D * 0.36])
  // 中部滤料层（深色砂层，占池高 40%）
  mesh(g, new THREE.BoxGeometry(W * 0.94, H * 0.4, D * 0.86), MAT.concrete, [0, H * 0.34, 0])
  // 底部配水/集水管排（4~6 根 Cylinder 沿 x）
  const pipes = 5
  for (let i = 0; i < pipes; i++) {
    const z = -D * 0.32 + (D * 0.64 * i) / (pipes - 1)
    mesh(g, new THREE.CylinderGeometry(0.06, 0.06, W * 0.88, 12), MAT.steel, [0, 0.2, z], [0, 0, Math.PI / 2])
  }
  // 底部集水渠 + 反洗进水管（沿池底引出的立式短管）
  mesh(g, new THREE.BoxGeometry(W * 0.8, 0.14, D * 0.3), MAT.steelDark, [0, 0.24, 0])
  mesh(g, new THREE.CylinderGeometry(0.09, 0.09, 0.4, 12), MAT.steelDark, [W * 0.52, 0.2, 0])

  // 水头损失观察条：底槽 + 填充（scale.y = value/3，位置底部对齐，登记 liquids）
  const barH = H * 0.7
  const barX = -W * 0.62
  mesh(g, new THREE.BoxGeometry(0.14, barH, 0.1), MAT.rubber, [barX, barH / 2, D * 0.5 + 0.05])
  const loss = new THREE.Group()
  loss.position.set(barX, 0, D * 0.5 + 0.06)
  g.add(loss)
  mesh(loss, new THREE.BoxGeometry(0.1, barH, 0.08), lamp(STATE_COLOR.running, 1.2), [0, barH / 2, 0])
  p.liquids.push(loss)

  // 状态灯：池壁顶部角
  mesh(g, new THREE.CylinderGeometry(0.02, 0.02, 0.34, 8), MAT.steelDark, [-W / 2, H + 0.17, -D / 2])
  const status = mesh(g, new THREE.SphereGeometry(0.055, 12, 10), lamp('#9aa3ad', 0.1), [-W / 2, H + 0.4, -D / 2])
  p.lamps.push(status)

  return {
    group: g, spinners: p.spinners, lamps: p.lamps, liquids: p.liquids,
    update: (_dt, _t, live) => {
      // 水头损失是 0–3 m 的观测量（2D 走 value 绑定），这里按 /3 归一到 0..1 画条
      const raw = typeof live.value === 'number' ? live.value : 0
      const f = clamp(raw / 3, 0, 1)
      loss.scale.y = Math.max(0.001, f)
      const col = f > 0.85 ? STATE_COLOR.fault : f > 0.6 ? '#f5b21b' : STATE_COLOR.running
      ;(loss.children[0] as THREE.Mesh).material = lamp(col, 1.2)
      status.material = lamp(stateColor(live), lampOn(live))
    },
  }
}

/** 罗茨鼓风机：机座 + 机壳（两个相交 Cylinder 转子腔）+ 电机 + 皮带护罩 + 出口消音器 + 双转子反向转 + 灯 */
export function buildAirBlowerModel(item: TwinItem): TwinModel {
  const g = new THREE.Group()
  const p: Parts = { spinners: [], lamps: [], liquids: [] }
  const W = clamp(item.w * 0.95, 1.0, 3.2)
  const D = clamp(item.d * 0.9, 0.6, 1.6)
  const H = clamp(item.top * 0.6, 0.6, 1.6)

  // 机座
  mesh(g, new THREE.BoxGeometry(W, 0.12, D), MAT.concreteLight, [0, 0.06, 0])
  // 机壳：两个相交 Cylinder 表示罗茨转子腔（沿 x 并排，轴沿 z 立起）
  const r = clamp(H * 0.36, 0.16, 0.5)
  const cy = 0.12 + r + 0.06
  for (const sx of [-1, 1]) {
    mesh(g, new THREE.CylinderGeometry(r, r, D * 0.95, 24), MAT.paint, [sx * r * 0.92, cy, 0], [Math.PI / 2, 0, 0])
  }
  // 两个转子：三叶辐条（带对比色条，转不转一眼看出），绕 z 反向
  let running = false
  const rotors: Array<{ spin: (dt: number) => void }> = []
  for (const sx of [-1, 1]) {
    const rot = new THREE.Group()
    rot.position.set(sx * r * 0.92, cy, D * 0.48)
    g.add(rot)
    for (let i = 0; i < 3; i++) {
      mesh(rot, new THREE.BoxGeometry(r * 1.7, r * 0.34, 0.05), MAT.steelDark, [0, 0, 0], [0, 0, (i * Math.PI * 2) / 3])
    }
    mesh(rot, new THREE.CylinderGeometry(0.04, 0.04, 0.08, 10), MAT.yellow, [0, 0, 0], [Math.PI / 2, 0, 0])
    p.spinners.push(rot)
    rotors.push({ spin: spinner(rot, 'z', sx > 0 ? 12 : -12, () => running) })
  }
  // 电机方块 + 散热筋
  const mW = W * 0.3
  mesh(g, new THREE.BoxGeometry(mW, H * 0.7, D * 0.7), MAT.motor, [-W * 0.36, 0.12 + H * 0.35, 0])
  for (let i = 0; i < 4; i++) {
    mesh(g, new THREE.BoxGeometry(0.02, H * 0.66, D * 0.72), MAT.motor, [-W * 0.36 - mW * 0.3 + i * mW * 0.2, 0.12 + H * 0.35, 0])
  }
  // 皮带护罩：电机与风机端之间的斜护板
  mesh(g, new THREE.BoxGeometry(W * 0.2, H * 0.5, D * 0.5), MAT.steelDark, [-W * 0.14, 0.12 + H * 0.3, 0])
  // 出口消音器：立式筒（右端）
  const sR = clamp(H * 0.24, 0.12, 0.38)
  mesh(g, new THREE.CylinderGeometry(sR, sR, H * 0.9, 20), MAT.steelDark, [W * 0.4, 0.12 + H * 0.45, 0])
  mesh(g, new THREE.CylinderGeometry(sR * 1.2, sR * 1.2, 0.05, 20), MAT.steel, [W * 0.4, 0.12 + H * 0.9, 0])
  // 状态灯：消音器顶端
  const status = mesh(g, new THREE.SphereGeometry(0.05, 12, 10), lamp('#9aa3ad', 0.1), [W * 0.4, 0.12 + H * 0.98, 0])
  p.lamps.push(status)

  return {
    group: g, spinners: p.spinners, lamps: p.lamps, liquids: p.liquids,
    update: (dt, _t, live) => {
      running = isRunning(live)
      for (const r2 of rotors) r2.spin(dt)
      status.material = lamp(stateColor(live), lampOn(live))
    },
  }
}

/** 三个键一次注册（幂等；`custom-models.ts` 的 `registerDemoTwinModels()` 调用） */
const KEYS: Array<[string, (item: TwinItem) => TwinModel]> = [
  ['clarifier', buildClarifierModel],
  ['gravity-filter', buildGravityFilterModel],
  ['air-blower', buildAirBlowerModel],
]

let registered = false

export function registerWtpModels(): void {
  if (registered) return
  registered = true
  for (const [key, build] of KEYS) registerTwinModel(key, build)
}
