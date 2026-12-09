/**
 * 储能电池（2026-12-09，「新能源」组）——光伏电站 ESS（Victron 锂电柜）。
 *
 * 2D：电池柜（3 层模组 + 右侧 SoC 液柱 + 运行灯）。柜体随状态色（`fill`），
 * **SoC 液柱走液位链路**：`props.h`（0–100）经 `levelCssRules` 映射成 `--ah-lvl`，
 * 由 `.ah-liquid` 的 `scaleY` 消费（与罐/液位计同一套影子树机制）。
 * 3D 模型键 `pv-battery`：柜体 + 三层模组 + 门缝 + SoC 条（按 `live.level` 缩放）+ 灯。
 *
 * 孪生绑定用 `binding:'level'` + `roles.level = props.h.val`（3D 里 SoC 条高度跟着点位走）。
 */
import type { HmiSymbol } from './types'
import { levelCssRules, LIQUID_CSS, svgThumbnail } from './kit'

const SVG = `<svg viewBox="0 0 160 96" xmlns="http://www.w3.org/2000/svg">
  <style>
    ${levelCssRules('h')}
    ${LIQUID_CSS}
    @keyframes ah-pv-pulse { 50% { opacity: 0.45 } }
    .ah-led{fill:var(--ah-led,#5b6570);animation:ah-pv-pulse 2.6s ease-in-out infinite;animation-play-state: var(--ah-run, paused)}
    use[animation="true"]{--ah-run: running;--ah-led:#34c47a}
  </style>
  <!-- 底座（固定深色） -->
  <path d="M12 86 H148 V94 H12 Z" fill="rgba(0,0,0,0.5)"/>
  <!-- 柜体：继承状态色 -->
  <path d="M18 12 H142 V86 H18 Z"/>
  <!-- 三层电池模组（固定深色叠片） -->
  <path d="M24 18 H104 V36 H24 Z M24 41 H104 V59 H24 Z M24 64 H104 V80 H24 Z" fill="rgba(0,0,0,0.22)"/>
  <!-- SoC 液柱：底槽 + 液面（scaleY 自底生长） -->
  <rect x="112" y="18" width="16" height="62" fill="rgba(10,16,24,0.8)"/>
  <rect class="ah-liquid" x="114" y="20" width="12" height="58" fill="rgba(52,196,122,0.92)"/>
  <path d="M18 12 H142 V86 H18 Z" fill="none" stroke="rgba(0,0,0,0.55)" stroke-width="1"/>
  <circle class="ah-led" cx="134" cy="16" r="3"/>
</svg>`

export const battery: HmiSymbol = {
  id: 'ah-battery', title: '储能电池', type: 'svg', thumbnail: svgThumbnail(SVG, 'ah-battery'),
  twin: {
    model: 'pv-battery', orientation: 'elevation', binding: 'level',
    roles: { level: 'props.h.val' }, levelRange: [0, 100], extentsPreset: 'box',
  },
  svg: SVG, width: 160, height: 96,
  props: {
    fill: { title: '柜体色', type: 'color', val: '#eef1f4' },
    h: { title: 'SOC（%）', type: 'number', val: 60 },
    animation: { title: '放电中', type: 'switch', val: false },
  },
  ports: [
    { type: 'in', position: 'leftBottom', offset: { x: { value: 0, unit: 'px' }, y: { value: 100, unit: '%' } } },
    { type: 'out', position: 'rightTop', offset: { x: { value: 100, unit: '%' }, y: { value: 0, unit: '%' } } },
  ],
}
