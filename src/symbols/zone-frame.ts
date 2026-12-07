/**
 * 区域框（工业功能件，vue 型）：透明底 + 虚线边框 + 左上角区域名。
 *
 * 与区域卡片（area-card，L1 KPI 件）的分工：区域框只圈地、不承载读数，供孪生投影
 * 判成 `area`（classify.ts）——3D 里落成一块带标题的地面平台；area-card 是展示件
 * （`skip`），不参与投影。
 *
 * 视觉纪律：背景透明、只画虚线边——把它排在设备图元之前（数组顺序 = 层叠顺序）就不会
 * 遮挡下层设备与点击（同 twin-demo 的区域框排最前的做法，不另造 pointer-events 机制）。
 */
import type { HmiSymbol } from './types'
import { svgThumbnail } from './kit'
import { HP } from './hp-hmi'

const THUMB = `<svg viewBox="0 0 320 240" xmlns="http://www.w3.org/2000/svg">
  <rect x="2" y="2" width="316" height="236" rx="4" fill="none" stroke="#8A939D" stroke-width="3" stroke-dasharray="14 9"/>
  <text x="12" y="26" font-family="system-ui, 'Microsoft YaHei', sans-serif" font-size="16" font-weight="600" fill="#5B6570">区域</text>
</svg>`

export const zoneFrame: HmiSymbol = {
  id: 'ah-zone-frame', title: '区域框', type: 'vue',
  thumbnail: svgThumbnail(THUMB, 'ah-zone-frame'),
  width: 320, height: 240,
  props: {
    fill: { title: '边框色', type: 'color', val: HP.line },
    title: { title: '区域名', type: 'input', val: '区域' },
  },
  ports: [],
}
