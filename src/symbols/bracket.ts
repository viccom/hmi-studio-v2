/**
 * Sculta 支架（2026-12-08，B2 桥验证图元；2026-12-09 引擎改名 Forma→Sculta）：
 * 2D 是带 4 孔的 L 形支架示意，3D 模型键 `forma-bracket`（历史键名保留）= Sculta 产出的
 * GLB（public/models/bracket.glb，由同目录 bracket.sculta 脚本生成，改脚本重导出即可改形状——
 * `sculta eval --strict --scene --out bracket.glb bracket.sculta`，见
 * docs/twin-authoring-guide.md「一点五③」）。
 */
import type { HmiSymbol } from './types'
import { svgThumbnail } from './kit'

const SVG = `<svg viewBox="0 0 64 48" xmlns="http://www.w3.org/2000/svg">
  <!-- 底板（带 4 安装孔，深色孔圈）+ 立板：不写 fill 靠 use 属性继承状态色 -->
  <path d="M4 26 H44 V44 H4 Z"/>
  <path d="M44 6 H60 V44 H44 Z"/>
  <circle cx="14" cy="35" r="3" fill="rgba(0,0,0,0.55)"/>
  <circle cx="34" cy="35" r="3" fill="rgba(0,0,0,0.55)"/>
  <circle cx="52" cy="14" r="3" fill="rgba(0,0,0,0.55)"/>
  <path d="M4 26 H44 V44 H4 Z M44 6 H60 V44 H44 Z" fill="none" stroke="rgba(0,0,0,0.55)" stroke-width="1"/>
</svg>`

export const bracket: HmiSymbol = {
  id: 'ah-bracket', title: 'Sculta 支架', type: 'svg', thumbnail: svgThumbnail(SVG, 'ah-bracket'),
  twin: { model: 'forma-bracket', orientation: 'elevation', binding: 'none', extentsPreset: 'box' },
  svg: SVG, width: 64, height: 48,
  props: {
    fill: { title: '支架色', type: 'color', val: '#eef1f4' },
  },
  ports: [
    { type: 'in', position: 'leftBottom', offset: { x: { value: 0, unit: 'px' }, y: { value: 100, unit: '%' } } },
    { type: 'out', position: 'rightTop', offset: { x: { value: 100, unit: '%' }, y: { value: 100, unit: '%' } } },
  ],
}
