import { afterEach, describe, expect, it } from 'vitest'
import {
  buildAgentContextBlock,
  parseHmiLocation,
  setAgentPageScreenInfo,
  setAgentPageSelection,
} from './agent-context'

/** 上下文注入契约（设计 §5.1）：提交时附「[页面上下文] 当前路由/画面 slug/view|edit 模式」。 */
describe('parseHmiLocation', () => {
  const orig = window.location

  afterEach(() => {
    jsdomReset(orig)
  })

  it('parses view route and slug', () => {
    jsdomPush('/view/water-demo-m3')
    expect(parseHmiLocation()).toEqual({ mode: 'view', slug: 'water-demo-m3', path: '/view/water-demo-m3' })
  })

  it('parses edit route and slug', () => {
    jsdomPush('/edit/bi-station')
    expect(parseHmiLocation()?.mode).toBe('edit')
    expect(parseHmiLocation()?.slug).toBe('bi-station')
  })

  it('parses gateway /hmi base prefix', () => {
    jsdomPush('/hmi/view/home-meter-power')
    expect(parseHmiLocation()?.mode).toBe('view')
    expect(parseHmiLocation()?.slug).toBe('home-meter-power')
  })

  it('parses 3D routes（view3d / edit3d，且不被 2D 分支抢匹配）', () => {
    jsdomPush('/view3d/iot-plant-3d')
    expect(parseHmiLocation()).toEqual({ mode: 'view3d', slug: 'iot-plant-3d', path: '/view3d/iot-plant-3d' })
    jsdomPush('/hmi/edit3d/scene-a')
    expect(parseHmiLocation()?.mode).toBe('edit3d')
    expect(parseHmiLocation()?.slug).toBe('scene-a')
  })

  it('returns null off screen pages', () => {
    jsdomPush('/')
    expect(parseHmiLocation()).toBeNull()
    jsdomPush('/login')
    expect(parseHmiLocation()).toBeNull()
    jsdomPush('/dev/probe')
    expect(parseHmiLocation()).toBeNull()
  })
})

describe('setAgentPageSelection', () => {
  afterEach(() => {
    jsdomReset(window.location)
    setAgentPageSelection(undefined)
  })

  it('appends selected widget line into context block', () => {
    setAgentPageSelection({ selectedWidgetId: 'text-vue-1' })
    const block = buildAgentContextBlock({ mode: 'edit', slug: 's1', path: '/edit/s1' })
    expect(block).toContain('选中图元: text-vue-1')
  })

  it('omits selection line when unset', () => {
    const block = buildAgentContextBlock({ mode: 'view', slug: 's1', path: '/view/s1' })
    expect(block).not.toContain('选中图元')
  })
})

describe('buildAgentContextBlock', () => {
  it('renders mode/slug/path lines', () => {
    const block = buildAgentContextBlock({ mode: 'view', slug: 'water-demo-m3', path: '/view/water-demo-m3' })
    const lines = block.split('\n')
    expect(lines).toContain('模式: view')
    expect(lines).toContain('画面: water-demo-m3')
    expect(lines).toContain('页面路径: /view/water-demo-m3')
  })

  it('renders empty string without any context', () => {
    expect(buildAgentContextBlock(null)).toBe('')
  })
})

/** 画面元数据注入（2026-10-31）：views 层 GET 成功后 set，块内给名称/组/版本。 */
describe('setAgentPageScreenInfo', () => {
  afterEach(() => {
    setAgentPageScreenInfo(undefined)
    setAgentPageSelection(undefined)
  })

  it('renders name/group/version lines right after the slug line', () => {
    setAgentPageScreenInfo({ name: '取水泵房（M3 演示）', group: '水处理演示', version: 87 })
    const lines = buildAgentContextBlock({ mode: 'view', slug: 'water-demo-m3', path: '/view/water-demo-m3' }).split('\n')
    expect(lines).toContain('画面名称: 取水泵房（M3 演示）')
    expect(lines).toContain('分组: 水处理演示')
    expect(lines).toContain('版本: 87')
    expect(lines.indexOf('画面: water-demo-m3')).toBeLessThan(lines.indexOf('画面名称: 取水泵房（M3 演示）'))
    expect(lines.indexOf('画面名称: 取水泵房（M3 演示）')).toBeLessThan(lines.indexOf('分组: 水处理演示'))
  })

  it('omits metadata lines when nothing injected', () => {
    const block = buildAgentContextBlock({ mode: 'view', slug: 'x', path: '/view/x' })
    expect(block).not.toContain('画面名称')
    expect(block).not.toContain('分组')
    expect(block).not.toContain('版本')
  })

  it('marks protected screens from the single-source slug list', () => {
    // bi-station 是保护清单成员（src/screen-assets/protected.ts 单一权威源）
    const block = buildAgentContextBlock({ mode: 'view', slug: 'bi-station', path: '/view/bi-station' })
    expect(block).toContain('保护画面: 是')
    expect(block).toContain('hmi_put_protected_screen')
  })

  it('omits protected line for ordinary screens', () => {
    const block = buildAgentContextBlock({ mode: 'edit', slug: 'my-screen', path: '/edit/my-screen' })
    expect(block).not.toContain('保护画面')
  })
})

// ---- jsdom location 控制（vitest jsdom 环境无真实导航） ----
function jsdomPush(path: string): void {
  window.history.pushState({}, '', path)
}
function jsdomReset(orig: Location): void {
  if (window.location !== orig) {
    window.history.pushState({}, '', orig.pathname + orig.search)
  }
}
