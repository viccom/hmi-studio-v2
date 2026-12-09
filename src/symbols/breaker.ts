/**
 * 断路器 / 开关柜（2026-12-09，「新能源」组）——并网点出口开关（Q-PV）。
 *
 * 2D：低压开关柜（柜体 + 门面 + 操作手柄 + 运行灯 + 铭牌条）。柜体随状态色（`fill`），
 * 门面与手柄固定深色。
 * 3D 模型键 `pv-breaker`：底座 + 柜体 + 门面 + 手柄 + 双灯 + LCD（宿主 `pv-models.ts`）。
 */
import type { HmiSymbol } from './types'
import { svgThumbnail } from './kit'

const SVG = `<svg viewBox="0 0 60 96" xmlns="http://www.w3.org/2000/svg">
  <style>
    @keyframes ah-pv-pulse { 50% { opacity: 0.45 } }
    .ah-led{fill:var(--ah-led,#5b6570);animation:ah-pv-pulse 2.6s ease-in-out infinite;animation-play-state: var(--ah-run, paused)}
    use[animation="true"]{--ah-run: running;--ah-led:#34c47a}
  </style>
  <!-- 底座（固定深色） -->
  <path d="M10 86 H50 V94 H10 Z" fill="rgba(0,0,0,0.5)"/>
  <!-- 柜体：继承状态色 -->
  <path d="M14 10 H46 V86 H14 Z"/>
  <!-- 门面 + 手柄（固定深色） -->
  <path d="M18 16 H42 V80 H18 Z" fill="rgba(0,0,0,0.2)"/>
  <path d="M30 38 V54" stroke="rgba(0,0,0,0.65)" stroke-width="5" stroke-linecap="round"/>
  <path d="M26 68 H34 V76 H26 Z" fill="rgba(10,16,24,0.8)"/>
  <path d="M14 10 H46 V86 H14 Z" fill="none" stroke="rgba(0,0,0,0.55)" stroke-width="1"/>
  <circle class="ah-led" cx="22" cy="20" r="2.8"/>
</svg>`

export const breaker: HmiSymbol = {
  id: 'ah-breaker', title: '断路器（开关柜）', type: 'svg', thumbnail: svgThumbnail(SVG, 'ah-breaker'),
  twin: {
    model: 'pv-breaker', orientation: 'elevation', binding: 'state',
    roles: { run: 'props.animation.val' }, threshold: 0.5, extentsPreset: 'box',
  },
  svg: SVG, width: 60, height: 96,
  props: {
    fill: { title: '柜体色', type: 'color', val: '#eef1f4' },
    animation: { title: '合闸', type: 'switch', val: false },
  },
  ports: [
    { type: 'in', position: 'leftBottom', offset: { x: { value: 0, unit: 'px' }, y: { value: 100, unit: '%' } } },
    { type: 'out', position: 'rightTop', offset: { x: { value: 100, unit: '%' }, y: { value: 0, unit: '%' } } },
  ],
}
