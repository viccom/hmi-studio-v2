/**
 * 新建画面核（W8）：探测+创建从 EditView/ScreenListView 两处对话框上抽共用
 * （W7 曾内联复制，分组字段加入后重复超限）。PUT 是全量 upsert，先探测防误覆盖。
 * 结果态收敛（ok/exists/failed），ElMessage 提示留在视图层。
 */
import { ApiError } from './api'
import { blankScreen, screensApi, wrapDoc, type ScreenMeta } from './screens'
import { buildTwinTemplateScreen } from '../screen-assets/twin-demo'
import { buildSolarPvScreen } from '../screen-assets/solar-pv'
import { buildGensetScreen } from '../screen-assets/genset'
import { buildEnergyMetersScreen } from '../screen-assets/energy-meters'
import { buildPumpVsdScreen } from '../screen-assets/pump-vsd'
import { buildPackagingScreen } from '../screen-assets/packaging'
import { buildWtpOverviewScreen } from '../screen-assets/wtp-overview'
import { buildWtpFiltrationScreen } from '../screen-assets/wtp-filtration'
import { buildWtpHighLiftScreen } from '../screen-assets/wtp-highlift'

/** slug 规则：小写字母/数字开头，仅含小写字母、数字、中划线（与两处对话框校验一致） */
export const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]*$/

export type CreateResult = 'ok' | 'exists' | 'failed'

type ScreensClient = ReturnType<typeof screensApi>

/** 新建内容：空白画面 / 孪生模板（T1：4 设备 / 3 管线 / 1 区域，预绑仿真点位）/
 *  光伏电站（2026-12-09：8 组串逆变器 + 并网链 + 气象站 + 储能 + 趋势，pv_* 仿真点位）/
 *  四个垂直场景（2026-12-28：柴油发电站 / 能源监测 / 变频泵站 / 包装线，均带因果模型与 3D 投影）/
 *  WTP 水厂三屏（2026-12-28：工艺总览 / 过滤车间 / 送水泵与配电，`wtp.*` 因果模型 + 操作按钮） */
export type CreateTemplate = 'blank' | 'twin' | 'solar' | 'genset' | 'energy-meters' | 'pump-vsd' | 'packaging'
  | 'wtp-overview' | 'wtp-filtration' | 'wtp-highlift'

export async function createScreen(
  client: ScreensClient = screensApi(),
  id: string,
  meta: ScreenMeta,
  options: { template?: CreateTemplate } = {},
): Promise<CreateResult> {
  try {
    await client.get(id)
    return 'exists' // 命中 = 已存在，阻止覆盖
  } catch (e) {
    // 仅 404 视为"可用"；网关 502/超时等其它失败不得放行 upsert（防既有画面被 blankScreen 静默覆盖）
    if (!(e instanceof ApiError) || e.status !== 404) return 'failed'
  }
  try {
    const doc = options.template === 'twin' ? buildTwinTemplateScreen()
      : options.template === 'solar' ? buildSolarPvScreen()
        : options.template === 'genset' ? buildGensetScreen()
          : options.template === 'energy-meters' ? buildEnergyMetersScreen()
            : options.template === 'pump-vsd' ? buildPumpVsdScreen()
              : options.template === 'packaging' ? buildPackagingScreen()
                : options.template === 'wtp-overview' ? buildWtpOverviewScreen()
                  : options.template === 'wtp-filtration' ? buildWtpFiltrationScreen()
                    : options.template === 'wtp-highlift' ? buildWtpHighLiftScreen()
                      : blankScreen(id)
    await client.put(id, wrapDoc(doc, meta))
    return 'ok'
  } catch {
    return 'failed'
  }
}
