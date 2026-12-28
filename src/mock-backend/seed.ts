/**
 * 演示数据播种（docs/plans/2026-12-07-sim-backend.md M3/M4）。
 *
 * 复用仓库自己的画面生成器（screen-assets/*）——它们的运行时依赖链是纯 TS/字符串
 * （已核：registry 的 57 个图元文件只 import ./types ./kit 与彼此的字符串），esbuild 打包后
 * 可在 node 直接执行；3D 场景用 modules3d/adapter/plant-scene 的 buildPlantScene()（依赖 three，
 * 已是仓内直接依赖，node 里 import 'three' 正常）。
 *
 * 画面集（分组见各生成器：`工业 SCADA 演示` = iot-* 通用工位采集；
 * `行业场景演示` = 行业工艺场景 demo（demo-group.ts 的 DEMO_GROUP）；仿真库与真后端的
 * 长期资产命名空间完全隔离）：
 * - iot-plant-overview / iot-unit-* / iot-fp-*（工业 SCADA 5+10 张）
 * - iot-bi-station（历史分析大屏——history/batch 有数可回）
 * - 行业场景演示（DEMO_GROUP）：solar-pv / genset / energy-meters / pump-vsd / packaging-line /
 *   wtp-overview / wtp-filtration / wtp-highlift / plant-demo（各自的因果模型 + 2D→3D 投影）
 * - water-demo-m3 / catalog-demo（图元陈列室）
 * - twin-demo-pump / valve-showcase（孪生投影演示与阀形对照）
 * - twin-template（孪生模板：4 设备 / 3 管线 / 1 区域，新建画面的起点）
 * - sim-scene-plant（3D 厂区场景）
 * 生成器产物的 slug 与 protected.ts 相同（iot-* / water-demo-m3 等）——**仿真库是内存态、
 * 进程重启即回 seed，不会写坏真后端数据**；但 protected 名单画面在仿真里同样可编辑，
 * 这是仿真模式的既定语义（e2e:sim 只依赖 sim-* 前缀画面做写断言）。
 */
import type { MockDb } from './store'
import { buildIotScreens, buildIotFaceplates } from '../screen-assets/iot-screens'
import { buildIotBiStationScreen } from '../screen-assets/iot-bi-screen'
import { buildDemoScreen, buildCatalogScreen } from '../screen-assets/demo-screen'
import { buildTwinDemoScreen, buildTwinTemplateScreen, buildValveShowcaseScreen } from '../screen-assets/twin-demo'
import { buildSolarPvScreen } from '../screen-assets/solar-pv'
import { buildGensetScreen } from '../screen-assets/genset'
import { buildEnergyMetersScreen } from '../screen-assets/energy-meters'
import { buildPumpVsdScreen } from '../screen-assets/pump-vsd'
import { buildPackagingScreen } from '../screen-assets/packaging'
import { buildWtpOverviewScreen } from '../screen-assets/wtp-overview'
import { buildWtpFiltrationScreen } from '../screen-assets/wtp-filtration'
import { buildWtpHighLiftScreen } from '../screen-assets/wtp-highlift'
import { buildPlantDemoScreen } from '../screen-assets/plant-demo'
import { buildHomeScreens } from '../screen-assets/home-screens'
import { buildPlantScene } from '../modules3d/adapter/plant-scene'

export function seedAll(db: MockDb): void {
  const put = (plural: 'screens' | 'scenes', id: string, doc: Record<string, unknown>): void => {
    db.putDoc(plural, id, doc, null, 'seed')
  }

  const iot = buildIotScreens()
  put('screens', 'iot-plant-overview', iot.l1 as unknown as Record<string, unknown>)
  put('screens', 'iot-unit-water', iot.water as unknown as Record<string, unknown>)
  put('screens', 'iot-unit-power', iot.power as unknown as Record<string, unknown>)
  put('screens', 'iot-unit-gas', iot.gas as unknown as Record<string, unknown>)
  put('screens', 'iot-unit-env', iot.env as unknown as Record<string, unknown>)
  for (const [slug, doc] of Object.entries(iot.faceplates)) put('screens', slug, doc as unknown as Record<string, unknown>)
  put('screens', 'iot-bi-station', buildIotBiStationScreen() as unknown as Record<string, unknown>)

  const demo = buildDemoScreen()
  // 用生成器内导航事件引用的原 slug（画面 A 的跳转按钮 target = water-demo-m3-b），
  // 并另挂 sim-demo-* 别名——smoke 断言只依赖别名之外的存在性，导航闭环走原 slug
  put('screens', 'water-demo-m3', demo.a as unknown as unknown as Record<string, unknown>)
  put('screens', 'water-demo-m3-b', demo.b as unknown as unknown as Record<string, unknown>)
  put('screens', 'catalog-demo', buildCatalogScreen() as unknown as Record<string, unknown>)
  // 孪生演示画面（sys-line 连线 + id=devid + 角色绑定——运行页「并排/2D/3D」的主演示对象）
  put('screens', 'twin-demo-pump', buildTwinDemoScreen() as unknown as Record<string, unknown>)
  // 孪生模板（T1）：新建画面的「从孪生模板创建」内容；也 seed 一份，便于直接打开观察
  put('screens', 'twin-template', buildTwinTemplateScreen() as unknown as Record<string, unknown>)
  // 五类阀门 2D↔3D 形状对照（2026-12-08）：一条管线串 5 个阀，验收"每个阀有自己的 3D 形状"
  put('screens', 'valve-showcase', buildValveShowcaseScreen() as unknown as Record<string, unknown>)
  // 光伏电站（2026-12-09）：纯 2D 组态 + 自动 3D 投影（对标 voltrus 的 solar_pv 页面）
  put('screens', 'solar-pv', buildSolarPvScreen() as unknown as Record<string, unknown>)
  // 四个垂直场景（2026-12-28）：对标 voltrus scenarios/wtp-hmi 的 VERTICAL_SCREENS（除已移植的 Solar PV）
  // 全部是纯 2D 组态 + 自动 3D 投影；数据来自各自的 *_model 因果模型
  put('screens', 'genset', buildGensetScreen() as unknown as Record<string, unknown>)
  put('screens', 'energy-meters', buildEnergyMetersScreen() as unknown as Record<string, unknown>)
  put('screens', 'pump-vsd', buildPumpVsdScreen() as unknown as Record<string, unknown>)
  put('screens', 'packaging-line', buildPackagingScreen() as unknown as Record<string, unknown>)
  // WTP 水厂三屏（2026-12-28）：对标 voltrus scenarios/wtp-hmi 的 overview / filtration / power 三屏，
  // 共用 `wtp.*` 因果模型（47 点，physics-wtp.ts）；三屏都带操作按钮（可写位经 $rsiot.send 下发）
  put('screens', 'wtp-overview', buildWtpOverviewScreen() as unknown as Record<string, unknown>)
  put('screens', 'wtp-filtration', buildWtpFiltrationScreen() as unknown as Record<string, unknown>)
  put('screens', 'wtp-highlift', buildWtpHighLiftScreen() as unknown as Record<string, unknown>)
  // 净水工艺演示（2026-12-11 重做）：取水 → 过滤 → 消毒 → 供水的完整因果链画面
  // （plant_tank / plant_pump / plant_filter / plant_clear / plant_dose / plant_supply，
  // 6 台设备 + 5 条 sys-line 进 3D 孪生）——组态源 src/screen-assets/plant-demo.ts
  put('screens', 'plant-demo', buildPlantDemoScreen() as unknown as Record<string, unknown>)

  const home = buildHomeScreens()
  put('screens', 'home-meter-power', home.power as unknown as Record<string, unknown>)
  put('screens', 'home-meter-water', home.water as unknown as Record<string, unknown>)
  put('screens', 'home-meter-gas', home.gas as unknown as Record<string, unknown>)

  // 3D 厂区场景（v2 objects 路径——编辑器直接可编辑）
  put('scenes', 'sim-scene-plant', buildPlantScene() as unknown as unknown as Record<string, unknown>)
}
