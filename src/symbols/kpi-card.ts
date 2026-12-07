/**
 * KPI 读数卡（工业功能件，vue 型）：深色半透明卡片样式的「标签 + 数值 + 单位」。
 *
 * 用途：与 3D 孪生面板右上 KPI 卡同款——2D 画面里用一组 ah-kpi-card **组态**出读数条，
 * 数值绑 `props.value.val`（BindPanel 拖点位即用），不需要宿主代码参与。
 *
 * 语义：
 * - `label` 小标签（大写风格由样式呈现）；`value` 数值（绑点位直写）；`unit` 单位；
 * - `precision` 小数位（缺省 1，与 3D 面板一致）；`stale`>0 或 `quality` 非 0 时值降透明度；
 * - `prio`>0 时值用告警优先级色（与全仓 prio 语义一致）。
 * - props 平铺直写（bind_attr=props.<name>.val），与全仓绑定纪律一致。
 */
import type { HmiSymbol } from './types'
import { svgThumbnail } from './kit'

const THUMB = `<svg viewBox="0 0 132 64" xmlns="http://www.w3.org/2000/svg">
  <rect x="1" y="1" width="130" height="62" rx="6" fill="#0d0f12" stroke="#2a2f36"/>
  <rect x="10" y="12" width="52" height="8" rx="3" fill="#8b95a1"/>
  <rect x="10" y="28" width="72" height="18" rx="3" fill="#e8edf2"/>
  <rect x="88" y="34" width="26" height="9" rx="2" fill="#8b95a1"/>
</svg>`

export const kpiCard: HmiSymbol = {
  id: 'ah-kpi-card', title: 'KPI 读数卡', type: 'vue', thumbnail: svgThumbnail(THUMB, 'ah-kpi-card'),
  width: 132, height: 64,
  props: {
    fill: { title: '数值色', type: 'color', val: '#e8edf2' },
    label: { title: '标签', type: 'input', val: '读数' },
    value: { title: '数值', type: 'number', val: 0 },
    unit: { title: '单位（留空则不显示）', type: 'input', val: ' ' },
    precision: { title: '小数位', type: 'number', val: 1 },
    prio: { title: '报警优先级（0 正常 / 1 P1 … 4 P4）', type: 'number', val: 0 },
    quality: { title: '质量（0 GOOD / 1 STALE / 2 BAD）', type: 'number', val: 0 },
  },
  ports: [],
}
