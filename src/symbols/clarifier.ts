/**
 * 澄清池 / 沉淀池（2026-12-28，「水厂设备」组）——voltrus WTP 三张水厂画面的主设备（立视剖视）。
 *
 * 2D（立视）：矩形池体 + 中心竖轴与中心墩 + 横跨池面的传动桥（两端带走道）+ 池底两条斜刮泥耙臂
 * + 右侧齿形出水堰 + 运行指示灯。主池体**不写死 fill**，靠 `<use fill>` 继承状态色（types.ts ①，
 * 绑 props.fill.val + triggers 变色）；竖轴 / 中心墩 / 桥架 / 耙臂 / 堰齿是形状特征，定色深色
 * （与球阀黑色叠件同法，不参与状态染色）。
 * - animation(switch)：传动桥绕中心竖轴缓慢旋转（沉淀池刮泥桥的示意），影子链机制（types.ts ③）——
 *   绑 props.animation.val 直写，运行时指示灯同时由灰转绿并脉冲。
 * - ports：in=leftBottom 左边中点（进水管）/ out=rightTop 右边中点（出水堰侧）。
 * 3D 模型键 `clarifier`：宿主 `twin/wtp-models.ts` 注册（池体 + 中心轴 + 可转传动桥 + 桥端走道
 * + 池底刮泥臂 + 出水堰 + 状态灯）。
 */
import type { HmiSymbol } from './types'
import { svgThumbnail } from './kit'

const SVG = `<svg viewBox="0 0 224 130" xmlns="http://www.w3.org/2000/svg">
  <style>
    @keyframes ah-clar-spin { to { transform: rotate(360deg); } }
    @keyframes ah-clar-pulse { 50% { opacity: 0.45 } }
    .ah-bridge { animation: ah-clar-spin 26s linear infinite; animation-play-state: var(--ah-run, paused); transform-box: view-box; transform-origin: 112px 79px; }
    .ah-led { fill: var(--ah-led, #5b6570); animation: ah-clar-pulse 2.6s ease-in-out infinite; animation-play-state: var(--ah-run, paused); }
    use[animation="true"] { --ah-run: running; --ah-led: #34c47a; }
  </style>
  <!-- 主池体：不写 fill，继承状态色 -->
  <rect x="6" y="34" width="212" height="80" rx="4"/>
  <!-- 右侧出水堰（齿形，定色深色） -->
  <rect x="210" y="40" width="8" height="68" rx="1" fill="rgba(0,0,0,0.35)"/>
  <g fill="rgba(0,0,0,0.5)">
    <rect x="208" y="44" width="4" height="4"/><rect x="208" y="54" width="4" height="4"/>
    <rect x="208" y="64" width="4" height="4"/><rect x="208" y="74" width="4" height="4"/>
    <rect x="208" y="84" width="4" height="4"/><rect x="208" y="94" width="4" height="4"/>
    <rect x="208" y="104" width="4" height="4"/>
  </g>
  <!-- 中心竖轴 + 中心墩（固定深色） -->
  <rect x="108" y="26" width="8" height="90" rx="1" fill="rgba(0,0,0,0.5)"/>
  <rect x="94" y="24" width="36" height="12" rx="2" fill="rgba(0,0,0,0.45)"/>
  <!-- 传动桥 + 两端走道 + 池底两条斜刮泥耙臂：绕中心竖轴缓慢旋转（唯一动件，定色） -->
  <g class="ah-bridge">
    <rect x="44" y="72" width="136" height="7" rx="2" fill="rgba(0,0,0,0.55)"/>
    <rect x="44" y="63" width="18" height="9" rx="1" fill="rgba(0,0,0,0.45)"/>
    <rect x="162" y="63" width="18" height="9" rx="1" fill="rgba(0,0,0,0.45)"/>
    <path d="M112 79 L52 108 M112 79 L172 108" stroke="rgba(0,0,0,0.5)" stroke-width="4" stroke-linecap="round" fill="none"/>
    <circle cx="112" cy="76" r="6" fill="rgba(0,0,0,0.6)"/>
  </g>
  <!-- 池底泥斗底板（定色深色） -->
  <rect x="6" y="114" width="212" height="8" rx="2" fill="rgba(0,0,0,0.35)"/>
  <!-- 池体 / 堰定色轮廓 -->
  <rect x="6" y="34" width="212" height="80" rx="4" fill="none" stroke="rgba(0,0,0,0.55)" stroke-width="1"/>
  <rect x="210" y="40" width="8" height="68" rx="1" fill="none" stroke="rgba(0,0,0,0.55)" stroke-width="1"/>
  <!-- 运行指示灯 -->
  <circle class="ah-led" cx="214" cy="24" r="3"/>
</svg>`

export const clarifier: HmiSymbol = {
  id: 'ah-clarifier', title: '澄清池', type: 'svg', thumbnail: svgThumbnail(SVG, 'ah-clarifier'),
  twin: {
    model: 'clarifier', orientation: 'elevation', binding: 'state',
    roles: { run: 'props.animation.val' }, threshold: 0.5, extentsPreset: 'box',
  },
  svg: SVG, width: 224, height: 130,
  props: {
    fill: { title: '池体色', type: 'color', val: '#eef1f4' },
    animation: { title: '刮泥运行', type: 'switch', val: false },
  },
  ports: [
    { type: 'in', position: 'leftBottom', offset: { x: { value: 0, unit: 'px' }, y: { value: 50, unit: '%' } } },
    { type: 'out', position: 'rightTop', offset: { x: { value: 0, unit: 'px' }, y: { value: 50, unit: '%' } } },
  ],
}
