/**
 * 图元注册管道（T11 起正式化）：正式图元经 registry.ts 汇总注入左面板，
 * T12/T13 逐批扩充（新增只改 registry，不碰此文件）。
 * registerSymbols() 幂等：maotu registerConfig 同名标题为覆盖语义（覆盖 + info 提示，
 * F9），编辑器多次挂载不重复注册、不弹提示——已注册直接跳过。
 *
 * vue/custom-svg 型组件注册（批 B 起）：maotu 渲染经 bs(item.tag) 解析全局组件，而拖入
 * 建元实证 Vn.tag = 注册项 **id**（kebab，bundle 1094432）——Vue resolveAsset 的
 * kebab→camelize→capitalize 归一链使 PascalCase 全局注册名可被 kebab id 命中
 * （vueTagFor 即该归一的镜像实现，单测锁定 id↔名一一对应）。
 * 注册时机：main.ts createApp 后立即 registerSymbolComponents(app)——先于任何视图的
 * registerSymbols()（registerConfig 在 View/Edit onMounted 才跑），§4.1.4「先于 registerConfig」
 * 天然满足；宿主持有 app 实例（main.ts createApp），故由 main.ts 传入。
 */
import type { App, Component } from 'vue'
import { leftAsideStore } from '@iotgit/hmi-core'
// 批次 F：第三方图元包（hmi-core v0.4+）
import { procEquipmentPackItems, pidInstrumentPackItems, symbolPackGroupedItems } from './pack-symbols'
import { allSymbols } from './registry'
import AhDigitalDisplay from './AhDigitalDisplay.vue'
import AhGaugePressure from './AhGaugePressure.vue'
import AhThermometer from './AhThermometer.vue'
import AhStackLight from './AhStackLight.vue'
import AhPushButton from './AhPushButton.vue'
import AhSelectorSwitch from './AhSelectorSwitch.vue'
import AhTrendChart from './AhTrendChart.vue'
import AhPowerGauge from './AhPowerGauge.vue'
import AhMeterPanel from './AhMeterPanel.vue'
import AhWaterMeter from './AhWaterMeter.vue'
import AhGasMeter from './AhGasMeter.vue'
import AhDevSelector from './AhDevSelector.vue'
import AhBiKpi from './AhBiKpi.vue'
import AhBiRank from './AhBiRank.vue'
import AhBiPie from './AhBiPie.vue'
import AhBiStack from './AhBiStack.vue'
import AhBiTrend from './AhBiTrend.vue'
import AhBiHeat from './AhBiHeat.vue'
import AhBiTable from './AhBiTable.vue'
import AhBiMatrix from './AhBiMatrix.vue'
import AhBiStackArea from './AhBiStackArea.vue'
import AhBiBars from './AhBiBars.vue'
import AhBiSpike from './AhBiSpike.vue'
import AhBiAlarms from './AhBiAlarms.vue'
import AhBiWindow from './AhBiWindow.vue'
import AhBiGauge from './AhBiGauge.vue'
import AhBiScatter from './AhBiScatter.vue'
import AhBiRadar from './AhBiRadar.vue'
import AhBiBoxplot from './AhBiBoxplot.vue'
import AhBiCalendar from './AhBiCalendar.vue'
import AhBiProgress from './AhBiProgress.vue'
import AhBiWaterfall from './AhBiWaterfall.vue'
import AhValueBlock from './AhValueBlock.vue'
import AhSparkline from './AhSparkline.vue'
import AhStatusBadge from './AhStatusBadge.vue'
import AhAlarmBadge from './AhAlarmBadge.vue'
import AhQualityBadge from './AhQualityBadge.vue'
import AhAreaCard from './AhAreaCard.vue'
import AhZoneFrame from './AhZoneFrame.vue'
import AhPanelTitle from './AhPanelTitle.vue'
import AhKpiCard from './AhKpiCard.vue'
import AhLegend from './AhLegend.vue'
import AhDevFaceplate from './AhDevFaceplate.vue'
import AhHistTrend from './AhHistTrend.vue'
import AhPluginMissing from './AhPluginMissing.vue'
import { withXmlSafeRoot } from './xml-safe-root'

/**
 * 图元目录分组（定义在 groups.ts——纯 ts 无 .vue 依赖，e2e 可直接 import；
 * 此处复导出维持既有导入路径）。
 */
import { SYMBOL_GROUP_DEFS, type SymbolGroupDef } from './groups'
export { SYMBOL_GROUP_DEFS, type SymbolGroupDef }

/** kebab id → PascalCase 组件名（Vue 全局解析归一的镜像，测试锁定 id↔名配对） */
export function vueTagFor(id: string): string {
  const camel = id.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())
  return camel.charAt(0).toUpperCase() + camel.slice(1)
}

/** custom-svg 型图元的组件名（从注册表推导——新增图元无需再手工同步） */
const CUSTOM_SVG_COMPONENT_NAMES = new Set(
  allSymbols()
    .filter((s) => s.type === 'custom-svg')
    .map((s) => vueTagFor(s.id))
)

/** vue/custom-svg 型图元组件表（键 = PascalCase 注册名 = vueTagFor(注册项 id)） */
const RAW_VUE_SYMBOL_COMPONENTS: Record<string, Component> = {
  [vueTagFor('ah-digital-display')]: AhDigitalDisplay,
  [vueTagFor('ah-gauge-pressure')]: AhGaugePressure,
  [vueTagFor('ah-thermometer')]: AhThermometer,
  [vueTagFor('ah-stack-light')]: AhStackLight,
  [vueTagFor('ah-push-button')]: AhPushButton,
  [vueTagFor('ah-selector-switch')]: AhSelectorSwitch,
  [vueTagFor('ah-trend-chart')]: AhTrendChart,
  [vueTagFor('ah-power-gauge')]: AhPowerGauge,
  [vueTagFor('ah-meter-panel')]: AhMeterPanel,
  [vueTagFor('ah-water-meter')]: AhWaterMeter,
  [vueTagFor('ah-gas-meter')]: AhGasMeter,
  [vueTagFor('ah-dev-selector')]: AhDevSelector,
  [vueTagFor('ah-bi-kpi')]: AhBiKpi,
  [vueTagFor('ah-bi-rank')]: AhBiRank,
  [vueTagFor('ah-bi-pie')]: AhBiPie,
  [vueTagFor('ah-bi-stack')]: AhBiStack,
  [vueTagFor('ah-bi-trend')]: AhBiTrend,
  [vueTagFor('ah-bi-heat')]: AhBiHeat,
  [vueTagFor('ah-bi-table')]: AhBiTable,
  [vueTagFor('ah-bi-matrix')]: AhBiMatrix,
  [vueTagFor('ah-bi-stack-area')]: AhBiStackArea,
  [vueTagFor('ah-bi-bars')]: AhBiBars,
  [vueTagFor('ah-bi-spike')]: AhBiSpike,
  [vueTagFor('ah-bi-alarms')]: AhBiAlarms,
  [vueTagFor('ah-bi-window')]: AhBiWindow,
  [vueTagFor('ah-bi-gauge')]: AhBiGauge,
  [vueTagFor('ah-bi-scatter')]: AhBiScatter,
  [vueTagFor('ah-bi-radar')]: AhBiRadar,
  [vueTagFor('ah-bi-boxplot')]: AhBiBoxplot,
  [vueTagFor('ah-bi-calendar')]: AhBiCalendar,
  [vueTagFor('ah-bi-progress')]: AhBiProgress,
  [vueTagFor('ah-bi-waterfall')]: AhBiWaterfall,
  // 工业功能件（HP-HMI / ISA-101）
  [vueTagFor('ah-value-block')]: AhValueBlock,
  [vueTagFor('ah-sparkline')]: AhSparkline,
  [vueTagFor('ah-status-badge')]: AhStatusBadge,
  [vueTagFor('ah-alarm-badge')]: AhAlarmBadge,
  [vueTagFor('ah-quality-badge')]: AhQualityBadge,
  [vueTagFor('ah-area-card')]: AhAreaCard,
  [vueTagFor('ah-zone-frame')]: AhZoneFrame,
  [vueTagFor('ah-panel-title')]: AhPanelTitle,
  [vueTagFor('ah-kpi-card')]: AhKpiCard,
  [vueTagFor('ah-legend')]: AhLegend,
  [vueTagFor('ah-dev-faceplate')]: AhDevFaceplate,
  [vueTagFor('ah-hist-trend')]: AhHistTrend,
  // P3b 降级占位（plugin-fallback.ts 的渲染面）：必须启动期就注册——插件缺席时
  // 画面里出现 ah-plugin-missing 项，此组件是它们唯一的渲染出口
  [vueTagFor('ah-plugin-missing')]: AhPluginMissing,
}

/**
 * custom-svg 图元必须过 XML 安全根：SSR 成 image/svg+xml 时，hmi-core render-item
 * 的 scoped 样式会给单元素根注入无值 `data-v-*` 属性，XML 解析必失败。
 * 详见 xml-safe-root.ts。
 */
export const VUE_SYMBOL_COMPONENTS: Record<string, Component> = Object.fromEntries(
  Object.entries(RAW_VUE_SYMBOL_COMPONENTS).map(([name, comp]) => [
    name,
    CUSTOM_SVG_COMPONENT_NAMES.has(name) ? withXmlSafeRoot(comp) : comp,
  ])
)

/** 全局组件注册（main.ts createApp 后调用一次；app.component 幂等覆盖） */
export function registerSymbolComponents(app: App): void {
  for (const [name, comp] of Object.entries(VUE_SYMBOL_COMPONENTS)) {
    app.component(name, comp)
  }
}

export function registerSymbols(): void {
  if (leftAsideStore.config.has(SYMBOL_GROUP_DEFS[0].title)) return
  const byId = new Map(allSymbols().map((s) => [s.id, s]))
  for (const g of SYMBOL_GROUP_DEFS) {
    const items = g.ids.map((id) => {
      const s = byId.get(id)
      if (!s) throw new Error(`registerSymbols: 组「${g.title}」引用了未注册图元 ${id}`)
      return s
    })
    leftAsideStore.registerConfig(g.title, items)
  }
  // 批次 F：第三方图元包（hmi-core 导出，MIT 来源见 hmi-core CHANGES.md）——
  // 数据自包含（svg 随包），不进 SYMBOL_GROUP_DEFS（无组件/tag 依赖）。
  // 批次 F5：按**设备语义**分组注册（142 个图元分 10 组：泵类/压缩机与风机/阀门/换热器/
  // 储罐与塔器/分离与干燥/搅拌与输送/管件与管线/仪表与变送器/动力与辅件）——
  // 此前 112 个 FUXA 图元平铺进一个「工艺设备(扩容)」组，用户反馈无法按类别查找。
  for (const g of symbolPackGroupedItems()) {
    leftAsideStore.registerConfig(g.title, g.items)
  }
}

// W9：跳转按钮目标画面下拉。options 存活于 nav-button.ts 模块态（注册项描述符引用同一数组），
// EditView 加载画面卡片后注入（flattenNavSections 分组树形视觉）；已注册场景由
// registerConfig 同名覆盖语义刷新（F9）。
export { setNavTargetOptions, upgradeNavTargets, flattenNavSections } from './nav-button'
export type { ScreenOpt } from './nav-button'
