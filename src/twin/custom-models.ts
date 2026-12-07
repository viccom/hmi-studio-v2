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

/** 幂等注册（main.ts 启动调一次；热更/重复调用不会叠加） */
export function registerDemoTwinModels(): void {
  if (registered) return
  registered = true
  registerTwinModel('compressor', buildCompressorModel)
}
