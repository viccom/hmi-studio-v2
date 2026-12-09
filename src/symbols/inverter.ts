/**
 * 组串逆变器（2026-12-09，「新能源」组）——光伏电站示例画面 8 台一组。
 *
 * 2D：立式柜体（散热格栅 + 显示窗 + 运行灯 + 底部电缆接头）。柜体随状态色（`fill`），
 * 格栅/显示窗固定深色（形状特征）。
 * 3D 模型键 `pv-inverter`：底座 + 柜体 + 格栅 + LCD + 双灯（宿主 `pv-models.ts`）。
 */
import type { HmiSymbol } from './types'
import { svgThumbnail } from './kit'

const SVG = `<svg viewBox="0 0 90 136" xmlns="http://www.w3.org/2000/svg">
  <style>
    @keyframes ah-pv-pulse { 50% { opacity: 0.45 } }
    .ah-led{fill:var(--ah-led,#5b6570);animation:ah-pv-pulse 2.6s ease-in-out infinite;animation-play-state: var(--ah-run, paused)}
    use[animation="true"]{--ah-run: running;--ah-led:#34c47a}
  </style>
  <!-- 柜体：继承状态色 -->
  <path d="M12 12 H78 V118 H12 Z"/>
  <!-- 散热格栅（固定深色三档） -->
  <path d="M20 30 H70 V34 H20 Z M20 39 H70 V43 H20 Z M20 48 H70 V52 H20 Z" fill="rgba(0,0,0,0.38)"/>
  <!-- 显示窗 -->
  <rect x="22" y="62" width="46" height="20" fill="rgba(10,16,24,0.85)"/>
  <!-- 底部电缆接头 -->
  <path d="M28 118 H38 V126 H28 Z M52 118 H62 V126 H52 Z" fill="rgba(0,0,0,0.5)"/>
  <path d="M12 12 H78 V118 H12 Z" fill="none" stroke="rgba(0,0,0,0.55)" stroke-width="1"/>
  <circle class="ah-led" cx="68" cy="22" r="3.2"/>
</svg>`

export const inverter: HmiSymbol = {
  id: 'ah-inverter', title: '组串逆变器', type: 'svg', thumbnail: svgThumbnail(SVG, 'ah-inverter'),
  twin: {
    model: 'pv-inverter', orientation: 'elevation', binding: 'state',
    roles: { run: 'props.animation.val' }, threshold: 0.5, extentsPreset: 'box',
  },
  svg: SVG, width: 90, height: 136,
  props: {
    fill: { title: '柜体色', type: 'color', val: '#eef1f4' },
    animation: { title: '运行', type: 'switch', val: false },
  },
  ports: [
    { type: 'in', position: 'leftBottom', offset: { x: { value: 0, unit: 'px' }, y: { value: 100, unit: '%' } } },
    { type: 'out', position: 'rightTop', offset: { x: { value: 100, unit: '%' }, y: { value: 0, unit: '%' } } },
  ],
}
