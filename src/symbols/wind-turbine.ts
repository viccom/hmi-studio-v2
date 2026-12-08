/**
 * 风力发电机（2026-12-08）：宿主第 19 个设备图元，3D 模型来自 img2threejs 管线的
 * 真实重建（research/turbine-run，STATE=complete，Tier-1 IoU 0.886）。
 *
 * 2D 符号：白塔筒 + 三叶叶轮（旋转动件，同 fan 的影子树样式链——
 *   use[animation="true"] → --ah-run → .ah-rotor play-state），绑 props.animation.val 直写。
 * 3D 模型键：`wt-turbine`（宿主 custom-models.ts 注册；形状按真实比例 78 m 塔筒 +
 *   38 m 叶片 authored，实例按 item.top 缩放——见 `../twin/wt-turbine.ts`）。
 */
import type { HmiSymbol } from './types'
import { svgThumbnail } from './kit'

const SVG = `<svg viewBox="0 0 64 96" xmlns="http://www.w3.org/2000/svg">
  <style>
    @keyframes ah-wt-spin { to { transform: rotate(360deg); } }
    .ah-rotor { animation: ah-wt-spin 2.4s linear infinite; animation-play-state: var(--ah-run, paused); transform-box: fill-box; transform-origin: 32px 22px; }
    use[animation="true"] { --ah-run: running; }
  </style>
  <!-- 塔筒（锥台）：不写 fill 靠 use 属性继承状态色 -->
  <path d="M26 94 L29 22 L35 22 L38 94 Z"/>
  <!-- 塔底设备小屋 -->
  <rect x="38" y="86" width="14" height="8" rx="1"/>
  <!-- 三叶叶轮 + 轮毂：唯一定色动件（深色叠于状态色之上，同泵叶轮） -->
  <g class="ah-rotor">
    <path d="M32 22 C31 12 31.5 5 32.6 1 C34 6 33.6 14 32 22 Z"/>
    <path d="M32 22 C24 16 18 24 10 38 C20 30 27 26 32 22 Z"/>
    <path d="M32 22 C40 16 47 22 55 36 C46 28 38 25 32 22 Z"/>
    <circle cx="32" cy="22" r="2.6" fill="rgba(0,0,0,0.7)"/>
  </g>
  <!-- 机舱（hub 后的小舱体）+ 定色轮廓 -->
  <rect x="29" y="19" width="9" height="7" rx="2" fill="rgba(0,0,0,0.45)"/>
  <path d="M26 94 L29 22 L35 22 L38 94 Z" fill="none" stroke="rgba(0,0,0,0.55)" stroke-width="1"/>
</svg>`

export const windTurbine: HmiSymbol = {
  id: 'ah-wind-turbine', title: '风力发电机', type: 'svg', thumbnail: svgThumbnail(SVG, 'ah-wind-turbine'),
  twin: { model: 'wt-turbine', orientation: 'elevation', binding: 'state', roles: { run: 'props.animation.val' }, threshold: 0.5, extentsPreset: 'box' },
  svg: SVG, width: 64, height: 96,
  props: {
    fill: { title: '塔筒色', type: 'color', val: '#eef1f4' },
    animation: { title: '叶轮旋转', type: 'switch', val: false },
  },
  ports: [
    { type: 'in', position: 'leftBottom', offset: { x: { value: 0, unit: 'px' }, y: { value: 100, unit: '%' } } },
    { type: 'out', position: 'rightTop', offset: { x: { value: 100, unit: '%' }, y: { value: 0, unit: '%' } } },
  ],
}
