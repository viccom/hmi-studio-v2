import { afterEach, describe, expect, it } from 'vitest'
import { SIMULATOR_CONSOLE_META, readDemoLink, simulatorConsoleUrl } from './demo-links'

function putMeta(name: string, content: string): void {
  const meta = document.createElement('meta')
  meta.name = name
  meta.content = content
  document.head.appendChild(meta)
}

afterEach(() => {
  document.head.querySelectorAll('meta').forEach((meta) => meta.remove())
})

describe('demo-host 注入的顶部导航入口', () => {
  it('没有 meta 时不显示（真实 rs-iot 部署保持原样）', () => {
    expect(readDemoLink(SIMULATOR_CONSOLE_META)).toBe('')
    expect(simulatorConsoleUrl()).toBe('')
  })

  it('有 meta 时返回 simulator-v2 控制台入口', () => {
    putMeta(SIMULATOR_CONSOLE_META, ' /simulator/ ')
    expect(simulatorConsoleUrl()).toBe('/simulator/')
  })
})
