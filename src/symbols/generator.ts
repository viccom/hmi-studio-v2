/**
 * 发电机（2026-12-28，「场景设备」组）：柴油发电机组——voltrus 垂直场景（电站 / 园区）的主设备。
 *
 * 2D（立视）：底座滑架 + 发动机缸体（左）+ 发电机端圆筒与端盖（右）+ 顶部散热器（格栅）+ 排气管 +
 * 控制小盒 + 运行指示灯。主壳体（缸体 / 圆筒 / 散热器）**不写死 fill**，靠 `<use fill>` 继承状态色
 * （types.ts ①，绑 props.fill.val + triggers 变色）；底座 / 排气管 / 控制盒 / 缸缝是形状特征，定色深色
 * （与球阀黑色叠件同法，不参与状态染色）。
 * - animation(switch)：散热器风扇旋转启停，影子链机制（types.ts ③）——绑 props.animation.val 直写，
 *   运行时指示灯同时由灰转绿并脉冲。
 * - ports：in=leftBottom 左边中点 / out=rightTop 右边中点（同泵）。
 * 3D 模型键 `genset`：宿主 `twin/vertical-models.ts` 注册（skid + 缸体 + 圆筒 + 散热器 + 风扇 + 排气管 + 控制箱 + 灯）。
 */
import type { HmiSymbol } from './types'
import { svgThumbnail } from './kit'

const SVG = `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
  <style>
    @keyframes ah-genset-spin { to { transform: rotate(360deg); } }
    @keyframes ah-genset-pulse { 50% { opacity: 0.45 } }
    .ah-rotor { animation: ah-genset-spin 0.9s linear infinite; animation-play-state: var(--ah-run, paused); transform-box: fill-box; transform-origin: center; }
    .ah-led { fill: var(--ah-led, #5b6570); animation: ah-genset-pulse 2.6s ease-in-out infinite; animation-play-state: var(--ah-run, paused); }
    use[animation="true"] { --ah-run: running; --ah-led: #34c47a; }
  </style>
  <!-- 底座滑架（固定深色） -->
  <rect x="4" y="86" width="92" height="8" rx="1" fill="rgba(0,0,0,0.45)"/>
  <!-- 排气管：发动机顶部上行再折向右（固定深色） -->
  <path d="M44 46 V14 H52 V20" fill="none" stroke="rgba(0,0,0,0.55)" stroke-width="4" stroke-linejoin="round"/>
  <!-- 散热器（顶部）：不写 fill，继承状态色；格栅缝定色 -->
  <rect x="10" y="26" width="28" height="20" rx="2"/>
  <g stroke="rgba(0,0,0,0.45)" stroke-width="1">
    <line x1="14" y1="30" x2="34" y2="30"/>
    <line x1="14" y1="34" x2="34" y2="34"/>
    <line x1="14" y1="38" x2="34" y2="38"/>
    <line x1="14" y1="42" x2="34" y2="42"/>
  </g>
  <!-- 冷却风扇：唯一动件（三叶 + 轮毂，定色） -->
  <g class="ah-rotor">
    <path d="M24 36 L24 28 L27 34 Z M24 36 L31 40 L25 41 Z M24 36 L17 40 L20 33 Z" fill="rgba(0,0,0,0.65)"/>
    <circle cx="24" cy="36" r="2" fill="rgba(0,0,0,0.65)"/>
  </g>
  <!-- 发动机缸体（左）：不写 fill，继承状态色；缸缝定色 -->
  <rect x="8" y="46" width="40" height="40" rx="3"/>
  <g stroke="rgba(0,0,0,0.45)" stroke-width="1">
    <line x1="18" y1="50" x2="18" y2="82"/>
    <line x1="28" y1="50" x2="28" y2="82"/>
    <line x1="38" y1="50" x2="38" y2="82"/>
  </g>
  <!-- 发电机端圆筒（右）+ 端盖：不写 fill，继承状态色 -->
  <rect x="48" y="50" width="36" height="36" rx="14"/>
  <rect x="78" y="52" width="6" height="32" rx="2" fill="rgba(0,0,0,0.35)"/>
  <!-- 控制小盒（固定深色）+ 显示窗 + 按钮 -->
  <rect x="52" y="30" width="24" height="16" rx="1" fill="rgba(0,0,0,0.55)"/>
  <rect x="55" y="33" width="12" height="6" rx="1" fill="rgba(255,255,255,0.75)"/>
  <circle cx="72" cy="36" r="2" fill="rgba(255,255,255,0.5)"/>
  <!-- 壳体定色轮廓 -->
  <rect x="8" y="46" width="40" height="40" rx="3" fill="none" stroke="rgba(0,0,0,0.55)" stroke-width="1"/>
  <rect x="48" y="50" width="36" height="36" rx="14" fill="none" stroke="rgba(0,0,0,0.55)" stroke-width="1"/>
  <rect x="10" y="26" width="28" height="20" rx="2" fill="none" stroke="rgba(0,0,0,0.55)" stroke-width="1"/>
  <!-- 运行指示灯 -->
  <circle class="ah-led" cx="92" cy="30" r="3"/>
</svg>`

export const generator: HmiSymbol = {
  id: 'ah-generator', title: '发电机', type: 'svg', thumbnail: svgThumbnail(SVG, 'ah-generator'),
  twin: {
    model: 'genset', orientation: 'elevation', binding: 'state',
    roles: { run: 'props.animation.val' }, threshold: 0.5, extentsPreset: 'box',
  },
  svg: SVG, width: 100, height: 100,
  props: {
    fill: { title: '壳体色', type: 'color', val: '#eef1f4' },
    animation: { title: '运行中', type: 'switch', val: false },
  },
  ports: [
    { type: 'in', position: 'leftBottom', offset: { x: { value: 0, unit: 'px' }, y: { value: 50, unit: '%' } } },
    { type: 'out', position: 'rightTop', offset: { x: { value: 0, unit: 'px' }, y: { value: 50, unit: '%' } } },
  ],
}
