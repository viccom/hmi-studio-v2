/**
 * 电表（2026-12-28，「场景设备」组）：方形电表——voltrus 垂直场景（配电室 / 计量柜）的三相电能表。
 *
 * 2D：表箱框体 + 小 LCD（刻度弧 + 指针 + 三位数字示意）+ 3 个 LED（脉冲灯 + 两枚状态灯）+ 3 个接线端子。
 * 框体**不写死 fill**，靠 `<use fill>` 继承状态色（types.ts ①）；LCD 浅底 / 数字位 / 端子是形状特征，
 * 定色（不参与状态染色）。
 * - pulse(switch)：脉冲灯闪烁启停，影子链机制（types.ts ③，选择器 use[pulse="true"]）——
 *   绑 props.pulse.val 直写（电表的脉冲输出 = 有负荷在走）
 * - 2D 不显示读数（types.ts ②：svg 内文本注入不可行）；孪生 binding 取 none，避免绑值却无处显示
 * - ports：in=leftBottom 左边中点 / out=rightTop 右边中点（同泵）
 * 3D 模型键 `power-meter`：宿主 `twin/vertical-models.ts` 注册（立柱表箱 + LCD + 三色灯 + 端子）。
 */
import type { HmiSymbol } from './types'
import { svgThumbnail } from './kit'

const SVG = `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">
  <style>
    @keyframes ah-pm-pulse { 50% { opacity: 0.3 } }
    .ah-led { fill: var(--ah-led, #5b6570); animation: ah-pm-pulse 1s steps(2, start) infinite; animation-play-state: var(--ah-run, paused); }
    use[pulse="true"] { --ah-run: running; --ah-led: #34c47a; }
  </style>
  <!-- 表箱框体：不写 fill，继承状态色 -->
  <rect x="4" y="6" width="56" height="52" rx="4"/>
  <!-- LCD 面板（定色浅底）：刻度弧 + 指针 + 三位数字示意 -->
  <rect x="9" y="11" width="46" height="24" rx="2" fill="rgba(255,255,255,0.82)"/>
  <path d="M12 27 A7 7 0 0 1 26 27" fill="none" stroke="rgba(0,0,0,0.55)" stroke-width="1.2"/>
  <g stroke="rgba(0,0,0,0.55)" stroke-width="1">
    <line x1="19" y1="19" x2="19" y2="21"/>
    <line x1="13.5" y1="22" x2="15" y2="23"/>
    <line x1="24.5" y1="22" x2="23" y2="23"/>
  </g>
  <line x1="19" y1="27" x2="23.5" y2="21.5" stroke="rgba(0,0,0,0.65)" stroke-width="1.5" stroke-linecap="round"/>
  <g fill="rgba(0,0,0,0.65)">
    <rect x="30" y="18" width="5" height="9"/>
    <rect x="38" y="18" width="5" height="9"/>
    <rect x="46" y="18" width="5" height="9"/>
  </g>
  <rect x="29" y="29" width="24" height="2" rx="1" fill="rgba(0,0,0,0.3)"/>
  <!-- 3 个 LED：脉冲灯（动件）+ 两枚状态灯（定色） -->
  <circle class="ah-led" cx="14" cy="49" r="2.5"/>
  <circle cx="22" cy="49" r="2.5" fill="rgba(0,0,0,0.45)"/>
  <circle cx="30" cy="49" r="2.5" fill="rgba(0,0,0,0.45)"/>
  <!-- 3 个接线端子（定色） -->
  <g fill="rgba(0,0,0,0.55)">
    <rect x="38" y="45" width="5" height="7" rx="1"/>
    <rect x="45" y="45" width="5" height="7" rx="1"/>
    <rect x="52" y="45" width="5" height="7" rx="1"/>
  </g>
  <!-- 框体定色轮廓 -->
  <rect x="4" y="6" width="56" height="52" rx="4" fill="none" stroke="rgba(0,0,0,0.55)" stroke-width="1.2"/>
</svg>`

export const powerMeter: HmiSymbol = {
  id: 'ah-power-meter', title: '电表', type: 'svg', thumbnail: svgThumbnail(SVG, 'ah-power-meter'),
  twin: { model: 'power-meter', orientation: 'elevation', binding: 'none', extentsPreset: 'box' },
  svg: SVG, width: 64, height: 64,
  props: {
    fill: { title: '框体色', type: 'color', val: '#eef1f4' },
    pulse: { title: '脉冲灯', type: 'switch', val: false },
  },
  ports: [
    { type: 'in', position: 'leftBottom', offset: { x: { value: 0, unit: 'px' }, y: { value: 50, unit: '%' } } },
    { type: 'out', position: 'rightTop', offset: { x: { value: 0, unit: 'px' }, y: { value: 50, unit: '%' } } },
  ],
}
