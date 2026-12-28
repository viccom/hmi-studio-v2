/**
 * 「3D 模型映射」清单的契约（2026-12-08）。
 *
 * 这张清单是给人看"到底有没有唯一 3D 模型"的，数字错了比没有更糟，所以把口径全部钉死：
 * - 四类的判据（专属 / 族共用 / 灰盒 / 不进 3D）与分布；
 * - 每个能解析的键都必须在 `MODEL_CATALOG` 里登记（防"清单页显示个裸键名"）；
 * - 行业包与宿主对同一物理物件必须同键（球阀/蝶阀/安全阀，2026-12-08 统一）；
 * - `twinProvenanceOf` 与 `classifyTwin` 同源（新增判定层时两处一起改）。
 */
import { describe, it, expect } from 'vitest'
import { registerDemoTwinModels } from './custom-models'
import { classifyTwin, twinProvenanceOf } from './classify'
import { MODEL_CATALOG, modelCatalogOf } from './model-catalog'
import { symbolTwinRows, symbolTwinSummary, symbolUniverse, catalogKeysWithoutSymbols } from './symbol-twin-map'

registerDemoTwinModels()

const rows = symbolTwinRows()
const summary = symbolTwinSummary(rows)
const row = (id: string) => {
  const hit = rows.find((r) => r.id === id)
  if (!hit) throw new Error(`清单里没有 ${id}`)
  return hit
}

describe('全库分布（2026-12-08 实测口径）', () => {
  it('图元总数 = 宿主 + 行业包', () => {
    expect(rows.length).toBe(symbolUniverse().length)
    expect(rows.length).toBe(218) // 2026-12-14 加入电气柜；2026-12-28 加入场景设备四件 + 水厂设备三件
  })

  it('四类分布：①30 ②28 ③112 ④48（2026-12-28 加入场景设备四件 + 水厂设备三件）', () => {
    expect(summary.tiers).toEqual({ 1: 30, 2: 28, 3: 112, 4: 48 })
    // ①+② = 有真形状的设备数（2026-12-28 起 58：51 存量 + 场景设备四件 + 水厂设备三件）
    expect(summary.tiers[1] + summary.tiers[2]).toBe(58)
  })

  it('灰盒 112 个全是 hp-*（行业包未建模的工艺设备）', () => {
    const grey = rows.filter((r) => r.flags.includes('grey-box'))
    expect(grey.length).toBe(112)
    expect(grey.every((r) => r.id.startsWith('hp-'))).toBe(true)
  })

  it('④ 都是展示件/区域框：没有任何 ④ 行带模型键', () => {
    for (const r of rows.filter((x) => x.tier === 4)) {
      expect(r.model, `${r.id} 被判不进 3D 却带模型键`).toBeNull()
      expect(['skip', 'area']).toContain(r.declaredBy)
    }
  })
})

describe('键的可解析性与登记', () => {
  it('每个有形状的图元都解析到 builtin 或 registry（没有未注册键）', () => {
    const bad = rows.filter((r) => r.tier <= 2 && r.modelSource !== 'builtin' && r.modelSource !== 'registry')
    expect(bad.map((r) => r.id)).toEqual([])
  })

  it('每个出现的模型键都在 MODEL_CATALOG 登记（清单页不会出现裸键名）', () => {
    const missing = [...new Set(rows.map((r) => r.model).filter((m): m is string => Boolean(m) && m !== 'generic'))]
      .filter((k) => !modelCatalogOf(k))
    expect(missing).toEqual([])
    expect(catalogKeysWithoutSymbols()).toEqual(['switch']) // 内核保留键，预期无人使用
  })

  it('同一键的图元数合计 = 58（与按键清单一致）', () => {
    const sum = summary.keys.reduce((acc, k) => acc + k.ids.length, 0)
    expect(sum).toBe(58)
    expect(summary.keys[0]).toMatchObject({ key: 'tank', kind: 'family' })
    expect(summary.keys.find((k) => k.key === 'tank')!.ids.length).toBe(8)
  })
})

describe('专属 vs 族共用', () => {
  it('五个阀键中四个是专属；控制阀仍是族键', () => {
    for (const key of ['valve:ball', 'valve:butterfly', 'valve:safety', 'valve:solenoid', 'valve:gate', 'valve:check', 'flow-meter']) {
      expect(MODEL_CATALOG[key]?.kind, `${key} 应为专属`).toBe('dedicated')
    }
    expect(MODEL_CATALOG['valve:control'].kind).toBe('family')
  })

  it('专属键被同类物件共用是允许的（球阀：宿主 + 行业包），清单要列 sharedWith', () => {
    const ball = row('ah-ball-valve')
    expect(ball.tier).toBe(1)
    expect(ball.sharedWith).toContain('pi-valve-ball')
    expect(ball.flags).toContain('dedicated-shared')
  })

  it('族键只有一个使用者 → 提示可升级（agitating / compressor）', () => {
    for (const id of ['ah-agitator', 'pi-compressor']) {
      expect(row(id).tier).toBe(2)
      expect(row(id).flags).toContain('family-single')
    }
  })

  it('行业包与宿主对同一物理物件同键（2026-12-08 统一）', () => {
    const pairs: Array<[string, string]> = [
      ['ah-ball-valve', 'pi-valve-ball'],
      ['ah-butterfly-valve', 'pi-valve-butterfly'],
      ['ah-safety-valve', 'pi-valve-relief'],
      ['ah-gate-valve', 'pi-valve-gate'],
      ['ah-check-valve', 'pi-valve-check'],
    ]
    for (const [host, pack] of pairs) {
      expect(row(pack).model, `${pack} 与 ${host} 键不一致`).toBe(row(host).model)
    }
  })

  it('错配能被清单看出来：过滤器/法兰落在止回阀键上（同键图元里混着非同族）', () => {
    expect(row('pi-strainer-y').model).toBe('valve:check')
    expect(row('pi-flange').model).toBe('valve:check')
    expect(row('ah-check-valve').sharedWith).toEqual(expect.arrayContaining(['pi-strainer-y', 'pi-flange']))
  })
})

describe('语义来源与 classify 同源', () => {
  it('覆盖表 / 兜底 / skip / 区域 / 连线 各层都判对', () => {
    expect(row('ah-pump').declaredBy).toBe('override')
    expect(row('hp-centrifugal').declaredBy).toBe('fallback')
    expect(row('ah-panel-title').declaredBy).toBe('skip')
    expect(row('ah-zone-frame').declaredBy).toBe('area')
    expect(twinProvenanceOf('sys-line', 'sys-line')).toBe('link')
    expect(twinProvenanceOf('constructor')).toBe('fallback') // 原型链名字不算覆盖
  })

  it('每个图元的判定与来源自洽：走兜底 ⇔ 灰盒；有形状 ⇔ 非 fallback', () => {
    for (const r of rows) {
      const cls = classifyTwin({ id: r.id, tag: r.id, type: r.origin === 'pack' ? 'svg' : 'svg', props: {} } as never)
      expect(Boolean(cls?.symbol), `${r.id} 的 symbol 判定与清单不一致`).toBe(r.tier <= 3)
      if (r.tier === 3) expect(r.declaredBy, `${r.id} 灰盒却不是兜底来源`).toBe('fallback')
      if (r.tier <= 2) expect(r.declaredBy, `${r.id} 有形状却是兜底来源`).not.toBe('fallback')
    }
  })
})
