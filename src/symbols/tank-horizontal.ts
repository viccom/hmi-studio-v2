/**
 * 卧式罐（2026-12-28，「场景设备」组）：卧式圆筒 + 两端封头 + 两个鞍座 + 侧液位刻度。
 * voltrus 垂直场景（储罐区 / 加油站 / 锅炉房）的卧式储罐，与立式「罐」是同一套液位约定族。
 *
 * - fill(color)：**液色**——液位矩形不写死填充靠 <use fill> 继承；罐壳仅定色描边、不吞状态色（同罐）
 * - h(number 0-100)：液位百分比，绑 props.h.val 直写——驱动链见 types.ts ⑥（属性选择器
 *   枚举 → --ah-lvl → scaleY；液面自壳底生长，浮点向下取整到整数档，越界回落 0）
 * - ports：in=leftBottom 左边中点 / out=rightTop 右边中点（卧式罐的进出口在两端）
 * 3D 模型键 `tank-horizontal`：宿主 `twin/vertical-models.ts` 注册（鞍座 + 卧式圆筒 + 封头 + 液位随 live.level 缩放）。
 */
import type { HmiSymbol } from './types'
import { svgThumbnail, levelCssRules, LIQUID_CSS } from './kit'

const SVG = `<svg viewBox="0 0 200 110" xmlns="http://www.w3.org/2000/svg">
  <style>${levelCssRules()}${LIQUID_CSS}</style>
  <!-- 两个鞍座（固定深色） -->
  <path d="M40 80 H64 L70 104 H34 Z M136 80 H160 L166 104 H130 Z" fill="rgba(0,0,0,0.45)"/>
  <!-- 顶部人孔短节（固定深色） -->
  <rect x="92" y="6" width="16" height="11" rx="1" fill="rgba(0,0,0,0.45)"/>
  <rect x="89" y="13" width="22" height="3" rx="1" fill="rgba(0,0,0,0.55)"/>
  <!-- 液位矩形：占满筒内全高，scaleY 按 ah-lvl 变量自底生长，颜色继承 use fill（注释内禁双连字符） -->
  <rect class="ah-liquid" x="9" y="19" width="174" height="60" rx="30"/>
  <!-- 卧式筒体（胶囊形，两端半圆即封头）：定色描边、不吞状态色 -->
  <rect x="6" y="16" width="180" height="66" rx="33" fill="none" stroke="rgba(0,0,0,0.55)" stroke-width="1.5"/>
  <!-- 封头焊缝（两端各一道弧线） -->
  <path d="M39 16 C30 30 30 68 39 82 M153 16 C162 30 162 68 153 82" fill="none" stroke="rgba(0,0,0,0.45)" stroke-width="1"/>
  <!-- 侧液位刻度：0/25/50/75/100%（液面 y = 79 - 60*pct/100），0/50/100 为长刻线 -->
  <g stroke="rgba(0,0,0,0.55)" stroke-width="1">
    <line x1="190" y1="79" x2="198" y2="79"/>
    <line x1="193" y1="64" x2="198" y2="64"/>
    <line x1="190" y1="49" x2="198" y2="49"/>
    <line x1="193" y1="34" x2="198" y2="34"/>
    <line x1="190" y1="19" x2="198" y2="19"/>
  </g>
</svg>`

export const tankHorizontal: HmiSymbol = {
  id: 'ah-tank-horizontal', title: '卧式罐', type: 'svg', thumbnail: svgThumbnail(SVG, 'ah-tank-horizontal'),
  twin: {
    model: 'tank-horizontal', orientation: 'elevation', binding: 'level',
    roles: { level: 'props.h.val' }, levelRange: [0, 100], extentsPreset: 'vessel',
  },
  svg: SVG, width: 200, height: 110,
  props: {
    fill: { title: '液色', type: 'color', val: '#1677ff' },
    h: { title: '液位高度 %', type: 'number', val: 50 },
  },
  ports: [
    { type: 'in', position: 'leftBottom', offset: { x: { value: 0, unit: 'px' }, y: { value: 50, unit: '%' } } },
    { type: 'out', position: 'rightTop', offset: { x: { value: 0, unit: 'px' }, y: { value: 50, unit: '%' } } },
  ],
}
