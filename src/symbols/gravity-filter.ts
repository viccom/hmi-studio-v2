/**
 * 重力滤池 / V 型滤池（2026-12-28，「水厂设备」组）——voltrus WTP 三张水厂画面的主设备（立视剖面）。
 *
 * 2D（立视）：矩形滤池剖面——池体 + 顶部进水渠（配水堰）+ 中部滤料层（密排砂粒点阵）+ 底部配水/集水
 * 系统（管排 + 集水渠）+ 底部反洗进水管 + 侧壁水头损失刻度 + 运行指示灯。主池体**不写死 fill**，
 * 靠 `<use fill>` 继承状态色（types.ts ①，绑 props.fill.val + triggers——投运绿 / 反洗可由画面写别的色）；
 * 堰齿 / 砂粒 / 配水管 / 刻度是形状特征，定色深色（同球阀黑色叠件，不参与状态染色）。
 * - animation(switch)：反洗时内部气泡 / 上升箭头动画，影子链机制（types.ts ③）——绑 props.animation.val 直写。
 * - fill(color)：状态色（滤池投运 / 反洗由画面 trigger 写）。
 * - 水头损失是**观测量（0–3 m）**不是液位——twin 走 value 绑定（props.text.val → live.value），
 *   3D 模型用 live.value / 3 自归一画损失条（见 `twin/wtp-models.ts`）。图元本身不设液位属性。
 * - ports：in=leftBottom 左边中点（进水）/ out=rightTop 右边中点（出水）；再加一条反洗进水 =
 *   leftBottom 边 + 水平居中（x 50%）的正下进水管。
 * 3D 模型键 `gravity-filter`：宿主 `twin/wtp-models.ts` 注册（池体 + 顶部堰 + 滤料层 + 集水管排 +
 * 反洗进水管 + 水头损失条按 live.value 缩放 + 状态灯）。
 */
import type { HmiSymbol } from './types'
import { svgThumbnail } from './kit'

const SVG = `<svg viewBox="0 0 150 220" xmlns="http://www.w3.org/2000/svg">
  <style>
    @keyframes ah-gf-bubble { from { transform: translateY(0); opacity: 0.85 } to { transform: translateY(-46px); opacity: 0.1 } }
    @keyframes ah-gf-pulse { 50% { opacity: 0.45 } }
    .ah-bubble { animation: ah-gf-bubble 1.6s linear infinite; animation-play-state: var(--ah-run, paused); }
    .ah-led { fill: var(--ah-led, #5b6570); animation: ah-gf-pulse 2.6s ease-in-out infinite; animation-play-state: var(--ah-run, paused); }
    use[animation="true"] { --ah-run: running; --ah-led: #34c47a; }
  </style>
  <!-- 主池体：不写 fill，继承状态色 -->
  <rect x="18" y="24" width="106" height="168" rx="3"/>
  <!-- 顶部进水渠 + 堰齿（固定深色） -->
  <rect x="18" y="24" width="106" height="16" rx="2" fill="rgba(0,0,0,0.35)"/>
  <g fill="rgba(0,0,0,0.5)">
    <rect x="26" y="40" width="4" height="4"/><rect x="40" y="40" width="4" height="4"/>
    <rect x="54" y="40" width="4" height="4"/><rect x="68" y="40" width="4" height="4"/>
    <rect x="82" y="40" width="4" height="4"/><rect x="96" y="40" width="4" height="4"/>
    <rect x="110" y="40" width="4" height="4"/>
  </g>
  <!-- 中部滤料层（密排砂粒点阵，固定深色） -->
  <rect x="20" y="96" width="102" height="54" fill="rgba(0,0,0,0.28)"/>
  <g fill="rgba(0,0,0,0.55)">
    <circle cx="28" cy="104" r="2.4"/><circle cx="40" cy="110" r="2.2"/><circle cx="52" cy="103" r="2.4"/>
    <circle cx="64" cy="112" r="2.2"/><circle cx="76" cy="105" r="2.4"/><circle cx="90" cy="110" r="2.2"/>
    <circle cx="102" cy="104" r="2.4"/><circle cx="114" cy="111" r="2.2"/>
    <circle cx="34" cy="122" r="2.3"/><circle cx="46" cy="128" r="2.2"/><circle cx="58" cy="121" r="2.4"/>
    <circle cx="70" cy="129" r="2.2"/><circle cx="82" cy="123" r="2.4"/><circle cx="96" cy="128" r="2.2"/>
    <circle cx="108" cy="122" r="2.3"/><circle cx="116" cy="118" r="2.1"/>
    <circle cx="30" cy="140" r="2.3"/><circle cx="44" cy="144" r="2.2"/><circle cx="58" cy="138" r="2.4"/>
    <circle cx="72" cy="145" r="2.2"/><circle cx="86" cy="139" r="2.4"/><circle cx="100" cy="143" r="2.2"/>
    <circle cx="112" cy="137" r="2.2"/>
  </g>
  <!-- 反洗气泡 / 上升箭头（动件，定色）——仅在 animation=true 时上浮 -->
  <g class="ah-bubble" fill="rgba(255,255,255,0.7)">
    <circle cx="34" cy="150" r="2.2"/><circle cx="60" cy="150" r="2.2"/>
    <circle cx="88" cy="150" r="2.2"/><circle cx="110" cy="150" r="2.2"/>
  </g>
  <!-- 底部配水/集水系统：管排（沿 x）+ 集水渠（固定深色） -->
  <g fill="rgba(0,0,0,0.5)">
    <rect x="24" y="160" width="94" height="7" rx="2"/>
    <rect x="30" y="170" width="4" height="10"/><rect x="48" y="170" width="4" height="10"/>
    <rect x="66" y="170" width="4" height="10"/><rect x="84" y="170" width="4" height="10"/>
    <rect x="102" y="170" width="4" height="10"/>
  </g>
  <rect x="30" y="182" width="82" height="10" rx="2" fill="rgba(0,0,0,0.45)"/>
  <!-- 底部反洗进水管（沿池底引出的进水管，固定深色） -->
  <rect x="6" y="186" width="24" height="7" rx="2" fill="rgba(0,0,0,0.55)"/>
  <rect x="6" y="186" width="7" height="14" rx="2" fill="rgba(0,0,0,0.55)"/>
  <!-- 侧壁水头损失刻度（0 ~ 3 m，固定深色） -->
  <g stroke="rgba(0,0,0,0.55)" stroke-width="1">
    <line x1="128" y1="96" x2="136" y2="96"/>
    <line x1="131" y1="114" x2="136" y2="114"/>
    <line x1="128" y1="132" x2="136" y2="132"/>
    <line x1="131" y1="150" x2="136" y2="150"/>
  </g>
  <!-- 池体 / 堰定色轮廓 -->
  <rect x="18" y="24" width="106" height="168" rx="3" fill="none" stroke="rgba(0,0,0,0.55)" stroke-width="1.4"/>
  <!-- 运行指示灯 -->
  <circle class="ah-led" cx="138" cy="34" r="3"/>
</svg>`

export const gravityFilter: HmiSymbol = {
  id: 'ah-gravity-filter', title: '重力滤池', type: 'svg', thumbnail: svgThumbnail(SVG, 'ah-gravity-filter'),
  twin: {
    model: 'gravity-filter', orientation: 'elevation', binding: 'value',
    roles: { value: 'props.text.val' }, extentsPreset: 'vessel',
  },
  svg: SVG, width: 150, height: 220,
  props: {
    fill: { title: '池体色', type: 'color', val: '#eef1f4' },
    animation: { title: '反洗中', type: 'switch', val: false },
  },
  ports: [
    { type: 'in', position: 'leftBottom', offset: { x: { value: 0, unit: 'px' }, y: { value: 50, unit: '%' } } },
    { type: 'out', position: 'rightTop', offset: { x: { value: 0, unit: 'px' }, y: { value: 50, unit: '%' } } },
    // 反洗进水管：池底正中的 in 口（leftBottom 边 + 水平居中，与上面进水管口位不同）
    { type: 'in', position: 'leftBottom', offset: { x: { value: 50, unit: '%' }, y: { value: 100, unit: '%' } } },
  ],
}
