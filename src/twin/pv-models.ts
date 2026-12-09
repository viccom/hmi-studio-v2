/**
 * 光伏电站六件套 3D 模型（2026-12-09，「新能源」组）：阵列 / 组串逆变器 / 配电变压器 /
 * 开关柜 / 汇流母线 / 储能电池。全部按 2D 盒子（米）建，形状对齐 Voltrus 的同类模型：
 *
 * | 模型键 | 2D 图元 | 形状特征 |
 * |---|---|---|
 * | `pv-array`      | ah-solar-array | 四腿 + 倾斜框架 + 2×4 深蓝面板（一眼是光伏板，不是盒子） |
 * | `pv-inverter`   | ah-inverter    | 立式柜 + 三道散热格栅 + LCD + 双灯 |
 * | `pv-transformer`| ah-transformer | 底座 + 油箱 + 两侧 7 片散热片 + 3 组套管 + 冷却箱 |
 * | `pv-breaker`    | ah-breaker     | 开关柜 + 门面 + 手柄（分合闸跟着转）+ 双灯 + LCD |
 * | `pv-busbar`     | ah-busbar      | 2.6 m 桥架 + 发光铜排 + 支柱（2D 很扁，模型自带层高） |
 * | `pv-battery`    | ah-battery     | 电池柜 + 三层模组 + 门缝 + **SoC 条按 live.level 缩放** + 灯 |
 *
 * 约定与既有模型一致：材质只用内核 `MAT`（不自造颜色）、状态灯走 `lamp()` 缓存、
 * `update` 里不改几何、灯色/姿态用缓动。注册由 `registerPvModels()` 统一做（幂等）。
 */
import * as THREE from 'three'
import { MAT, STATE_COLOR, lamp, mesh, registerTwinModel } from '@iotgit/hmi-core/twin'
import type { Parts, TwinItem, TwinLive, TwinModel } from '@iotgit/hmi-core/twin'

const isRunning = (live: TwinLive): boolean => live.running || live.state === 'running'
const stateColor = (live: TwinLive): string =>
  live.state === 'fault' ? STATE_COLOR.fault : isRunning(live) ? STATE_COLOR.running : '#9aa3ad'
const lampOn = (live: TwinLive): number => (live.state === 'fault' ? 1.8 : isRunning(live) ? 1.5 : 0.1)

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))

/** 光伏阵列：四腿 + 倾斜框架 + 2×4 面板 */
export function buildPvArrayModel(item: TwinItem): TwinModel {
  const g = new THREE.Group()
  const p: Parts = { spinners: [], lamps: [], liquids: [] }
  const W = clamp(item.w * 0.92, 1.4, 4.2)
  const D = clamp(item.d * 0.85, 0.9, 3.0)
  const H = clamp(item.top * 0.55, 0.7, 1.9)

  // 四条腿：后高前低（真实支架的前后倾角）
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const h = sz > 0 ? H * 0.55 : H * 0.85
      mesh(g, new THREE.BoxGeometry(0.07, h, 0.07), MAT.steel, [sx * W * 0.36, h / 2, sz * D * 0.3])
    }
  }
  // 倾斜框架 + 2×4 面板
  const frame = new THREE.Group()
  frame.position.set(0, H * 0.72, 0)
  frame.rotation.x = 0.42
  g.add(frame)
  mesh(frame, new THREE.BoxGeometry(W, 0.05, D), MAT.steel)
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 4; c++) {
      mesh(frame, new THREE.BoxGeometry(W * 0.22, 0.03, D * 0.44), MAT.panelGlass,
        [-W * 0.37 + c * W * 0.245, 0.035, -D * 0.23 + r * D * 0.46])
    }
  }
  const status = mesh(g, new THREE.SphereGeometry(0.06, 12, 10), lamp('#9aa3ad', 0.1), [W * 0.42, 0.18, D * 0.3])
  p.lamps.push(status)
  return {
    group: g, spinners: p.spinners, lamps: p.lamps, liquids: p.liquids,
    update: (_dt, _t, live) => { status.material = lamp(stateColor(live), lampOn(live)) },
  }
}

/** 组串逆变器：立柜 + 散热格栅 + LCD + 双灯 */
export function buildPvInverterModel(item: TwinItem): TwinModel {
  const g = new THREE.Group()
  const p: Parts = { spinners: [], lamps: [], liquids: [] }
  const W = clamp(item.w * 0.58, 0.5, 1.2)
  const D = clamp(item.d * 0.55, 0.35, 0.8)
  const H = clamp(item.top, 1.1, 2.2)

  mesh(g, new THREE.BoxGeometry(W + 0.2, 0.1, D + 0.2), MAT.concreteLight, [0, 0.05, 0])
  mesh(g, new THREE.BoxGeometry(W, H, D), MAT.paint, [0, 0.1 + H / 2, 0])
  // 三道散热格栅（正面）
  for (let i = 0; i < 3; i++) {
    mesh(g, new THREE.BoxGeometry(W * 0.72, H * 0.05, 0.02), MAT.steelDark,
      [0, 0.1 + H * (0.62 + i * 0.075), D / 2 + 0.011])
  }
  // 显示窗
  mesh(g, new THREE.BoxGeometry(W * 0.56, H * 0.18, 0.02), MAT.lcd, [0, 0.1 + H * 0.42, D / 2 + 0.011])
  // 双灯：运行 / 故障
  const run = mesh(g, new THREE.SphereGeometry(0.045, 12, 10), lamp('#9aa3ad', 0.1), [-W * 0.3, 0.1 + H * 0.85, D / 2 + 0.03])
  const fault = mesh(g, new THREE.SphereGeometry(0.045, 12, 10), lamp('#3d444c', 0.05), [-W * 0.12, 0.1 + H * 0.85, D / 2 + 0.03])
  p.lamps.push(run, fault)
  return {
    group: g, spinners: p.spinners, lamps: p.lamps, liquids: p.liquids,
    update: (_dt, _t, live) => {
      run.material = lamp(stateColor(live), lampOn(live))
      fault.material = lamp(live.state === 'fault' ? STATE_COLOR.fault : '#3d444c', live.state === 'fault' ? 2 : 0.05)
    },
  }
}

/** 配电变压器：底座 + 油箱 + 两侧散热片 + 3 组套管 + 冷却箱 */
export function buildPvTransformerModel(item: TwinItem): TwinModel {
  const g = new THREE.Group()
  const p: Parts = { spinners: [], lamps: [], liquids: [] }
  const s = clamp(Math.min(item.w, item.d) * 1.05, 1.0, 2.4)

  mesh(g, new THREE.BoxGeometry(s * 1.3, 0.2, s), MAT.concreteLight, [0, 0.1, 0])
  mesh(g, new THREE.BoxGeometry(s * 0.8, s * 0.9, s * 0.55), MAT.paint, [0, 0.2 + s * 0.45, 0])
  // 两侧各 7 片散热片
  for (const side of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      mesh(g, new THREE.BoxGeometry(0.04, s * 0.66, s * 0.18), MAT.paint,
        [-s * 0.3 + (i * s * 0.6) / 6, 0.2 + s * 0.42, side * s * 0.34])
    }
  }
  // 3 组高压套管：5 片伞裙 + 铜杆
  for (const i of [-1, 0, 1]) {
    const bx = i * s * 0.22
    for (let k = 0; k < 5; k++) {
      mesh(g, new THREE.CylinderGeometry(0.07, 0.07, 0.03, 14), MAT.concreteLight, [bx, 0.2 + s * 0.9 + 0.05 + k * 0.06, 0])
    }
    mesh(g, new THREE.CylinderGeometry(0.025, 0.025, 0.4, 8), MAT.copper, [bx, 0.2 + s * 0.9 + 0.2, 0])
  }
  // 冷却箱
  mesh(g, new THREE.BoxGeometry(s * 0.24, s * 0.5, s * 0.4), MAT.paintDark, [s * 0.5, 0.2 + s * 0.35, 0])
  const status = mesh(g, new THREE.SphereGeometry(0.055, 12, 10), lamp('#9aa3ad', 0.1), [-s * 0.45, 0.2 + s * 0.9, s * 0.18])
  p.lamps.push(status)
  return {
    group: g, spinners: p.spinners, lamps: p.lamps, liquids: p.liquids,
    update: (_dt, _t, live) => { status.material = lamp(stateColor(live), lampOn(live)) },
  }
}

/** 开关柜：柜体 + 门面 + 手柄（分合闸跟着转）+ 双灯 + LCD */
export function buildPvBreakerModel(item: TwinItem): TwinModel {
  const g = new THREE.Group()
  const p: Parts = { spinners: [], lamps: [], liquids: [] }
  const W = clamp(item.w * 0.85, 0.5, 1.0)
  const D = 0.6
  const H = clamp(item.top, 1.4, 2.4)

  mesh(g, new THREE.BoxGeometry(W + 0.1, 0.1, D + 0.2), MAT.concreteLight, [0, 0.05, 0])
  mesh(g, new THREE.BoxGeometry(W, H, D), MAT.paint, [0, 0.1 + H / 2, 0])
  // 门面（深色薄板）
  mesh(g, new THREE.BoxGeometry(W * 0.82, H * 0.86, 0.02), MAT.paintDark, [0, 0.1 + H * 0.5, D / 2 + 0.011])
  // 手柄：合闸竖直、分闸 55°
  const lever = new THREE.Group()
  lever.position.set(0, 0.1 + H * 0.52, D / 2 + 0.04)
  g.add(lever)
  mesh(lever, new THREE.BoxGeometry(0.05, H * 0.16, 0.05), MAT.rubber, [0, 0, 0])
  // LCD + 双灯
  mesh(g, new THREE.BoxGeometry(W * 0.4, H * 0.1, 0.02), MAT.lcd, [0, 0.1 + H * 0.22, D / 2 + 0.02])
  const run = mesh(g, new THREE.SphereGeometry(0.04, 12, 10), lamp('#9aa3ad', 0.1), [-W * 0.28, 0.1 + H * 0.86, D / 2 + 0.03])
  const fault = mesh(g, new THREE.SphereGeometry(0.04, 12, 10), lamp('#3d444c', 0.05), [-W * 0.12, 0.1 + H * 0.86, D / 2 + 0.03])
  p.lamps.push(run, fault)
  return {
    group: g, spinners: p.spinners, lamps: p.lamps, liquids: p.liquids,
    update: (_dt, _t, live) => {
      const target = isRunning(live) ? 0 : 0.96
      lever.rotation.z += (target - lever.rotation.z) * 0.15
      run.material = lamp(stateColor(live), lampOn(live))
      fault.material = lamp(live.state === 'fault' ? STATE_COLOR.fault : '#3d444c', live.state === 'fault' ? 2 : 0.05)
    },
  }
}

/** 汇流母线：2.6 m 桥架 + 发光铜排 + 支柱（2D 很扁，模型自带层高，不跟 item.top） */
export function buildPvBusbarModel(item: TwinItem): TwinModel {
  const g = new THREE.Group()
  const p: Parts = { spinners: [], lamps: [], liquids: [] }
  const L = clamp(Math.max(item.w, item.d), 2, 14)
  const along = item.w >= item.d
  const Y = 2.6
  const root = new THREE.Group()
  root.rotation.y = along ? 0 : Math.PI / 2
  g.add(root)
  mesh(root, new THREE.BoxGeometry(L, 0.12, 0.5), MAT.steelDark, [0, Y, 0])
  const glow = mesh(root, new THREE.BoxGeometry(L, 0.04, 0.3), lamp('#5a5e63', 0.05), [0, Y + 0.08, 0])
  const posts = Math.max(2, Math.round(L / 3) + 1)
  for (let i = 0; i < posts; i++) {
    mesh(root, new THREE.BoxGeometry(0.1, Y, 0.1), MAT.steelDark, [-L / 2 + (L * i) / (posts - 1), Y / 2, 0])
  }
  p.lamps.push(glow)
  return {
    group: g, spinners: p.spinners, lamps: p.lamps, liquids: p.liquids,
    update: (_dt, _t, live) => {
      glow.material = lamp(isRunning(live) ? '#c9a23a' : live.state === 'fault' ? STATE_COLOR.fault : '#5a5e63',
        isRunning(live) ? 1.1 : 0.05)
    },
  }
}

/** 储能电池：电池柜 + 三层模组 + 门缝 + SoC 条（按 live.level 缩放）+ 灯 */
export function buildPvBatteryModel(item: TwinItem): TwinModel {
  const g = new THREE.Group()
  const p: Parts = { spinners: [], lamps: [], liquids: [] }
  const W = clamp(item.w * 0.9, 1.4, 3.0)
  const D = clamp(item.d * 0.85, 0.6, 1.6)
  const H = clamp(item.top, 0.9, 2.2)

  mesh(g, new THREE.BoxGeometry(W + 0.3, 0.2, D + 0.3), MAT.concreteLight, [0, 0.1, 0])
  mesh(g, new THREE.BoxGeometry(W, H, D), MAT.paint, [0, 0.2 + H / 2, 0])
  // 三层模组缝（正面深色细条）
  for (let i = 1; i <= 3; i++) {
    mesh(g, new THREE.BoxGeometry(W, 0.02, 0.02), MAT.paintDark, [0, 0.2 + (H * i) / 4, D / 2 + 0.011])
  }
  // 顶部电气箱
  mesh(g, new THREE.BoxGeometry(W * 0.3, H * 0.16, D * 0.55), MAT.steelDark, [0, 0.2 + H + H * 0.08, 0])
  // SoC 条：底槽 + 填充（scale.x = level，位置左对齐）
  const barY = 0.2 + H * 0.5
  mesh(g, new THREE.BoxGeometry(W * 0.3, 0.1, 0.02), MAT.rubber, [-W * 0.28, barY, D / 2 + 0.012])
  const fill = mesh(g, new THREE.BoxGeometry(W * 0.3, 0.08, 0.02), lamp(STATE_COLOR.running, 1.2),
    [-W * 0.28, barY, D / 2 + 0.014])
  const status = mesh(g, new THREE.SphereGeometry(0.05, 12, 10), lamp('#9aa3ad', 0.1), [W * 0.38, 0.2 + H * 0.9, D * 0.2])
  p.lamps.push(status)
  return {
    group: g, spinners: p.spinners, lamps: p.lamps, liquids: p.liquids,
    update: (_dt, _t, live) => {
      const lv = typeof live.level === 'number' ? clamp(live.level, 0, 1) : 0
      // 左对齐缩放：先缩到 lv，再把中心往左挪半个缺口
      fill.scale.x = Math.max(0.001, lv)
      fill.position.x = -W * 0.28 - (W * 0.3 * (1 - lv)) / 2
      const col = lv < 0.2 ? STATE_COLOR.fault : lv < 0.4 ? '#f5b21b' : STATE_COLOR.running
      fill.material = lamp(col, 1.2)
      status.material = lamp(stateColor(live), lampOn(live))
    },
  }
}

/** 六个键一次注册（幂等；`custom-models.ts` 的 `registerDemoTwinModels()` 调用） */
const KEYS: Array<[string, (item: TwinItem) => TwinModel]> = [
  ['pv-array', buildPvArrayModel],
  ['pv-inverter', buildPvInverterModel],
  ['pv-transformer', buildPvTransformerModel],
  ['pv-breaker', buildPvBreakerModel],
  ['pv-busbar', buildPvBusbarModel],
  ['pv-battery', buildPvBatteryModel],
]

export function registerPvModels(): void {
  for (const [key, build] of KEYS) registerTwinModel(key, build)
}
