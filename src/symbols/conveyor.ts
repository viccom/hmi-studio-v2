/**
 * 皮带输送机（2026-12-28，「场景设备」组）——voltrus 垂直场景（物流园 / 工厂物料线）的输送设备。
 *
 * 2D（立视）：皮带机架 + 两端滚筒 + 中间托辊 + 两条支腿 + 皮带上的 2 个箱子 + 运行指示灯。
 * 机架 / 滚筒**不写死 fill**，靠 `<use fill>` 继承状态色（types.ts ①，绑 props.fill.val + triggers）；
 * 托辊 / 支腿 / 箱子是形状特征，定色深色（不参与状态染色）。
 * - animation(switch)：滚筒转动 + 箱子沿皮带前行，影子链机制（types.ts ③），绑 props.animation.val 直写
 * - ports：in=leftBottom 左边中点（进料端）/ out=rightTop 右边中点（出料端），同泵
 * 3D 模型键 `conveyor`：宿主 `twin/vertical-models.ts` 注册（机架 + 两端滚筒 + 支腿 + 箱子，滚筒随运行转动）。
 */
import type { HmiSymbol } from './types'
import { svgThumbnail } from './kit'

const SVG = `<svg viewBox="0 0 200 64" xmlns="http://www.w3.org/2000/svg">
  <style>
    @keyframes ah-conv-spin { to { transform: rotate(360deg); } }
    @keyframes ah-conv-move { from { transform: translateX(-20px); } to { transform: translateX(50px); } }
    @keyframes ah-conv-pulse { 50% { opacity: 0.45 } }
    .ah-rotor { animation: ah-conv-spin 1.4s linear infinite; animation-play-state: var(--ah-run, paused); transform-box: fill-box; transform-origin: center; }
    .ah-move { animation: ah-conv-move 2.4s linear infinite; animation-play-state: var(--ah-run, paused); }
    .ah-led { fill: var(--ah-led, #5b6570); animation: ah-conv-pulse 2.6s ease-in-out infinite; animation-play-state: var(--ah-run, paused); }
    use[animation="true"] { --ah-run: running; --ah-led: #34c47a; }
  </style>
  <!-- 两条支腿 + 脚座（固定深色） -->
  <g fill="rgba(0,0,0,0.45)">
    <rect x="44" y="34" width="4" height="24"/>
    <rect x="38" y="56" width="16" height="4" rx="1"/>
    <rect x="150" y="34" width="4" height="24"/>
    <rect x="144" y="56" width="16" height="4" rx="1"/>
  </g>
  <!-- 皮带机架：不写 fill，继承状态色 -->
  <rect x="6" y="27" width="188" height="8" rx="4"/>
  <!-- 两端滚筒（继承状态色）+ 十字辐条（动件，定色） -->
  <circle cx="16" cy="31" r="7"/>
  <circle cx="184" cy="31" r="7"/>
  <g class="ah-rotor" stroke="rgba(0,0,0,0.6)" stroke-width="1.5">
    <line x1="16" y1="25" x2="16" y2="37"/>
    <line x1="10" y1="31" x2="22" y2="31"/>
  </g>
  <g class="ah-rotor" stroke="rgba(0,0,0,0.6)" stroke-width="1.5">
    <line x1="184" y1="25" x2="184" y2="37"/>
    <line x1="178" y1="31" x2="190" y2="31"/>
  </g>
  <!-- 中间托辊（定色） -->
  <g fill="rgba(0,0,0,0.5)">
    <circle cx="56" cy="30" r="2.5"/>
    <circle cx="100" cy="30" r="2.5"/>
    <circle cx="144" cy="30" r="2.5"/>
  </g>
  <!-- 皮带上的 2 个箱子（定色 + 封箱胶带），随 animation 沿皮带前行 -->
  <g class="ah-move">
    <rect x="62" y="10" width="22" height="17" rx="1" fill="rgba(0,0,0,0.55)"/>
    <rect x="62" y="16" width="22" height="3" fill="rgba(255,255,255,0.35)"/>
    <rect x="124" y="13" width="16" height="14" rx="1" fill="rgba(0,0,0,0.55)"/>
    <rect x="124" y="18" width="16" height="2.5" fill="rgba(255,255,255,0.35)"/>
  </g>
  <!-- 机架 / 滚筒定色轮廓 -->
  <rect x="6" y="27" width="188" height="8" rx="4" fill="none" stroke="rgba(0,0,0,0.55)" stroke-width="1"/>
  <circle cx="16" cy="31" r="7" fill="none" stroke="rgba(0,0,0,0.55)" stroke-width="1"/>
  <circle cx="184" cy="31" r="7" fill="none" stroke="rgba(0,0,0,0.55)" stroke-width="1"/>
  <!-- 运行指示灯 -->
  <circle class="ah-led" cx="194" cy="14" r="3"/>
</svg>`

export const conveyor: HmiSymbol = {
  id: 'ah-conveyor', title: '皮带输送机', type: 'svg', thumbnail: svgThumbnail(SVG, 'ah-conveyor'),
  twin: {
    model: 'conveyor', orientation: 'elevation', binding: 'state',
    roles: { run: 'props.animation.val' }, threshold: 0.5, extentsPreset: 'box',
  },
  svg: SVG, width: 200, height: 64,
  props: {
    fill: { title: '机架色', type: 'color', val: '#eef1f4' },
    animation: { title: '输送中', type: 'switch', val: false },
  },
  ports: [
    { type: 'in', position: 'leftBottom', offset: { x: { value: 0, unit: 'px' }, y: { value: 50, unit: '%' } } },
    { type: 'out', position: 'rightTop', offset: { x: { value: 0, unit: 'px' }, y: { value: 50, unit: '%' } } },
  ],
}
