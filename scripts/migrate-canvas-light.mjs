/**
 * 存量画面迁移：深色画布 → 浅色画布（2026-12-14）。
 *
 * 为什么需要：图元库按浅底画（设备件一律 `rgba(0,0,0,0.55)` 黑系描边），深底上描边与底色
 * 同色、边界轮廓直接消失。v2 自带的 demo/home/bi 一族画面此前写的是深底，已在
 * `src/screen-assets/*` 改成浅底 + HP 调色板；**但真实后端（rs-iot）里已存的画面文档
 * 不会随源码更新**，需要跑本脚本刷底色 + 迁文字配色。
 *
 * 内存态后端（mock/sim，端口 21000/21095）**重启即按新构建器重建**，无需本脚本；
 * 持久化后端（rs-iot，端口 20000）必须显式跑。
 *
 * 用法：
 *   node scripts/migrate-canvas-light.mjs --base http://127.0.0.1:20000
 *   node scripts/migrate-canvas-light.mjs --base http://127.0.0.1:20000 --dry-run
 *
 * 参数：
 *   --base <url>     后端根地址（默认 http://127.0.0.1:20000）
 *   --user <id>      登录用户（默认 admin）
 *   --pass <pwd>     登录口令（默认 admin）
 *   --dry-run        只报告不写回
 *   --skip-prefix    跳过此前缀的画面 id（可重复，如 --skip-prefix e2e-）
 *
 * 幂等：底色已是浅色、文字色已迁完的画面不会再被改动（报告里标 `skip`）。
 * 写回用 `?if_version=` 乐观锁——期间被人改过的画面报冲突，不覆盖。
 */

const args = parseArgs(process.argv.slice(2))
const BASE = (args.base ?? 'http://127.0.0.1:20000').replace(/\/+$/, '')
const USER = args.user ?? 'admin'
const PASS = args.pass ?? 'admin'
const DRY_RUN = Boolean(args['dry-run'])
const SKIP_PREFIXES = args['skip-prefix'] ?? []

/** 画布底色：浅色灰阶 L1（= src/lib/screens.ts 的 CANVAS_BG = symbols/hp-hmi.ts 的 HP.bgL1） */
const CANVAS_BG = '#F0F0F0'

/**
 * 旧深底值 → 浅底（命中的深色一律迁到 CANVAS_BG；已是浅色的原样保留）。
 *
 * **不含 `#0b0e14`**：那是 BI 分析层的页底色（`BI_PANEL.page`），`bi-station` /
 * `iot-bi-station` 两个分析大屏按设计保持深色——它们的图表底色是 `transparent`
 * （`BI_THEME.bg`），靠深页底出分区；改成浅底会让图表失去边界、与深色 KPI 卡割裂。
 */
const LEGACY_CANVAS = new Set(['#141414', '#10151b', '#0e0e0e', '#1a1a1a', '#0e1a2b'])

/**
 * **保持深底、不迁移**的画布底色：BI 分析层页底色（`BI_PANEL.page`）。
 *
 * `bi-station` / `iot-bi-station` 两个分析大屏按设计保持深色——它们的图表底色是
 * `transparent`（`BI_THEME.bg`），靠深页底出分区；浅底会让图表失去边界、与深色 KPI 卡割裂。
 * 它们的浅色文字（`#e6f7ff` 等）在深底上是对的，**不得跟着迁成深色**——
 * 所以底色命中这里时整屏跳过（文字迁移与底色迁移是配套的，不是各管各的）。
 */
const KEEP_DARK = new Set(['#0b0e14'])

/**
 * 文字图元专用色表：旧深底上的浅色文字 → HP 浅底调色板。
 *
 * 只用于 **text-vue 图元自身的 props.fill**——设备件（svg 图元）的初始 fill 是
 * `src/symbols/*.ts` 的图元默认值（绿阀体 `#52c41a` 之类），那是图元库的语义，
 * 不是"深底上的浅色字"，不改（否则迁完的存量画面与新构建器输出对不上）。
 */
const TEXT_FILL_MAP = new Map([
  ['#e6f7ff', '#1F2328'], // ink
  ['#e8edf2', '#1F2328'],
  ['#8fa3b8', '#5B6570'], // inkDim
  ['#8b949e', '#5B6570'],
  ['#6e7681', '#5B6570'],
  ['#FFF700', '#1F4E79'], // live
  ['#34c47a', '#2E7D32'], // ok
  ['#52c41a', '#2E7D32'],
  ['#faad14', '#B8860B'], // stale
  ['#e0a33c', '#B8860B'],
  ['#f5222d', '#D32F2F'], // alarmP1
  ['#58a6ff', '#1F4E79'],
  ['#1677ff', '#1F4E79'],
  ['#FFFFFF', '#1F2328'],
  ['#ffffff', '#1F2328'],
])

/**
 * 状态色表（绿/红/琥珀）——图元件的**触发色**用这张。
 *
 * 触发色（`change_attr[].target_value`）无论目标是文字还是设备件都要迁：源码把
 * 「泵 fill >80 红 / <=80 绿」这类阈值触发一并换成了 HP 状态色（`HP.alarmP1`/`HP.ok`），
 * 存量画面不迁就与新构建器不一致。
 */
const SHAPE_FILL_MAP = new Map([
  ['#34c47a', '#2E7D32'],
  ['#52c41a', '#2E7D32'],
  ['#faad14', '#B8860B'],
  ['#e0a33c', '#B8860B'],
  ['#f5222d', '#D32F2F'],
])

/** 触发色用的并集：文字色表 + 状态色表 */
const TRIGGER_FILL_MAP = new Map([...TEXT_FILL_MAP, ...SHAPE_FILL_MAP])

/** 文字图元判定（maotu done_json 的 vue 文本件） */
function isTextItem(item) {
  return item?.type === 'vue' && String(item?.tag ?? '') === 'text-vue'
}

function mapFill(value, table) {
  if (typeof value !== 'string') return value
  const hit = table.get(value)
  return hit ?? value
}

/** 迁移一个画面的 doc：返回 {doc, canvasFrom, canvasTo, fillHits, triggerHits} */
function migrateDoc(doc) {
  const out = structuredClone(doc)
  const canvasFrom = out.canvasCfg?.color ?? null
  let canvasTo = canvasFrom
  if (typeof canvasFrom === 'string' && KEEP_DARK.has(canvasFrom.toLowerCase())) {
    // BI 分析层：整屏不动（含文字色）
    return { doc: out, canvasFrom, canvasTo, fillHits: 0, triggerHits: 0, keepDark: true }
  }
  if (typeof canvasFrom === 'string' && LEGACY_CANVAS.has(canvasFrom.toLowerCase())) {
    canvasTo = CANVAS_BG
    out.canvasCfg.color = CANVAS_BG
  }

  const items = Array.isArray(out.json) ? out.json : []
  let fillHits = 0
  let triggerHits = 0

  for (const item of items) {
    if (!item?.props) continue
    const text = isTextItem(item)
    const before = item.props.fill
    const after = text ? mapFill(before, TEXT_FILL_MAP) : before
    if (after !== before) {
      item.props.fill = after
      fillHits++
    }

    for (const bind of Array.isArray(item.binds) ? item.binds : []) {
      for (const trig of Array.isArray(bind.triggers) ? bind.triggers : []) {
        for (const ca of Array.isArray(trig.change_attr) ? trig.change_attr : []) {
          if (ca?.target_attr !== 'props.fill.val') continue
          const before = ca.target_value
          const after = mapFill(before, TRIGGER_FILL_MAP)
          if (after !== before) {
            ca.target_value = after
            triggerHits++
          }
        }
      }
    }
  }

  return { doc: out, canvasFrom, canvasTo, fillHits, triggerHits, keepDark: false }
}

async function login() {
  const res = await fetch(`${BASE}/api/v1/user/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ user_id: USER, pass: PASS }),
  })
  if (!res.ok) throw new Error(`登录失败 HTTP ${res.status}（${BASE}）`)
  const body = await res.json()
  if (body?.status !== 'ok' || !body?.token) throw new Error('登录响应异常')
  return body.token
}

async function req(token, method, path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      authorization: `Bearer ${token}`,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let parsed = null
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    parsed = text
  }
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status} ${method} ${path}: ${text.slice(0, 200)}`)
    err.status = res.status
    err.body = parsed
    throw err
  }
  return parsed
}

function parseArgs(argv) {
  const out = { 'skip-prefix': [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) continue
    const key = a.slice(2)
    const next = argv[i + 1]
    if (next === undefined || next.startsWith('--')) {
      out[key] = true
    } else {
      if (key === 'skip-prefix') out[key].push(next)
      else out[key] = next
      i++
    }
  }
  return out
}

async function main() {
  const token = await login()
  const ids = (await req(token, 'GET', '/api/v1/screens')).screens ?? []
  console.log(`目标后端：${BASE}`)
  console.log(`画面数量：${ids.length}　模式：${DRY_RUN ? 'dry-run（不写回）' : '写回'}`)

  let changed = 0
  let skipped = 0
  const conflicts = []

  for (const id of ids) {
    if (SKIP_PREFIXES.some((p) => id.startsWith(p))) {
      console.log(`  skip  ${id}（命中 --skip-prefix）`)
      skipped++
      continue
    }
    const { doc, version } = await req(token, 'GET', `/api/v1/screens/${id}`)
    const { doc: next, canvasFrom, canvasTo, fillHits, triggerHits, keepDark } = migrateDoc(doc)
    if (keepDark) {
      console.log(`  keep  ${id}（BI 分析层，保持深底 ${canvasFrom}，文字色不迁）`)
      skipped++
      continue
    }
    const touched = canvasFrom !== canvasTo || fillHits > 0 || triggerHits > 0
    if (!touched) {
      console.log(`  ok    ${id}（无需迁移：已是浅底，文字色已到位）`)
      skipped++
      continue
    }
    const parts = []
    if (canvasFrom !== canvasTo) parts.push(`底色 ${canvasFrom} → ${canvasTo}`)
    if (fillHits) parts.push(`文字色 ${fillHits} 处`)
    if (triggerHits) parts.push(`触发色 ${triggerHits} 处`)
    if (DRY_RUN) {
      console.log(`  would ${id}（v${version}）：${parts.join('，')}`)
      changed++
      continue
    }
    try {
      const res = await req(token, 'PUT', `/api/v1/screens/${id}?if_version=${version}`, next)
      console.log(`  done  ${id}（v${version} → v${res?.version ?? '?'}）：${parts.join('，')}`)
      changed++
    } catch (e) {
      if (e.status === 409) {
        conflicts.push(id)
        console.log(`  CONFLICT ${id}：画面在迁移期间被改过（v${version}），未覆盖`)
      } else {
        throw e
      }
    }
  }

  console.log('')
  console.log(`汇总：迁移 ${changed}，跳过 ${skipped}，冲突 ${conflicts.length}`)
  if (conflicts.length) {
    console.log(`冲突画面（需人工复核）：${conflicts.join(', ')}`)
    process.exitCode = 2
  }
}

main().catch((e) => {
  console.error(`迁移失败：${e.message}`)
  process.exitCode = 1
})
