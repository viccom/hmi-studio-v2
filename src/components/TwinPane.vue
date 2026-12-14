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
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { MtTwinViewer, projectTwin } from '@iotgit/hmi-core/twin'
import type { IDoneJson, IExportJson } from '@iotgit/hmi-core'
import { classifyTwin } from '../twin/classify'
import { pickTwinKpis } from '../twin/kpis'
import { twinReport } from '../twin/report'
import { registerDemoTwinModels } from '../twin/custom-models'
import { demoPointValues, demoTick } from '../lib/sim-curve'
import {
  applyTransformDelta, buildOverride, draftOf, EMPTY_DRAFT, foreignOverrideKeys, mergeTwinOverride, OFFSET_LIMIT_M,
  overrideWarnings, validateOverride, YAW_LIMIT_DEG, type TwinOverrideDraft, type TwinOrientationDraft,
  type TwinTransformDelta,
} from '../lib/twin-props'
import { modelKeyGroups, modelKeyLabel } from '../lib/model-key-options'
import { assetKey, importGlbAsset, registerSavedGlbAssets, type GlbAsset } from '../twin/glb-assets'
import { setGlbSelection } from '../twin/glb-models'
import { modelsRev, registerSavedSpecs } from '../twin/spec-models'
import type { PaneTab } from '../lib/twin-pane-tabs'
import TwinModelDesigner from './TwinModelDesigner.vue'

// K4 的宿主形状（compressor）：跟着 3D 的消费方走。**不放 main.ts**——那会把 three 拉进登录页 / 列表页的入口包
// （路由是懒加载的，改之前 three 只在 /view、/edit 的 chunk 里）。幂等，重复调用无副作用。
registerDemoTwinModels()
// 本机导入的 GLB 资产（localStorage）→ 孪生注册表；与 demo/阀/风机一起在投影前就位
registerSavedGlbAssets()
// 本机 spec 模型（模型设计器产物）；保存/删除后 modelsRev +1 → 下方 viewer 重挂
registerSavedSpecs()

interface EditorApi {
  getItem(id: string): IDoneJson | undefined
  patchItem(id: string, patch: Record<string, unknown>): boolean
  commitHistory(): Promise<void>
}

const emit = defineEmits<{ 'update:active-tab': [tab: PaneTab] }>()

const props = defineProps<{
  doc: IExportJson
  /** 画面身份：文档变化不重建场景，换画面才重置（K7 的 docKey） */
  docKey: string
  /** 编辑器当前选中（单选才给 3D 属性页） */
  selection: string[]
  /** 受控页签（EditView 决定"打开落点/单选自动切 3D 属性"）；不传则内部自管 */
  activeTab?: PaneTab
  editor: EditorApi | null
}>()

const tab = ref<PaneTab>(props.activeTab ?? 'preview')
watch(() => props.activeTab, (t) => { if (t) tab.value = t })
/** 用户点页签：同步本地 + 上报给 EditView（目标/记忆由上层持有） */
function pickTab(t: PaneTab): void {
  tab.value = t
  emit('update:active-tab', t)
}
/** 设计器保存并挂载后：下拉要出现新键，3D 属性草稿要反映新的 model */
function onSpecSaved(): void {
  glbRev.value += 1
  reload()
}
/** GLB 资产导入后的版本号：下拉选项要跟着刷新（listGlbAssets 读 localStorage，不是响应式） */
const glbRev = ref(0)
const glbInput = ref<HTMLInputElement>()
const importingGlb = ref(false)
const modelGroups = computed(() => {
  void glbRev.value
  return modelKeyGroups(draft.model === 'inherit' ? null : draft.model)
})
const demo = ref(true)
const viewerRef = ref<InstanceType<typeof MtTwinViewer>>()

const layout = computed(() => projectTwin(props.doc, { classify: classifyTwin }))
const kpis = computed(() => pickTwinKpis(props.doc))
/** 编辑器版报告：把"只画在 2D 的管线"也列出来——组态人员做孪生画面时最需要这一句（运行页不列） */
const report = computed(() => twinReport(props.doc, layout.value, { pipes2d: true }))

// ── 演示数据（E3）：按投影出来的角色字段 + KPI 字段喂点，让作者看到运行/流动/液位 ──
const demoFields = computed(() => {
  const out = new Set<string>()
  for (const it of layout.value.items) {
    for (const field of Object.values(it.fields ?? {})) if (field) out.add(String(field))
  }
  for (const k of kpis.value) out.add(k.field)
  return [...out]
})
/** 喂点次数（挂在 DOM 上）：让 e2e 能确定性地区分"真的在随时间喂"与"只喂了一帧" */
const demoTicks = ref(0)
let demoTimer: ReturnType<typeof setInterval> | undefined
function feedDemo(): void {
  const v = viewerRef.value
  if (!v || !demo.value) return
  // 时间基准与仿真后端一致（Date.now()/1000）：同一时刻两个页面对同一点位取到同一个值
  const values = demoPointValues(demoFields.value, demoTick())
  for (const [field, value] of Object.entries(values)) v.setPoint(field, value)
  demoTicks.value += 1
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
/**
 * 关掉演示数据要把已喂的点值清掉：viewer 的点值表不会自己过期，不清的话铭牌继续显示"运行"，
 * 与界面上的"设备显示离线"自相矛盾。写 `undefined` = "绑了但没有值" → 状态判离线（内核 deriveEquipState）。
 */
function clearDemo(): void {
  const v = viewerRef.value
  if (!v) return
  for (const field of demoFields.value) v.setPoint(field, undefined)
}
watch(demo, (on) => {
  if (on) {
    startDemo()
  } else {
    stopDemo()
    clearDemo()
  }
})
watch(demoFields, () => { if (demo.value) feedDemo() })
// 挂载即启动：demo 默认开，但 watch(demo) 不是 immediate——不在挂载时起定时器，预览就只有（最多）一帧静态值。
onMounted(startDemo)
onBeforeUnmount(stopDemo)

// ── E2：3D 属性页（单选图元） ──
/** 3D 里点铭牌选中的图元（v1 回退：MtEdit 没有 setSelection 出口，编辑器高亮不会跟着亮） */
const last3dSelected = ref<string | null>(null)
// 3D 点选优先于编辑器旧选中（两者不互相同步）；编辑器选中一变就以编辑器为准
watch(() => props.selection, () => { last3dSelected.value = null })
const selId = computed(() => last3dSelected.value ?? (props.selection.length === 1 ? props.selection[0] : null))
/**
 * 铰链件（电气柜的柜门）靠"当前选中的设备 id"开合：2D 选中与 3D 点选都算，
 * 选中即开门、换选即收回（门的角度在模型自己的 update 里缓动）。
 */
watch(selId, (id) => setGlbSelection(id), { immediate: true })
onBeforeUnmount(() => setGlbSelection(null))
/** 3D 里点中一台设备 = 要改它：停在预览页就切到属性页（方案 §3.2-7） */
function onViewerSelect(id: string | null): void {
  last3dSelected.value = id
  if (id && tab.value === 'preview') pickTab('props')
}

// ── R57：3D 摆位（拖拽改位置 / Shift 拖拽转朝向）──
/**
 * 摆位开关。缺省关——预览页默认是"看"，不是"改"；开着时按住设备的手势归摆位，
 * 轨道相机自动让位（内核 R57）。写回仍是 K1 三件套：`patchItem` + `commitHistory`，
 * 所以撤销 / 重做 / 保存 / 变更日志全都天然接得上，不存在第二条持久化通路。
 */
const placing = ref(false)
/**
 * 内核给的是**相对本次手势开始前**的增量（米 / 度）：设备的绝对位置 = 2D 盒子投影 +
 * 当前 `twin3d` 覆写，只有本仓读得到覆写是多少，所以"加上去 + 限幅"必须在宿主做
 * （`applyTransformDelta`）。写回后文档回推，设备落到限幅后的位置——拖出 ±1 m 会被
 * 弹回边界，这本身就是量程反馈，不额外弹提示（连续越界时会刷屏）。
 */
async function onTransform(id: string, delta: TwinTransformDelta): Promise<void> {
  if (!placing.value || !props.editor) return
  const item = props.editor.getItem(id)
  if (!item) return // 拖到一半设备被删了：增量作废
  const next = applyTransformDelta(item.twin3d, delta)
  if (twin3dKey(next) === twin3dKey(item.twin3d)) return // 限幅后没变化：不写、不记撤销步
  if (!props.editor.patchItem(id, { twin3d: next })) return
  await props.editor.commitHistory()
  if (selId.value === id) reload() // 3D 属性页的平移 / 偏航草稿跟着刷新
}
const draft = reactive<TwinOverrideDraft>({ ...EMPTY_DRAFT })
const itemTag = ref('')
/** 文档里已有、本页不编辑的覆写键（model / extents…） */
const foreignKeys = ref<string[]>([])
/**
 * 选中图元在 3D 里是什么。3D 属性不是对什么都生效：
 *  - symbol：五项都生效；
 *  - area / link：只有「在 3D 隐藏」生效（内核在区域 / 连线分支之前只认 twin3d.hidden）；
 *  - group：组合本身不投影（内核只展开子图元），全部不生效；
 *  - none：展示件 / 不投影，全部不生效。
 * 不给提示的话，用户会以为改了却"没效果"。
 */
const kind = ref<'symbol' | 'area' | 'link' | 'group' | 'none'>('none')
const editable = computed(() => kind.value === 'symbol' || kind.value === 'area' || kind.value === 'link')
const hiddenOnly = computed(() => kind.value === 'area' || kind.value === 'link')
const twin3dKey = (v: unknown): string => {
  try {
    return JSON.stringify(v ?? null)
  } catch {
    return ''
  }
}

function reload(): void {
  const id = selId.value
  const item = id && props.editor ? props.editor.getItem(id) : undefined
  itemTag.value = String(item?.tag ?? '')
  const prev = item?.twin3d
  Object.assign(draft, draftOf(prev))
  foreignKeys.value = foreignOverrideKeys(prev)
  const cls = item ? classifyTwin(item) : undefined
  kind.value = cls?.symbol
    ? 'symbol'
    : cls?.area
      ? 'area'
      : cls?.link
        ? 'link'
        : item?.type === 'group' ? 'group' : 'none'
}
watch([selId, () => props.editor, () => props.docKey], reload, { immediate: true })
// 不监听"外部改了 twin3d 就重载草稿"：内核的撤销 / 重做 / 导入都会清空选中（onUndo 末尾
// setSelectItems([])），选中一变上面的 watch 就重载了；拖动 / 缩放替换图元对象但 twin3d 不变。
// 若将来内核改成撤销时保留选中，这里需要补"twin3d 指纹变化即重载"。

/**
 * 写回：先按**表单那部分**校验（宿主量程 + 内核形状），通过后与文档里已有的覆写合并——
 * UI 拥有的键以表单为准，`model` / `extents` 这类本页不编辑的键原样保留。
 * 然后自己 commitHistory（内核不替宿主记）。
 */
async function apply(): Promise<void> {
  const id = selId.value
  if (!id || !props.editor || !editable.value) return
  const ui = buildOverride(draft)
  const problems = validateOverride(ui)
  if (problems.length) {
    ElMessage.error(problems[0])
    reload() // 非法值不入档，回到已存值
    return
  }
  const prev = props.editor.getItem(id)?.twin3d
  const next = mergeTwinOverride(prev, draft)
  if (twin3dKey(next) === twin3dKey(prev)) return // 没有实际变化：不写、不记撤销步、不弹提示
  if (!props.editor.patchItem(id, { twin3d: next })) return
  await props.editor.commitHistory()
  ElMessage.success('3D 属性已更新')
  reload()
}
/** 路径 2：导入 .glb → 存本机资产库 → 立即挂到当前图元（下拉里出现 `glb:` 键） */
async function onGlbFile(ev: Event): Promise<void> {
  const input = ev.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = '' // 允许连续导入同一个文件
  if (!file || !props.editor || !selId.value || !editable.value) return
  importingGlb.value = true
  try {
    const asset: GlbAsset = await importGlbAsset(file)
    glbRev.value++
    draft.model = assetKey(asset.id)
    await apply()
    ElMessage.success(`已导入 ${asset.name}（${(asset.bytes / 1024).toFixed(0)} KB）并挂到本图元`)
  } catch (err) {
    ElMessage.error((err as Error).message || 'GLB 导入失败')
  } finally {
    importingGlb.value = false
  }
}

/** 「清空本图元 3D 覆写」= 删掉图元顶层的 twin3d（方案 E2 的复原入口，连 model / extents 一起删） */
async function resetOverride(): Promise<void> {
  const id = selId.value
  if (!id || !props.editor || !editable.value) return
  if (!props.editor.patchItem(id, { twin3d: undefined })) return
  await props.editor.commitHistory()
  ElMessage.success('已清空本图元 3D 覆写')
  reload()
}

const currentOverride = computed(() => buildOverride(draft))
const warnings = computed(() => overrideWarnings(currentOverride.value))

const ORIENTATIONS: Array<{ value: TwinOrientationDraft; label: string }> = [
  { value: 'inherit', label: '默认（随图元语义）' },
  { value: 'elevation', label: '立视 elevation（2D 高 = 3D 高）' },
  { value: 'plan', label: '俯视 plan（2D 高 = 进深）' },
  { value: 'inline', label: '管件 inline（骑在管线上）' },
]
</script>

<template>
  <aside class="twin-pane" data-testid="twin-pane-host">
    <!-- 高度与 2D 工具栏（.edit-body .el-header，45px）对齐；图标 18px 同款细线风格（自绘 SVG，不引图标包） -->
    <div class="tp-tabs">
      <button class="tp-tab" :class="{ on: tab === 'preview' }" data-testid="tp-tab-preview" @click="pickTab('preview')">
        <svg class="tp-ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 3 3 7.5v9L12 21l9-4.5v-9L12 3Z" /><path d="M3 7.5 12 12l9-4.5M12 12v9" />
        </svg>
        <span>3D 预览</span>
      </button>
      <button class="tp-tab" :class="{ on: tab === 'props' }" data-testid="tp-tab-props" @click="pickTab('props')">
        <svg class="tp-ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round">
          <path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" />
        </svg>
        <span>3D 属性</span>
      </button>
      <button class="tp-tab" :class="{ on: tab === 'design' }" data-testid="tp-tab-design" @click="pickTab('design')">
        <svg class="tp-ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 3 4 7v10l8 4 8-4V7l-8-4Z" /><path d="M4 7l8 4 8-4M12 11v10" /><path d="M8.5 5.2 16.5 9.5" />
        </svg>
        <span>模型设计</span>
      </button>
      <button class="tp-tab" :class="{ on: tab === 'report' }" data-testid="tp-tab-report" @click="pickTab('report')">
        <svg class="tp-ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
          <path d="M6 3h9l4 4v14H6z" /><path d="M15 3v4h4" /><path d="M9 12h6M9 16h6" />
        </svg>
        <span>投影报告</span>
        <span v-if="report.blocking" class="tp-badge" data-testid="tp-report-badge">{{ report.blocking }}</span>
      </button>
    </div>

    <!-- E3：实时 3D（未保存也即时刷新；文档由 EditView 去抖后推过来） -->
    <div v-show="tab === 'preview'" class="tp-stage" :data-demo-ticks="demoTicks">
      <MtTwinViewer
        ref="viewerRef"
        :key="'spec-rev-' + modelsRev"
        :doc="doc"
        :doc-key="docKey"
        :classify="classifyTwin"
        :kpis="kpis"
        :draggable="placing"
        title="编辑预览"
        @select="onViewerSelect"
        @transform="onTransform"
      />
      <label class="tp-demo">
        <input v-model="demo" type="checkbox" data-testid="tp-demo" />
        演示数据
      </label>
      <label class="tp-placing" data-testid="tp-placing-row" title="按住设备沿地面拖动改位置；Shift + 拖动按 15° 转朝向">
        <input v-model="placing" type="checkbox" data-testid="tp-placing" />
        3D 摆位
      </label>
      <div v-if="!demo" class="tp-note">演示数据已关闭：设备显示离线。勾选「演示数据」看运行 / 流动 / 液位。</div>
    </div>

    <!-- E2：3D 属性（只给 3D 侧的东西；尺寸在 2D 的框上改） -->
    <div v-if="tab === 'props'" class="tp-props" data-testid="tp-props">
      <div v-if="!selId" class="tp-empty">在画布上选中**一个**图元后再改 3D 属性（多选 / 未选不显示）。</div>
      <div v-else-if="kind === 'group'" class="tp-empty" data-testid="tp-props-ineffective">
        组合：3D 属性对组合本身不生效（3D 只投影组合里的设备）。请进入组合、选单个设备再改。
      </div>
      <div v-else-if="kind === 'none'" class="tp-empty" data-testid="tp-props-ineffective">
        这个图元不进 3D（展示件 / 未投影），3D 属性不会生效。
      </div>
      <template v-else>
        <div class="tp-head">
          <span class="tp-id">{{ selId }}</span>
          <span class="tp-tag">{{ itemTag }}</span>
        </div>
        <div v-if="hiddenOnly" class="tp-warn">区域 / 连线只支持「在 3D 隐藏」，其余 3D 属性对它不生效。</div>
        <label class="tp-row">
          <span class="tp-label">铭牌文字</span>
          <el-input v-model="draft.label" size="small" placeholder="缺省用位号 / tag" data-testid="tp-label" :disabled="hiddenOnly" @change="apply" />
        </label>
        <div class="tp-model-block">
          <label class="tp-row">
            <span class="tp-label">3D 模型</span>
            <el-select
              v-model="draft.model"
              size="small"
              class="tp-control"
              data-testid="tp-model"
              :disabled="hiddenOnly"
              filterable
              fit-input-width
              @change="apply"
            >
              <el-option value="inherit" label="默认（跟随图元语义）" />
              <el-option-group v-for="g in modelGroups" :key="g.label" :label="g.label">
                <el-option v-for="o in g.options" :key="o.key" :value="o.key" :label="o.label">
                  <span class="tp-model-opt">{{ o.label }}</span>
                  <span class="tp-model-hint">{{ o.hint }}</span>
                </el-option>
              </el-option-group>
            </el-select>
          </label>
          <div v-if="draft.model !== 'inherit'" class="tp-note" data-testid="tp-model-current">
            本台改用「{{ modelKeyLabel(draft.model) }}」——只影响这一个图元实例；选「默认」即恢复。
          </div>
          <div class="tp-row tp-glb-row">
            <el-button size="small" :loading="importingGlb" data-testid="tp-glb-import" :disabled="hiddenOnly" @click="glbInput?.click()">
              导入 GLB 模型…
            </el-button>
            <input ref="glbInput" type="file" accept=".glb,model/gltf-binary" hidden @change="onGlbFile" />
            <span class="tp-glb-saved" v-if="modelGroups[0]?.label === '我导入的 GLB'">{{ modelGroups[0].options.length }} 个已导入</span>
          </div>
          <div class="tp-note">
            GLB 只带形状，不带转动/灯色；资产存在本机浏览器（换机器或清缓存后需重新导入）。
            从照片重建（img2threejs）或 Sculta 建模导出的 .glb，也从这里导入。
          </div>
        </div>
        <label class="tp-row">
          <span class="tp-label">朝向</span>
          <el-select v-model="draft.orientation" size="small" class="tp-control" data-testid="tp-orientation" :disabled="hiddenOnly" @change="apply">
            <el-option v-for="o in ORIENTATIONS" :key="o.value" :label="o.label" :value="o.value" />
          </el-select>
        </label>
        <label class="tp-row">
          <span class="tp-label">附加偏航（°）</span>
          <el-input v-model.number="draft.yawDeg" type="number" size="small" :min="-YAW_LIMIT_DEG" :max="YAW_LIMIT_DEG" data-testid="tp-yaw" :disabled="hiddenOnly" @change="apply" />
        </label>
        <div class="tp-row tp-offset">
          <span class="tp-label">平移（m）</span>
          <el-input v-model.number="draft.offsetX" type="number" size="small" step="0.1" :min="-OFFSET_LIMIT_M" :max="OFFSET_LIMIT_M" title="x 向右" :disabled="hiddenOnly" @change="apply" />
          <el-input v-model.number="draft.offsetZ" type="number" size="small" step="0.1" :min="-OFFSET_LIMIT_M" :max="OFFSET_LIMIT_M" title="z 沿画面向下" :disabled="hiddenOnly" @change="apply" />
        </div>
        <label class="tp-row">
          <span class="tp-label">在 3D 隐藏</span>
          <el-switch v-model="draft.hidden" size="small" data-testid="tp-hidden" @change="apply" />
        </label>
        <div v-for="w in warnings" :key="w" class="tp-warn">{{ w }}</div>
        <div v-if="foreignKeys.length" class="tp-note" data-testid="tp-foreign-keys">
          此图元另有本页不编辑的覆写：{{ foreignKeys.join(' /') }}——改上面的项不会动它们；「清空」会把它们一起删掉。
        </div>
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

    <!-- P3：模型设计（页签内的容器，不用模态抽屉——抽屉会盖住整页，"切页签"才是正确的心智模型） -->
    <div v-show="tab === 'design'" class="tp-design">
      <TwinModelDesigner
        :doc="doc"
        :selection="selection"
        :editor="editor"
        :active="tab === 'design'"
        @saved="onSpecSaved"
      />
    </div>
  </aside></template>

<style scoped>
.twin-pane {
  /* 宽度由 EditView 的 paneStyle（flex-basis 比例）决定；这里只兜底 */
  flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column;
  border-left: 1px solid var(--el-border-color-light); background: var(--el-bg-color);
  min-height: 0;
}
/* 与 2D 工具栏（.edit-body .el-header 实测 45px）逐字对齐：同高、同底色、同分界线。
   两者并排时上边缘必须齐平，否则一串 45px 的图标条旁边挂个 37px 的标签条很难看。 */
.tp-tabs {
  box-sizing: border-box;
  display: flex; align-items: center; gap: 2px;
  height: 45px; padding: 0 8px; flex: 0 0 45px;
  background: var(--el-bg-color);
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.tp-tab {
  display: inline-flex; align-items: center; gap: 5px; height: 28px;
  border: none; background: transparent; color: var(--el-text-color-secondary);
  font-size: 12px; padding: 0 8px; border-radius: 4px; cursor: pointer;
}
.tp-ico { flex: 0 0 auto; }
.tp-tab:hover { background: var(--el-fill-color); color: var(--el-text-color-primary); }
.tp-tab.on { background: var(--el-color-primary-light-9); color: var(--el-color-primary); }
.tp-badge {
  display: inline-block; margin-left: 2px; min-width: 15px; padding: 0 4px;
  border-radius: 8px; background: var(--el-color-warning); color: #fff; font-size: 10px;
}
.tp-stage { position: relative; flex: 1; min-height: 0; }
.tp-design { flex: 1 1 auto; min-height: 0; overflow: hidden; display: flex; }
.tp-design > * { flex: 1 1 auto; min-width: 0; }
.tp-demo {
  position: absolute; left: 10px; bottom: 10px; z-index: 30;
  display: inline-flex; gap: 4px; align-items: center;
  color: #cfe0f0; font-size: 11px; background: rgba(10, 16, 24, 0.72);
  padding: 3px 8px; border-radius: 4px;
}
/* 摆位开关：贴右下——左下已被内核的图例 / 导航条与本页的「演示数据」占满（内核 R49 就是为避让改到左下的）。
   右上是 KPI 条，只有右下角空着。 */
.tp-placing {
  position: absolute; right: 10px; bottom: 10px; z-index: 30;
  display: inline-flex; gap: 4px; align-items: center;
  color: #cfe0f0; font-size: 11px; background: rgba(10, 16, 24, 0.72);
  padding: 3px 8px; border-radius: 4px; cursor: pointer;
}
.tp-note { color: var(--el-text-color-secondary); font-size: 11px; padding: 6px 10px; }
.tp-note:last-of-type { padding-bottom: 2px; }
.tp-props, .tp-report { flex: 1; overflow: auto; padding: 10px; }
.tp-empty { color: var(--el-text-color-secondary); font-size: 12px; padding: 8px 2px; line-height: 1.6; }
.tp-head { display: flex; gap: 8px; align-items: baseline; margin-bottom: 8px; }
.tp-id { font-family: monospace; font-weight: 600; }
.tp-tag { color: var(--el-text-color-secondary); font-size: 11px; font-family: monospace; }
.tp-model-block { border-top: 1px dashed var(--el-border-color-lighter); margin-top: 6px; padding-top: 8px; }
.tp-model-opt { float: left; }
.tp-model-hint { float: right; color: var(--el-text-color-secondary); font-size: 11px; }
.tp-glb-row { gap: 8px; }
.tp-glb-saved { font-size: 11px; color: var(--el-text-color-secondary); }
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
