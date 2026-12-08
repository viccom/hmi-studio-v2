<!--
  「3D 模型映射」工具页（2026-12-08）。

  回答"这个 2D 图元有没有唯一对应的 3D 模型"——代码里原来查不到：模型键只是 `switch` 里的字符串，
  `instrument` 被 7 个图元共用、`tank` 被 8 个共用，没有地方区分"专属形状"与"通用类别形状"。

  四类口径（用户 2026-12-08 定）：
    ① 有唯一对应的 3D 模型（键 catalog kind=dedicated）
    ② 无唯一模型，共用通用类别模型（kind=family）
    ③ 只能落灰盒（model=generic / 键未注册）
    ④ 不是可映射的图元（展示件 / 区域框）

  本页是开发工具页（与编辑器、陈列室同级），不是 SCADA 画面，所以直接用表格 + 筛选而不是图元组态。
  数据全部来自 `src/twin/symbol-twin-map.ts`（纯函数，14 条单测锁住口径与分布）。
-->
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { registerDemoTwinModels } from '../twin/custom-models'
import { symbolTwinRows, symbolTwinSummary } from '../twin/symbol-twin-map'
import type { SymbolTwinRow, SymbolTwinSummary, SymbolTwinTier } from '../twin/symbol-twin-map'
import { modelCatalogOf } from '../twin/model-catalog'

const TIER_META: Record<SymbolTwinTier, { badge: string; label: string; hint: string }> = {
  1: { badge: '①', label: '专属模型', hint: '这个图元有专门为它这类物件搭的 3D 形状' },
  2: { badge: '②', label: '族共用', hint: '没有专属形状，落在一个通用类别模型上（右侧"同键"列出共用者）' },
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

onMounted(() => {
  // 注册表键（compressor 等）由宿主注册后才可解析——否则清单会把它们误报成"未注册"
  registerDemoTwinModels()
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
    <header class="tm-head">
      <div class="tm-title">
        <h1>3D 模型映射</h1>
        <p class="tm-sub">
          全库 {{ summary.total }} 个图元 → 当前 classify 实际落到的 3D 模型键。
          <b>①</b> 专属模型 · <b>②</b> 族共用 · <b>③</b> 灰盒 · <b>④</b> 不进 3D
        </p>
      </div>
      <div class="tm-actions">
        <el-input v-model="query" placeholder="搜索 图元 id / 名称 / 模型键" clearable class="tm-search" data-testid="tm-search" />
        <el-button @click="downloadCsv" data-testid="tm-csv">导出 CSV</el-button>
        <router-link to="/"><el-button>返回画面列表</el-button></router-link>
      </div>
    </header>

    <section class="tm-stats" aria-label="四类统计">
      <button
        v-for="t in ([1, 2, 3, 4] as SymbolTwinTier[])"
        :key="t"
        class="tm-stat"
        :class="{ on: tier === t }"
        :title="TIER_META[t].hint"
        :data-testid="`tm-stat-${t}`"
        @click="toggleTier(t)"
      >
        <span class="tm-stat-badge">{{ TIER_META[t].badge }}</span>
        <span class="tm-stat-text">
          <strong :data-testid="`tm-count-${t}`">{{ summary.tiers[t] }}</strong>
          <small>{{ TIER_META[t].label }}</small>
        </span>
      </button>
    </section>

    <section class="tm-body">
      <div class="tm-table-wrap">
        <div v-if="keyFilter" class="tm-filterbar">
          筛选模型键：<code>{{ keyFilter }}</code>
          <el-button link type="primary" @click="keyFilter = ''">清除</el-button>
        </div>
        <el-table
          :data="filtered"
          class="tm-table"
          data-testid="tm-table"
          row-key="id"
          @row-click="pickRow"
        >
          <el-table-column label="图元" min-width="200">
            <template #default="{ row }">
              <span class="tm-id">{{ row.id }}</span>
              <span class="tm-name">{{ row.title }}</span>
            </template>
          </el-table-column>
          <el-table-column label="来源" width="76">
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
          <el-table-column label="键类别" width="110">
            <template #default="{ row }">{{ kindLabel(row) }}</template>
          </el-table-column>
          <el-table-column label="同键" width="72" align="center">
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
          <el-table-column label="语义来源" width="128">
            <template #default="{ row }">{{ PROV_LABEL[row.declaredBy] ?? row.declaredBy }}</template>
          </el-table-column>
          <el-table-column label="备注" min-width="150">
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

      <aside class="tm-keys">
        <h2>模型键 <small>{{ summary.keys.length }}</small></h2>
        <ul>
          <li v-for="k in summary.keys" :key="k.key" :class="{ on: keyFilter === k.key }" @click="pickKey(k.key)">
            <code>{{ k.key }}</code>
            <span class="tm-key-title">{{ k.title }}</span>
            <span class="tm-key-kind" :class="k.kind ?? 'none'">{{ k.kind === 'dedicated' ? '专属' : '族' }}</span>
            <span class="tm-key-count">{{ k.ids.length }}</span>
          </li>
        </ul>
        <h2 class="tm-unused">未被使用的键 <small>{{ summary.unusedKeys.length }}</small></h2>
        <p v-if="!summary.unusedKeys.length" class="tm-dash">无</p>
        <ul v-else>
          <li v-for="u in summary.unusedKeys" :key="u.key">
            <code>{{ u.key }}</code>
            <span class="tm-key-title">{{ u.source === 'builtin' ? '内核保留' : '注册表' }}</span>
          </li>
        </ul>
      </aside>
    </section>

    <el-drawer :model-value="Boolean(selected)" direction="rtl" size="360px" :with-header="false" data-testid="tm-drawer" @close="selected = null">
      <template v-if="selected">
        <div class="tm-detail">
          <div class="tm-detail-head">
            <img v-if="selected.thumbnail" :src="selected.thumbnail" alt="" class="tm-thumb" />
            <div>
              <h3>{{ selected.title }}</h3>
              <code class="tm-id">{{ selected.id }}</code>
            </div>
          </div>
          <dl>
            <dt>类别</dt>
            <dd><span class="tm-tier" :class="`t${selected.tier}`">{{ TIER_META[selected.tier].badge }} {{ TIER_META[selected.tier].label }}</span></dd>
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
.tm-page { height: 100vh; display: flex; flex-direction: column; background: var(--el-bg-color); color: var(--el-text-color-primary); }
.tm-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; padding: 18px 20px 10px; }
.tm-title h1 { margin: 0; font-size: 20px; letter-spacing: .5px; }
.tm-sub { margin: 6px 0 0; font-size: 12px; color: var(--el-text-color-secondary); }
.tm-sub b { color: var(--el-color-primary); }
.tm-actions { display: flex; align-items: center; gap: 8px; }
.tm-search { width: 260px; }
.tm-stats { display: flex; gap: 10px; padding: 0 20px 10px; }
.tm-stat { display: flex; align-items: center; gap: 10px; padding: 8px 14px; border: 1px solid var(--el-border-color-light);
  border-radius: 10px; background: var(--el-fill-color-blank); cursor: pointer; transition: .15s; }
.tm-stat:hover { border-color: var(--el-color-primary); }
.tm-stat.on { border-color: var(--el-color-primary); box-shadow: 0 0 0 1px var(--el-color-primary) inset; }
.tm-stat-badge { font-size: 18px; }
.tm-stat-text { display: flex; flex-direction: column; align-items: flex-start; line-height: 1.15; }
.tm-stat-text strong { font-size: 18px; }
.tm-stat-text small { font-size: 11px; color: var(--el-text-color-secondary); }
.tm-body { flex: 1; min-height: 0; display: flex; gap: 12px; padding: 0 20px 18px; }
.tm-table-wrap { flex: 1; min-width: 0; display: flex; flex-direction: column; border: 1px solid var(--el-border-color-light); border-radius: 10px; overflow: auto; }
.tm-filterbar { padding: 6px 12px; font-size: 12px; background: var(--el-fill-color-light); }
.tm-table { flex: 1; min-height: 0; }
.tm-id { font-family: ui-monospace, Consolas, monospace; font-size: 12px; }
.tm-name { margin-left: 8px; font-size: 12px; color: var(--el-text-color-secondary); }
.tm-origin { font-size: 12px; color: var(--el-text-color-secondary); }
.tm-key { font-family: ui-monospace, Consolas, monospace; font-size: 12px; padding: 1px 6px; border-radius: 4px; background: var(--el-fill-color-light); }
.tm-key.ok { color: var(--el-color-success); }
.tm-key.bad { color: var(--el-color-warning); }
.tm-tier { font-size: 12px; white-space: nowrap; padding: 1px 6px; border-radius: 4px; background: var(--el-fill-color-light); }
.tm-tier.t1 { color: var(--el-color-success); }
.tm-tier.t2 { color: var(--el-color-primary); }
.tm-tier.t3 { color: var(--el-color-warning); }
.tm-tier.t4 { color: var(--el-text-color-secondary); }
.tm-flag { display: inline-block; margin-right: 4px; padding: 0 6px; font-size: 11px; border-radius: 4px; background: var(--el-fill-color-light); color: var(--el-text-color-secondary); }
.tm-flag.warn { color: var(--el-color-danger); }
.tm-dash { color: var(--el-text-color-secondary); }
.tm-keys { width: 300px; overflow: auto; border: 1px solid var(--el-border-color-light); border-radius: 10px; padding: 10px 12px; }
.tm-keys h2 { margin: 4px 0 8px; font-size: 13px; display: flex; justify-content: space-between; }
.tm-keys h2 small { color: var(--el-text-color-secondary); font-weight: 400; }
.tm-keys .tm-unused { margin-top: 16px; }
.tm-keys ul { list-style: none; margin: 0; padding: 0; }
.tm-keys li { display: flex; align-items: center; gap: 6px; padding: 4px 6px; border-radius: 6px; cursor: pointer; font-size: 12px; }
.tm-keys li:hover, .tm-keys li.on { background: var(--el-fill-color-light); }
.tm-keys code { font-family: ui-monospace, Consolas, monospace; }
.tm-key-title { flex: 1; color: var(--el-text-color-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tm-key-kind { font-size: 11px; color: var(--el-text-color-secondary); }
.tm-key-count { font-weight: 600; }
.tm-detail { padding: 4px 4px 12px; }
.tm-detail-head { display: flex; gap: 12px; align-items: center; margin-bottom: 12px; }
.tm-thumb { width: 64px; height: 64px; object-fit: contain; border: 1px solid var(--el-border-color-light); border-radius: 8px; padding: 4px; background: var(--el-fill-color-blank); }
.tm-detail h3 { margin: 0 0 4px; font-size: 15px; }
.tm-detail dl { display: grid; grid-template-columns: 76px 1fr; gap: 8px 10px; margin: 0; font-size: 12px; }
.tm-detail dt { color: var(--el-text-color-secondary); }
.tm-detail dd { margin: 0; word-break: break-word; }
</style>
