/**
 * 面板标题卡（工业功能件，vue 型）：深色半透明浮层样式的「画面标题 + 副标题」。
 *
 * 用途：与 3D 孪生面板的左上标题卡同款——2D 画面里用它**组态**出标题，
 * 而不是由页面代码写死 DOM（2D 画面的一切内容都必须是图元）。
 *
 * 语义：
 * - `title` 画面名；`subtitle` 副标题（如「7 台设备 · 6 条管线」）；
 * - `dot_color` 副标题前的小圆点色（状态点，默认运行绿）；`show_dot=false` 不画点；
 * - 深色半透明底 + 细边框 + 圆角，与 3D 面板的 .twin-card 视觉一致（HP-HMI 深色主题）。
 * - props 平铺直写（bind_attr=props.<name>.val），与全仓绑定纪律一致。
 */
import type { HmiSymbol } from './types'
import { svgThumbnail } from './kit'

const THUMB = `<svg viewBox="0 0 260 72" xmlns="http://www.w3.org/2000/svg">
  <rect x="1" y="1" width="258" height="70" rx="6" fill="#0d0f12" stroke="#2a2f36"/>
  <rect x="14" y="16" width="120" height="14" rx="3" fill="#e8edf2"/>
  <circle cx="18" cy="48" r="4" fill="#34c47a"/>
  <rect x="28" y="44" width="96" height="8" rx="3" fill="#8b95a1"/>
</svg>`

export const panelTitle: HmiSymbol = {
  id: 'ah-panel-title', title: '面板标题卡', type: 'vue', thumbnail: svgThumbnail(THUMB, 'ah-panel-title'),
  width: 260, height: 72,
  props: {
    fill: { title: '标题色', type: 'color', val: '#e8edf2' },
    title: { title: '标题', type: 'input', val: '画面标题' },
    subtitle: { title: '副标题（留空则只显示标题）', type: 'input', val: ' ' },
    show_dot: { title: '显示状态点', type: 'switch', val: true },
    dot_color: { title: '状态点色', type: 'color', val: '#34c47a' },
  },
  ports: [],
}
