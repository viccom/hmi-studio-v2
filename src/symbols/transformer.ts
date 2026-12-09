/**
 * 配电变压器（2026-12-09，「新能源」组）——光伏电站升压并网点。
 *
 * 2D：油浸变压器（油箱 + 两侧散热片 + 3 只高压套管 + 底座）。油箱随状态色（`fill`），
 * 套管固定浅灰（形状特征）。
 * 3D 模型键 `pv-transformer`：底座 + 油箱 + 7 片散热片 ×2 + 3 组套管 + 冷却箱（宿主 `pv-models.ts`）。
 */
import type { HmiSymbol } from './types'
import { svgThumbnail } from './kit'

const SVG = `<svg viewBox="0 0 72 108" xmlns="http://www.w3.org/2000/svg">
  <style>
    @keyframes ah-pv-pulse { 50% { opacity: 0.45 } }
    .ah-led{fill:var(--ah-led,#5b6570);animation:ah-pv-pulse 2.6s ease-in-out infinite;animation-play-state: var(--ah-run, paused)}
    use[animation="true"]{--ah-run: running;--ah-led:#34c47a}
  </style>
  <!-- 底座（固定深色） -->
  <path d="M6 96 H66 V104 H6 Z" fill="rgba(0,0,0,0.5)"/>
  <!-- 油箱：继承状态色 -->
  <path d="M14 28 H58 V96 H14 Z"/>
  <!-- 散热片（固定深色竖条） -->
  <path d="M8 34 H14 V86 H8 Z M58 34 H64 V86 H58 Z" fill="rgba(0,0,0,0.34)"/>
  <!-- 高压套管（固定浅灰 + 顶帽） -->
  <g fill="rgba(210,214,220,0.95)">
    <rect x="22" y="14" width="6" height="14"/><rect x="33" y="14" width="6" height="14"/><rect x="44" y="14" width="6" height="14"/>
    <rect x="20" y="11" width="10" height="4"/><rect x="31" y="11" width="10" height="4"/><rect x="42" y="11" width="10" height="4"/>
  </g>
  <path d="M14 28 H58 V96 H14 Z" fill="none" stroke="rgba(0,0,0,0.55)" stroke-width="1"/>
  <circle class="ah-led" cx="52" cy="36" r="3.2"/>
</svg>`

export const transformer: HmiSymbol = {
  id: 'ah-transformer', title: '配电变压器', type: 'svg', thumbnail: svgThumbnail(SVG, 'ah-transformer'),
  twin: {
    model: 'pv-transformer', orientation: 'elevation', binding: 'state',
    roles: { run: 'props.animation.val' }, threshold: 0.5, extentsPreset: 'box',
  },
  svg: SVG, width: 72, height: 108,
  props: {
    fill: { title: '油箱色', type: 'color', val: '#eef1f4' },
    animation: { title: '带电', type: 'switch', val: false },
  },
  ports: [
    { type: 'in', position: 'leftBottom', offset: { x: { value: 0, unit: 'px' }, y: { value: 50, unit: '%' } } },
    { type: 'out', position: 'rightTop', offset: { x: { value: 100, unit: '%' }, y: { value: 50, unit: '%' } } },
  ],
}
