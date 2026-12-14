import { describe, expect, it } from 'vitest'
import { createSSRApp, defineComponent, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { allSymbols } from './registry'
import { VUE_SYMBOL_COMPONENTS, vueTagFor } from './index'

const CUSTOM_SVG_NAMES = allSymbols()
  .filter((s) => s.type === 'custom-svg')
  .map((s) => vueTagFor(s.id))

/** 复刻 hmi-core render-item 的 scoped 父组件：无值 data-v-* 会被 Vue SSR 注入单元素根 */
async function renderUnderScopedParent(comp: unknown) {
  const Host = defineComponent({
    __scopeId: 'data-v-test',
    render: () => h(comp as never, { id: 'sym-1' }),
  })
  return renderToString(createSSRApp(Host))
}

describe('custom-svg XML 安全根', () => {
  it('注册表里的 custom-svg 图元都经过包装', () => {
    expect(CUSTOM_SVG_NAMES.length).toBeGreaterThan(0)
    for (const name of CUSTOM_SVG_NAMES) {
      expect(VUE_SYMBOL_COMPONENTS[name]).toBeTruthy()
    }
  })

  it.each(CUSTOM_SVG_NAMES)('%s 的 SSR 输出没有无值 data-v 属性，且是合法 XML', async (name) => {
    const html = await renderUnderScopedParent(VUE_SYMBOL_COMPONENTS[name])
    expect(html).not.toMatch(/\sdata-v-[\w-]+(?=[\s>])/)

    const doc = new DOMParser().parseFromString(html, 'image/svg+xml')
    expect(doc.querySelector('parsererror')).toBeNull()
    expect(doc.documentElement.tagName.toLowerCase()).toBe('svg')
    expect(doc.documentElement.getAttribute('id')).toBe('sym-1')
  })
})
