import { defineComponent, h, type Component } from 'vue'

/**
 * custom-svg 图元的 XML 安全根（hmi-core ≤ v0.19.0 兼容垫片）。
 *
 * hmi-core 的 custom-svg-render 把图元组件 SSR 成 `image/svg+xml` data URI。
 * 它的 render-item 带 scoped 样式，Vue 会把父 scopeId（实测 `data-v-1049ca3d`）
 * 作为**无值属性**注入组件的单元素根。XML 要求属性必须有值，浏览器因此整图解析失败：
 * `<img>` 是 complete=true，但 naturalWidth=0（2026-12-14 全量扫描：5 个画面 16 个实例）。
 *
 * 修法：用 Fragment 根包一层。Vue 不会把父 scopeId 注入片段根；SSR 输出变成
 * `<!--[--><svg …></svg><!--]-->`，XML 允许根元素外的注释，SVG 仍只有一个根元素。
 * 这是对内核 v0.19.0 及更早版本的兼容垫片；内核在 custom-svg-render 里清洗无值属性后即可移除。
 *
 * `inheritAttrs: false` 是必须的：片段根没有能承接 fallthrough attrs 的元素，
 * 这里显式把 attrs（含图元 id）转交给内层组件，保持根 `<svg>` 的属性不变。
 */
export function withXmlSafeRoot(component: Component): Component {
  return defineComponent({
    name: 'XmlSafeSymbolRoot',
    inheritAttrs: false,
    setup(_, { attrs }) {
      return () => [h(component, { ...attrs })]
    },
  })
}
