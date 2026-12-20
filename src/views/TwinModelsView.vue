<!--
  「3D 模型映射」工具页（2026-12-08）。

  回答"这个 2D 图元有没有唯一对应的 3D 模型"——代码里原来查不到：模型键只是 `switch` 里的字符串，
  `instrument` 被 7 个图元共用、`tank` 被 8 个共用，没有地方区分"专属形状"与"通用类别形状"。

  四类口径（用户 2026-12-08 定）：
    ① 有唯一对应的 3D 模型（键 catalog kind=dedicated）
    ② 无唯一模型，共用通用类别模型（kind=family）
    ③ 只能落灰盒（model=generic / 键未注册）
    ④ 不是可映射的图元（展示件 / 区域框）

  视觉：与画面列表/3D 列表共用顶栏与卡片语言（src/styles/screen-list.css 的 .topbar/.topnav，
  卡片 border-color-lighter + radius 10 + hover 抬升），主题色全部走 --el-* 变量，明暗两套自动跟随。
  点行出抽屉：左边 2D 缩略图、右边**实时 3D 预览**（同一套 classify 与注册表，所见即运行页会画出来的东西）。
-->
<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import type { IExportJson } from '@iotgit/hmi-core'
import { MtTwinViewer } from '@iotgit/hmi-core/twin'
import ThemeToggle from '../components/ThemeToggle.vue'
import { simulatorConsoleUrl } from '../lib/demo-links'
import { classifyTwin } from '../twin/classify'
import { registerDemoTwinModels } from '../twin/custom-models'
import { registerSavedGlbAssets } from '../twin/glb-assets'
import { registerSavedSpecs } from '../twin/spec-models'
import { modelCatalogOf } from '../twin/model-catalog'
import { symbolTwinRows, symbolTwinSummary, symbolUniverse } from '../twin/symbol-twin-map'
import type { SymbolTwinRow, SymbolTwinSummary, SymbolTwinTier } from '../twin/symbol-twin-map'

const router = useRouter()
const simulatorConsoleLink = simulatorConsoleUrl()

const TIER_META: Record<SymbolTwinTier, { badge: string; label: string; hint: string }> = {
  1: { badge: '①', label: '专属模型', hint: '这个图元有专门为它这类物件搭的 3D 形状' },
  2: { badge: '②', label: '族共用', hint: '没有专属形状，落在一个通用类别模型上（"同键"列出共用者）' },
  3: { badge: '③', label: '灰盒', hint: '判成设备但没有模型：3D 里是带铭牌的通用盒子' },
  4: { badge: '④', label: '不进 3D', hint: '展示件/区域框：这类图元本来就不该映射到 3D' },
}

const PROV_LABEL: Record<string, string> = {
  override: '覆盖表', 'symbol-twin': '图元 twin 节', fallback: 'S5 兜底',
  skip: '展示件', area: '区域框', link: '连线', none: '纯媒体',
}

const FLAG_META: Record<string, { label: string; tone: 'info' | 'warn' }> = {
  'grey-box': { label: '灰盒', tone: 'info' },
  'unregistered-model': { label: '键未注册', tone: 'warn' },
  uncatalogued: { label: '目录未登记', tone: 'warn' },
  'dedicated-shared': { label: '专属键被共用', tone: 'info' },
  'family-single': { label: '族键单用', tone: 'info' },
}

const rows = ref<SymbolTwinRow[]>([])
const summary = ref<SymbolTwinSummary>({ total: 0, tiers: { 1: 0, 2: 0, 3: 0, 4: 0 }, keys: [], unusedKeys: [] })
const tier = ref<0 | SymbolTwinTier>(0)
const keyFilter = ref('')
const query = ref('')
const selected = ref<SymbolTwinRow | null>(null)

/** 符号原始尺寸（给 3D 预览造一个与 2D 比例一致的框） */
const sizeOf = new Map<string, { w: number; h: number }>()

onMounted(() => {
  // 注册表键（compressor 等）由宿主注册后才可解析——否则清单会把它们误报成"未注册"
  registerDemoTwinModels()
  registerSavedGlbAssets()
  registerSavedSpecs()
  for (const s of symbolUniverse()) {
    sizeOf.set(s.id, { w: s.width ?? 64, h: s.height ?? 48 })
  }
  rows.value = symbolTwinRows()
  summary.value = symbolTwinSummary(rows.value)
})

const filtered = computed(() => {
  const q = query.value.trim().toLowerCase()
  return rows.value.filter((r) => {
    if (tier.value && r.tier !== tier.value) return false
    if (keyFilter.value && r.model !== keyFilter.value) return false
    if (!q) return true
    return r.id.toLowerCase().includes(q) || r.title.toLowerCase().includes(q) || (r.model ?? '').toLowerCase().includes(q)
  })
})

const catalogTitle = (key: string | null): string => modelCatalogOf(key)?.title ?? '—'
const kindLabel = (row: SymbolTwinRow): string => {
  if (!row.kind) return row.tier <= 2 ? '未登记' : '—'
  return row.kind === 'dedicated' ? '专属' : `族·${modelCatalogOf(row.model)?.family ?? '通用'}`
}
const toggleTier = (t: SymbolTwinTier): void => {
  tier.value = tier.value === t ? 0 : t
  keyFilter.value = ''
}
const pickKey = (key: string): void => {
  keyFilter.value = keyFilter.value === key ? '' : key
  tier.value = 0
}
const pickRow = (row: SymbolTwinRow): void => {
  selected.value = row
}

// ── 3D 预览：用同一套 classify 把"这一个图元"投影出来 ──────────────────────
const pvRef = ref<InstanceType<typeof MtTwinViewer>>()
const PW = 640
const PH = 420

/**
 * 单图元合成文档。尺寸取图元自身宽高 ×2（保持 2D 比例）；tag = 图元 id，
 * 于是 classifyTwin 给出的模型键与清单里的完全一致——预览不是"另画一个"。
 * 角色绑定挂假字段 `demo.*`，稍后喂演示值让模型呈"运行/开"而不是离线灰。
 */
const previewDoc = computed<IExportJson | null>(() => {
  const r = selected.value
  if (!r || r.tier === 4) return null
  const size = sizeOf.get(r.id) ?? { w: 64, h: 48 }
  // 限高 128 px（= 3.2 m）：TwinStage 相机距离有 12 m 下限（厂区总览用），
  // 高瘦模型（风机 80 m）按比例缩到 ≤3.2 m 才能完整入框；宽扁模型维持 2× 不变
  const kk = Math.min(2, 128 / Math.max(1, size.h))
  const w = Math.round(size.w * kk)
  const h = Math.round(size.h * kk)
  const cls = classifyTwin({ id: r.id, tag: r.id, type: 'svg', props: {} } as never)
  const roles = cls?.symbol?.roles ?? {}
  const binds = Object.entries(roles).map(([role, attr], i) => ({
    id: `bd-demo-${i}`, pel_id: r.id, bind_id: `demo.${role}`, bind_name: role,
    bind_attr: attr, bind_mapping: [], triggers: [],
  }))
  return {
    canvasCfg: {
      width: PW, height: PH, scale: 1, color: '#10151b', img: '',
      guide: false, adsorp: false, adsorp_diff: 3, transform_origin: { x: 0, y: 0 }, drag_offset: { x: 0, y: 0 },
    },
    gridCfg: { enabled: false, align: false, size: 10 },
    json: [{
      active: false, hide: false, lock: false, resize: true, rotate: true,
      id: r.id, title: r.title, type: 'svg', tag: r.id,
      binfo: { angle: 0, width: w, height: h, left: Math.round((PW - w) / 2), top: Math.round((PH - h) / 2) },
      common_animations: { val: '', delay: 'delay-0s', speed: 'slow', repeat: 'infinite' },
      events: [], ports: [], props: {}, binds,
    }],
    eventList: [], eventFlow: [],
  } as IExportJson
})

/** viewer 的场景是异步初始化的：挂载后连喂几帧，免得首帧早于场景就绪而丢值 */
function feedPreview(): void {
  let tries = 0
  const tick = (): void => {
    const v = pvRef.value
    if (v) {
      v.setPoint('demo.run', 1)
      v.setPoint('demo.level', 55)
      v.setPoint('demo.value', 82.3)
    }
    tries += 1
    if (tries < 6) setTimeout(tick, 120)
  }
  tick()
}

watch(selected, async (r) => {
  if (!r || r.tier === 4) return
  await nextTick()
  feedPreview()
})

function downloadCsv(): void {
  const head = ['tier', 'id', 'title', 'origin', 'model', 'modelSource', 'kind', 'declaredBy', 'sharedWith', 'flags']
  const esc = (v: unknown): string => `"${String(v ?? '').replace(/"/g, '""')}"`
  const lines = [head.join(','), ...rows.value.map((r) => [r.tier, r.id, r.title, r.origin, r.model ?? '', r.modelSource ?? '', r.kind ?? '', r.declaredBy, r.sharedWith.join('|'), r.flags.join('|')].map(esc).join(','))]
  const blob = new Blob([`\ufeff${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'twin-model-map.csv'
  a.click()
  URL.revokeObjectURL(url)
}
</script>

<template>
  <main class="tm-page">
    <!-- 与画面列表同一套顶栏（src/styles/screen-list.css） -->
    <header class="topbar">
      <div class="topbar-left">
        <span class="brand" @click="router.replace('/')">
          <span class="brand-mark" aria-hidden="true"></span>
          <span class="brand-name">RS-IOT</span>
          <span class="brand-app">HMI</span>
        </span>
        <span class="topbar-sep" aria-hidden="true"></span>
        <nav class="topnav" aria-label="站点导航">
          <router-link class="topnav-item" to="/">2D 画面</router-link>
          <router-link class="topnav-item" to="/screens3d">3D 画面</router-link>
          <span class="topnav-item active">3D 模型映射</span>
          <a v-if="simulatorConsoleLink" class="topnav-item" :href="simulatorConsoleLink">Simulator 控制台 ↗</a>
          <a class="topnav-item back-console" href="/">控制台 ↗</a>
        </nav>
      </div>
      <div class="topbar-right">
        <span class="topbar-stats" data-testid="tm-total">
          <strong>{{ summary.total }}</strong> 图元 · <strong>{{ summary.tiers[1] + summary.tiers[2] }}</strong> 有形状
        </span>
        <ThemeToggle />
        <el-button type="primary" @click="downloadCsv" data-testid="tm-csv">导出 CSV</el-button>
      </div>
    </header>

    <div class="tm-content">
      <div class="tm-pagehead">
        <div>
          <h1>3D 模型映射</h1>
          <p class="tm-sub">
            全库图元 → 当前 classify 实际落到的 3D 模型键；点一行看 2D 符号与它生成的 3D 形状。
          </p>
        </div>
      </div>

      <section class="tm-stats" aria-label="四类统计">
        <button
          v-for="t in ([1, 2, 3, 4] as SymbolTwinTier[])"
          :key="t"
          class="tm-stat"
          :class="[`s${t}`, { on: tier === t }]"
          :title="TIER_META[t].hint"
          :data-testid="`tm-stat-${t}`"
          @click="toggleTier(t)"
        >
          <span class="tm-stat-badge">{{ TIER_META[t].badge }}</span>
          <span class="tm-stat-text">
            <strong :data-testid="`tm-count-${t}`">{{ summary.tiers[t] }}</strong>
            <small>{{ TIER_META[t].label }}</small>
          </span>
          <span class="tm-stat-bar" aria-hidden="true"></span>
        </button>
      </section>

      <section class="tm-body">
        <div class="tm-card tm-table-card">
          <div class="tm-card-head">
            <el-input v-model="query" placeholder="搜索 图元 id / 名称 / 模型键" clearable class="tm-search" data-testid="tm-search" />
            <span class="tm-count">{{ filtered.length }} 个图元</span>
            <span v-if="keyFilter" class="tm-chip">
              模型键 <code>{{ keyFilter }}</code>
              <button class="tm-chip-x" @click="keyFilter = ''">×</button>
            </span>
            <span v-if="tier" class="tm-chip">
              {{ TIER_META[tier].badge }} {{ TIER_META[tier].label }}
              <button class="tm-chip-x" @click="tier = 0">×</button>
            </span>
          </div>
          <el-table
            :data="filtered"
            class="tm-table"
            data-testid="tm-table"
            row-key="id"
            @row-click="pickRow"
          >
            <el-table-column label="图元" min-width="210">
              <template #default="{ row }">
                <img v-if="row.thumbnail" :src="row.thumbnail" alt="" class="tm-row-thumb" />
                <span class="tm-id">{{ row.id }}</span>
                <span class="tm-name">{{ row.title }}</span>
              </template>
            </el-table-column>
            <el-table-column label="来源" width="72">
              <template #default="{ row }">
                <span class="tm-origin">{{ row.origin === 'host' ? '宿主' : '行业包' }}</span>
              </template>
            </el-table-column>
            <el-table-column label="类别" width="104">
              <template #default="{ row }">
                <span class="tm-tier" :class="`t${row.tier}`">
                  {{ TIER_META[row.tier as SymbolTwinTier].badge }} {{ TIER_META[row.tier as SymbolTwinTier].label }}
                </span>
              </template>
            </el-table-column>
            <el-table-column label="模型键" min-width="190">
              <template #default="{ row }">
                <template v-if="row.model">
                  <code class="tm-key" :class="{ ok: row.tier <= 2, bad: row.tier === 3 }">{{ row.model }}</code>
                  <span class="tm-name">{{ catalogTitle(row.model) }}</span>
                </template>
                <span v-else class="tm-dash">—</span>
              </template>
            </el-table-column>
            <el-table-column label="键类别" width="108">
              <template #default="{ row }">{{ kindLabel(row) }}</template>
            </el-table-column>
            <el-table-column label="同键" width="68" align="center">
              <template #default="{ row }">
                <el-button
                  v-if="row.sharedWith.length"
                  link
                  type="primary"
                  :data-testid="`tm-shared-${row.id}`"
                  @click.stop="pickKey(row.model)"
                >{{ row.sharedWith.length }}</el-button>
                <span v-else class="tm-dash">0</span>
              </template>
            </el-table-column>
            <el-table-column label="语义来源" width="120">
              <template #default="{ row }">{{ PROV_LABEL[row.declaredBy] ?? row.declaredBy }}</template>
            </el-table-column>
            <el-table-column label="备注" min-width="140">
              <template #default="{ row }">
                <span
                  v-for="f in row.flags"
                  :key="f"
                  class="tm-flag"
                  :class="FLAG_META[f]?.tone ?? 'info'"
                >{{ FLAG_META[f]?.label ?? f }}</span>
              </template>
            </el-table-column>
          </el-table>
        </div>

        <aside class="tm-card tm-keys">
          <div class="tm-card-head">
            <span>模型键 <b>{{ summary.keys.length }}</b></span>
          </div>
          <ul>
            <li v-for="k in summary.keys" :key="k.key" :class="{ on: keyFilter === k.key }" @click="pickKey(k.key)">
              <code>{{ k.key }}</code>
              <span class="tm-key-title">{{ k.title }}</span>
              <span class="tm-key-kind" :class="k.kind ?? 'none'">{{ k.kind === 'dedicated' ? '专属' : '族' }}</span>
              <span class="tm-key-count">{{ k.ids.length }}</span>
            </li>
          </ul>
          <div class="tm-card-head sub">
            <span>未被使用的键 <b>{{ summary.unusedKeys.length }}</b></span>
          </div>
          <p v-if="!summary.unusedKeys.length" class="tm-dash tm-pad">无</p>
          <ul v-else>
            <li v-for="u in summary.unusedKeys" :key="u.key">
              <code>{{ u.key }}</code>
              <span class="tm-key-title">{{ u.source === 'builtin' ? '内核保留' : '注册表' }}</span>
            </li>
          </ul>
          <!-- 口径说明：右侧留白改成有信息量的图例，不空着 -->
          <div class="tm-legend">
            <div class="tm-card-head sub"><span>四类口径</span></div>
            <p><b class="ok">①</b> 有专门为这类物件搭的 3D 形状</p>
            <p><b class="pri">②</b> 无专属形状，共用通用类别模型</p>
            <p><b class="warn">③</b> 判成设备但无模型 → 带铭牌灰盒</p>
            <p><b class="mut">④</b> 展示件 / 区域框，不进 3D</p>
            <p class="tm-legend-note">"专属 / 族"是 <code>model-catalog.ts</code> 里的声明，不按"几个图元在用"推：同类物件共用专属键是对的，不同类挤在一个键上才是错配。</p>
          </div>
        </aside>
      </section>
    </div>

    <el-drawer
      :model-value="Boolean(selected)"
      direction="rtl"
      size="440px"
      :with-header="false"
      modal-class="tm-drawer-overlay"
      data-testid="tm-drawer"
      @close="selected = null"
    >
      <template v-if="selected">
        <div class="tm-detail">
          <div class="tm-detail-head">
            <span class="tm-detail-title">
              <strong>{{ selected.title }}</strong>
              <code>{{ selected.id }}</code>
            </span>
            <span class="tm-detail-tail">
              <span class="tm-tier" :class="`t${selected.tier}`">
                {{ TIER_META[selected.tier].badge }} {{ TIER_META[selected.tier].label }}
              </span>
              <button class="tm-close" title="关闭" aria-label="关闭" @click="selected = null">×</button>
            </span>
          </div>

          <!-- 2D 符号 ↔ 3D 模型 并排；3D 由运行时同一套 classify + 注册表生成 -->
          <div class="tm-preview">
            <figure class="tm-preview-2d">
              <img v-if="selected.thumbnail" :src="selected.thumbnail" alt="" style="width: 100%; height: 100%; object-fit: contain" />
              <figcaption>2D 图元</figcaption>
            </figure>
            <figure class="tm-preview-3d">
              <MtTwinViewer
                v-if="previewDoc"
                ref="pvRef"
                :doc="previewDoc"
                :doc-key="selected.id"
                :classify="classifyTwin"
                background="#10151b"
                scene-background="#10151b"
                ground-color="#1a2230"
              />
              <div v-else class="tm-preview-empty">
                {{ TIER_META[selected.tier].badge }} 这类图元不进 3D
                <small>{{ TIER_META[selected.tier].hint }}</small>
              </div>
              <figcaption>{{ previewDoc ? '3D 模型（实时生成）' : '不进 3D' }}</figcaption>
            </figure>
          </div>

          <dl>
            <dt>说明</dt>
            <dd>{{ TIER_META[selected.tier].hint }}</dd>
            <dt>模型键</dt>
            <dd><code>{{ selected.model ?? '—' }}</code> {{ catalogTitle(selected.model) }}</dd>
            <dt>键类别</dt>
            <dd>{{ kindLabel(selected) }}</dd>
            <dt>解析来源</dt>
            <dd>{{ selected.modelSource ?? '—' }}</dd>
            <dt>语义来源</dt>
            <dd>{{ PROV_LABEL[selected.declaredBy] ?? selected.declaredBy }}</dd>
            <dt>同键图元</dt>
            <dd>
              <template v-if="selected.sharedWith.length">{{ selected.sharedWith.join('、') }}</template>
              <template v-else>无（独占该键）</template>
            </dd>
            <dt>备注</dt>
            <dd>
              <template v-if="selected.flags.length">
                <span v-for="f in selected.flags" :key="f" class="tm-flag" :class="FLAG_META[f]?.tone ?? 'info'">{{ FLAG_META[f]?.label ?? f }}</span>
              </template>
              <template v-else>无</template>
            </dd>
          </dl>
        </div>
      </template>
    </el-drawer>
  </main>
</template>

<style scoped>
/* 顶栏/品牌/导航样式来自 src/styles/screen-list.css（全局），这里只写本页主体 */
.tm-page { min-height: 100vh; background: var(--el-bg-color); color: var(--el-text-color-primary); font-family: var(--el-font-family); }
.tm-content {
  max-width: 1480px; margin: 0 auto; padding: 22px 32px 40px;
  display: flex; flex-direction: column; gap: 16px;
  min-height: calc(100vh - 56px);
}
.tm-pagehead { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; }
.tm-pagehead h1 { margin: 0; font-size: 18px; font-weight: 650; letter-spacing: .2px; }
.tm-sub { margin: 5px 0 0; font-size: 13px; color: var(--el-text-color-secondary); }
.tm-search { width: 260px; }
.tm-count { margin-left: auto; }

/* 四类统计：卡片语言与 .screen-card 一致（lighter 描边 + radius 10 + hover 抬升） */
.tm-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
.tm-stat {
  position: relative; display: flex; align-items: center; gap: 12px; overflow: hidden;
  padding: 12px 16px; border: 1px solid var(--el-border-color-lighter); border-radius: 10px;
  background: var(--el-bg-color); color: inherit; font: inherit; text-align: left; cursor: pointer;
  transition: transform .18s ease, border-color .18s ease, box-shadow .18s ease;
}
.tm-stat:hover {
  border-color: var(--el-color-primary);
  box-shadow: 0 10px 28px -12px color-mix(in srgb, var(--el-color-primary) 35%, rgba(0, 0, 0, .35));
}
.tm-stat.on { border-color: var(--el-color-primary); }
.tm-stat-badge { font-size: 20px; line-height: 1; color: var(--el-color-primary); }
.tm-stat.s2 .tm-stat-badge { color: var(--el-color-info); }
.tm-stat.s3 .tm-stat-badge { color: var(--el-color-warning); }
.tm-stat.s4 .tm-stat-badge { color: var(--el-text-color-secondary); }
.tm-stat-text { display: flex; flex-direction: column; line-height: 1.2; }
.tm-stat-text strong { font-family: ui-monospace, Consolas, monospace; font-size: 20px; font-weight: 700; }
.tm-stat-text small { font-size: 13px; color: var(--el-text-color-secondary); }
.tm-stat-bar { position: absolute; left: 0; right: 0; bottom: 0; height: 2px; background: var(--el-color-primary); opacity: 0; transition: opacity .18s; }
.tm-stat.on .tm-stat-bar { opacity: 1; }
.tm-stat.s2 .tm-stat-bar { background: var(--el-color-info); }
.tm-stat.s3 .tm-stat-bar { background: var(--el-color-warning); }
.tm-stat.s4 .tm-stat-bar { background: var(--el-text-color-secondary); }

.tm-body { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) 318px; gap: 14px; }
.tm-card {
  border: 1px solid var(--el-border-color-lighter); border-radius: 10px;
  background: var(--el-bg-color); overflow: hidden;
}
.tm-table-card { display: flex; flex-direction: column; min-height: 0; }
.tm-card-head {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  padding: 9px 14px; border-bottom: 1px solid var(--el-border-color-lighter);
  font-size: 13px; color: var(--el-text-color-secondary);
}
.tm-card-head b { color: var(--el-text-color-primary); }
.tm-card-head.sub { margin-top: 6px; }
.tm-chip {
  display: inline-flex; align-items: center; gap: 6px; padding: 1px 8px; border-radius: 999px;
  background: color-mix(in srgb, var(--el-color-primary) 12%, transparent); color: var(--el-color-primary);
}
.tm-chip code { font-family: ui-monospace, Consolas, monospace; }
.tm-chip-x { border: none; background: none; padding: 0 0 0 2px; color: inherit; cursor: pointer; font-size: 13px; line-height: 1; }
.tm-table { flex: 1; min-height: 0; }
.tm-table :deep(tr) { cursor: pointer; }
.tm-row-thumb {
  width: 22px; height: 22px; object-fit: contain; vertical-align: middle; margin-right: 8px;
  padding: 1px; border-radius: 4px;
  /* 图元 SVG 的轮廓是深色描边（为浅底设计）：给一个小浅底，深色主题下也看得清 */
  background: #e9eef5;
}
.tm-id { font-family: ui-monospace, Consolas, monospace; font-size: 13px; }
.tm-name { margin-left: 8px; font-size: 13px; color: var(--el-text-color-secondary); }
.tm-origin { font-size: 13px; color: var(--el-text-color-secondary); }
.tm-key { font-family: ui-monospace, Consolas, monospace; font-size: 13px; padding: 1px 6px; border-radius: 4px; background: var(--el-fill-color-light); }
.tm-key.ok { color: var(--el-color-success); }
.tm-key.bad { color: var(--el-color-warning); }
.tm-tier { font-size: 13px; white-space: nowrap; padding: 1px 7px; border-radius: 999px; background: var(--el-fill-color-light); }
.tm-tier.t1 { color: var(--el-color-success); background: color-mix(in srgb, var(--el-color-success) 12%, transparent); }
.tm-tier.t2 { color: var(--el-color-primary); background: color-mix(in srgb, var(--el-color-primary) 12%, transparent); }
.tm-tier.t3 { color: var(--el-color-warning); background: color-mix(in srgb, var(--el-color-warning) 14%, transparent); }
.tm-tier.t4 { color: var(--el-text-color-secondary); }
.tm-flag { display: inline-block; margin-right: 4px; padding: 0 7px; font-size: 13px; border-radius: 999px; background: var(--el-fill-color-light); color: var(--el-text-color-secondary); }
.tm-flag.warn { color: var(--el-color-danger); background: color-mix(in srgb, var(--el-color-danger) 10%, transparent); }
.tm-dash { color: var(--el-text-color-secondary); }
.tm-pad { padding: 0 14px 10px; margin: 0; }

.tm-keys { overflow: auto; }
.tm-keys ul { list-style: none; margin: 0; padding: 4px 8px 8px; }
.tm-keys li { display: flex; align-items: center; gap: 6px; padding: 3px 8px; border-radius: 6px; cursor: pointer; font-size: 13px; }
.tm-keys li:hover, .tm-keys li.on { background: var(--el-fill-color-light); }
.tm-keys li.on code { color: var(--el-color-primary); }
.tm-keys code { font-family: ui-monospace, Consolas, monospace; }
.tm-key-title { flex: 1; color: var(--el-text-color-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tm-key-kind { font-size: 13px; color: var(--el-text-color-secondary); }
.tm-key-count { font-family: ui-monospace, Consolas, monospace; font-weight: 600; }

/* 口径图例（占用右侧面板下半部，避免大片留白） */
.tm-legend { border-top: 1px solid var(--el-border-color-lighter); margin-top: 6px; padding-bottom: 12px; }
.tm-legend p { display: flex; gap: 8px; margin: 6px 14px; font-size: 13px; color: var(--el-text-color-secondary); }
.tm-legend p b { width: 14px; flex: none; font-weight: 600; }
.tm-legend .ok { color: var(--el-color-success); }
.tm-legend .pri { color: var(--el-color-primary); }
.tm-legend .warn { color: var(--el-color-warning); }
.tm-legend .mut { color: var(--el-text-color-secondary); }
.tm-legend-note {
  /* 这段是整句说明，不能被 .tm-legend p 的 flex 拆成左右两栏 */
  display: block !important;
  margin: 10px 14px 0 !important; padding-top: 8px; font-size: 13px !important; line-height: 1.6;
  border-top: 1px dashed var(--el-border-color-lighter);
}
.tm-legend-note code { font-family: ui-monospace, Consolas, monospace; white-space: nowrap; }

/* 抽屉 */
.tm-detail { padding: 4px 2px 16px; display: flex; flex-direction: column; gap: 14px; }
.tm-detail-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.tm-detail-title { display: inline-flex; align-items: baseline; gap: 8px; min-width: 0; }
.tm-detail-title strong { font-size: 16px; }
.tm-detail-title code { font-family: ui-monospace, Consolas, monospace; font-size: 13px; color: var(--el-text-color-secondary); }
.tm-detail-tail { display: inline-flex; align-items: center; gap: 8px; }
.tm-close {
  width: 24px; height: 24px; padding: 0; border: none; border-radius: 6px; cursor: pointer;
  background: var(--el-fill-color-light); color: var(--el-text-color-secondary);
  font-size: 16px; line-height: 1;
}
.tm-close:hover { color: var(--el-color-primary); }
.tm-preview { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: 10px; }
.tm-preview figure { margin: 0; border: 1px solid var(--el-border-color-lighter); border-radius: 10px; overflow: hidden; position: relative; }
.tm-preview figcaption {
  position: absolute; left: 8px; top: 6px; font-size: 13px; letter-spacing: .5px;
  pointer-events: none;
}
/* 2D 卡用浅底（工程图习惯）：图元 SVG 是深色线条，深色主题下放在深底上会"黑底黑图" */
.tm-preview-2d {
  flex: 0 0 24%; display: flex; align-items: center; justify-content: center; min-height: 130px;
  /* 浅色主题下的工程图纸面；深色主题由文件末尾的 html.dark 规则接管（图元反相成白线） */
  background: #e2e8f1;
  box-shadow: inset 0 0 0 1px rgba(20, 40, 70, 0.1);
}
.tm-preview-2d figcaption { color: #566172; }
.tm-preview-2d img { width: 132px; height: 132px; object-fit: contain; }
.tm-preview-3d {
  flex: 1 1 auto; min-height: 200px; background: #10151b;
  /* 3D 视图在两种主题下都是深色（与运行页 3D 一致）；给内描边+淡投影，读成"嵌入的画布" */
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.07), 0 2px 6px rgba(0, 0, 0, 0.18);
}
.tm-preview-3d figcaption { color: rgba(255, 255, 255, .58); }
.tm-preview-3d :deep(.twin-view) { height: 100%; background: #10151b; }
.tm-preview-3d :deep(.twin-stage) { height: 100%; }
/* 单设备取景：内核相机按"厂区总览"取景（距离有 12m 下限、目标点在地面 y=0），
   单个小设备会显得远、且因站在地面上而偏画面上方。预览窗里对画布做展示性变换：
   合成图元已限高 3.2 m（previewDoc 内 kk 上限），整机会完整入框，不再做 CSS 推近。 */
/* 抽屉里空间小：只留模型本身；标题卡 / 视图按钮 / 图例 / KPI / 报告 / 铭牌都藏掉 */
.tm-preview-3d :deep(.twin-title),
.tm-preview-3d :deep(.twin-nav),
.tm-preview-3d :deep(.twin-legend),
.tm-preview-3d :deep(.twin-kpis),
.tm-preview-3d :deep(.twin-report),
.tm-preview-3d :deep(.twin-plate) { display: none; }
.tm-preview-empty {
  height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
  color: rgba(255, 255, 255, .72); font-size: 13px; padding: 16px; text-align: center;
}
.tm-preview-empty small { font-size: 13px; color: rgba(255, 255, 255, .5); }
.tm-detail dl { display: grid; grid-template-columns: 72px 1fr; gap: 8px 10px; margin: 0; font-size: 13px; }
.tm-detail dt { color: var(--el-text-color-secondary); }
.tm-detail dd { margin: 0; word-break: break-word; }
.tm-detail dd code { font-family: ui-monospace, Consolas, monospace; }
</style>

<style>
/* 抽屉 teleport 到 body：容器本身只能用非 scoped 规则。
   给面板清楚的边界与投影——否则抽屉底色与页面同色，只能靠内容猜"从哪里开始"。 */
.tm-drawer-overlay .el-drawer {
  background: var(--el-bg-color-overlay);
  border-left: 1px solid var(--el-border-color);
  box-shadow: -18px 0 42px -22px rgba(0, 0, 0, 0.6);
}
.tm-drawer-overlay .el-drawer__body {
  display: flex; flex-direction: column; overflow: hidden;
}
.tm-drawer-overlay .tm-detail { flex: 1 1 auto; min-height: 0; overflow: auto; }
.tm-drawer-overlay .tm-preview { flex: 1 1 auto; min-height: 0; }
/* 2D 缩略图是单色黑线（宿主与行业包都没有彩色 fill）：深色主题下反相成白线，
   卡片底色也随主题走——否则深色抽屉里会是一整块刺眼白板（图像复审实测对比 13:1）。 */
html.dark .tm-preview-2d {
  background: #1c2534;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.07);
}
html.dark .tm-preview-2d img { filter: invert(1); opacity: 0.92; }
html.dark .tm-preview-2d figcaption { color: rgba(255, 255, 255, 0.62); }

/* 浅色主题下 success 绿文字对比度不足（白底约 4.05:1）：压深一档到 AA（约 5.3:1） */
html:not(.dark) .tm-key.ok,
html:not(.dark) .tm-tier.t1,
html:not(.dark) .tm-legend .ok { color: #136b39; }

@media (prefers-reduced-motion: reduce) {
  .tm-page *, .tm-drawer-overlay * { transition: none !important; animation: none !important; }
}
</style>
