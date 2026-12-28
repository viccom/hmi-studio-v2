/**
 * 图元目录分组定义（纯 ts，无 .vue 依赖——e2e 可直接 import）。
 *
 * 2026-10-29 用户反馈：40 个图元平铺一组对用户不友好，按组态软件惯例**按功能分类**
 * （WinCC/组态王的库结构同款思路）：过程设备 / 阀门管件 / 仪表计量 / 电气与操作 /
 * 导航与趋势 / BI 数据图表。
 *
 * registry 保持扁平全量唯一事实源不变——本表是**展示层元数据**，
 * groups.test.ts 冻结「全覆盖无重复」不变量（漏分组 = 编辑器里找不到，重复 = 两处维护）。
 */
export interface SymbolGroupDef {
  title: string
  ids: string[]
}

export const SYMBOL_GROUP_DEFS: SymbolGroupDef[] = [
  {
    title: '过程设备',
    ids: ['ah-pump', 'ah-fan', 'ah-agitator', 'ah-motor', 'ah-tank', 'ah-level-gauge', 'ah-wind-turbine', 'ah-bracket',
      // 电气柜（2026-12-14）：3D 是 Sculta 产的 GLB，选中即开柜门
      'ah-cabinet'],
  },
  {
    title: '阀门管件',
    ids: [
      'ah-gate-valve', 'ah-butterfly-valve', 'ah-check-valve', 'ah-ball-valve',
      'ah-safety-valve', 'ah-solenoid-valve', 'ah-flow-meter',
    ],
  },
  {
    title: '仪表计量',
    ids: ['ah-gauge-pressure', 'ah-thermometer', 'ah-water-meter', 'ah-gas-meter', 'ah-power-gauge'],
  },
  {
    // 新能源（2026-12-09）：光伏电站示例画面用的一整套（阵列 / 逆变器 / 变压器 / 开关 / 母线 / 储能）
    title: '新能源',
    ids: ['ah-solar-array', 'ah-inverter', 'ah-transformer', 'ah-breaker', 'ah-busbar', 'ah-battery'],
  },
  {
    // 场景设备（2026-12-28）：voltrus 垂直场景（电站 / 储罐区 / 配电室 / 物流线）的四个设备件
    title: '场景设备',
    ids: ['ah-generator', 'ah-tank-horizontal', 'ah-power-meter', 'ah-conveyor'],
  },
  {
    // 水厂设备（2026-12-28）：voltrus WTP 三张水厂画面（总览 / 过滤 / 二泵房）的三件主设备
    title: '水厂设备',
    ids: ['ah-clarifier', 'ah-gravity-filter', 'ah-air-blower'],
  },
  {
    title: '电气与操作',
    ids: [
      'ah-digital-display', 'ah-meter-panel', 'ah-dis-switch',
      'ah-push-button', 'ah-selector-switch', 'ah-stack-light',
    ],
  },
  {
    title: '导航与趋势',
    ids: ['ah-nav-button', 'ah-dev-selector', 'ah-trend-chart'],
  },
  {
    // 工业功能件（HP-HMI / ISA-101，docs/hmi-style-guide.md §5）：L1-L4 画面专用
    title: '工业功能件',
    ids: [
      'ah-value-block', 'ah-sparkline', 'ah-status-badge', 'ah-alarm-badge',
      'ah-quality-badge', 'ah-pipe', 'ah-area-card', 'ah-zone-frame', 'ah-dev-faceplate', 'ah-hist-trend',
      'ah-panel-title', 'ah-kpi-card', 'ah-legend',
    ],
  },
  {
    title: 'BI 数据图表',
    ids: [
      'ah-bi-kpi', 'ah-bi-trend', 'ah-bi-rank', 'ah-bi-pie', 'ah-bi-stack', 'ah-bi-heat',
      'ah-bi-table', 'ah-bi-matrix', 'ah-bi-stack-area', 'ah-bi-bars', 'ah-bi-spike',
      'ah-bi-alarms', 'ah-bi-window', 'ah-bi-gauge', 'ah-bi-scatter', 'ah-bi-radar',
      'ah-bi-boxplot', 'ah-bi-calendar', 'ah-bi-progress', 'ah-bi-waterfall',
    ],
  },
]
