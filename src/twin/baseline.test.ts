/**
 * 存量画面投影基线（docs/plans/2026-12-07-twin-authoring-pipeline.md 阶段 0.4）。
 *
 * 为什么要有它：方案 S1/S2/S5 都改"图元怎么判成设备"与"角色字段怎么取"。这类回归**不改投影报告**
 * （设备数、管线数都可能不变），只改每台设备的 `fields`——§8-1 的 `fill` 方案正是这样漏掉的。
 * 所以基线必须逐字段锁住：每张画面的 设备（id/model/fields）+ 管线数 + 平台数 + 未投影清单。
 *
 * 覆盖面 = 28 份构建函数产物：仿真种子 23 份（5 张 iot 单元 + 10 张 faceplate + iot BI + demo A/B +
 * 图元陈列室 + twin-demo + 家庭三表）+ 家庭三表 tabs 3 份 + 家庭面板 + 旧 BI 站点。与方案 §1 一致。
 *
 * 纪律：基线变化必须逐条解释并同步更新快照，不许 `vitest -u` 一把刷过。
 */
import { describe, it, expect } from 'vitest'
import { projectTwin } from '@iotgit/hmi-core/twin'
import type { TwinLayout } from '@iotgit/hmi-core/twin'
import type { ScreenDoc } from '../lib/screens'
import { buildIotScreens } from '../screen-assets/iot-screens'
import { buildIotBiStationScreen } from '../screen-assets/iot-bi-screen'
import { buildDemoScreen, buildCatalogScreen } from '../screen-assets/demo-screen'
import { buildTwinDemoScreen } from '../screen-assets/twin-demo'
import { buildHomeScreens } from '../screen-assets/home-screens'
import { buildHomeTabScreens } from '../screen-assets/home-tab-screens'
import { buildHomeFaceplateScreen } from '../screen-assets/home-faceplate-screen'
import { buildBiStationScreen } from '../screen-assets/bi-screen'
import { classifyTwin } from './classify'

interface DeviceRow {
  id: string
  model: string
  fields: Record<string, string>
}

interface ScreenRow {
  devices: DeviceRow[]
  links: number
  areas: number
  skipped: string[]
}

interface ScreenEntry {
  name: string
  doc: ScreenDoc
}

/** 一份画面 → 可快照的投影摘要（只留会因语义表改动而变化的部分） */
function rowOf(doc: ScreenDoc): ScreenRow {
  const layout: TwinLayout = projectTwin(doc, { classify: classifyTwin })
  const devices: DeviceRow[] = []
  for (const it of layout.items) {
    const fields: Record<string, string> = {}
    const src = (it.fields ?? {}) as Record<string, unknown>
    for (const role of Object.keys(src).sort()) fields[role] = String(src[role])
    devices.push({ id: it.id, model: it.model, fields })
  }
  const skipped: string[] = []
  for (const s of layout.skipped) skipped.push(`${s.id}:${s.reason}`)
  return { devices, links: layout.links.length, areas: layout.areas.length, skipped }
}

function screenList(): ScreenEntry[] {
  const out: ScreenEntry[] = []
  const add = (name: string, doc: ScreenDoc): void => {
    out.push({ name, doc })
  }

  const iot = buildIotScreens()
  add('iot-l1', iot.l1)
  add('iot-water', iot.water)
  add('iot-power', iot.power)
  add('iot-gas', iot.gas)
  add('iot-env', iot.env)
  for (const slug of Object.keys(iot.faceplates).sort()) add(`faceplate-${slug}`, iot.faceplates[slug])
  add('iot-bi', buildIotBiStationScreen())

  const demo = buildDemoScreen()
  add('demo-a', demo.a)
  add('demo-b', demo.b)
  add('catalog', buildCatalogScreen())
  add('twin-demo', buildTwinDemoScreen())

  const home = buildHomeScreens()
  add('home-power', home.power)
  add('home-water', home.water)
  add('home-gas', home.gas)

  const tabs = buildHomeTabScreens()
  add('home-tabs-power', tabs.power)
  add('home-tabs-water', tabs.water)
  add('home-tabs-gas', tabs.gas)

  add('home-faceplate', buildHomeFaceplateScreen())
  add('bi-station', buildBiStationScreen())
  return out
}

describe('存量画面投影基线（28 份构建函数产物）', () => {
  it('覆盖 28 份画面，每台的 id/model/角色字段与管线数、平台数、未投影清单逐字段一致', () => {
    const screens = screenList()
    expect(screens.length).toBe(28)
    const rows: Record<string, ScreenRow> = {}
    for (const s of screens) rows[s.name] = rowOf(s.doc)
    expect(rows).toMatchSnapshot()
  })

  it('未判定为 0、未投影合计 2 条（都在家庭三表 tabs 里被隐藏的图元）', () => {
    const screens = screenList()
    let unclassified = 0
    let hidden = 0
    let other = 0
    for (const s of screens) {
      const layout = projectTwin(s.doc, { classify: classifyTwin })
      for (const sk of layout.skipped) {
        if (sk.reason === 'unclassified') unclassified++
        else if (sk.reason === 'hidden') hidden++
        else other++
      }
    }
    expect(unclassified).toBe(0)
    expect(hidden).toBe(2)
    expect(other).toBe(0)
  })
})
