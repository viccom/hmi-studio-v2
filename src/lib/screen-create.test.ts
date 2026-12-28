import { describe, it, expect, vi } from 'vitest'
import { blankScreen, wrapDoc } from './screens'
import { createScreen } from './screen-create'
import { buildTwinTemplateScreen } from '../screen-assets/twin-demo'
import { buildSolarPvScreen } from '../screen-assets/solar-pv'
import { buildGensetScreen } from '../screen-assets/genset'
import { buildEnergyMetersScreen } from '../screen-assets/energy-meters'
import { buildPumpVsdScreen } from '../screen-assets/pump-vsd'
import { buildPackagingScreen } from '../screen-assets/packaging'
import { buildWtpOverviewScreen } from '../screen-assets/wtp-overview'
import { buildWtpFiltrationScreen } from '../screen-assets/wtp-filtration'
import { buildWtpHighLiftScreen } from '../screen-assets/wtp-highlift'
import { ApiError } from './api'

// W8：两处新建对话框（EditView/ScreenListView）共用的探测+创建核——
// PUT 是全量 upsert，先探测防误覆盖既有画面）。
// W9 质量审查修正：探测仅 404 视为"可用"；其它失败（网关 502/超时）一律 failed——
// 否则探测失败 + PUT 成功 = 既有画面被 blankScreen 静默全量覆盖。
describe('createScreen', () => {
  const client = (get: unknown, put: unknown) =>
    ({
      get, put, del: async () => undefined, list: async () => [],
      versions: async () => [], versionDoc: async () => { throw new Error('unused') },
      rollback: async () => { throw new Error('unused') },
    }) as unknown as ReturnType<typeof import('./screens').screensApi>

  it('探测 404 → PUT blankScreen+meta 全量 doc，返回 ok', async () => {
    const put = vi.fn(async () => undefined)
    const get = vi.fn(async () => { throw new ApiError(404, 'not found') })
    const r = await createScreen(client(get, put), 's1', { name: 'N', group: 'G' })
    expect(r).toBe('ok')
    expect(put).toHaveBeenCalledOnce()
    expect(put).toHaveBeenCalledWith('s1', wrapDoc(blankScreen('s1'), { name: 'N', group: 'G' }))
  })

  it('探测命中（已存在）→ 返回 exists 且绝不 PUT（防覆盖）', async () => {
    const put = vi.fn(async () => undefined)
    const get = vi.fn(async () => ({ id: 's1', doc: {} }))
    const r = await createScreen(client(get, put), 's1', { name: 'N' })
    expect(r).toBe('exists')
    expect(put).not.toHaveBeenCalled()
  })

  it('探测非 404 失败（网关 502/超时）→ 返回 failed 且绝不 PUT（防覆盖穿透，质量审查 P1-2）', async () => {
    const put = vi.fn(async () => undefined)
    const get502 = vi.fn(async () => { throw new ApiError(502, 'bad gateway') })
    expect(await createScreen(client(get502, put), 's1', { name: 'N' })).toBe('failed')
    expect(put).not.toHaveBeenCalled()
    const getNet = vi.fn(async () => { throw new TypeError('fetch failed') })
    expect(await createScreen(client(getNet, put), 's1', { name: 'N' })).toBe('failed')
    expect(put).not.toHaveBeenCalled()
  })

  it('template=twin → PUT 的是孪生模板画面（T1），不是空白画面', async () => {
    const put = vi.fn(async () => undefined)
    const get = vi.fn(async () => { throw new ApiError(404, 'not found') })
    const r = await createScreen(client(get, put), 's2', { name: 'N' }, { template: 'twin' })
    expect(r).toBe('ok')
    const doc = (put.mock.calls[0] as unknown[])[1] as { json: Array<{ type: string }> }
    expect(doc).toEqual(wrapDoc(buildTwinTemplateScreen(), { name: 'N' }))
    expect(doc.json.filter((it) => it.type === 'sys-line')).toHaveLength(3)
  })

  it('template=solar → PUT 的是光伏电站画面（8 组串逆变器 + 11 条电力线）', async () => {
    const put = vi.fn(async () => undefined)
    const get = vi.fn(async () => { throw new ApiError(404, 'not found') })
    const r = await createScreen(client(get, put), 'solar1', { name: '光伏' }, { template: 'solar' })
    expect(r).toBe('ok')
    const doc = (put.mock.calls[0] as unknown[])[1] as { json: Array<{ type: string; tag?: string }> }
    expect(doc).toEqual(wrapDoc(buildSolarPvScreen(), { name: '光伏' }))
    expect(doc.json.filter((it) => it.type === 'sys-line')).toHaveLength(11)
    expect(doc.json.filter((it) => it.tag === 'ah-inverter')).toHaveLength(9) // 8 台组串 + ESS 的 Quattro
  })

  it('四个垂直场景模板各 PUT 对应画面（因果模型 + 3D 投影）', async () => {
    const cases = [
      ['genset', buildGensetScreen(), 8],
      ['energy-meters', buildEnergyMetersScreen(), 12],
      ['pump-vsd', buildPumpVsdScreen(), 8],
      ['packaging', buildPackagingScreen(), 0],
      ['wtp-overview', buildWtpOverviewScreen(), 0],
      ['wtp-filtration', buildWtpFiltrationScreen(), 0],
      ['wtp-highlift', buildWtpHighLiftScreen(), 0],
    ] as const
    for (const [template, builder, links] of cases) {
      const put = vi.fn(async () => undefined)
      const get = vi.fn(async () => { throw new ApiError(404, 'not found') })
      const r = await createScreen(client(get, put), `tpl-${template}`, { name: template }, { template })
      expect(r).toBe('ok')
      const doc = (put.mock.calls[0] as unknown[])[1] as { json: Array<{ type: string }> }
      expect(doc).toEqual(wrapDoc(builder, { name: template }))
      if (links > 0) expect(doc.json.filter((it) => it.type === 'sys-line')).toHaveLength(links)
      else expect(doc.json.length).toBeGreaterThan(20)
    }
  })

  it('PUT 失败 → 返回 failed（上抛留给调用方 or 不——统一收敛为结果态）', async () => {
    const put = vi.fn(async () => { throw new Error('500') })
    const get = vi.fn(async () => { throw new ApiError(404, 'not found') })
    const r = await createScreen(client(get, put), 's1', { name: 'N' })
    expect(r).toBe('failed')
  })
})
