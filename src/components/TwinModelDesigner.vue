<script setup lang="ts">
/**
 * 模型设计器抽屉（2026-12-08 方案 §4，P3）：「模型设计」平级页签的实体。
 *
 * 三段式：我的模型（管理）/ 部件树 + 参数 / 实时 3D 预览。
 * - 预览用「单图元合成文档 + MtTwinViewer」，模型由 `modelBuilder` 直接返回当前草稿的 spec，
 *   inline 件的底管与法兰由编译器自动补（不需要另加示意管线就能看见锚点）；
 * - 保存 = 落本机 + 注册 `spec:<id>` + +modelsRev（既有场景重建）+ **自动挂到当前单选图元**；
 * - 朝向不一致时提示并自动写 `twin3d.orientation`（用户取消则只挂模型，不拒绝）；
 * - 撤销边界：spec 编辑不进编辑器撤销栈（它是资产，不是画面文档）。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { MtTwinViewer, twinExtentsOf } from '@iotgit/hmi-core/twin'
import type { TwinItem } from '@iotgit/hmi-core/twin'
import type { IDoneJson, IExportJson } from '@iotgit/hmi-core'
import { classifyTwin } from '../twin/classify'
import {
  copySpec, deleteSpec, exportSpecs, importSpecs, listSpecs, renameSpec, saveSpec, usedByInDoc,
} from '../twin/spec-store'
import { parseSpecBundle } from '../twin/spec-io'
import { registerSpecModel, specToBuilder, unregisterSpecModel } from '../twin/spec-models'
import { validateSpec } from '../twin/spec-validate'
import { SPEC_TEMPLATES, specFromTemplate } from '../twin/spec-templates'
import {
  newSpecId, specKey, SPEC_MATERIALS, type SpecBehavior, type SpecMaterial,
  type SpecOrientation, type SpecPart, type SpecPartSize, type SpecShape, type TwinModelSpec,
} from '../twin/spec-types'

interface EditorApi {
  getItem(id: string): IDoneJson | undefined
  patchItem(id: string, patch: Record<string, unknown>): boolean
  commitHistory(): Promise<void> | void
}

const props = defineProps<{
  doc: IExportJson
  selection: string[]
  editor: EditorApi | null
  /** 页签是否可见（v-show 常挂载）：只在可见时跑演示数据，隐藏时不空转 */
  active?: boolean
}>()
const emit = defineEmits<{
  /** 保存并挂载完成（TwinPane 据此刷新模型下拉 / 3D 属性草稿） */
  saved: [key: string]
}>()

/** 挂载目标：编辑器当前单选的那一台（未选 / 多选 = 不挂，只存模型） */
const targetId = computed<string | null>(() => (props.selection.length === 1 ? props.selection[0]! : null))

// ── 草稿与列表 ──────────────────────────────────────────────────────────────
function blankSpec(): TwinModelSpec {
  return {
    version: 1,
    id: newSpecId('model'),
    name: '新建模型',
    orientation: 'elevation',
    ref: { w: 0.6, h: 0.6, d: 0.6 },
    parts: [{ id: 'body', shape: 'box', size: [0.3, 0.3, 0.3], pos: [0, 0.15, 0], mat: 'steel' }],
    behaviors: [],
  }
}

const draft = ref<TwinModelSpec>(blankSpec())
const specs = ref<TwinModelSpec[]>([])
const selectedPartId = ref<string | null>(null)
const saving = ref(false)

const cloneSpec = (s: TwinModelSpec): TwinModelSpec => JSON.parse(JSON.stringify(s)) as TwinModelSpec

function refreshSpecs(): void {
  specs.value = listSpecs()
}

function loadSpec(spec: TwinModelSpec): void {
  draft.value = cloneSpec(spec)
  selectedPartId.value = draft.value.parts[0]?.id ?? null
}

function startNew(template?: (typeof SPEC_TEMPLATES)[number]): void {
  const spec = template ? specFromTemplate(template, newSpecId(template.name)) : blankSpec()
  draft.value = spec
  selectedPartId.value = spec.parts[0]?.id ?? null
  ElMessage.info(template ? `已用模板「${template.name}」新建，改完点保存` : '已新建空白模型')
}

// 容器常挂载（TwinPane 用 v-show）：挂载即备好列表与草稿
onMounted(() => {
  refreshSpecs()
  if (!specs.value.length) startNew()
  else loadSpec(specs.value[0]!)
})

// ── 部件树与参数 ────────────────────────────────────────────────────────────
interface TreeRow {
  part: SpecPart
  depth: number
}

const treeRows = computed<TreeRow[]>(() => {
  const byParent = new Map<string, SpecPart[]>()
  for (const p of draft.value.parts) {
    const k = p.parent ?? ''
    const arr = byParent.get(k) ?? []
    arr.push(p)
    byParent.set(k, arr)
  }
  const out: TreeRow[] = []
  const seen = new Set<string>()
  const walk = (parent: string, depth: number): void => {
    for (const p of byParent.get(parent) ?? []) {
      if (seen.has(p.id)) continue // 环由校验拦住；这里防御死循环
      seen.add(p.id)
      out.push({ part: p, depth })
      walk(p.id, depth + 1)
    }
  }
  walk('', 0)
  for (const p of draft.value.parts) if (!seen.has(p.id)) out.push({ part: p, depth: 0 })
  return out
})

const selectedPart = computed<SpecPart | null>(
  () => draft.value.parts.find((p) => p.id === selectedPartId.value) ?? null,
)

const SHAPE_LABEL: Record<SpecShape, string> = {
  box: '方块', cylinder: '圆柱', sphere: '球', cone: '圆锥/锥台', torus: '圆环', pipe: '管段', flange: '法兰',
}
const MATERIAL_LABEL: Record<SpecMaterial, string> = {
  steel: '钢', steelDark: '深钢', paint: '漆面', paintDark: '深漆', motor: '电机',
  concrete: '混凝土', concreteLight: '浅混凝土', rubber: '橡胶', yellow: '黄色警示', copper: '铜', shell: '罐体壳',
}
const SHAPES = Object.keys(SHAPE_LABEL) as SpecShape[]

function addPart(shape: SpecShape): void {
  const ref = draft.value.ref
  const m = Math.min(ref.w, ref.d) || 0.4
  let n = 1
  while (draft.value.parts.some((p) => p.id === `${shape}-${n}`)) n += 1
  const base = { id: `${shape}-${n}`, shape, pos: [0, ref.h * 0.5, 0] as [number, number, number], mat: 'steel' as SpecMaterial }
  let size: SpecPartSize | [number, number, number]
  switch (shape) {
    case 'box': size = [ref.w * 0.3, ref.h * 0.2, ref.d * 0.3]; break
    case 'cylinder': size = { r: m * 0.12, h: ref.h * 0.3 }; break
    case 'sphere': size = { r: m * 0.12 }; break
    case 'cone': size = { r0: m * 0.14, r1: 0.02, h: ref.h * 0.25 }; break
    case 'torus': size = { R: m * 0.15, r: m * 0.02 }; break
    case 'pipe': size = { r: m * 0.08, h: ref.h * 0.4, axis: 'x' }; break
    case 'flange': size = { r: m * 0.15, axis: 'x' }; break
  }
  draft.value.parts.push({ ...base, size } as SpecPart)
  selectedPartId.value = base.id
}

function deletePart(id: string): void {
  draft.value.parts = draft.value.parts.filter((p) => p.id !== id)
  for (const p of draft.value.parts) if (p.parent === id) p.parent = undefined
  if (draft.value.behaviors) draft.value.behaviors = draft.value.behaviors.filter((b) => b.part !== id)
  if (selectedPartId.value === id) selectedPartId.value = draft.value.parts[0]?.id ?? null
}

function descendantIds(id: string): Set<string> {
  const out = new Set<string>()
  let added = true
  while (added) {
    added = false
    for (const p of draft.value.parts) {
      if (p.parent && (p.parent === id || out.has(p.parent)) && !out.has(p.id)) {
        out.add(p.id)
        added = true
      }
    }
  }
  return out
}

const parentOptions = computed(() => {
  const banned = selectedPart.value ? descendantIds(selectedPart.value.id) : new Set<string>()
  if (selectedPart.value) banned.add(selectedPart.value.id)
  return draft.value.parts.filter((p) => !banned.has(p.id))
})

function renamePartId(part: SpecPart, next: string): void {
  const id = next.trim()
  if (!id || id === part.id) return
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
    ElMessage.warning('部件 id 只能用小写字母/数字/连字符')
    return
  }
  if (draft.value.parts.some((p) => p.id === id)) {
    ElMessage.warning(`部件 id「${id}」已存在`)
    return
  }
  const old = part.id
  part.id = id
  for (const p of draft.value.parts) if (p.parent === old) p.parent = id
  for (const b of draft.value.behaviors ?? []) if (b.part === old) b.part = id
  if (selectedPartId.value === old) selectedPartId.value = id
}

// size 编辑：box 是三元组，其余是对象
const isBox = (p: SpecPart): boolean => Array.isArray(p.size)
const boxDim = (p: SpecPart, i: number): number => (Array.isArray(p.size) ? Number(p.size[i] ?? 0) : 0)
function setBoxDim(p: SpecPart, i: number, v: number | undefined): void {
  if (!Array.isArray(p.size)) return
  p.size[i] = Number(v) || 0
}
const objSize = (p: SpecPart): SpecPartSize => (Array.isArray(p.size) ? {} : p.size)
function setObjNum(p: SpecPart, key: keyof SpecPartSize, v: number | undefined): void {
  if (Array.isArray(p.size)) return
  ;(p.size as Record<string, unknown>)[key] = Number(v) || 0
}
function setAxis(p: SpecPart, v: 'x' | 'y' | 'z'): void {
  if (Array.isArray(p.size)) return
  p.size.axis = v
}
const axisShapes: SpecShape[] = ['cylinder', 'pipe', 'flange']

function setVec(p: SpecPart, key: 'pos' | 'rot', i: number, v: number | undefined): void {
  const cur = p[key] ?? (key === 'rot' ? [0, 0, 0] : ([0, 0, 0] as [number, number, number]))
  const next = [...cur] as [number, number, number]
  next[i] = Number(v) || 0
  p[key] = next
}

// ── 行为 ────────────────────────────────────────────────────────────────────
const BEHAVIOR_LABEL: Record<SpecBehavior['type'], string> = {
  'state-rotate': '开合转', 'state-slide': '滑块', lamp: '状态灯', 'level-fill': '液位填充',
}

const selectedBehaviors = computed<SpecBehavior[]>(
  () => (draft.value.behaviors ?? []).filter((b) => b.part === selectedPartId.value),
)

function addBehavior(type: SpecBehavior['type']): void {
  const part = selectedPartId.value
  if (!part) return
  const b: SpecBehavior = type === 'lamp'
    ? { part, type, colorOn: '#34c47a', colorOff: '#9aa3ad' }
    : type === 'level-fill'
      ? { part, type, range: [0, 100] }
      : { part, type, axis: 'y', closed: 0, open: 0.1, ease: 0.15 }
  draft.value.behaviors = [...(draft.value.behaviors ?? []), b]
}

function removeBehavior(b: SpecBehavior): void {
  draft.value.behaviors = (draft.value.behaviors ?? []).filter((x) => x !== b)
}

function setBehaviorNum(b: SpecBehavior, key: 'closed' | 'open' | 'ease', v: number | undefined): void {
  if (b.type === 'state-rotate' || b.type === 'state-slide') b[key] = Number(v) || 0
}

// ── 校验（实时） ────────────────────────────────────────────────────────────
const validation = computed(() => validateSpec(draft.value, specs.value.filter((s) => s.id !== draft.value.id)))
const canSave = computed(() => validation.value.errors.length === 0 && !!draft.value.name.trim())

// ── 预览：单图元合成文档 + 当前草稿的构造器 ─────────────────────────────────
const PREVIEW_ID = '__spec_designer_preview'
const PW = 640
const PH = 400
const pvRef = ref<InstanceType<typeof MtTwinViewer>>()
const previewRev = ref(0)
let revTimer: ReturnType<typeof setTimeout> | undefined
/** 只盯会影响形状的字段（改名不重建预览） */
watch(
  () => [draft.value.parts, draft.value.ref, draft.value.orientation, draft.value.behaviors, draft.value.anchor],
  () => {
    if (revTimer) clearTimeout(revTimer)
    revTimer = setTimeout(() => { previewRev.value += 1 }, 250)
  },
  { deep: true },
)

const editorItem = computed<IDoneJson | null>(() => {
  const id = props.selection.length === 1 ? props.selection[0] : null
  return (id ? props.editor?.getItem(id) : null) ?? null
})

/** 预览框尺寸：有单选图元就用它的 2D 尺寸（px），否则给一个适合当前朝向的默认框 */
const previewBox = computed<{ w: number; h: number }>(() => {
  const it = editorItem.value
  if (it?.binfo) {
    return { w: Math.round(Math.min(520, Math.max(60, it.binfo.width))), h: Math.round(Math.min(300, Math.max(40, it.binfo.height))) }
  }
  return draft.value.orientation === 'inline' ? { w: 380, h: 110 } : { w: 200, h: 200 }
})

const previewDoc = computed<IExportJson>(() => {
  void previewRev.value // 草稿变化 → 文档身份变化 → viewer 重建场景
  const { w, h } = previewBox.value
  const binds = [
    { id: 'bd-run', pel_id: PREVIEW_ID, bind_id: 'demo.run', bind_name: 'run', bind_attr: 'props.demo.run', bind_mapping: [], triggers: [] },
    { id: 'bd-level', pel_id: PREVIEW_ID, bind_id: 'demo.level', bind_name: 'level', bind_attr: 'props.demo.level', bind_mapping: [], triggers: [] },
  ]
  return {
    canvasCfg: {
      width: PW, height: PH, scale: 1, color: '#10151b', img: '',
      guide: false, adsorp: false, adsorp_diff: 3, transform_origin: { x: 0, y: 0 }, drag_offset: { x: 0, y: 0 },
    },
    gridCfg: { enabled: false, align: false, size: 10 },
    json: [{
      active: false, hide: false, lock: false, resize: true, rotate: true,
      id: PREVIEW_ID, title: 'spec 预览', type: 'svg', tag: 'spec-preview',
      binfo: { angle: 0, width: w, height: h, left: Math.round((PW - w) / 2), top: Math.round((PH - h) / 2) },
      common_animations: { val: '', delay: 'delay-0s', speed: 'slow', repeat: 'infinite' },
      events: [], ports: [], props: {}, binds,
    }],
    eventList: [], eventFlow: [],
  } as IExportJson
})

/** 预演：把当前草稿直接编译给 viewer（不看模型键，避免预览依赖注册表时序） */
const previewBuilder = (item: TwinItem) => (item.id === PREVIEW_ID ? specToBuilder(draft.value)(item) : null)

/** 预览专用的 classify：朝向/占地按草稿走，不依赖 2D 图元语义 */
const previewClassify = (it: IDoneJson) => {
  if (it.id !== PREVIEW_ID) return null
  return {
    symbol: {
      orientation: draft.value.orientation,
      extents: twinExtentsOf(draft.value.orientation === 'inline' ? 'fitting' : 'box'),
      binding: 'state' as const,
      roles: { run: 'props.demo.run', level: 'props.demo.level' },
    },
  }
}

let demoTimer: ReturnType<typeof setInterval> | undefined
function startDemo(): void {
  stopDemo()
  demoTimer = setInterval(() => {
    pvRef.value?.setPoint('demo.run', 1)
    pvRef.value?.setPoint('demo.level', 55)
  }, 400)
}
function stopDemo(): void {
  if (demoTimer) clearInterval(demoTimer)
  demoTimer = undefined
}

watch(() => props.active, (v) => { if (v) startDemo(); else stopDemo() }, { immediate: true })
onBeforeUnmount(() => {
  stopDemo()
  if (revTimer) clearTimeout(revTimer)
})

// ── 我的模型：管理操作 ──────────────────────────────────────────────────────
async function onRename(spec: TwinModelSpec): Promise<void> {
  try {
    const { value } = await ElMessageBox.prompt('新的模型名', '重命名', { inputValue: spec.name, inputValidator: (v) => !!v?.trim() || '不能为空' })
    const saved = renameSpec(spec.id, value)
    if (!saved) return
    registerSpecModel(saved)
    refreshSpecs()
    if (draft.value.id === saved.id) draft.value.name = saved.name
    emit('saved', specKey(saved.id))
    ElMessage.success('已重命名')
  } catch { /* 取消 */ }
}

async function onCopy(spec: TwinModelSpec): Promise<void> {
  const copy = copySpec(spec.id, newSpecId(spec.name))
  if (!copy) return
  registerSpecModel(copy)
  refreshSpecs()
  loadSpec(copy)
  emit('saved', specKey(copy.id))
  ElMessage.success(`已复制为「${copy.name}」`)
}

async function onDelete(spec: TwinModelSpec): Promise<void> {
  const users = usedByInDoc(props.doc, specKey(spec.id))
  const tip = users.length
    ? `当前画面有 ${users.length} 个图元在用它（${users.join('、')}），删除后它们会落回通用盒子。`
    : '当前画面没有图元在用它（跨画面不检查）。'
  try {
    await ElMessageBox.confirm(`${tip}\n\n仍要删除「${spec.name}」吗？`, '删除模型', { type: 'warning', confirmButtonText: '删除' })
  } catch { return }
  deleteSpec(spec.id)
  unregisterSpecModel(spec.id)
  refreshSpecs()
  if (draft.value.id === spec.id) {
    if (specs.value.length) loadSpec(specs.value[0]!)
    else startNew()
  }
  emit('saved', specKey(spec.id))
  ElMessage.success('已删除')
}

function onExport(spec: TwinModelSpec): void {
  const text = exportSpecs([spec.id])
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  a.download = `${spec.id}.twin-model.json`
  a.click()
  URL.revokeObjectURL(a.href)
  ElMessage.success('已导出 JSON（本机文件）')
}

const importInput = ref<HTMLInputElement>()
/** 导入：合法件入库并注册；坏件跳过并回报第一条原因（不整包失败） */
async function onImportFile(ev: Event): Promise<void> {
  const input = ev.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  const r = parseSpecBundle(await file.text())
  if (!r.specs.length) {
    ElMessage.error(r.errors[0] ?? '文件里没有可导入的模型')
    return
  }
  const used = new Set(listSpecs().map((s) => s.id))
  const prepared = r.specs.map((s) => (used.has(s.id) ? { ...s, id: newSpecId(s.name) } : s))
  const saved = importSpecs({ specs: prepared })
  for (const s of saved) registerSpecModel(s)
  refreshSpecs()
  if (saved[0]) loadSpec(saved[0])
  if (saved[0]) emit('saved', specKey(saved[0].id))
  ElMessage.success(
    `已导入 ${saved.length} 个模型（同 id 的自动换新 id）` +
    (r.errors.length ? `；跳过 ${r.errors.length} 条：${r.errors[0]}` : ''),
  )
}

function onUsage(spec: TwinModelSpec): void {
  const users = usedByInDoc(props.doc, specKey(spec.id))
  ElMessageBox.alert(
    users.length ? `当前画面：${users.join('、')}（跨画面不检查）` : '当前画面没有图元在用它（跨画面不检查）',
    `谁在用「${spec.name}」`,
  ).catch(() => {})
}

// ── 保存并挂到当前图元 ──────────────────────────────────────────────────────
const orientationLabel: Record<SpecOrientation, string> = {
  elevation: '立视 elevation', plan: '俯视 plan', inline: '管件 inline',
}

function effectiveOrientation(item: IDoneJson): SpecOrientation {
  const override = (item.twin3d as { orientation?: SpecOrientation } | undefined)?.orientation
  return override ?? classifyTwin(item)?.symbol?.orientation ?? 'elevation'
}

async function attach(spec: TwinModelSpec): Promise<void> {
  const id = props.selection.length === 1 ? props.selection[0] : null
  const item = id ? props.editor?.getItem(id) : null
  if (!id || !props.editor || !item) {
    ElMessage.info('模型已保存。选中一个设备后再保存（或到「3D 属性」里选模型键）即可挂上')
    return
  }
  if (!classifyTwin(item)?.symbol) {
    ElMessage.warning(`模型已保存；当前选中的「${id}」不是设备类图元，未挂载`)
    return
  }
  const twin3d = { ...(item.twin3d ?? {}) } as Record<string, unknown>
  twin3d.model = specKey(spec.id)
  let orientNote = ''
  if (effectiveOrientation(item) !== spec.orientation) {
    try {
      await ElMessageBox.confirm(
        `该图元当前朝向是「${orientationLabel[effectiveOrientation(item)]}」，这个模型按「${orientationLabel[spec.orientation]}」搭建。\n\n` +
        '是否把该图元的朝向改成本模型的朝向？（取消 = 只换模型，3D 里可能比例不对）',
        '朝向不一致',
        { confirmButtonText: '改朝向', cancelButtonText: '只换模型', type: 'warning' },
      )
      twin3d.orientation = spec.orientation
      orientNote = `，并把朝向改为 ${orientationLabel[spec.orientation]}`
    } catch { /* 只换模型 */ }
  }
  if (!props.editor.patchItem(id, { twin3d })) return
  await props.editor.commitHistory()
  ElMessage.success(`已挂到 ${id}${orientNote}`)
}

async function save(): Promise<void> {
  if (!canSave.value) {
    ElMessage.error(validation.value.errors[0] ?? '请先修正校验错误')
    return
  }
  saving.value = true
  try {
    const saved = saveSpec(draft.value)
    draft.value.updatedAt = saved.updatedAt
    registerSpecModel(saved)
    refreshSpecs()
    ElMessage.success(`已保存「${saved.name}」（模型键 ${specKey(saved.id)}）`)
    await attach(saved)
    // 挂载完成后再通知：3D 属性草稿要读到刚写进图元的 model 键
    emit('saved', specKey(saved.id))
  } catch (err) {
    ElMessage.error((err as Error).message || '保存失败')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="tmd" data-testid="tmd-root">
    <header class="tmd-head">
      <div class="tmd-title">
        <b>模型设计</b>
        <span class="tmd-sub">造参数化 3D 模型（形状 + 行为）；保存后自动挂到选中的设备</span>
      </div>
      <div class="tmd-head-actions">
        <el-button size="small" data-testid="tmd-import" @click="importInput?.click()">导入</el-button>
        <input ref="importInput" type="file" accept=".json,application/json" hidden @change="onImportFile" />
        <el-dropdown trigger="click" @command="(k: string) => startNew(SPEC_TEMPLATES.find((t) => t.key === k))">
          <el-button size="small" type="primary" plain data-testid="tmd-new">+ 新建 ▾</el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="" data-testid="tmd-new-blank">空白模型</el-dropdown-item>
              <el-dropdown-item
                v-for="t in SPEC_TEMPLATES" :key="t.key" :command="t.key" :data-testid="'tmd-new-' + t.key"
                divided
              >{{ t.name }} —— {{ t.hint }}</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </div>
    </header>

    <!-- 挂载目标：显式写清"这一台是谁"，未选设备时明说不会挂到任何图元 -->
    <div class="tmd-target" :class="{ unattached: !targetId }" data-testid="tmd-target">
      <template v-if="targetId">
        <span class="tmd-dot ok" />保存后挂到：<b>{{ targetId }}</b>
      </template>
      <template v-else>
        <span class="tmd-dot warn" />未选中设备：保存只进「我的模型」，<b>不会挂到任何图元</b>——在左侧 2D 里点一台设备即可挂上
      </template>
    </div>

    <!-- 我的模型：横向条（省纵向空间，预览列能拿满高度） -->
    <section class="tmd-mine">
      <div class="tmd-sec-title">我的模型 <span class="tmd-meta">本机 · {{ specs.length }}</span></div>
      <ul class="tmd-mine-list">
        <li
          v-for="s in specs" :key="s.id" class="tmd-mine-item"
          :class="{ on: s.id === draft.id }" :data-testid="'tmd-spec-' + s.id"
          @click="loadSpec(s)"
        >
          <div class="tmd-mine-name">{{ s.name }}<span class="tmd-mine-meta">{{ s.parts.length }} 件</span></div>
          <div class="tmd-mine-ops" @click.stop>
            <button class="tmd-mini" data-testid="tmd-rename" @click="onRename(s)">重命名</button>
            <button class="tmd-mini" data-testid="tmd-copy" @click="onCopy(s)">复制</button>
            <button class="tmd-mini" data-testid="tmd-usage" @click="onUsage(s)">谁在用</button>
            <button class="tmd-mini" data-testid="tmd-export" @click="onExport(s)">导出</button>
            <button class="tmd-mini danger" data-testid="tmd-delete" @click="onDelete(s)">删除</button>
          </div>
        </li>
        <li v-if="!specs.length" class="tmd-mine-empty">还没有自建模型——用右上「+ 新建」开始</li>
      </ul>
    </section>

    <!-- 模型级设置（当前正在编辑的那个模型）：单独一条，不占左右两栏的宽度 -->
    <div class="tmd-modelbar">
      <label>模型名</label>
      <el-input v-model="draft.name" size="small" class="tmd-name-input" data-testid="tmd-name" />
      <label>朝向</label>
      <el-select v-model="draft.orientation" size="small" class="tmd-orient" data-testid="tmd-orientation">
        <el-option value="elevation" label="立视 elevation" />
        <el-option value="plan" label="俯视 plan" />
        <el-option value="inline" label="管件 inline" />
      </el-select>
      <label>参考尺寸</label>
      <el-input-number :model-value="draft.ref.w" :step="0.05" :min="0.01" size="small" controls-position="right" data-testid="tmd-ref-w" @update:model-value="(v: number | undefined) => (draft.ref.w = v ?? 0)" />
      <el-input-number :model-value="draft.ref.h" :step="0.05" :min="0.01" size="small" controls-position="right" data-testid="tmd-ref-h" @update:model-value="(v: number | undefined) => (draft.ref.h = v ?? 0)" />
      <el-input-number :model-value="draft.ref.d" :step="0.05" :min="0.01" size="small" controls-position="right" data-testid="tmd-ref-d" @update:model-value="(v: number | undefined) => (draft.ref.d = v ?? 0)" />
      <span class="tmd-meta">（w · h · d，米）</span>
    </div>

    <div class="tmd-body">
      <!-- 左块：部件树 + 选中部件参数（上下排，共用一个滚动区） -->
      <section class="tmd-col tmd-left">
        <div class="tmd-card">
          <div class="tmd-sec-title">部件树 <span class="tmd-meta">{{ draft.parts.length }} 件</span></div>
          <ul class="tmd-tree-list">
            <li
              v-for="row in treeRows" :key="row.part.id" class="tmd-tree-item"
              :class="{ on: row.part.id === selectedPartId }" :style="{ paddingLeft: 6 + row.depth * 14 + 'px' }"
              :data-testid="'tmd-part-' + row.part.id" @click="selectedPartId = row.part.id"
            >
              <span class="tmd-shape">{{ SHAPE_LABEL[row.part.shape] }}</span>
              <span class="tmd-part-id">{{ row.part.id }}</span>
              <button class="tmd-mini danger" data-testid="tmd-part-del" @click.stop="deletePart(row.part.id)">×</button>
            </li>
          </ul>
          <div class="tmd-add">
            <button v-for="sh in SHAPES" :key="sh" class="tmd-add-btn" :data-testid="'tmd-add-' + sh" @click="addPart(sh)">+ {{ SHAPE_LABEL[sh] }}</button>
          </div>
        </div>

        <div class="tmd-card tmd-card-grow">
          <template v-if="selectedPart">
            <div class="tmd-sec-title">部件「{{ selectedPart.id }}」</div>
            <div class="tmd-field-row">
              <label>id</label>
              <el-input :model-value="selectedPart.id" size="small" data-testid="tmd-part-id" @change="(v: string) => renamePartId(selectedPart!, v)" />
            </div>
            <div class="tmd-field-row">
              <label>材质</label>
              <el-select :model-value="selectedPart.mat" size="small" data-testid="tmd-part-mat" @update:model-value="(v: SpecMaterial) => (selectedPart!.mat = v)">
                <el-option v-for="m in SPEC_MATERIALS" :key="m" :value="m" :label="MATERIAL_LABEL[m]" />
              </el-select>
            </div>
            <div class="tmd-field-row">
              <label>父件</label>
              <el-select
                :model-value="selectedPart.parent ?? ''" size="small" clearable placeholder="（根）" data-testid="tmd-part-parent"
                @update:model-value="(v: string) => (selectedPart!.parent = v || undefined)"
              >
                <el-option v-for="p in parentOptions" :key="p.id" :value="p.id" :label="p.id" />
              </el-select>
            </div>

            <template v-if="isBox(selectedPart)">
              <div class="tmd-field-row">
                <label>尺寸 xyz</label>
                <el-input-number v-for="i in [0, 1, 2]" :key="i" :model-value="boxDim(selectedPart, i)" :step="0.02" :min="0.001" size="small" controls-position="right" :data-testid="'tmd-size-' + i" @update:model-value="(v: number | undefined) => setBoxDim(selectedPart!, i, v)" />
              </div>
            </template>
            <template v-else>
              <div class="tmd-field-row">
                <label>尺寸</label>
                <template v-if="['cylinder', 'pipe'].includes(selectedPart.shape)">
                  <span class="tmd-unit">r</span><el-input-number :model-value="objSize(selectedPart).r" :step="0.01" :min="0.001" size="small" controls-position="right" data-testid="tmd-size-r" @update:model-value="(v: number | undefined) => setObjNum(selectedPart!, 'r', v)" />
                  <span class="tmd-unit">h</span><el-input-number :model-value="objSize(selectedPart).h" :step="0.02" :min="0.001" size="small" controls-position="right" data-testid="tmd-size-h" @update:model-value="(v: number | undefined) => setObjNum(selectedPart!, 'h', v)" />
                </template>
                <span v-else-if="selectedPart.shape === 'cone'" class="tmd-inline">
                  <el-input-number :model-value="objSize(selectedPart).r0" :step="0.01" :min="0.001" size="small" controls-position="right" @update:model-value="(v: number | undefined) => setObjNum(selectedPart!, 'r0', v)" />
                  <el-input-number :model-value="objSize(selectedPart).r1" :step="0.01" :min="0.001" size="small" controls-position="right" @update:model-value="(v: number | undefined) => setObjNum(selectedPart!, 'r1', v)" />
                  <el-input-number :model-value="objSize(selectedPart).h" :step="0.02" :min="0.001" size="small" controls-position="right" @update:model-value="(v: number | undefined) => setObjNum(selectedPart!, 'h', v)" />
                </span>
                <span v-else-if="selectedPart.shape === 'torus'" class="tmd-inline">
                  <el-input-number :model-value="objSize(selectedPart).R" :step="0.01" :min="0.001" size="small" controls-position="right" @update:model-value="(v: number | undefined) => setObjNum(selectedPart!, 'R', v)" />
                  <el-input-number :model-value="objSize(selectedPart).r" :step="0.005" :min="0.001" size="small" controls-position="right" @update:model-value="(v: number | undefined) => setObjNum(selectedPart!, 'r', v)" />
                </span>
                <el-input-number v-else :model-value="objSize(selectedPart).r" :step="0.01" :min="0.001" size="small" controls-position="right" @update:model-value="(v: number | undefined) => setObjNum(selectedPart!, 'r', v)" />
              </div>
              <div v-if="axisShapes.includes(selectedPart.shape)" class="tmd-field-row">
                <label>轴向</label>
                <el-select :model-value="objSize(selectedPart).axis ?? 'y'" size="small" @update:model-value="(v: 'x' | 'y' | 'z') => setAxis(selectedPart!, v)">
                  <el-option value="x" label="x" /><el-option value="y" label="y" /><el-option value="z" label="z" />
                </el-select>
              </div>
            </template>

            <div class="tmd-field-row">
              <label>位置 xyz</label>
              <el-input-number v-for="i in [0, 1, 2]" :key="'pos' + i" :model-value="selectedPart.pos[i] ?? 0" :step="0.02" size="small" controls-position="right" @update:model-value="(v: number | undefined) => setVec(selectedPart!, 'pos', i, v)" />
            </div>
            <div class="tmd-field-row">
              <label>旋转 xyz</label>
              <el-input-number v-for="i in [0, 1, 2]" :key="'rot' + i" :model-value="(selectedPart.rot ?? [0, 0, 0])[i] ?? 0" :step="0.1" size="small" controls-position="right" @update:model-value="(v: number | undefined) => setVec(selectedPart!, 'rot', i, v)" />
            </div>

            <div class="tmd-sec-title">行为</div>
            <div v-for="(b, i) in selectedBehaviors" :key="i" class="tmd-behavior" data-testid="tmd-behavior">
              <div class="tmd-behavior-head">
                <b>{{ BEHAVIOR_LABEL[b.type] }}</b>
                <button class="tmd-mini danger" @click="removeBehavior(b)">移除</button>
              </div>
              <template v-if="b.type === 'state-rotate' || b.type === 'state-slide'">
                <div class="tmd-field-row">
                  <label>轴</label>
                  <el-select :model-value="b.axis" size="small" @update:model-value="(v: 'x' | 'y' | 'z') => (b.axis = v)">
                    <el-option value="x" label="x" /><el-option value="y" label="y" /><el-option value="z" label="z" />
                  </el-select>
                  <label>关</label><el-input-number :model-value="b.closed" :step="0.05" size="small" controls-position="right" @update:model-value="(v: number | undefined) => setBehaviorNum(b, 'closed', v)" />
                  <label>开</label><el-input-number :model-value="b.open" :step="0.05" size="small" controls-position="right" @update:model-value="(v: number | undefined) => setBehaviorNum(b, 'open', v)" />
                  <label>缓动</label><el-input-number :model-value="b.ease ?? 0.15" :step="0.05" :min="0.01" :max="0.9" size="small" controls-position="right" @update:model-value="(v: number | undefined) => setBehaviorNum(b, 'ease', v)" />
                </div>
              </template>
              <template v-else-if="b.type === 'lamp'">
                <div class="tmd-field-row">
                  <label>运行色</label>
                  <el-input v-model="b.colorOn" size="small" />
                  <label>停机色</label>
                  <el-input v-model="b.colorOff" size="small" />
                </div>
              </template>
              <template v-else>
                <div class="tmd-field-row">
                  <label>量程</label>
                  <el-input-number :model-value="b.range?.[0] ?? 0" size="small" controls-position="right" @update:model-value="(v: number | undefined) => (b.range = [v ?? 0, b.range?.[1] ?? 100])" />
                  <el-input-number :model-value="b.range?.[1] ?? 100" size="small" controls-position="right" @update:model-value="(v: number | undefined) => (b.range = [b.range?.[0] ?? 0, v ?? 100])" />
                </div>
              </template>
            </div>
            <el-dropdown trigger="click" @command="(t: SpecBehavior['type']) => addBehavior(t)">
              <el-button size="small" data-testid="tmd-add-behavior">+ 加行为 ▾</el-button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item v-for="(label, type) in BEHAVIOR_LABEL" :key="type" :command="type">{{ label }}</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </template>
          <div v-else class="tmd-empty">在上面部件树里点一件（或「+ 方块 / 圆柱…」加一件）</div>
        </div>
      </section>

      <!-- 右块：实时预览（拿剩余全部宽度） -->
      <section class="tmd-col tmd-preview">
        <div class="tmd-sec-title">实时预览 <span class="tmd-meta">按当前图元尺寸 · 演示数据驱动行为</span></div>
        <div class="tmd-stage" data-testid="tmd-preview">
          <!-- 只在「模型设计」页签激活时挂载：内核 viewer 的根固定打 data-testid="twin-view"，
               常挂载会在 DOM 里多出一个隐藏的同名节点（e2e 的 getByTestId 会撞 strict mode）；
               顺带避免两个 WebGL 场景同时跑。 -->
          <MtTwinViewer
            v-if="active"
            :key="'pv-' + previewRev"
            ref="pvRef"
            :doc="previewDoc"
            :classify="previewClassify"
            :model-builder="previewBuilder"
            hide-nav
            title="模型预览"
            @select="() => {}"
          />
          <div v-else class="tmd-stage-idle">切到本页签后渲染预览</div>
        </div>
      </section>
    </div>

    <footer class="tmd-foot">
      <div class="tmd-validation" data-testid="tmd-validation">
        <div v-for="e in validation.errors" :key="e" class="tmd-error">✕ {{ e }}</div>
        <div v-for="w in validation.warnings" :key="w" class="tmd-warning">! {{ w }}</div>
        <div v-if="canSave" class="tmd-ok">✓ 校验通过{{ validation.warnings.length ? '（有警告，可保存）' : '' }}</div>
      </div>
      <el-button type="primary" size="small" :disabled="!canSave" :loading="saving" data-testid="tmd-save" @click="save">
        {{ targetId ? '保存并挂到当前图元' : '保存（未选设备，只存模型）' }}
      </el-button>
    </footer>
  </div>
</template>

<style scoped>
.tmd { display: flex; flex-direction: column; height: 100%; min-height: 0; color: var(--el-text-color-primary); align-items: stretch; }
.tmd > * { flex: 0 0 auto; }
.tmd > .tmd-body { flex: 1 1 auto; }
.tmd-head { display: flex; align-items: center; gap: 12px; padding: 8px 12px; border-bottom: 1px solid var(--el-border-color-lighter); flex: 0 0 auto; }
/* 顶栏 / 目标条 / 我的模型 / 模型条 / 底栏 与两栏同宽居中（3D 独占满宽时否则会左右散开） */
.tmd-head, .tmd-target, .tmd-mine, .tmd-modelbar, .tmd-foot { width: 100%; max-width: 1100px; margin-inline: auto; box-sizing: border-box; }
.tmd-title { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.tmd-title b { font-size: 14px; }
.tmd-sub, .tmd-meta { font-size: 11px; color: var(--el-text-color-secondary); }
.tmd-head-actions { margin-left: auto; display: flex; gap: 6px; align-items: center; flex: 0 0 auto; }
.tmd-target { display: flex; align-items: center; gap: 5px; padding: 5px 12px; font-size: 12px; flex: 0 0 auto; border-bottom: 1px solid var(--el-border-color-lighter); color: var(--el-text-color-regular); }
.tmd-target b { font-family: var(--el-font-family, monospace); }
.tmd-target.unattached { color: var(--el-color-warning); background: var(--el-color-warning-light-9); }
.tmd-dot { width: 7px; height: 7px; border-radius: 4px; flex: 0 0 auto; }
.tmd-dot.ok { background: var(--el-color-success); }
.tmd-dot.warn { background: var(--el-color-warning); }

/* 我的模型：横向条 */
.tmd-mine { flex: 0 0 auto; padding: 6px 10px 4px; border-bottom: 1px solid var(--el-border-color-lighter); }
.tmd-mine-list { list-style: none; margin: 0; padding: 0 0 2px; display: flex; gap: 6px; overflow-x: auto; }
.tmd-mine-item { flex: 0 0 auto; padding: 3px 6px; border: 1px solid var(--el-border-color-lighter); border-radius: 5px; cursor: pointer; }
.tmd-mine-item:hover { border-color: var(--el-color-primary-light-5); }
.tmd-mine-item.on { border-color: var(--el-color-primary); background: var(--el-color-primary-light-9); }
.tmd-mine-name { font-size: 12px; font-weight: 600; display: flex; gap: 6px; align-items: baseline; white-space: nowrap; }
.tmd-mine-meta { font-weight: 400; font-size: 10px; color: var(--el-text-color-secondary); }
.tmd-mine-ops { display: flex; gap: 1px; margin-top: 2px; }

/* 模型级设置：一条横条（模型名 / 朝向 / 参考尺寸），不占两栏宽度 */
.tmd-modelbar { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding: 5px 10px; border-bottom: 1px solid var(--el-border-color-lighter); flex: 0 0 auto; }
.tmd-modelbar > label { font-size: 11px; color: var(--el-text-color-secondary); }
.tmd-modelbar :deep(.el-input-number) { width: 74px; }
.tmd-name-input { width: 150px; }
.tmd-orient { width: 140px; }

/* 两块：左（部件树 + 部件参数，上下排）｜ 右（实时预览）。
   左列 min(34%, 300px)：并排 677px 时左 230 / 预览 447（预览约左列 1.9 倍；之前左列固定 300 只剩 376）；
   整体 max-width 1100 居中——3D 独占满宽时不再把预览拉成 1459×661 的扁条（左 300 / 预览 800，接近 4:3）。 */
.tmd-body { flex: 1 1 auto; min-height: 0; display: grid; grid-template-columns: min(34%, 300px) minmax(0, 1fr); width: 100%; max-width: 1100px; margin-inline: auto; }
.tmd-col { min-height: 0; display: flex; flex-direction: column; }
.tmd-left { border-right: 1px solid var(--el-border-color-lighter); overflow: auto; padding: 8px 10px; gap: 8px; }
.tmd-preview { padding: 8px 10px; background: var(--el-fill-color-lighter); }
.tmd-card { display: flex; flex-direction: column; }
.tmd-card-grow { flex: 1 1 auto; }
.tmd-sec-title { font-size: 11px; font-weight: 600; color: var(--el-text-color-secondary); margin: 8px 0 5px; }
.tmd-sec-title:first-child { margin-top: 0; }
.tmd-mini { border: 0; background: transparent; color: var(--el-text-color-secondary); font-size: 11px; cursor: pointer; padding: 1px 3px; border-radius: 3px; }
.tmd-mini:hover { background: var(--el-fill-color-light); color: var(--el-text-color-primary); }
.tmd-mini.danger:hover { color: var(--el-color-danger); }
.tmd-mine-empty { font-size: 11px; color: var(--el-text-color-secondary); padding: 2px 0; }
.tmd-tree-list { list-style: none; margin: 0 0 6px; padding: 0; }
.tmd-tree-item { display: flex; align-items: center; gap: 5px; padding: 2px 5px; border-radius: 4px; cursor: pointer; font-size: 12px; }
.tmd-tree-item:hover { background: var(--el-fill-color-light); }
.tmd-tree-item.on { background: var(--el-color-primary-light-9); color: var(--el-color-primary); }
.tmd-shape { flex: 0 0 auto; color: var(--el-text-color-secondary); font-size: 10px; }
.tmd-part-id { flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; font-family: var(--el-font-family-mono, monospace); }
.tmd-add { display: flex; flex-wrap: wrap; gap: 3px; margin-bottom: 8px; }
.tmd-add-btn { font-size: 11px; padding: 2px 5px; border: 1px dashed var(--el-border-color); background: transparent; border-radius: 4px; cursor: pointer; color: var(--el-text-color-regular); }
.tmd-add-btn:hover { border-color: var(--el-color-primary); color: var(--el-color-primary); }
.tmd-field-row { display: flex; align-items: center; gap: 4px; margin: 5px 0; flex-wrap: wrap; }
.tmd-field-row > label { flex: 0 0 auto; width: 50px; font-size: 11px; color: var(--el-text-color-secondary); }
.tmd-unit { font-size: 11px; color: var(--el-text-color-secondary); }
.tmd-inline { display: flex; gap: 4px; }
.tmd-field-row :deep(.el-input-number) { width: 70px; }
.tmd-field-row :deep(.el-select) { flex: 1 1 auto; min-width: 84px; }
.tmd-stage { flex: 1 1 auto; min-height: 200px; position: relative; border-radius: 6px; overflow: hidden; }
.tmd-stage-idle { flex: 1 1 auto; display: flex; align-items: center; justify-content: center; font-size: 12px; color: var(--el-text-color-secondary); }
.tmd-behavior { border: 1px solid var(--el-border-color-lighter); border-radius: 5px; padding: 5px; margin: 5px 0; }
.tmd-behavior-head { display: flex; align-items: center; justify-content: space-between; font-size: 12px; margin-bottom: 1px; }
.tmd-empty { font-size: 12px; color: var(--el-text-color-secondary); }
.tmd-foot { display: flex; align-items: center; gap: 10px; padding: 6px 12px; border-top: 1px solid var(--el-border-color-lighter); flex: 0 0 auto; }
.tmd-validation { flex: 1 1 auto; min-width: 0; max-height: 74px; overflow: auto; font-size: 11px; }
.tmd-error { color: var(--el-color-danger); }
.tmd-warning { color: var(--el-color-warning); }
.tmd-ok { color: var(--el-color-success); }

/* 窗格很窄时（并排 38% ≈ 760px 尚可；再窄就摞成一列，预览在上） */
@media (max-width: 560px) {
  /* 窗格极窄（比 3D 独占还窄没有意义，兜底）：两块摞起来，预览在上更直观 */
  .tmd-body { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) minmax(160px, 42%); }
  .tmd-left { border-right: none; border-bottom: 1px solid var(--el-border-color-lighter); }
}
</style>
