/**
 * 演示宿主（demo-host）注入的可选顶部导航链接。
 *
 * 真实 rs-iot 部署没有 /simulator/，所以 HMI 不硬编码该入口：demo-host 在
 * `/hmi/index.html` 的 `</head>` 前注入
 * `<meta name="simulator-console-url" content="/simulator/">`，HMI 读取到才显示。
 */
export const SIMULATOR_CONSOLE_META = 'simulator-console-url'

export function readDemoLink(name: string): string {
  if (typeof document === 'undefined') return ''
  const meta = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)
  return (meta?.content ?? '').trim()
}

export function simulatorConsoleUrl(): string {
  return readDemoLink(SIMULATOR_CONSOLE_META)
}
