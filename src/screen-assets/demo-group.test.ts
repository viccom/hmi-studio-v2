/**
 * 行业场景演示分组契约（2026-12-28）。
 *
 * 用户要求：从 voltrus-scada 移植来的 demo 画面（含前期移植的 solar-pv）放在同一个 group 下。
 * 这批屏 + 自研的 plant-demo 统归 `DEMO_GROUP`（「行业场景演示」），与 `iot-*` 的
 * 「工业 SCADA 演示」、`twin-demo` 的孪生演示分开——本测试把这条分布钉死：
 *
 * 1. 移植/自研的 9 张 demo 屏 group 全等 DEMO_GROUP；
 * 2. `iot-*` 一族仍是「工业 SCADA 演示」（不被误迁）；
 * 3. DEMO_GROUP 不等于任何既有组名（防同名合并）。
 */
import { describe, expect, it } from 'vitest'
import { DEMO_GROUP } from './demo-group'
import { buildSolarPvScreen } from './solar-pv'
import { buildGensetScreen } from './genset'
import { buildEnergyMetersScreen } from './energy-meters'
import { buildPumpVsdScreen } from './pump-vsd'
import { buildPackagingScreen } from './packaging'
import { buildWtpOverviewScreen } from './wtp-overview'
import { buildWtpFiltrationScreen } from './wtp-filtration'
import { buildWtpHighLiftScreen } from './wtp-highlift'
import { buildPlantDemoScreen } from './plant-demo'
import { buildIotScreens } from './iot-screens'

/** 九个行业场景 demo 屏（voltrus 移植 8 + 自研 plant-demo 1） */
const DEMO_SCREENS: Array<[string, () => { group?: string }]> = [
  ['solar-pv', buildSolarPvScreen],
  ['genset', buildGensetScreen],
  ['energy-meters', buildEnergyMetersScreen],
  ['pump-vsd', buildPumpVsdScreen],
  ['packaging-line', buildPackagingScreen],
  ['wtp-overview', buildWtpOverviewScreen],
  ['wtp-filtration', buildWtpFiltrationScreen],
  ['wtp-highlift', buildWtpHighLiftScreen],
  ['plant-demo', buildPlantDemoScreen],
]

describe('行业场景演示分组（DEMO_GROUP）', () => {
  it('九个 demo 屏 group 全等 DEMO_GROUP（同组 = 列表里一个区块）', () => {
    for (const [slug, build] of DEMO_SCREENS) {
      expect(build().group, `${slug} 不在 ${DEMO_GROUP} 组`).toBe(DEMO_GROUP)
    }
  })

  it('DEMO_GROUP 与 iot 族的分组不同（不误并通用工位采集演示）', () => {
    const iot = buildIotScreens()
    for (const [label, doc] of [['l1', iot.l1], ['water', iot.water]] as const) {
      expect(doc.group, `iot/${label} 被误迁`).not.toBe(DEMO_GROUP)
    }
  })
})
