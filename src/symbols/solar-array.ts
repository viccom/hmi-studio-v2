/**
 * 光伏阵列（2026-12-09，「新能源」组）——光伏电站示例画面的主设备。
 *
 * 2D：正面平板阵列（2 行 × 4 列电池片）+ 两条支腿 + 运行指示灯；平板与边框随状态色（`fill`），
 * 电池片固定深蓝（与球阀的黑色叠件同法：形状特征不参与状态染色，否则看不出是光伏板）。
 * 3D 模型键 `pv-array`：倾斜框架 + 2×4 面板 + 支腿，宿主 `pv-models.ts` 注册。
 * 演示画面：`screen-assets/solar-pv.ts`（8 组串逆变器各配一片阵列）。
 */
import type { HmiSymbol } from './types'
import { svgThumbnail } from './kit'

const SVG = `<svg viewBox="0 0 100 86" xmlns="http://www.w3.org/2000/svg">
  <style>
    @keyframes ah-pv-pulse { 50% { opacity: 0.45 } }
    .ah-led{fill:var(--ah-led,#5b6570);animation:ah-pv-pulse 2.6s ease-in-out infinite;animation-play-state: var(--ah-run, paused)}
    use[animation="true"]{--ah-run: running;--ah-led:#34c47a}
  </style>
  <!-- 支腿（固定深色） -->
  <path d="M22 84 L26 56 H30 L28 84 Z M70 84 L72 56 H76 L74 84 Z" fill="rgba(0,0,0,0.45)"/>
  <!-- 平板框架：不写 fill，继承状态色 -->
  <path d="M6 16 H94 V62 H6 Z"/>
  <!-- 电池片：2 行 × 4 列（固定深蓝，形状特征） -->
  <g fill="rgba(12,34,64,0.92)">
    <rect x="12" y="21" width="17" height="15"/><rect x="32" y="21" width="17" height="15"/>
    <rect x="52" y="21" width="17" height="15"/><rect x="72" y="21" width="15" height="15"/>
    <rect x="12" y="41" width="17" height="15"/><rect x="32" y="41" width="17" height="15"/>
    <rect x="52" y="41" width="17" height="15"/><rect x="72" y="41" width="15" height="15"/>
  </g>
  <path d="M6 16 H94 V62 H6 Z" fill="none" stroke="rgba(0,0,0,0.55)" stroke-width="1"/>
  <circle class="ah-led" cx="89" cy="11" r="3"/>
</svg>`

export const solarArray: HmiSymbol = {
  id: 'ah-solar-array', title: '光伏阵列', type: 'svg', thumbnail: svgThumbnail(SVG, 'ah-solar-array'),
  twin: {
    model: 'pv-array', orientation: 'elevation', binding: 'state',
    roles: { run: 'props.animation.val' }, threshold: 0.5, extentsPreset: 'box',
  },
  svg: SVG, width: 100, height: 86,
  props: {
    fill: { title: '边框色', type: 'color', val: '#eef1f4' },
    animation: { title: '发电中', type: 'switch', val: false },
  },
  ports: [
    { type: 'in', position: 'leftBottom', offset: { x: { value: 0, unit: 'px' }, y: { value: 64, unit: 'px' } } },
    { type: 'out', position: 'rightTop', offset: { x: { value: 100, unit: '%' }, y: { value: 64, unit: 'px' } } },
  ],
}
