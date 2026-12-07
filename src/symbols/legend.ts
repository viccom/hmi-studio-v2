/**
 * 图例卡（工业功能件，vue 型）：深色半透明横条，显示「运行 / 停止 / 故障」三档计数色块。
 *
 * 用途：与 3D 孪生面板左下角图例同款——2D 画面里组态出图例，计数可绑宿主合成点位
 * （`__sys.*` / 归档统计），或手填静态值。
 *
 * 语义：
 * - run/stop/fault 三个计数（可绑点位直写）；`fault_show` 控制是否显示故障项；
 * - 色块色固定语义（运行绿 / 停止灰 / 故障红），与 3D 图例一致；
 * - props 平铺直写（bind_attr=props.<name>.val），与全仓绑定纪律一致。
 */
import type { HmiSymbol } from './types'
import { svgThumbnail } from './kit'

const THUMB = `<svg viewBox="0 0 240 34" xmlns="http://www.w3.org/2000/svg">
  <rect x="1" y="1" width="238" height="32" rx="6" fill="#0d0f12" stroke="#2a2f36"/>
  <rect x="14" y="13" width="8" height="8" rx="2" fill="#34c47a"/><rect x="28" y="14" width="34" height="6" rx="2" fill="#c4ccd4"/>
  <rect x="76" y="13" width="8" height="8" rx="2" fill="#7d8792"/><rect x="90" y="14" width="34" height="6" rx="2" fill="#c4ccd4"/>
  <rect x="138" y="13" width="8" height="8" rx="2" fill="#f04646"/><rect x="152" y="14" width="34" height="6" rx="2" fill="#c4ccd4"/>
</svg>`

export const legend: HmiSymbol = {
  id: 'ah-legend', title: '图例卡', type: 'vue', thumbnail: svgThumbnail(THUMB, 'ah-legend'),
  width: 240, height: 34,
  props: {
    fill: { title: '文字色', type: 'color', val: '#c4ccd4' },
    run: { title: '运行数', type: 'number', val: 0 },
    stop: { title: '停止数', type: 'number', val: 0 },
    fault: { title: '故障数', type: 'number', val: 0 },
  },
  ports: [],
}
