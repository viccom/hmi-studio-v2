/**
 * 电气柜（2026-12-14，带铰链柜门那台设备）：
 * 2D 是柜体正视示意（柜门缝 + 把手 + 百叶 + 指示灯），3D 模型键 `cabinet` =
 * Sculta 产出的 GLB（public/models/cabinet.glb，由同目录 cabinet.sculta 生成）。
 *
 * 与 `bracket` 的差别在**它会动**：GLB 里柜门是铰链件（节点原点落在铰链世界点上），
 * 在 3D 里选中这台设备 → 门绕铰链摆开，露出柜内的断路器与铜排（见
 * src/twin/glb-models.ts 的铰链约定、docs/twin-authoring-guide.md「一点五之二」）。
 */
import type { HmiSymbol } from './types'
import { svgThumbnail } from './kit'

const SVG = `<svg viewBox="0 0 44 64" xmlns="http://www.w3.org/2000/svg">
  <!-- 柜体：定色描边、不吞状态色 -->
  <rect x="5" y="3" width="34" height="58" rx="3" fill="none" stroke="rgba(0,0,0,0.55)" stroke-width="1.5"/>
  <!-- 柜门缝（门在左侧铰链，缝靠右） -->
  <path d="M11 6 V58" fill="none" stroke="rgba(0,0,0,0.45)" stroke-width="1"/>
  <!-- 把手 -->
  <rect x="33" y="28" width="3" height="10" rx="1" fill="rgba(0,0,0,0.55)"/>
  <!-- 指示灯 -->
  <circle cx="20" cy="14" r="2" fill="rgba(0,0,0,0.45)"/>
  <!-- 下方散热百叶 -->
  <g stroke="rgba(0,0,0,0.45)" stroke-width="1">
    <line x1="14" y1="48" x2="36" y2="48"/>
    <line x1="14" y1="52" x2="36" y2="52"/>
    <line x1="14" y1="56" x2="36" y2="56"/>
  </g>
</svg>`

export const cabinet: HmiSymbol = {
  id: 'ah-cabinet', title: '电气柜', type: 'svg', thumbnail: svgThumbnail(SVG, 'ah-cabinet'),
  twin: { model: 'cabinet', orientation: 'elevation', binding: 'none', extentsPreset: 'box' },
  svg: SVG, width: 44, height: 64,
  props: {
    fill: { title: '柜体色', type: 'color', val: '#eef1f4' },
  },
  ports: [
    { type: 'in', position: 'leftTop', offset: { x: { value: 0, unit: 'px' }, y: { value: 50, unit: '%' } } },
    { type: 'out', position: 'rightTop', offset: { x: { value: 100, unit: '%' }, y: { value: 50, unit: '%' } } },
  ],
}
