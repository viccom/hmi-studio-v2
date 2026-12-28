/**
 * 宿主自带的 3D 形状（K4 `registerTwinModel` 的消费示范，阶段 3 验收）。
 *
 * 为什么要有一个：`registerTwinModel` 的意义是"插件/宿主**不改内核源码**就能加一种模型"。
 * 这里注册 `compressor`——行业包的 `pi-compressor` 图元语义（`classify.ts` 的 PI_META）指向这个键，
 * 于是"拖入螺杆压缩机 → 3D 里是压缩机形状"整条链不需要改内核。形状只用 `./twin` 导出的
 * `mesh` / `MAT` 构件搭（不需要自己写 three 渲染管线）。
 */
import * as THREE from 'three'
import { MAT, mesh, registerTwinModel } from '@iotgit/hmi-core/twin'
import type { TwinItem, TwinModel } from '@iotgit/hmi-core/twin'
import { registerValveModels } from './valve-models'
import { registerWtTurbine } from './wt-turbine'
import { modelAssetUrl, registerGlbModel } from './glb-models'
import { registerPvModels } from './pv-models'
import { registerVerticalModels } from './vertical-models'
import { registerWtpModels } from './wtp-models'

/** 螺杆压缩机：卧式机体 + 顶部立式油气分离罐 + 底座（尺寸全来自 2D 盒子的 w/d/h） */
export function buildCompressorModel(item: TwinItem): TwinModel {
  const g = new THREE.Group()
  const w = Math.max(0.6, item.w)
  const d = Math.max(0.6, item.d)
  const h = Math.max(0.8, item.top)
  const bodyH = h * 0.55
  // 机体（ISA-101 灰壳体）与底座
  mesh(g, new THREE.BoxGeometry(w * 0.82, bodyH, d * 0.62), MAT.paint, [0, bodyH / 2, 0])
  mesh(g, new THREE.BoxGeometry(w * 0.86, 0.12, d * 0.68), MAT.concrete, [0, 0.06, 0])
  // 顶部油气分离罐（立式圆筒）
  const sepR = Math.min(w, d) * 0.16
  const sepH = h * 0.32
  mesh(g, new THREE.CylinderGeometry(sepR, sepR, sepH, 20), MAT.steel, [w * 0.26, bodyH + sepH / 2, 0])
  mesh(g, new THREE.SphereGeometry(sepR, 20, 12), MAT.steel, [w * 0.26, bodyH + sepH, 0])
  // 驱动端联轴器护罩
  mesh(g, new THREE.BoxGeometry(w * 0.12, bodyH * 0.5, d * 0.4), MAT.motor, [-w * 0.42, bodyH * 0.35, 0])
  return { group: g, spinners: [], lamps: [], liquids: [] }
}

let registered = false

/**
 * 幂等注册（3D 的两个消费方各调一次：ViewView / TwinPane；热更/重复调用不叠加）。
 * 除示范用的 `compressor` 外，还注册**五类阀的专属形状**（`valve-models.ts`）——
 * 其中 `valve:gate` 用内核内置的手轮模型，不在这里重复。
 */
export function registerDemoTwinModels(): void {
  if (registered) return
  registered = true
  registerTwinModel('compressor', buildCompressorModel)
  registerValveModels()
  registerWtTurbine()
  // 光伏电站六件套（2026-12-09）：阵列/逆变器/变压器/开关柜/母线/储能
  registerPvModels()
  // voltrus 垂直场景四件（2026-12-28）：发电机组/卧式罐/电表/皮带输送机
  registerVerticalModels()
  // voltrus WTP 水厂三件（2026-12-28）：澄清池/重力滤池/罗茨鼓风机
  registerWtpModels()
  // B2 桥（2026-12-08）：Sculta（原名 Forma）产出的 GLB 直接注册成孪生模型键（public/models/）
  registerGlbModel('forma-bracket', modelAssetUrl('bracket.glb'), { targetSize: 3 })
  // 电气柜（2026-12-14）：柜门是**铰链件**——3D 里选中它就绕铰链摆开，露出柜内元件
  registerGlbModel('cabinet', modelAssetUrl('cabinet.glb'), { targetSize: 2.2 })
}
