/**
 * 画布主题契约（2026-12-14 起）：**2D 画面浅底；BI 分析层例外，保持深底**。
 *
 * 背景：图元库是按浅底画的——设备类图元一律 `rgba(0,0,0,0.55)` 黑系描边
 * （`src/symbols/tank.ts` 等），深底上描边与底色同色、边界轮廓直接消失。
 * 行业包 `iot-*` 一族本来就是浅底（`HP.bgL1/L2/L3`），深色只是 demo/home/bi 一族的偏差。
 *
 * 配套契约：`lib/screens.ts` 的 `CANVAS_BG` 与 `symbols/hp-hmi.ts` 的 `HP.bgL1` 必须同值。
 * lib 层不 import symbols（分层纪律），所以两边并列定义、由本文件锁在一起。
 *
 * **例外（BI 分析层）**：`bi-station` / `iot-bi-station` 两个分析大屏按设计保持深底
 * （`BI_PANEL.page = #0b0e14`）——它们的图表底色是 `transparent`（`BI_THEME.bg`），
 * 靠深页底出分区；浅底会让图表失去边界、与深色 KPI 卡割裂。且它们没有黑边框图元，
 * 不存在"描边看不清"的问题。
 *
 * 防漂移：任何新增/改动的画面构建器若又写回深色底（或第三种底色），本文件直接红。
 */
import { describe, it, expect } from 'vitest'
import { CANVAS_BG, type ScreenDoc } from '../lib/screens'
import { HP } from '../symbols/hp-hmi'
import { buildDemoScreen, buildCatalogScreen } from './demo-screen'
import { buildHomeScreens } from './home-screens'
import { buildHomeTabScreens } from './home-tab-screens'
import { buildHomeFaceplateScreen } from './home-faceplate-screen'
import { buildBiStationScreen } from './bi-screen'
import { buildIotBiStationScreen } from './iot-bi-screen'
import { buildTwinDemoScreen, buildTwinTemplateScreen, buildValveShowcaseScreen } from './twin-demo'
import { buildPlantDemoScreen } from './plant-demo'
import { buildSolarPvScreen } from './solar-pv'
import { buildGensetScreen } from './genset'
import { buildEnergyMetersScreen } from './energy-meters'
import { buildPumpVsdScreen } from './pump-vsd'
import { buildPackagingScreen } from './packaging'
import { buildWtpOverviewScreen } from './wtp-overview'
import { buildWtpFiltrationScreen } from './wtp-filtration'
import { buildWtpHighLiftScreen } from './wtp-highlift'
import { buildIotScreens } from './iot-screens'
import { BI_STATION, IOT_BI_STATION } from './protected'

/** 允许的浅底集合：CANVAS_BG（= HP.bgL1）与 iot 一族的 L2/L3 分层底 */
const LIGHT_SET: Set<string> = new Set([HP.bgL1, HP.bgL2, HP.bgL3])

/** BI 分析层页底色（= symbols/bi-chart-kit.ts 的 BI_PANEL.page） */
const BI_PAGE = '#0b0e14'

function collectDocs(): Array<{ label: string; doc: ScreenDoc }> {
  const out: Array<{ label: string; doc: ScreenDoc }> = []
  const push = (label: string, doc: ScreenDoc) => out.push({ label, doc })

  const demo = buildDemoScreen()
  push('demo-screen/a', demo.a)
  push('demo-screen/b', demo.b)
  push('demo-screen/catalog', buildCatalogScreen())

  const home = buildHomeScreens()
  push('home/power', home.power)
  push('home/water', home.water)
  push('home/gas', home.gas)

  const tab = buildHomeTabScreens()
  push('home-tab/power', tab.power)
  push('home-tab/water', tab.water)
  push('home-tab/gas', tab.gas)

  push('home-faceplate', buildHomeFaceplateScreen())
  push('twin-demo', buildTwinDemoScreen())
  push('twin-template', buildTwinTemplateScreen())
  push('valve-showcase', buildValveShowcaseScreen())
  push('plant-demo', buildPlantDemoScreen())
  push('solar-pv', buildSolarPvScreen())
  push('genset', buildGensetScreen())
  push('energy-meters', buildEnergyMetersScreen())
  push('pump-vsd', buildPumpVsdScreen())
  push('packaging-line', buildPackagingScreen())
  push('wtp-overview', buildWtpOverviewScreen())
  push('wtp-filtration', buildWtpFiltrationScreen())
  push('wtp-highlift', buildWtpHighLiftScreen())

  const iot = buildIotScreens()
  push('iot/l1', iot.l1)
  push('iot/water', iot.water)
  push('iot/power', iot.power)
  push('iot/gas', iot.gas)
  push('iot/env', iot.env)
  for (const [key, doc] of Object.entries(iot.faceplates)) push(`iot/faceplate/${key}`, doc)

  return out
}

describe('画布主题契约：2D 浅底（BI 分析层除外）', () => {
  it('CANVAS_BG 与 HP.bgL1 同值（浅底灰阶 L1）', () => {
    expect(CANVAS_BG).toBe(HP.bgL1)
  })

  it('全部组态/演示画面的 canvasCfg.color 都落在浅色集合内', () => {
    const docs = collectDocs()
    expect(docs.length).toBeGreaterThan(20)
    const dark = docs.filter((d) => !LIGHT_SET.has(d.doc.canvasCfg.color))
    expect(dark.map((d) => `${d.label} → ${d.doc.canvasCfg.color}`)).toEqual([])
  })

  it('BI 分析层保持深底（BI_PANEL.page），不随 2D 浅底一起迁', () => {
    expect(buildBiStationScreen().canvasCfg.color).toBe(BI_PAGE)
    expect(buildIotBiStationScreen().canvasCfg.color).toBe(BI_PAGE)
    expect(BI_STATION).toBe('bi-station')
    expect(IOT_BI_STATION).toBe('iot-bi-station')
  })
})
