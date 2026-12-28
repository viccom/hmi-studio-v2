/**
 * 罗茨鼓风机（2026-12-28，「水厂设备」组）——voltrus WTP 三张水厂画面的主设备（滤池反冲洗供气）。
 *
 * 2D（立视）：三叶罗茨风机——机壳 + 两个啮合转子圆 + 皮带护罩 + 电机方块 + 底座 + 出口消音器
 * + 运行指示灯。主壳体**不写死 fill**，靠 `<use fill>` 继承状态色（types.ts ①，绑 props.fill.val
 * + triggers 变色）；转子 / 护罩 / 电机 / 底座 / 消音器是形状特征，定色深色（同球阀黑色叠件，
 * 不参与状态染色）。
 * - animation(switch)：两个转子反向旋转（影子链机制 types.ts ③），绑 props.animation.val 直写，
 *   运行时指示灯同时由灰转绿并脉冲。
 * - ports：in=leftBottom 左边中点 / out=rightTop 右边中点（同泵）。
 * 3D 模型键 `air-blower`：宿主 `twin/wtp-models.ts` 注册（机座 + 机壳双转子腔 + 电机 + 皮带护罩
 * + 出口消音器 + 状态灯；两转子反向旋转）。
 */
import type { HmiSymbol } from './types'
import { svgThumbnail } from './kit'

const SVG = `<svg viewBox="0 0 110 96" xmlns="http://www.w3.org/2000/svg">
  <style>
    @keyframes ah-blower-spin { to { transform: rotate(360deg); } }
    @keyframes ah-blower-spin-r { to { transform: rotate(-360deg); } }
    @keyframes ah-blower-pulse { 50% { opacity: 0.45 } }
    .ah-rotor-a { animation: ah-blower-spin 1.1s linear infinite; animation-play-state: var(--ah-run, paused); transform-box: view-box; transform-origin: 34px 47px; }
    .ah-rotor-b { animation: ah-blower-spin-r 1.1s linear infinite; animation-play-state: var(--ah-run, paused); transform-box: view-box; transform-origin: 60px 47px; }
    .ah-led { fill: var(--ah-led, #5b6570); animation: ah-blower-pulse 2.6s ease-in-out infinite; animation-play-state: var(--ah-run, paused); }
    use[animation="true"] { --ah-run: running; --ah-led: #34c47a; }
  </style>
  <!-- 底座（固定深色） -->
  <rect x="6" y="82" width="98" height="9" rx="1.5" fill="rgba(0,0,0,0.45)"/>
  <!-- 出口消音器（立式筒，固定深色） -->
  <rect x="86" y="24" width="16" height="40" rx="3" fill="rgba(0,0,0,0.5)"/>
  <rect x="83" y="60" width="22" height="5" rx="1" fill="rgba(0,0,0,0.55)"/>
  <!-- 电机方块（固定深色）+ 散热筋 -->
  <rect x="8" y="60" width="30" height="22" rx="2" fill="rgba(0,0,0,0.5)"/>
  <g stroke="rgba(255,255,255,0.25)" stroke-width="1">
    <line x1="14" y1="62" x2="14" y2="80"/><line x1="20" y1="62" x2="20" y2="80"/>
    <line x1="26" y1="62" x2="26" y2="80"/><line x1="32" y1="62" x2="32" y2="80"/>
  </g>
  <!-- 皮带护罩（固定深色，连接电机与风机端） -->
  <path d="M36 62 H48 V82 H36 Z" fill="rgba(0,0,0,0.4)"/>
  <!-- 机壳（含两个转子腔）：不写 fill，继承状态色 -->
  <rect x="44" y="26" width="42" height="46" rx="6"/>
  <!-- 两个啮合转子（三叶，动件，定色）：反向旋转 -->
  <g class="ah-rotor-a">
    <path d="M34 47 L34 33 A14 14 0 0 1 46 40 Z" fill="rgba(0,0,0,0.5)"/>
    <path d="M34 47 L46 40 A14 14 0 0 1 40 58 Z" fill="rgba(0,0,0,0.65)"/>
    <path d="M34 47 L40 58 A14 14 0 0 1 24 45 Z" fill="rgba(0,0,0,0.5)"/>
    <circle cx="34" cy="47" r="3" fill="rgba(0,0,0,0.7)"/>
  </g>
  <g class="ah-rotor-b">
    <path d="M60 47 L60 33 A14 14 0 0 1 72 40 Z" fill="rgba(0,0,0,0.5)"/>
    <path d="M60 47 L72 40 A14 14 0 0 1 66 58 Z" fill="rgba(0,0,0,0.65)"/>
    <path d="M60 47 L66 58 A14 14 0 0 1 50 45 Z" fill="rgba(0,0,0,0.5)"/>
    <circle cx="60" cy="47" r="3" fill="rgba(0,0,0,0.7)"/>
  </g>
  <!-- 机壳 / 转子腔轮廓（定色） -->
  <rect x="44" y="26" width="42" height="46" rx="6" fill="none" stroke="rgba(0,0,0,0.55)" stroke-width="1"/>
  <circle cx="34" cy="47" r="14" fill="none" stroke="rgba(0,0,0,0.55)" stroke-width="1"/>
  <circle cx="60" cy="47" r="14" fill="none" stroke="rgba(0,0,0,0.55)" stroke-width="1"/>
  <!-- 运行指示灯 -->
  <circle class="ah-led" cx="96" cy="16" r="3"/>
</svg>`

export const airBlower: HmiSymbol = {
  id: 'ah-air-blower', title: '罗茨鼓风机', type: 'svg', thumbnail: svgThumbnail(SVG, 'ah-air-blower'),
  twin: {
    model: 'air-blower', orientation: 'elevation', binding: 'state',
    roles: { run: 'props.animation.val' }, threshold: 0.5, extentsPreset: 'box',
  },
  svg: SVG, width: 110, height: 96,
  props: {
    fill: { title: '机壳色', type: 'color', val: '#eef1f4' },
    animation: { title: '运行中', type: 'switch', val: false },
  },
  ports: [
    { type: 'in', position: 'leftBottom', offset: { x: { value: 0, unit: 'px' }, y: { value: 50, unit: '%' } } },
    { type: 'out', position: 'rightTop', offset: { x: { value: 0, unit: 'px' }, y: { value: 50, unit: '%' } } },
  ],
}
