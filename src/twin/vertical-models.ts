/**
 * voltrus 垂直场景四件 3D 模型（2026-12-28，「场景设备」组）：柴油发电机组 / 卧式罐 / 电表 / 皮带输送机。
 * 全部按 2D 盒子（米）建，形状对齐 2D 符号的辨识特征：
 *
 * | 模型键 | 2D 图元 | 形状特征 |
 * |---|---|---|
 * | `genset`          | ah-generator      | skid 底座 + 发动机机体 + 发电机端圆筒（端盖）+ 顶部散热器格栅 + **冷却风扇随运行转** + 排气管 + 控制箱 + 灯 |
 * | `tank-horizontal` | ah-tank-horizontal| 两个鞍座 + 卧式半透明筒体 + 两端封头 + 人孔 + 爬梯 + **液位随 live.level 缩放**（底部对齐）+ 灯 |
 * | `power-meter`     | ah-power-meter    | 立柱表箱 + LCD + 刻度弧 + 三色灯（运行 / 脉冲 / 故障）+ 3 个铜端子 |
 * | `conveyor`        | ah-conveyor       | 两根纵梁 + 皮带 + 支腿 + 两端滚筒（**随运行转**，带对比色条）+ 托辊 + 皮带上的箱子（随运行前行）+ 灯 |
 *
 * 约定与既有模型一致（`pv-models.ts`）：材质只用内核 `MAT`（不自造颜色）、状态灯走 `lamp()` 缓存、
 * `update` 里不改几何、灯色/姿态直接写（液位与滚筒用内核 `spinner` 惯性）。注册由 `registerVerticalModels()`
 * 统一做（幂等；`custom-models.ts` 的 `registerDemoTwinModels()` 调用）。
 */
import * as THREE from 'three'
import { MAT, STATE_COLOR, lamp, mesh, registerTwinModel, spinner } from '@iotgit/hmi-core/twin'
import type { Parts, TwinItem, TwinLive, TwinModel } from '@iotgit/hmi-core/twin'

const isRunning = (live: TwinLive): boolean => live.running || live.state === 'running'
const stateColor = (live: TwinLive): string =>
  live.state === 'fault' ? STATE_COLOR.fault : isRunning(live) ? STATE_COLOR.running : '#9aa3ad'
const lampOn = (live: TwinLive): number => (live.state === 'fault' ? 1.8 : isRunning(live) ? 1.5 : 0.1)

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))

/** 柴油发电机组：skid + 发动机机体 + 发电机端圆筒 + 散热器 + 冷却风扇（转）+ 排气管 + 控制箱 + 灯 */
export function buildGensetModel(item: TwinItem): TwinModel {
  const g = new THREE.Group()
  const p: Parts = { spinners: [], lamps: [], liquids: [] }
  const W = clamp(item.w * 0.95, 1.8, 5.0)
  const D = clamp(item.d * 0.7, 0.8, 2.2)
  const R = clamp(D * 0.4, 0.28, 0.75)
  const skid = 0.14
  const engW = W * 0.44
  const genL = W * 0.42
  const genX = W * 0.24

  // skid 底座
  mesh(g, new THREE.BoxGeometry(W, skid, D), MAT.concreteLight, [0, skid / 2, 0])
  // 发电机端圆筒（右，沿 x）+ 端盖 + 吊耳
  mesh(g, new THREE.CylinderGeometry(R, R, genL, 24), MAT.motor, [genX, skid + R + 0.04, 0], [0, 0, Math.PI / 2])
  mesh(g, new THREE.CylinderGeometry(R * 1.08, R * 1.08, 0.08, 24), MAT.steelDark,
    [genX + genL / 2, skid + R + 0.04, 0], [0, 0, Math.PI / 2])
  // 发动机机体（左，方块 + 缸盖）
  const engH = 2 * R + 0.08
  mesh(g, new THREE.BoxGeometry(engW, engH, D * 0.85), MAT.paint, [-W * 0.25, skid + engH / 2, 0])
  mesh(g, new THREE.BoxGeometry(engW * 0.9, engH * 0.14, D * 0.6), MAT.paintDark,
    [-W * 0.25, skid + engH + engH * 0.07, 0])
  // 顶部散热器（格栅朝前）
  const radW = W * 0.26
  const radH = clamp(R * 1.1, 0.3, 0.8)
  const radX = -W * 0.33
  const radY = skid + engH + engH * 0.14 + radH / 2
  mesh(g, new THREE.BoxGeometry(radW, radH, D * 0.8), MAT.steelDark, [radX, radY, 0])
  for (let i = 0; i < 4; i++) {
    mesh(g, new THREE.BoxGeometry(radW * 0.86, 0.02, 0.02), MAT.steel, [radX, radY - radH * 0.33 + i * radH * 0.22, D * 0.4 + 0.011])
  }
  // 冷却风扇：散热器前脸，绕 z 转的四叶（唯一动件）
  const fan = new THREE.Group()
  fan.position.set(radX, radY, D * 0.4 + 0.06)
  g.add(fan)
  mesh(fan, new THREE.CylinderGeometry(0.03, 0.03, 0.04, 10), MAT.steel, [0, 0, 0], [Math.PI / 2, 0, 0])
  for (let i = 0; i < 4; i++) {
    mesh(fan, new THREE.BoxGeometry(0.05, radH * 0.8, 0.012), MAT.steel, [0, 0, 0], [0, 0, (i * Math.PI) / 2])
  }
  p.spinners.push(fan)
  // 排气管：机体顶部上行 + 弯头 + 防雨帽
  const exX = -W * 0.08
  const exH = clamp(R * 2.2, 0.5, 1.2)
  mesh(g, new THREE.CylinderGeometry(0.05, 0.05, exH, 12), MAT.steelDark, [exX, skid + engH + exH / 2, -D * 0.2])
  mesh(g, new THREE.SphereGeometry(0.06, 12, 10), MAT.steelDark, [exX, skid + engH + exH, -D * 0.2])
  mesh(g, new THREE.CylinderGeometry(0.08, 0.04, 0.08, 12), MAT.steelDark, [exX, skid + engH + exH + 0.06, -D * 0.2])
  // 控制箱（发电机上方）+ 显示窗
  const cbW = W * 0.16
  const cbH = clamp(R * 0.9, 0.3, 0.7)
  const cbY = skid + 2 * R + 0.04 + cbH / 2
  mesh(g, new THREE.BoxGeometry(cbW, cbH, D * 0.55), MAT.paintDark, [genX, cbY, 0])
  mesh(g, new THREE.BoxGeometry(cbW * 0.6, cbH * 0.3, 0.02), MAT.lcd, [genX, cbY + cbH * 0.15, D * 0.275 + 0.011])
  // 状态灯
  const status = mesh(g, new THREE.SphereGeometry(0.05, 12, 10), lamp('#9aa3ad', 0.1), [genX, cbY + cbH / 2 + 0.06, 0])
  p.lamps.push(status)

  let running = false
  const spin = spinner(fan, 'z', 22, () => running)
  return {
    group: g, spinners: p.spinners, lamps: p.lamps, liquids: p.liquids,
    update: (dt, _t, live) => {
      running = isRunning(live)
      spin(dt)
      status.material = lamp(stateColor(live), lampOn(live))
    },
  }
}

/** 卧式罐：鞍座 + 卧式半透明筒体 + 两端封头 + 人孔 + 爬梯 + 液位（随 live.level 缩放，底部对齐）+ 灯 */
export function buildTankHorizontalModel(item: TwinItem): TwinModel {
  const g = new THREE.Group()
  const p: Parts = { spinners: [], lamps: [], liquids: [] }
  const L = clamp(item.w * 0.95, 1.6, 8.0)
  const R = clamp(Math.min(item.h * 0.42, L * 0.3), 0.3, 1.4)
  const sh = 0.28
  const cy = sh + R

  // 两个鞍座
  for (const sx of [-1, 1]) {
    mesh(g, new THREE.BoxGeometry(L * 0.12, sh, R * 1.6), MAT.concrete, [sx * L * 0.3, sh / 2, 0])
  }
  // 筒体（半透明壳，液位从任何角度都读得出）+ 两端封头
  mesh(g, new THREE.CylinderGeometry(R, R, L, 32), MAT.shell, [0, cy, 0], [0, 0, Math.PI / 2])
  for (const sx of [-1, 1]) {
    const head = mesh(g, new THREE.SphereGeometry(R, 24, 16), MAT.shell, [sx * L / 2, cy, 0])
    head.scale.set(0.55, 1, 1)
  }
  // 液位：组原点在筒底，scale.y = level 即自底生长（横筒液面 = 竖向压扁的椭圆截面）
  const liquid = new THREE.Group()
  liquid.position.set(0, cy - R, 0)
  g.add(liquid)
  mesh(liquid, new THREE.CylinderGeometry(R * 0.96, R * 0.96, L * 0.98, 32), MAT.waterDeep, [0, R, 0], [0, 0, Math.PI / 2])
  p.liquids.push(liquid)
  // 顶部人孔短节 + 法兰
  mesh(g, new THREE.CylinderGeometry(0.14, 0.14, 0.14, 16), MAT.steel, [0, cy + R + 0.07, 0])
  mesh(g, new THREE.CylinderGeometry(0.2, 0.2, 0.03, 16), MAT.steel, [0, cy + R + 0.15, 0])
  // 右端爬梯
  const ladX = L / 2 + R * 0.55 + 0.12
  for (const dz of [-0.12, 0.12]) {
    mesh(g, new THREE.BoxGeometry(0.03, cy + R, 0.03), MAT.yellow, [ladX, (cy + R) / 2, dz])
  }
  const rungs = Math.max(3, Math.floor((cy + R) / 0.3))
  for (let i = 1; i <= rungs; i++) {
    mesh(g, new THREE.BoxGeometry(0.03, 0.03, 0.24), MAT.yellow, [ladX, (i * (cy + R)) / (rungs + 1), 0])
  }
  // 状态灯：左鞍座上方短杆顶
  mesh(g, new THREE.CylinderGeometry(0.02, 0.02, 0.36, 8), MAT.steelDark, [-L * 0.3, cy + R + 0.18, R * 0.5])
  const status = mesh(g, new THREE.SphereGeometry(0.055, 12, 10), lamp('#9aa3ad', 0.1), [-L * 0.3, cy + R + 0.42, R * 0.5])
  p.lamps.push(status)

  return {
    group: g, spinners: p.spinners, lamps: p.lamps, liquids: p.liquids,
    update: (_dt, _t, live) => {
      const lv = typeof live.level === 'number' ? clamp(live.level, 0, 1) : 0
      liquid.scale.y = Math.max(0.001, lv)
      status.material = lamp(stateColor(live), lampOn(live))
    },
  }
}

/** 电表：立柱表箱 + 门面 + LCD + 刻度弧 + 三色灯（运行 / 脉冲 / 故障）+ 3 个铜端子 */
export function buildPowerMeterModel(item: TwinItem): TwinModel {
  const g = new THREE.Group()
  const p: Parts = { spinners: [], lamps: [], liquids: [] }
  const W = clamp(item.w * 0.45, 0.35, 0.9)
  const H = clamp(item.top * 0.35, 0.4, 1.0)
  const D = 0.22
  const post = clamp(item.top - H, 0.6, 1.8)
  const front = D / 2

  // 底座 + 立柱
  mesh(g, new THREE.CylinderGeometry(W * 0.35, W * 0.45, 0.1, 16), MAT.concreteLight, [0, 0.05, 0])
  mesh(g, new THREE.CylinderGeometry(0.035, 0.035, post, 10), MAT.steelDark, [0, post / 2, 0])
  // 表箱 + 门面
  mesh(g, new THREE.BoxGeometry(W, H, D), MAT.paint, [0, post + H / 2, 0])
  mesh(g, new THREE.BoxGeometry(W * 0.88, H * 0.92, 0.02), MAT.paintDark, [0, post + H / 2, front + 0.011])
  // LCD + 刻度弧
  mesh(g, new THREE.BoxGeometry(W * 0.66, H * 0.32, 0.02), MAT.lcd, [0, post + H * 0.7, front + 0.022])
  mesh(g, new THREE.TorusGeometry(W * 0.2, 0.012, 8, 24, Math.PI), MAT.steel, [0, post + H * 0.42, front + 0.03])
  // 三色灯：运行 / 脉冲 / 故障
  const run = mesh(g, new THREE.SphereGeometry(0.035, 12, 10), lamp('#9aa3ad', 0.1), [-W * 0.3, post + H * 0.9, front + 0.03])
  const pulse = mesh(g, new THREE.SphereGeometry(0.035, 12, 10), lamp('#3d444c', 0.05), [-W * 0.1, post + H * 0.9, front + 0.03])
  const fault = mesh(g, new THREE.SphereGeometry(0.035, 12, 10), lamp('#3d444c', 0.05), [W * 0.1, post + H * 0.9, front + 0.03])
  p.lamps.push(run, pulse, fault)
  // 3 个接线端子
  for (const k of [-1, 0, 1]) {
    mesh(g, new THREE.CylinderGeometry(0.025, 0.025, 0.08, 8), MAT.copper, [k * W * 0.26, post + H * 0.1, front + 0.03], [Math.PI / 2, 0, 0])
  }

  return {
    group: g, spinners: p.spinners, lamps: p.lamps, liquids: p.liquids,
    update: (_dt, t, live) => {
      const on = isRunning(live)
      run.material = lamp(stateColor(live), lampOn(live))
      // 脉冲灯：运行时 4 Hz 亮灭（电表的脉冲输出 = 有负荷在走）
      pulse.material = lamp(on ? (Math.sin(t * Math.PI * 8) > 0 ? STATE_COLOR.running : '#1f5f3a') : '#3d444c', on ? 1.6 : 0.05)
      fault.material = lamp(live.state === 'fault' ? STATE_COLOR.fault : '#3d444c', live.state === 'fault' ? 2 : 0.05)
    },
  }
}

/** 皮带输送机：纵梁 + 皮带 + 支腿 + 两端滚筒（随运行转）+ 托辊 + 箱子（随运行前行）+ 灯 */
export function buildConveyorModel(item: TwinItem): TwinModel {
  const g = new THREE.Group()
  const p: Parts = { spinners: [], lamps: [], liquids: [] }
  const L = clamp(item.w * 0.95, 2.0, 8.0)
  const D = clamp(item.d * 0.5, 0.5, 1.4)
  const beltY = clamp(item.top * 0.45, 0.6, 1.2)

  // 机架两根纵梁 + 皮带
  for (const sz of [-1, 1]) {
    mesh(g, new THREE.BoxGeometry(L, 0.07, 0.08), MAT.paint, [0, beltY, sz * D * 0.42])
  }
  mesh(g, new THREE.BoxGeometry(L * 0.92, 0.03, D * 0.8), MAT.rubber, [0, beltY + 0.05, 0])
  // 支腿 + 脚座
  const legs = Math.max(2, Math.round(L / 2) + 1)
  for (let i = 0; i < legs; i++) {
    const x = -L * 0.42 + (L * 0.84 * i) / (legs - 1)
    for (const sz of [-1, 1]) {
      mesh(g, new THREE.BoxGeometry(0.06, beltY, 0.06), MAT.steelDark, [x, beltY / 2, sz * D * 0.42])
      mesh(g, new THREE.BoxGeometry(0.16, 0.03, 0.16), MAT.steelDark, [x, 0.015, sz * D * 0.42])
    }
  }
  // 两端滚筒：绕 z 转的圆柱 + 一道对比色条（转不转一眼能看出）
  let running = false
  const drumR = clamp(D * 0.16, 0.09, 0.18)
  const spins: Array<(dt: number) => void> = []
  for (const sx of [-1, 1]) {
    const drum = new THREE.Group()
    drum.position.set(sx * L * 0.46, beltY + 0.05, 0)
    g.add(drum)
    mesh(drum, new THREE.CylinderGeometry(drumR, drumR, D * 0.8, 20), MAT.steel, [0, 0, 0], [Math.PI / 2, 0, 0])
    mesh(drum, new THREE.BoxGeometry(0.02, drumR * 1.9, D * 0.8), MAT.yellow)
    p.spinners.push(drum)
    spins.push(spinner(drum, 'z', 7, () => running))
  }
  // 中间托辊
  for (const k of [-0.25, 0, 0.25]) {
    mesh(g, new THREE.CylinderGeometry(0.045, 0.045, D * 0.8, 12), MAT.steelDark, [k * L, beltY + 0.02, 0], [Math.PI / 2, 0, 0])
  }
  // 皮带上的 2 个箱子（随运行沿 x 前行，到头回卷）
  const boxes: THREE.Mesh[] = []
  const boxSpec: Array<[number, number]> = [[-L * 0.3, 0.42], [L * 0.1, 0.34]]
  for (const [x, s] of boxSpec) {
    const b = mesh(g, new THREE.BoxGeometry(s, s * 0.8, D * 0.5), MAT.paintDark, [x, beltY + 0.07 + s * 0.4, 0])
    mesh(b, new THREE.BoxGeometry(s * 1.02, 0.04, D * 0.5 * 1.02), MAT.yellow, [0, s * 0.1, 0])
    boxes.push(b)
  }
  // 状态灯：右端立柱顶
  mesh(g, new THREE.CylinderGeometry(0.02, 0.02, 0.4, 8), MAT.steelDark, [L * 0.46, beltY + 0.25, -D * 0.5])
  const status = mesh(g, new THREE.SphereGeometry(0.05, 12, 10), lamp('#9aa3ad', 0.1), [L * 0.46, beltY + 0.5, -D * 0.5])
  p.lamps.push(status)

  return {
    group: g, spinners: p.spinners, lamps: p.lamps, liquids: p.liquids,
    update: (dt, _t, live) => {
      running = isRunning(live)
      for (const s of spins) s(dt)
      if (running) {
        for (const b of boxes) {
          b.position.x += dt * 0.6
          if (b.position.x > L * 0.42) b.position.x = -L * 0.42
        }
      }
      status.material = lamp(stateColor(live), lampOn(live))
    },
  }
}

/** 四个键一次注册（幂等；`custom-models.ts` 的 `registerDemoTwinModels()` 调用） */
const KEYS: Array<[string, (item: TwinItem) => TwinModel]> = [
  ['genset', buildGensetModel],
  ['tank-horizontal', buildTankHorizontalModel],
  ['power-meter', buildPowerMeterModel],
  ['conveyor', buildConveyorModel],
]

let registered = false

export function registerVerticalModels(): void {
  if (registered) return
  registered = true
  for (const [key, build] of KEYS) registerTwinModel(key, build)
}
