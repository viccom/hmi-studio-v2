/**
 * 汇流母线（2026-12-09，「新能源」组）——8 路逆变器汇到并网柜的 AC 母线（ACP-PV）。
 *
 * 2D：一条水平母线 + 三个绝缘支柱 + 带电指示灯。母线随状态色（`fill`），支柱固定深色。
 * 3D 模型键 `pv-busbar`：Y=2.6 m 的桥架式铜排 + 支柱 + 发光条（宿主 `pv-models.ts`）。
 *
 * 注意：这个图元很扁（240×24），3D 里不按 2D 高度建，模型自带固定层高。
 */
import type { HmiSymbol } from './types'
import { svgThumbnail } from './kit'

const SVG = `<svg viewBox="0 0 240 24" xmlns="http://www.w3.org/2000/svg">
  <style>
    @keyframes ah-pv-pulse { 50% { opacity: 0.45 } }
    .ah-led{fill:var(--ah-led,#5b6570);animation:ah-pv-pulse 2.6s ease-in-out infinite;animation-play-state: var(--ah-run, paused)}
    use[animation="true"]{--ah-run: running;--ah-led:#34c47a}
  </style>
  <!-- 母线：继承状态色 -->
  <path d="M8 8 H232 V16 H8 Z"/>
  <!-- 绝缘支柱（固定深色） -->
  <path d="M46 16 H54 V23 H46 Z M116 16 H124 V23 H116 Z M186 16 H194 V23 H186 Z" fill="rgba(0,0,0,0.45)"/>
  <path d="M8 8 H232 V16 H8 Z" fill="none" stroke="rgba(0,0,0,0.5)" stroke-width="1"/>
  <circle class="ah-led" cx="228" cy="5" r="3"/>
</svg>`

export const busbar: HmiSymbol = {
  id: 'ah-busbar', title: '汇流母线', type: 'svg', thumbnail: svgThumbnail(SVG, 'ah-busbar'),
  twin: {
    model: 'pv-busbar', orientation: 'elevation', binding: 'state',
    roles: { run: 'props.animation.val' }, threshold: 0.5, extentsPreset: 'box',
  },
  svg: SVG, width: 240, height: 24,
  props: {
    fill: { title: '母线色', type: 'color', val: '#eef1f4' },
    animation: { title: '带电', type: 'switch', val: false },
  },
  ports: [
    { type: 'in', position: 'leftTop', offset: { x: { value: 0, unit: 'px' }, y: { value: 50, unit: '%' } } },
    { type: 'out', position: 'rightTop', offset: { x: { value: 100, unit: '%' }, y: { value: 50, unit: '%' } } },
  ],
}
