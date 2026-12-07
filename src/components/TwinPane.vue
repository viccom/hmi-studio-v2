<script setup lang="ts">
/**
 * 编辑器右侧「孪生窗格」（方案阶段 2：E3 实时预览 / E2 3D 属性 / E4 投影报告）。
 *
 * 数据源是宿主转发的 `onDocChange`（K1，节流后去抖），首帧由 EditView 用 `getDoc()` 主动取；
 * 写回走 `patchItem` + `commitHistory`（K1 三件套）——不旁路存覆写表，`twin3d` 必须落在编辑器文档里，
 * 否则导出、"存为符号"、保存前校验都看不到它（方案 §3.3 E2 写回通路）。
 *
 * 这里是**宿主 UI**：不新增内核插槽面（方案 §4bis.3 B 被否的原因），MtEdit 原样在左。
 */
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { MtTwinViewer, projectTwin } from '@iotgit/hmi-core/twin'
import type { IDoneJson, IExportJson } from '@iotgit/hmi-core'
import { classifyTwin } from '../twin/classify'
import { pickTwinKpis } from '../twin/kpis'
import { twinReport } from '../twin/report'
import { demoPointValues } from '../lib/sim-curve'
import {
  buildOverride, draftOf, EMPTY_DRAFT, OFFSET_LIMIT_M, overrideWarnings, validateOverride, YAW_LIMIT_DEG,
  type TwinOverrideDraft,
} from '../lib/twin-props'

interface EditorApi {
  getItem(id: string): IDoneJson | undefined
  patchItem(id: string, patch: Record<string, unknown>): boolean
  commitHistory(): Promise<void>
}

const props = defineProps<{
  doc: IExportJson
  /** 画面身份：文档变化不重建场景，换画面才重置（K7 的 docKey） */
  docKey: string
  /** 编辑器当前选中（单选才给 3D 属性页） */
  selection: string[]
  editor: EditorApi | null
}>()

const tab = ref<'preview' | 'props' | 'report'>('preview')
const demo = ref(true)
const viewerRef = ref<InstanceType<typeof MtTwinViewer>>()

const layout = computed(() => projectTwin(props.doc, { classify: classifyTwin }))
const kpis = computed(() => pickTwinKpis(props.doc))
const report = computed(() => twinReport(props.doc, layout.value))

// ── 演示数据（E3）：按投影出来的角色字段 + KPI 字段喂点，让作者看到运行/流动/液位 ──
const demoFields = computed(() => {
  const out = new Set<string>()
  for (const it of layout.value.items) {
    for (const field of Object.values(it.fields ?? {})) if (field) out.add(String(field))
  }
  for (const k of kpis.value) out.add(k.field)
  return [...out]
})
let demoTimer: ReturnType<typeof setInterval> | undefined
function feedDemo(): void {
  const v = viewerRef.value
  if (!v || !demo.value) return
  const tSec = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000
  const values = demoPointValues(demoFields.value, tSec)
  for (const [field, value] of Object.entries(values)) v.setPoint(field, value)
}
function startDemo(): void {
  stopDemo()
  if (!demo.value) return
  feedDemo()
  demoTimer = setInterval(feedDemo, 1000)
}
function stopDemo(): void {
  if (demoTimer) clearInterval(demoTimer)
  demoTimer = undefined
}
watch(demo, (on) => { if (on) startDemo(); else stopDemo() })
watch(demoFields, () => { if (demo.value) feedDemo() })
onBeforeUnmount(stopDemo)

// ── E2：3D 属性页（单选图元） ──
const selId = computed(() => (props.selection.length === 1 ? props.selection[0] : null))
const itemTag = ref('')
const draft = reactive<TwinOverrideDraft>({ ...EMPTY_DRAFT })
const currentOverride = computed(() => buildOverride(draft))
const warnings = computed(() => overrideWarnings(currentOverride.value))

function reload(): void {
  const id = selId.value
  const item = id && props.editor ? props.editor.getItem(id) : undefined
  itemTag.value = String((item as { tag?: unknown } | undefined)?.tag ?? '')
  Object.assign(draft, draftOf((item as { twin3d?: unknown } | undefined)?.twin3d))
}
watch([selId, () => props.editor, () => props.docKey], reload, { immediate: true })

/** 写回：校验（宿主量程 + 内核形状）通过才落档；然后自己 commitHistory（内核不替宿主记） */
async function apply(): Promise<void> {
  const id = selId.value
  if (!id || !props.editor) return
  const override = buildOverride(draft)
  const problems = validateOverride(override)
  if (problems.length) {
    ElMessage.error(problems[0])
    reload() // 非法值不入档，回到已存值
    return
  }
  const ok = props.editor.patchItem(id, { twin3d: override })
  if (!ok) return
  await props.editor.commitHistory()
  ElMessage.success(override ? '3D 属性已更新' : '已清空 3D 覆写')
  reload()
}
function resetOverride(): void {
  draft.label = ''
  draft.orientation = ''
  draft.yawDeg = 0
  draft.offsetX = 0
  draft.offsetZ = 0
  draft.hidden = false
  void apply()
}

const ORIENTATIONS: Array<{ value: '' | 'elevation' | 'plan' | 'inline'; label: string }> = [
  { value: '', label: '默认（随图元语义）' },
  { value: 'elevation', label: '立视 elevation（2D 高 = 3D 高）' },
  { value: 'plan', label: '俯视 plan（2D 高 = 进深）' },
  { value: 'inline', label: '管件 inline（骑在管线上）' },
]
</script>

<template>
  <aside class="twin-pane" data-testid="twin-pane-host">
    <div class="tp-tabs">
      <button class="tp-tab" :class="{ on: tab === 'preview' }" data-testid="tp-tab-preview" @click="tab = 'preview'">3D 预览</button>
      <button class="tp-tab" :class="{ on: tab === 'props' }" data-testid="tp-tab-props" @click="tab = 'props'">3D 属性</button>
      <button class="tp-tab" :class="{ on: tab === 'report' }" data-testid="tp-tab-report" @click="tab = 'report'">
        投影报告
        <span v-if="report.blocking" class="tp-badge" data-testid="tp-report-badge">{{ report.blocking }}</span>
      </button>
    </div>

    <!-- E3：实时 3D（未保存也即时刷新；文档由 EditView 去抖后推过来） -->
    <div v-show="tab === 'preview'" class="tp-stage">
      <MtTwinViewer
        ref="viewerRef"
        :doc="doc"
        :doc-key="docKey"
        :classify="classifyTwin"
        :kpis="kpis"
        title="编辑预览"
      />
      <label class="tp-demo">
        <input v-model="demo" type="checkbox" data-testid="tp-demo" />
        演示数据
      </label>
      <div v-if="!demo" class="tp-note">演示数据关闭：设备显示离线。勾选「演示数据」看运行 / 流动 / 液位。</div>
    </div>

    <!-- E2：3D 属性（只给 3D 侧的东西；尺寸在 2D 的框上改） -->
    <div v-if="tab === 'props'" class="tp-props" data-testid="tp-props">
      <div v-if="!selId" class="tp-empty">在画布上选中**一个**图元后再改 3D 属性（多选 / 未选不显示）。</div>
      <template v-else>
        <div class="tp-head">
          <span class="tp-id">{{ selId }}</span>
          <span class="tp-tag">{{ itemTag }}</span>
        </div>
        <label class="tp-row">
          <span class="tp-label">铭牌文字</span>
          <el-input v-model="draft.label" size="small" placeholder="缺省用位号 / tag" data-testid="tp-label" @change="apply" />
        </label>
        <label class="tp-row">
          <span class="tp-label">朝向</span>
          <el-select v-model="draft.orientation" size="small" class="tp-control" data-testid="tp-orientation" @change="apply">
            <el-option v-for="o in ORIENTATIONS" :key="o.value" :label="o.label" :value="o.value" />
          </el-select>
        </label>
        <label class="tp-row">
          <span class="tp-label">附加偏航（°）</span>
          <el-input v-model.number="draft.yawDeg" type="number" size="small" :min="-YAW_LIMIT_DEG" :max="YAW_LIMIT_DEG" data-testid="tp-yaw" @change="apply" />
        </label>
        <div class="tp-row tp-offset">
          <span class="tp-label">平移（m）</span>
          <el-input v-model.number="draft.offsetX" type="number" size="small" step="0.1" :min="-OFFSET_LIMIT_M" :max="OFFSET_LIMIT_M" title="x 向右" @change="apply" />
          <el-input v-model.number="draft.offsetZ" type="number" size="small" step="0.1" :min="-OFFSET_LIMIT_M" :max="OFFSET_LIMIT_M" title="z 沿画面向下" @change="apply" />
        </div>
        <label class="tp-row">
          <span class="tp-label">在 3D 隐藏</span>
          <el-switch v-model="draft.hidden" size="small" data-testid="tp-hidden" @change="apply" />
        </label>
        <div v-for="w in warnings" :key="w" class="tp-warn">{{ w }}</div>
        <div class="tp-note">尺寸不在这里改：3D 的占地来自 2D 的框，直接拖图元边框。占地覆写会让两套尺寸并存。</div>
        <el-button size="small" data-testid="tp-reset" @click="resetOverride">清空本图元 3D 覆写</el-button>
      </template>
    </div>

    <!-- E4：投影报告（编辑器版）：未投影项 + 一句话怎么办 -->
    <div v-if="tab === 'report'" class="tp-report" data-testid="tp-report">
      <div class="tp-sum">{{ report.devices }} 台设备 · {{ report.links }} 条管线 · {{ report.areas }} 个区域</div>
      <div v-if="!report.rows.length" class="tp-ok">报告零缺漏：全部图元都已投影。</div>
      <ul v-else class="tp-list">
        <li v-for="r in report.rows" :key="`${r.id}:${r.reason}`" :class="{ blocking: r.reason !== 'hidden' && r.reason !== 'override-hidden' }">
          <code>{{ r.id }}</code>
          <span class="tp-tag">{{ r.tag }}</span>
          <div class="tp-advice">{{ r.text }}</div>
        </li>
      </ul>
    </div>
  </aside>
</template>

<style scoped>
.twin-pane {
  width: 400px; flex-shrink: 0; display: flex; flex-direction: column;
  border-left: 1px solid var(--el-border-color-light); background: var(--el-bg-color);
  min-height: 0;
}
.tp-tabs { display: flex; align-items: center; gap: 2px; padding: 6px 8px; border-bottom: 1px solid var(--el-border-color-lighter); }
.tp-tab {
  border: none; background: transparent; color: var(--el-text-color-secondary);
  font-size: 12px; padding: 4px 8px; border-radius: 4px; cursor: pointer;
}
.tp-tab.on { background: var(--el-color-primary-light-9); color: var(--el-color-primary); }
.tp-badge {
  display: inline-block; margin-left: 4px; min-width: 15px; padding: 0 4px;
  border-radius: 8px; background: var(--el-color-warning); color: #fff; font-size: 10px;
}
.tp-stage { position: relative; flex: 1; min-height: 0; }
.tp-demo {
  position: absolute; left: 10px; bottom: 10px; z-index: 30;
  display: inline-flex; gap: 4px; align-items: center;
  color: #cfe0f0; font-size: 11px; background: rgba(10, 16, 24, 0.72);
  padding: 3px 8px; border-radius: 4px;
}
.tp-note { color: var(--el-text-color-secondary); font-size: 11px; padding: 6px 10px; }
.tp-props, .tp-report { flex: 1; overflow: auto; padding: 10px; }
.tp-empty { color: var(--el-text-color-secondary); font-size: 12px; padding: 8px 2px; }
.tp-head { display: flex; gap: 8px; align-items: baseline; margin-bottom: 8px; }
.tp-id { font-family: monospace; font-weight: 600; }
.tp-tag { color: var(--el-text-color-secondary); font-size: 11px; font-family: monospace; }
.tp-row { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.tp-label { width: 88px; flex-shrink: 0; color: var(--el-text-color-regular); font-size: 12px; }
.tp-control { flex: 1; min-width: 0; }
.tp-offset :deep(.el-input) { flex: 1; min-width: 0; }
.tp-warn { font-size: 11px; color: var(--el-color-warning); margin: 2px 0 6px; }
.tp-sum { font-size: 12px; color: var(--el-text-color-regular); margin-bottom: 8px; }
.tp-ok { font-size: 12px; color: var(--el-color-success); }
.tp-list { list-style: none; margin: 0; padding: 0; }
.tp-list li { padding: 6px 8px; border: 1px solid var(--el-border-color-lighter); border-radius: 4px; margin-bottom: 6px; font-size: 12px; }
.tp-list li.blocking { border-color: var(--el-color-warning-light-5); }
.tp-advice { color: var(--el-text-color-secondary); margin-top: 3px; line-height: 1.5; }
</style>
