/**
 * hmi-core 第三方图元包（批次 F）：FUXA 112 工艺设备 + Consigne 30 P&ID 仪表（MIT）。
 *
 * 单一事实源——左面板注册（symbols/index.ts）与降级判定（plugin-fallback.ts knownTags /
 * props 白名单）共用。漏登记任一侧的后果：运行页/编辑页重新加载即被降级为「插件缺席」占位
 * （2026-11-30 实测：图元包最初只进了 leftAsideStore，没进 knownTags）。
 */
import {
  procEquipmentPackItems,
  pidInstrumentPackItems,
  symbolPackGroupedItems,
  SYMBOL_PACK_GROUP_DEFS,
  type ILeftAsideConfigItemPublic,
} from '@iotgit/hmi-core'

export { procEquipmentPackItems, pidInstrumentPackItems, symbolPackGroupedItems, SYMBOL_PACK_GROUP_DEFS }

export function packSymbols(): ILeftAsideConfigItemPublic[] {
  return [...procEquipmentPackItems(), ...pidInstrumentPackItems()]
}
