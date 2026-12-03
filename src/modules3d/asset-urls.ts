/**
 * 3D 模型资产 URL 的宿主侧重映射（2026-12-03）。
 *
 * 背景：这批对象场景 2026-11-26 在 v1 编辑器制作，GLTFModel 把当年调研资产服务器
 * （meteor3d-server，3002）的**绝对 URL** 写进了文档。3002 早已不在线——恢复场景时
 * `gltfLoader.load(data.url)` 失败，实测 iot-robot-hall-3d 43 个对象失败 3（三个机器人）。
 *
 * 处置：模型文件入库 `public/models/`（构建随 dist 分发），本模块在**数据入口**把
 * 遗留绝对 URL 重写到同源 `BASE_URL + models/<文件名>`——
 *  - 不改 rs-iot 里的场景数据（长期资产只读）；
 *  - 不改内核（vendor 直接 load data.url，重映射放在宿主拥有的文档入口）；
 *  - 编辑器再保存时会落**重映射后的同源 URL**——数据随保存自愈，逐步脱离遗留 origin。
 *
 * 只覆盖已知的遗留 origin（白名单），不做任何 URL 都改的激进重写。
 */

/** 当年制作期写进场景的资产服务器 origin */
const LEGACY_ASSET_ORIGINS = new Set([
  'http://10.83.40.196:3002',
  'https://10.83.40.196:3002',
  'http://127.0.0.1:3002',
  'http://localhost:3002',
])

/** 单条 URL 重映射；非遗留 origin 原样返回。baseUrl 可注入（单测）。 */
export function remappedModelUrl(url: string, baseUrl: string = import.meta.env.BASE_URL ?? '/'): string {
  try {
    const u = new URL(url)
    if (!LEGACY_ASSET_ORIGINS.has(u.origin)) return url
    if (!u.pathname.startsWith('/uploads/models/')) return url
    const file = u.pathname.split('/').pop()
    if (!file) return url
    const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
    return `${base}models/${file}`
  } catch {
    return url // 非 URL 字符串原样放行（交由 gltfLoader 报它自己的错）
  }
}

/** 场景文档入口统一调用：重写 objects[].url，其余字段与文档类型原样保留。 */
export function remapLegacyAssetUrls<D extends { objects?: readonly unknown[] }>(doc: D): D {
  if (!Array.isArray(doc.objects)) return doc
  const objects = (doc.objects as Array<Record<string, unknown>>).map((o) =>
    typeof o?.url === 'string' ? { ...o, url: remappedModelUrl(o.url) } : o,
  )
  return { ...doc, objects } as D
}
