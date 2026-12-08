/**
 * 五类阀的专属 3D 形状（2026-12-08，K4 模型注册表）。
 *
 * 背景：此前 `ah-butterfly-valve` / `ah-ball-valve` / `ah-safety-valve` / `ah-solenoid-valve`
 * 都映射到同一个 `valve:control`（圆顶执行器），四个 2D 符号在 3D 里长得一模一样——
 * 它们的 2D 符号其实差别很大（蝶盘 / 球体+扳手 / 角式阀体+弹簧 / 线圈方块），
 * 孪生要求形似，这种做法不合格。
 *
 * 现在每类一个模型键，形状按 2D 符号的辨识特征来搭：
 *
 * | 模型键 | 形状特征（与 2D 符号一一对应） |
 * |---|---|
 * | `valve:ball`      | 球形阀体 + 顶置**长扳手**（开时顺管、关时横管，对应 2D 的 `--ah-hdl` 0°/90°） |
 * | `valve:butterfly` | **薄对夹阀体**（wafer）+ 内部**可转阀板** + 顶置**横杆手柄** |
 * | `valve:safety`    | **角式阀体**（下进上出）+ **弹簧罩**（多圈缠绕）+ 提升杠杆，无执行器 |
 * | `valve:solenoid`  | 领结阀体 + 顶置**线圈方块**（带绕组条纹）+ 动铁芯 |
 * | `valve:gate`      | 内置键（闸阀：手轮 + 上升阀杆）——保持内核自带，不在此重复 |
 *
 * 尺寸约定与内核一致，不能改：`s = min(w, d) × 0.85` 是阀体沿管轴的长度，
 * `pipeStub(-s/2, s/2)` 是穿过的管段，法兰落在 `±s×0.22`——管线端点就是贴这两个法兰的，
 * 改了会让 3D 里管线与阀脱开（2026-12-07 已踩过一次）。
 */
import * as THREE from 'three'
import { MAT, PIPE_R, PIPE_Y, STATE_COLOR, flange, lamp, mesh, pipeStub, registerTwinModel } from '@iotgit/hmi-core/twin'
import type { Parts, TwinItem, TwinLive, TwinModel } from '@iotgit/hmi-core/twin'

const Y = PIPE_Y

/** 所有阀共用的底座 + 穿管 + 两端法兰（**管线端点贴这两片法兰，位置不能动**） */
function inlineBase(g: THREE.Group, s: number): void {
  mesh(g, new THREE.BoxGeometry(s * 0.3, Y - PIPE_R, s * 0.3), MAT.concreteLight, [0, Y / 2, 0])
  pipeStub(g, -s / 2, s / 2)
  flange(g, -s * 0.22)
  flange(g, s * 0.22)
}

const isOpen = (live: TwinLive): boolean => live.state === 'running' || live.running
const stateColor = (live: TwinLive): string =>
  live.state === 'fault' ? STATE_COLOR.fault : isOpen(live) ? STATE_COLOR.running : '#9aa3ad'

/**
 * 球阀：球形阀体 + 顶置长扳手。
 * 2D 符号里扳手随开合转 90°（`use[open="true"] { --ah-hdl: 0deg }`），3D 照这个语义转。
 */
export function buildBallValveModel(item: TwinItem): TwinModel {
  const g = new THREE.Group()
  const p: Parts = { spinners: [], lamps: [], liquids: [] }
  const s = Math.min(item.w, item.d) * 0.85
  inlineBase(g, s)

  // 阀体：球（比执行器阀的球更圆更饱满，一眼能认出是球阀）
  mesh(g, new THREE.SphereGeometry(PIPE_R * 2.05, 28, 20), MAT.paint, [0, Y, 0])
  // 两侧阀座短节：球与法兰之间的过渡，与 2D 的领结楔面呼应
  for (const dir of [-1, 1]) {
    mesh(g, new THREE.CylinderGeometry(PIPE_R * 1.15, PIPE_R * 1.55, PIPE_R * 1.1, 20), MAT.steelDark,
      [dir * PIPE_R * 1.75, Y, 0], [0, 0, Math.PI / 2])
  }
  // 阀杆 + 填料函
  mesh(g, new THREE.CylinderGeometry(PIPE_R * 0.28, PIPE_R * 0.34, PIPE_R * 1.5, 12), MAT.steel, [0, Y + PIPE_R * 2.4, 0])
  mesh(g, new THREE.CylinderGeometry(PIPE_R * 0.55, PIPE_R * 0.55, PIPE_R * 0.35, 16), MAT.paintDark, [0, Y + PIPE_R * 1.85, 0])

  // 扳手：长扁杆（开时顺管 +x，关时横管 +z）
  const handle = new THREE.Group()
  handle.position.set(0, Y + PIPE_R * 3.1, 0)
  // 初始=关（横管，-90°）；喂"运行"才转到顺管 —— 否则静止与运行两态看起来一样（用例会红）
  handle.rotation.y = -Math.PI / 2
  g.add(handle)
  mesh(handle, new THREE.BoxGeometry(PIPE_R * 5.2, 0.022, PIPE_R * 0.85), MAT.yellow, [PIPE_R * 1.4, 0, 0])
  mesh(handle, new THREE.SphereGeometry(PIPE_R * 0.42, 12, 10), MAT.paintDark, [0, 0, 0])

  const lampMesh = mesh(g, new THREE.SphereGeometry(PIPE_R * 0.3, 12, 10), lamp('#9aa3ad', 0.1), [0, Y + PIPE_R * 3.35, PIPE_R * 0.6])
  p.lamps.push(lampMesh)

  return {
    group: g,
    spinners: p.spinners,
    lamps: p.lamps,
    liquids: p.liquids,
    update: (_dt, _t, live) => {
      // 开 → 扳手顺管（0°）；关 → 横管（-90°）。与 2D 的 --ah-hdl 两档一致
      const target = isOpen(live) ? 0 : -Math.PI / 2
      handle.rotation.y += (target - handle.rotation.y) * 0.15
      lampMesh.material = lamp(stateColor(live), isOpen(live) ? 1.6 : 0.1)
    },
  }
}

/**
 * 蝶阀：薄对夹阀体（wafer）+ 可转阀板 + 顶置横杆手柄。
 * 2D 符号是"中心蝶盘 + 顶部横杆"，3D 用薄圆盘体 + 内部阀板把这两个特征表达出来。
 */
export function buildButterflyValveModel(item: TwinItem): TwinModel {
  const g = new THREE.Group()
  const p: Parts = { spinners: [], lamps: [], liquids: [] }
  const s = Math.min(item.w, item.d) * 0.85
  inlineBase(g, s)

  // 对夹阀体：薄环（沿 x 轴，故绕 z 转 90°）——"薄"是它与球阀/执行器阀最直观的区别
  mesh(g, new THREE.CylinderGeometry(PIPE_R * 2.15, PIPE_R * 2.15, s * 0.22, 32), MAT.paintDark, [0, Y, 0], [0, 0, Math.PI / 2])
  // 阀体两侧端面环（对夹法兰面）
  for (const dir of [-1, 1]) {
    mesh(g, new THREE.TorusGeometry(PIPE_R * 2.0, PIPE_R * 0.16, 10, 32), MAT.paint, [dir * s * 0.11, Y, 0], [0, Math.PI / 2, 0])
  }

  // 阀板（碟）：绕竖直轴转——关时垂直于流向（正面挡流），开时顺着流向
  const discPivot = new THREE.Group()
  discPivot.position.set(0, Y, 0)
  discPivot.rotation.y = Math.PI / 2 // 初始=关（阀板挡流）
  g.add(discPivot)
  mesh(discPivot, new THREE.CylinderGeometry(PIPE_R * 1.92, PIPE_R * 1.92, 0.022, 32), MAT.steel, [0, 0, 0], [Math.PI / 2, 0, 0])
  mesh(discPivot, new THREE.CylinderGeometry(PIPE_R * 0.2, PIPE_R * 0.2, PIPE_R * 4.1, 12), MAT.steelDark, [0, 0, 0])

  // 顶置手柄：横杆（2D 画的就是一根横杆 + 短阀杆）
  mesh(g, new THREE.CylinderGeometry(PIPE_R * 0.26, PIPE_R * 0.26, PIPE_R * 2.2, 12), MAT.steel, [0, Y + PIPE_R * 2.0, 0])
  const lever = new THREE.Group()
  lever.position.set(0, Y + PIPE_R * 3.2, 0)
  lever.rotation.y = Math.PI / 2 // 与阀板同相
  g.add(lever)
  mesh(lever, new THREE.BoxGeometry(PIPE_R * 3.4, 0.026, PIPE_R * 0.5), MAT.yellow, [PIPE_R * 1.2, 0, 0])
  mesh(lever, new THREE.CylinderGeometry(PIPE_R * 0.34, PIPE_R * 0.34, 0.05, 12), MAT.paintDark, [0, 0, 0])

  const lampMesh = mesh(g, new THREE.SphereGeometry(PIPE_R * 0.28, 12, 10), lamp('#9aa3ad', 0.1), [PIPE_R * 1.1, Y + PIPE_R * 2.4, PIPE_R * 0.9])
  p.lamps.push(lampMesh)

  return {
    group: g,
    spinners: p.spinners,
    lamps: p.lamps,
    liquids: p.liquids,
    update: (_dt, _t, live) => {
      // 关：阀板正对流向（法线沿 x，用绕 y 的 90° 表示）；开：阀板顺流
      const target = isOpen(live) ? 0 : Math.PI / 2
      discPivot.rotation.y += (target - discPivot.rotation.y) * 0.15
      // 手柄与阀板同步转 90°
      lever.rotation.y = discPivot.rotation.y
      lampMesh.material = lamp(stateColor(live), isOpen(live) ? 1.6 : 0.1)
    },
  }
}

/**
 * 安全阀：角式阀体（下进上出）+ 弹簧罩 + 提升杠杆。
 * 2D 符号是"角式阀体 + 泄放短管 + 斜置弹簧"，3D 用直角进出口 + 弹簧罩表达。
 */
export function buildSafetyValveModel(item: TwinItem): TwinModel {
  const g = new THREE.Group()
  const p: Parts = { spinners: [], lamps: [], liquids: [] }
  const s = Math.min(item.w, item.d) * 0.85
  inlineBase(g, s)

  // 角式阀体：立式筒体（沿 y）+ 水平泄放口（沿 +x）
  mesh(g, new THREE.CylinderGeometry(PIPE_R * 1.7, PIPE_R * 1.85, PIPE_R * 3.4, 24), MAT.paint, [0, Y, 0])
  mesh(g, new THREE.CylinderGeometry(PIPE_R * 1.25, PIPE_R * 1.25, PIPE_R * 2.2, 20), MAT.paint, [PIPE_R * 1.5, Y + PIPE_R * 0.55, 0], [0, 0, Math.PI / 2])
  // 泄放短管口（对应 2D 的"泄放短管"）
  mesh(g, new THREE.CylinderGeometry(PIPE_R * 0.85, PIPE_R * 0.85, PIPE_R * 1.2, 16), MAT.steelDark, [PIPE_R * 2.6, Y + PIPE_R * 0.55, 0], [0, 0, Math.PI / 2])

  // 弹簧罩：罩壳 + 多圈弹簧（用多个环叠出来，一眼可辨"弹簧"）
  const bonnetY = Y + PIPE_R * 2.6
  mesh(g, new THREE.CylinderGeometry(PIPE_R * 1.45, PIPE_R * 1.55, PIPE_R * 1.0, 24), MAT.paintDark, [0, bonnetY, 0])
  for (let i = 0; i < 5; i++) {
    mesh(g, new THREE.TorusGeometry(PIPE_R * 1.05, PIPE_R * 0.13, 8, 24), MAT.steel,
      [0, bonnetY + PIPE_R * (0.75 + i * 0.3), 0], [Math.PI / 2, 0, 0])
  }
  mesh(g, new THREE.CylinderGeometry(PIPE_R * 0.45, PIPE_R * 0.9, PIPE_R * 0.6, 20), MAT.paint, [0, bonnetY + PIPE_R * 2.6, 0])
  // 提升杠杆（2D 的"顶杆"）
  const lever = new THREE.Group()
  lever.position.set(0, bonnetY + PIPE_R * 2.0, 0)
  g.add(lever)
  mesh(lever, new THREE.BoxGeometry(PIPE_R * 3.6, 0.02, PIPE_R * 0.34), MAT.yellow, [PIPE_R * 1.5, 0, 0])

  const lampMesh = mesh(g, new THREE.SphereGeometry(PIPE_R * 0.26, 12, 10), lamp('#9aa3ad', 0.1), [PIPE_R * 1.0, bonnetY + PIPE_R * 1.1, PIPE_R * 0.7])
  p.lamps.push(lampMesh)

  return {
    group: g,
    spinners: p.spinners,
    lamps: p.lamps,
    liquids: p.liquids,
    update: (_dt, _t, live) => {
      // 起跳（泄放）时杠杆抬起——对应 2D 的顶杆位置语义
      const target = isOpen(live) ? 0.22 : 0
      lever.rotation.z += (target - lever.rotation.z) * 0.15
      lampMesh.material = lamp(stateColor(live), isOpen(live) ? 1.8 : 0.1)
    },
  }
}

/**
 * 电磁阀：领结阀体 + 顶置线圈方块（带绕组条纹）+ 动铁芯。
 * 2D 符号是"领结阀体 + 线圈方块（S 型绕组）"，3D 用方形线圈盒 + 条纹表达，与圆顶执行器区分。
 */
export function buildSolenoidValveModel(item: TwinItem): TwinModel {
  const g = new THREE.Group()
  const p: Parts = { spinners: [], lamps: [], liquids: [] }
  const s = Math.min(item.w, item.d) * 0.85
  inlineBase(g, s)

  // 领结阀体：两段锥形（大口朝法兰、小口朝中心），与 2D 的楔面同构
  for (const dir of [-1, 1]) {
    mesh(g, new THREE.CylinderGeometry(PIPE_R * 0.85, PIPE_R * 1.85, PIPE_R * 2.4, 20), MAT.paint,
      [dir * PIPE_R * 1.5, Y, 0], [0, 0, (dir * Math.PI) / 2])
  }
  // 中间阀腔
  mesh(g, new THREE.CylinderGeometry(PIPE_R * 0.95, PIPE_R * 0.95, PIPE_R * 0.7, 20), MAT.paintDark, [0, Y, 0], [0, 0, Math.PI / 2])

  // 顶置线圈方块：方形盒 + 两道绕组条纹（对应 2D 的 S 型绕组）
  const coilY = Y + PIPE_R * 1.9
  mesh(g, new THREE.BoxGeometry(PIPE_R * 2.1, PIPE_R * 1.9, PIPE_R * 1.9), MAT.paintDark, [0, coilY, 0])
  for (const dz of [-0.35, 0, 0.35]) {
    mesh(g, new THREE.BoxGeometry(PIPE_R * 2.16, PIPE_R * 0.12, PIPE_R * 0.08), MAT.copper, [0, coilY + dz * PIPE_R * 2.2, PIPE_R * 0.96])
  }
  // 动铁芯：穿过线圈的细杆，通电时被吸起
  const plunger = new THREE.Group()
  plunger.position.set(0, coilY, 0)
  g.add(plunger)
  mesh(plunger, new THREE.CylinderGeometry(PIPE_R * 0.22, PIPE_R * 0.22, PIPE_R * 3.4, 12), MAT.steel, [0, 0, 0])

  // 状态灯：线圈顶
  const lampMesh = mesh(g, new THREE.SphereGeometry(PIPE_R * 0.26, 12, 10), lamp('#9aa3ad', 0.1), [0, coilY + PIPE_R * 1.15, 0])
  p.lamps.push(lampMesh)

  let settled = 0
  return {
    group: g,
    spinners: p.spinners,
    lamps: p.lamps,
    liquids: p.liquids,
    update: (dt, _t, live) => {
      // 通电：铁芯吸合（上移）；断电：靠弹簧回位（下移）
      const target = isOpen(live) ? PIPE_R * 0.7 : 0
      settled += ((target - settled) * Math.min(1, dt * 8))
      plunger.position.y = coilY + settled
      lampMesh.material = lamp(stateColor(live), isOpen(live) ? 1.8 : 0.1)
    },
  }
}

/**
 * 把四个阀模型注册进内核的模型注册表（K4）。幂等：重复调用只是覆盖成同一个构造器。
 * 键名与图元语义（`classify.ts` 的 AH_OVERRIDES / 图元自身 `twin.model`）一一对应。
 */
export function registerValveModels(): void {
  registerTwinModel('valve:ball', buildBallValveModel)
  registerTwinModel('valve:butterfly', buildButterflyValveModel)
  registerTwinModel('valve:safety', buildSafetyValveModel)
  registerTwinModel('valve:solenoid', buildSolenoidValveModel)
}
