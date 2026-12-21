<script setup lang="ts">
// T6 运行页：GET 画面 → MtPreview setImportJson → collectBinds 订阅面 → SSE 桥。
// 数据路径：onPoint(field,value) → preview.setDevicePointByID(field,value)（F5：直写 bind_attr
// + 评估 triggers）。鉴权走同源 Cookie（rs-iot SSE 不认 ?token=，EventSource 无 header——sse.ts）。
// deadFields 简化：静态点集差（bind 集内有、流内未到的字段），不做超时判定——报告已注明。
// T8 告警：初始 GET /api/v1/alarms 快照 + /api/v1/events?types=alarm 命名事件流
// （与数据流是两个端点，subscribe 无 types 参数——第二条连接，routes_rtdata_subscribe.rs 实证）。
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useIntervalFn } from '@vueuse/core'
import { ElMessage } from 'element-plus'
import { MtPreview, createPointStore } from '@iotgit/hmi-core'
import type { IExportJson } from '@iotgit/hmi-core'
import { MtTwinViewer, projectTwin } from '@iotgit/hmi-core/twin'
import type { TwinFaultOf, TwinItem } from '@iotgit/hmi-core/twin'
import { classifyTwin } from '../twin/classify'
import { twinReport } from '../twin/report'
// K4 的宿主形状（compressor）：跟 3D 的消费方走。不放 main.ts——那会把 three 拉进登录页 / 列表页的入口包。
import { registerDemoTwinModels } from '../twin/custom-models'
import { registerSavedGlbAssets } from '../twin/glb-assets'
import { setGlbSelection } from '../twin/glb-models'
import { modelsRev, registerSavedSpecs } from '../twin/spec-models'
import { pickTwinKpis } from '../twin/kpis'
import { CANVAS_BG, screensApi, unwrapDoc, type ScreenMeta } from '../lib/screens'
import { setAgentPageScreenInfo } from '../lib/agent-context'
import { collectBinds } from '../lib/binds'
import { createRtdataStream, type RtPoint, type StreamState } from '../lib/sse'
import { api, tokenStore } from '../lib/api'
import { logout, getAuthedUser } from '../lib/auth'
import { installBridge } from '../lib/bridge'
import { createDispatcher, createNavStack, parseNavTarget } from '../lib/nav'
import { AlarmStore, createAlarmStream, type AlarmItem } from '../lib/alarms'
import { aggregateAlarms, qualityOfStream, syntheticFields } from '../lib/synthetic'
import { createBiCollector } from '../lib/bi-collector'
import { BI_WINDOW_EVENT, collectBiWindowControls } from '../lib/bi-contract'
import { registerSymbols } from '../symbols'
import { loadPlugins } from '../symbols/plugin-loader'
import { applyFallback } from '../symbols/plugin-fallback'
import { computeContentFit, contentBoxOf } from '../lib/fit-scale'
import { applyDevContext, isDevParamScreen, META_DEV_FIELD } from '../lib/dev-context'
import AlarmBanner from '../components/AlarmBanner.vue'
import AlarmDrawer from '../components/AlarmDrawer.vue'
import ThemeToggle from '../components/ThemeToggle.vue'
import HmiNavButtons from '../components/HmiNavButtons.vue'
import { goBackOrHome } from '../lib/navigation'

const route = useRoute()
const router = useRouter()
const slug = route.params.id as string
const sApi = screensApi()

const previewRef = ref<InstanceType<typeof MtPreview>>()
const meta = ref<ScreenMeta>({})
const state = ref<StreamState>('offline')
const deadFields = ref<string[]>([])
/** 订阅面（去重点位）——状态栏展示用，故 reactive */
const bindFields = ref<string[]>([])
/** 当前画面真实订阅的 devid 集（合成点位按设备补 0 用；`__` 类不入） */
const subscribedDevs = ref<string[]>([])
/** 当前画面 slug：容器内跳转只换 doc 不换组件实例（router-view 无 key），route.params 不再可信 */
const currentSlug = ref(slug)

// ---- 运行视图三模式（并排 / 2D / 3D，顶部导航切换；?mode= 可深链）----
// 与 hmi-core verification 的演示页同款：同一份 doc、同一张点位表驱动两个视图。
// 2D 与 3D 共用 PointStore：MtPreview 的 :points 把 setDevicePointByID 的每次直写记进表
// （R29），孪生视图以 points.snapshot() 作值表——单一数据源，不需要第二份桥。
type ViewMode = 'both' | '2d' | '3d'
const initialMode = ((): ViewMode => {
  const m = route.query.mode
  return m === '3d' ? '3d' : m === 'both' ? 'both' : '2d'
})()
const viewMode = ref<ViewMode>(initialMode)
function setViewMode(m: ViewMode): void {
  viewMode.value = m
  void router.replace({ path: `/view/${currentSlug.value}`, query: { ...route.query, mode: m === '2d' ? undefined : m } })
}
type ZoomPreset = 'fit' | 1 | 1.25 | 1.5
const ZOOM_LEVELS: ReadonlyArray<{ value: ZoomPreset; label: string }> = [
  { value: 'fit', label: '适应' },
  { value: 1, label: '100%' },
  { value: 1.25, label: '125%' },
  { value: 1.5, label: '150%' },
]
/** 2D 查看缩放：fit = 内容包围盒自适应；其余为设计像素倍率（放大后视口可滚动）。 */
const zoomPreset = ref<ZoomPreset>('fit')
const manualZoom = computed(() => zoomPreset.value !== 'fit')
function setZoomPreset(z: ZoomPreset): void {
  zoomPreset.value = z
}
const pointStore = createPointStore()
const twinSelected = ref<string | null>(null)
/**
 * 铰链件（电气柜的柜门）开合跟"当前选中"联动：运行页 3D 里点中柜子 → 柜门摆开。
 * 与编辑器孪生窗格同一套信号源（src/twin/glb-models.ts 的 setGlbSelection）。
 */
watch(twinSelected, (id) => setGlbSelection(id), { immediate: true })
/** 操作面板出现在**哪一侧**（R53）：点 2D 图元就开在 2D 面板上，点 3D 铭牌就开在 3D 面板上。
 *  之前只有一个绝对定位到整区最右的面板 → 并排时从 2D 点出的面板跑到 3D 那半边（用户反馈）。 */
const panelSide = ref<'2d' | '3d'>('2d')
/** 3D 舞台背景：CSS 与 2D 画布统一；scene 输入色更暗以补偿 WebGL 输出变换（实测 (16,21,27)→(51,57,65)） */
const twinBackground = '#10151b'
/** 2D 侧视口底色：跟画面画布同色（浅色）——画布缩放后的残留 letterbox 与画面无缝。
 *  取值来自 lib/screens 的 CANVAS_BG（= HP.bgL1），这里取一份本地常量供 style 的 v-bind 用
 *  （style 的 v-bind 只能引用 <script setup> 内的绑定，import 进来的常量不行）。 */
const canvasBackground = CANVAS_BG
// R50：scene.background/fog 与地面材质经 WebGL 光照 + tone mapping 后会偏亮，
// 输入压暗后渲染结果才与 2D 一致（像素级断言在 e2e）
const twinSceneBackground = '#020304'

let stream: ReturnType<typeof createRtdataStream> | undefined
const received = new Set<string>()
/** 卸载标记（P1 竞态）：初始加载/jump 的 GET 在飞期间卸载组件时，onUnmounted 的
 *  stream?.close() 落空（stream 尚为 undefined）——mountScreen 入口拦截，杜绝
 *  卸载后新建永不关闭的 SSE + 迟到的 ?dev 写回 URL 把用户拽回运行页。 */
let disposed = false

const userName = getAuthedUser()?.user_id ?? ''
const stateLabel = (): string =>
  state.value === 'online' ? '在线' : state.value === 'auth-failed' ? '凭证失效' : '离线'

function doLogout(): void {
  logout()
  void router.replace('/login')
}

// ---- T8 告警骨架 ----
const alarmStore = new AlarmStore()
const activeAlarms = ref<AlarmItem[]>([])
const historyAlarms = ref<AlarmItem[]>([])
const currentAlarm = ref<AlarmItem | undefined>(undefined)
const drawerOpen = ref(false)
let alarmStream: ReturnType<typeof createAlarmStream> | undefined

// ---- P0 画面变更感知：复用告警 EventSource（types=alarm,screen 单连接双事件） ----
/** 本画面收到 put/rollback/delete → 横幅提示（'' = 无提示；delete 与 updated 文案不同） */
const screenStale = ref<'' | 'updated' | 'deleted'>('')
function onScreenEvent(e: { id: string; resource: string; action: string }): void {
  if (e.resource !== 'screen') return
  if (e.id !== currentSlug.value) return
  if (e.action === 'delete') screenStale.value = 'deleted'
  else if (e.action === 'put' || e.action === 'rollback') screenStale.value = 'updated'
}
/** 横幅点击：updated → 重拉并重挂；deleted → 回画面列表（目标已不存在，刷新无意义） */
function onStaleClick(): void {
  if (screenStale.value === 'deleted') {
    void router.push('/')
    return
  }
  void reloadCurrentScreen()
}
/** 横幅「点击刷新」：重拉当前画面 doc 并重挂（jump 对同 slug 会拒绝，走独立 reload）。
 *  两条纪律：
 *  1. **代际守卫**：GET 在飞时用户已跳转 → 迟到响应必须丢弃（否则旧画面会挂到新
 *     URL 上；jump 有 jumpSeq，reload 同款）。
 *  2. **设备上下文**：同画面 reload 不传 devOverride——让 mountScreen 读
 *     route.query.dev；传 '' 是 jump 的「新画面不继承旧 dev」语义，用在这里会把
 *     参数化画面重置回默认设备并改写 URL。 */
async function reloadCurrentScreen(): Promise<void> {
  const target = currentSlug.value
  try {
    const { doc, version } = await sApi.get(target)
    if (disposed || currentSlug.value !== target) return
    const { done, meta: m } = unwrapDoc(doc)
    meta.value = m
    setAgentPageScreenInfo({ name: m.name, group: m.group, version })
    templateDone.value = done
    await mountScreen(done)
    screenStale.value = ''
  } catch {
    if (disposed || currentSlug.value !== target) return
    // 失败保留横幅（用户可再点重试；画面内容仍是旧的）
    ElMessage.error('画面刷新失败')
  }
}

/**
 * 宿主合成点位推送（lib/synthetic.ts）：把活动告警/链路质量翻译成画布可绑定字段
 * （`<devid>.__prio/__alarms`、`__area.*`、`__sys.*`），走与 SSE 相同的直写通道。
 * 调用时机：告警快照/增量/清理后、SSE 状态变化后、画面装载后——保证"清除后写回 0"，
 * 不会因没有新事件而把最后一次报警颜色留在屏幕上。
 */
function pushSynthetic(): void {
  const pv = previewRef.value
  if (!pv) return
  const agg = aggregateAlarms(alarmStore.active())
  const fields = syntheticFields(agg, subscribedDevs.value, qualityOfStream(state.value), bindFields.value)
  for (const f of fields) pv.setDevicePointByID(f.field, f.value)
  pushDeviceCounts()
}

const refreshAlarms = (): void => {
  activeAlarms.value = alarmStore.active()
  historyAlarms.value = alarmStore.history()
  currentAlarm.value = alarmStore.current()
  pushSynthetic()
}

/** 确认清除：DELETE /api/v1/alarms?key=（rs-iot 无 confirm 路由——实测，后端发 Clear 事件收敛） */
async function clearAlarm(key: string): Promise<void> {
  try {
    await api().del(`/api/v1/alarms?key=${encodeURIComponent(key)}`)
  } catch {
    ElMessage.error('告警清除失败')
    return
  }
  alarmStore.clear(key) // SSE Clear 再到时 store 幂等
  refreshAlarms()
}

// 横幅轮播 5s（空表/抽屉打开照常推进——纯下标变化，无副作用）
useIntervalFn(() => { alarmStore.next(); refreshAlarms() }, 5000)

// ---- T9 事件分发器 + 容器内跳转 ----
const navStack = createNavStack()

// ---- W10 自适应缩放（R50 观感一致：按**图元内容包围盒**取景，不再是整张画布 contain）----
// 并排半宽下整画布 contain 会留一大圈 letterbox；按内容取景让 2D 图元群铺满 pane，与 3D 对齐。
// 舞台 wrapper 固定为设计画布尺寸，靠 transform 的平移+缩放把内容盒推到视口中心。
const viewportRef = ref<HTMLElement>()
const design = ref({ w: 800, h: 600 })
const fit = ref({ scale: 1, tx: 0, ty: 0 })
const stageStyle = computed(() => {
  const common = {
    width: `${design.value.w}px`,
    height: `${design.value.h}px`,
    transformOrigin: 'top left',
  }
  if (zoomPreset.value === 'fit') {
    return {
      ...common,
      transform: `translate(${fit.value.tx}px, ${fit.value.ty}px) scale(${fit.value.scale})`,
    }
  }
  return { ...common, transform: `scale(${zoomPreset.value})` }
})
function applyFit(): void {
  if (zoomPreset.value !== 'fit') return
  const el = viewportRef.value
  const vw = el?.clientWidth ?? 0
  const vh = el?.clientHeight ?? 0
  if (templateDone.value) {
    fit.value = computeContentFit(contentBoxOf(templateDone.value), vw, vh)
  }
}
// 模式切换改容器宽度（并排=半宽）：v-show 元素尺寸变化不一定触发 ResizeObserver（display:none 期间
// contentRect=0），切回 2D/并排后显式重算一次
watch(viewMode, () => { void nextTick(applyFit) })
watch(zoomPreset, () => {
  void nextTick(() => {
    viewportRef.value?.scrollTo({ top: 0, left: 0 })
    if (zoomPreset.value === 'fit') applyFit()
  })
})
let resizeObs: ResizeObserver | undefined

/** 每次画面装载后调用：记录设计分辨率并重算取景（装载改 layout，等一帧再量） */
async function adoptDesign(done: IExportJson): Promise<void> {
  design.value = { w: done.canvasCfg?.width ?? 800, h: done.canvasCfg?.height ?? 600 }
  await nextTick(applyFit)
}

const onPoint = (p: RtPoint): void => {
  received.add(p.field)
  deadFields.value = bindFields.value.filter((f) => !received.has(f))
  previewRef.value?.setDevicePointByID(p.field, p.value)
  // 运行位一变，全厂设备状态计数就变——重推图例卡的合成点位（R52）
  pushDeviceCounts()
}

/** 推 `__sys.running/stopped/fault`（ah-legend 图例卡绑这三个合成点位，R52） */
function pushDeviceCounts(): void {
  const pv = previewRef.value
  if (!pv) return
  const c = twinCounts.value
  pv.setDevicePointByID('__sys.running', c.running)
  pv.setDevicePointByID('__sys.stopped', c.stopped)
  pv.setDevicePointByID('__sys.fault', c.fault)
}

// ---- W11 设备参数化（传统 HMI 画面模板 + 标签前缀模式）----
// 模板画面 bind_id 前缀 `@dev.` 由本页在加载/切换时重写为 `<devid>.<tag>`（dev-context.ts），
// maotu 与 SSE 协议无感知。`@meta.dev` = 当前设备显示通道（挂载/切换后直推，标题/选择器
// 绑它即回显）。切换 = 重映射 + setImportJson 重挂（趋势缓冲随重挂重置，换源不混线）。
// 默认激活（W11.1 用户反馈修正）：首次进入即激活清单首台（meta.devs → 首个选择器 JSON），
// 不存在"待选态"——界面上显示了选择就该有数据；?dev= 深链可覆盖默认。
const templateDone = ref<IExportJson>()
const activeDev = ref('')
/** 3D 孪生用的文档：与 2D 同一份（含 dev 参数化重写后的 bind_id） */
const twinDoc = ref<IExportJson>()

// ---- 3D 孪生视图（同一份 doc + 同一张点位表）----
/** 点位 → 中文标签/单位（宿主行业词表）：2D 浮层与 3D KPI 卡共用，两侧文案完全一致 */
const KPI_LABELS: Record<string, { label: string; unit: string }> = {
  'dev_wm1.flow_rate': { label: '总流量', unit: 'm³/h' },
  'dev_wm1.pressure': { label: '管网压力', unit: 'MPa' },
  'dev_pt1.level': { label: '罐液位', unit: '%' },
  'dev_em1.load_status': { label: '1#泵负荷', unit: '' },
}
const kpiLabelOf = (field: string): { label?: string; unit?: string } => KPI_LABELS[field] ?? {}
/** 同一份 KPI 结果同时喂 3D viewer 与 2D 浮层（R51：两侧读数同源） */
const twinKpis = computed(() => pickTwinKpis(twinDoc.value, kpiLabelOf))
const twinLayout = computed(() => (twinDoc.value ? projectTwin(twinDoc.value, { classify: classifyTwin }) : null))
/** E6：运行页的「3D 质量」角标——兜底 / 模型键未注册 / 未投影都在这里可见（线上退化不能没人知道） */
const twinReportInfo = computed(() => (twinDoc.value && twinLayout.value ? twinReport(twinDoc.value, twinLayout.value) : null))
// 必须先于首次投影：行业包 pi-compressor 的模型键由它注册（幂等）
registerDemoTwinModels()
// 本机导入的 GLB 资产（localStorage）：运行页与编辑器同一套模型键
registerSavedGlbAssets()
// 本机 spec 模型（模型设计器产物，spec: 键）；modelsRev 变化时重挂 viewer
registerSavedSpecs()
/** KPI 当前值（读同一点位表）。格式与 3D viewer 的 kpiValue 逐字对齐：
 *  可解析为有限数 → 保留 1 位小数；否则 '----'。两侧数值格式必须一致（R51 图像核验）。 */
function kpiValue(field: string): string {
  const v = pointStore.get(field)?.value
  const n = typeof v === 'number' ? v : v == null || v === '' ? NaN : Number(v)
  return Number.isFinite(n) ? n.toFixed(1) : '----'
}
/** 设备故障优先级：取**该设备绑定的每个点位的**点级优先级（`<field>.__prio`）最大值。
 *  早前按整台 devid 的 `__prio` 判——泵绑的是电表负荷位，电表一个有功告警就把泵染成故障，
 *  演示里满屏红环。点级口径 = "哪个测点报警，绑它的那台设备才红"（2D 的点级变色同源）。 */
const twinFaultOf: TwinFaultOf = (item, values) => {
  let worst = 0
  for (const field of Object.values(item.fields)) {
    const n = Number(values[`${field}.__prio`])
    if (Number.isFinite(n) && n > worst) worst = n
  }
  return worst
}
const twinItem = computed<TwinItem | null>(() => {
  const id = twinSelected.value
  return id ? twinLayout.value?.items.find((it) => it.id === id) ?? null : null
})
const ROLE_LABEL: Record<string, string> = { run: '运行位', level: '液位位', value: '读数位', fault: '故障位' }
/** 点位当前值文本（操作面板用） */
function twinLiveText(field?: string): string {
  const v = field ? pointStore.get(field)?.value : undefined
  return v === undefined ? '—' : String(v)
}
/** 设备状态字（与 3D 铭牌同口径） */
function twinStatus(it: TwinItem): string {
  if (it.binding === 'state') {
    const v = it.fields.run !== undefined ? Number(pointStore.get(it.fields.run)?.value) : NaN
    return Number.isFinite(v) && v > it.threshold ? '运行' : '停止'
  }
  if (it.binding === 'level') {
    const v = it.fields.level !== undefined ? Number(pointStore.get(it.fields.level)?.value) : NaN
    return Number.isFinite(v) ? `液位 ${v.toFixed(0)}%` : '—'
  }
  if (it.binding === 'value') {
    const v = it.fields.value !== undefined ? pointStore.get(it.fields.value)?.value : undefined
    return v === undefined ? '—' : `读数 ${String(v)}`
  }
  return '—'
}
/** 图例计数（2D 浮层与 3D 图例共用同一口径）：绑了运行位的设备按状态分档 */
const twinCounts = computed(() => {
  const n = { running: 0, stopped: 0, fault: 0 }
  for (const it of twinLayout.value?.items ?? []) {
    if (it.fields.run === undefined) continue
    const state = twinDeviceState(it)
    if (state === 'running' || state === 'stopped' || state === 'fault') n[state] += 1
  }
  return n
})
/** 单台设备的语义状态（与内核 deriveEquipState 同序：故障位压过运行位） */
function twinDeviceState(it: TwinItem): 'idle' | 'running' | 'stopped' | 'fault' | 'stale' {
  for (const f of Object.values(it.fields)) {
    const n = Number(pointStore.get(`${f}.__prio`)?.value)
    if (Number.isFinite(n) && n > 0) return 'fault'
  }
  const run = it.fields.run !== undefined ? Number(pointStore.get(it.fields.run)?.value) : NaN
  if (Number.isFinite(run)) return run > it.threshold ? 'running' : 'stopped'
  return 'idle'
}
/** 操作面板的写命令面：走 $rsiot.send（带确认框与回执）。**成功后收起面板**（R51）——
 *  操作完成即回到"看着画面"的状态，不用手动关；取消 / 失败 / 超时保持面板（用户可重试）。 */
async function twinCommand(it: TwinItem, value: 0 | 1): Promise<void> {
  const field = it.fields.run
  if (!field) return
  const dot = field.indexOf('.')
  if (dot <= 0) return
  const devid = field.slice(0, dot)
  const tag = field.slice(dot + 1)
  const ok = await window.$rsiot?.send(devid, tag, value)
  if (ok) twinSelected.value = null
}
const twinRunWritable = (it: TwinItem): boolean => it.fields.run !== undefined

/** 设备清单：meta.devs 权威；缺省回退画布首个 ah-dev-selector 的 devices JSON（手工授权路径） */
function faceplateDevs(done: IExportJson): Array<{ id: string; label?: string }> {
  const fromMeta = meta.value.devs
  if (fromMeta?.length) return fromMeta
  for (const item of Array.isArray(done.json) ? done.json : []) {
    const it = item as { tag?: unknown; props?: { devices?: unknown } }
    if (it?.tag !== 'ah-dev-selector') continue
    try {
      const arr = JSON.parse(String(it.props?.devices ?? '[]')) as Array<{ id: string }>
      if (Array.isArray(arr) && arr.length) return arr
    } catch { /* 清单 JSON 坏 → 视为无清单 */ }
  }
  return []
}

/**
 * 运行态一律按 100% 渲染：`canvasCfg.scale` 是**编辑器里的视图缩放**（会被存进文档），运行页不该继承——
 *  MtPreview 会按它缩放画布，而它的滚动容器仍是设计尺寸（`max-height = canvasCfg.height`），
 *  scale ≠ 1 时画布右侧 / 底部被裁掉（2026-12-08 用户实测：scale=1.8 的球阀右端只露出 28.9%）。
 * 只改运行态副本，不回写库；3D 投影不读这个字段，不受影响。
 */
function at100(done: IExportJson): IExportJson {
  const cfg = done.canvasCfg
  const scale = Number(cfg?.scale)
  if (!cfg || !Number.isFinite(scale) || scale === 1) return done
  return { ...done, canvasCfg: { ...cfg, scale: 1 } } as IExportJson
}

/** 画面装载（挂载/跳转/切设备共用管线）。
 *  devOverride：显式设备上下文——jump 传 ''（新画面不继承旧画面 ?dev=，P2 竞态：
 *  replace 是异步导航，紧跟其后的同步代码读 route.query 拿到的是旧画面 query，
 *  旧设备 id 重写到新画面会产生整屏 deadFields）；缺省（深链路径）读 route.query.dev。 */
async function mountScreen(raw: IExportJson, devOverride?: string): Promise<void> {
  if (disposed) return
  const done = at100(raw)
  templateDone.value = done
  const param = isDevParamScreen(done)
  const qdev = devOverride ?? (typeof route.query.dev === 'string' ? route.query.dev : '')
  activeDev.value = param ? (qdev || faceplateDevs(done)[0]?.id || '') : ''
  const inst = param && activeDev.value ? applyDevContext(done, activeDev.value) : done
  // 3D 与 2D 看同一份「已重写设备上下文」的文档；切画面清点位表（旧画面的同名字段不能留给新画面）
  twinDoc.value = inst
  pointStore.clear()
  // 插件缺席降级（P3b）：未知 tag → 灰框占位（运行页无保存路径，替换即终态）
  const fb = applyFallback(inst as unknown as Record<string, unknown>)
  previewRef.value?.setImportJson(fb.done as unknown as IExportJson)
  if (param && activeDev.value) {
    // 深链缺省时把默认设备写回 URL（刷新/分享保持同一上下文）
    if (!qdev) void router.replace({ path: `/view/${currentSlug.value}`, query: { ...route.query, dev: activeDev.value } })
    previewRef.value?.setDevicePointByID(META_DEV_FIELD, activeDev.value)
  }
  await adoptDesign(done)
  resubscribe(inst)
  // BI 聚合采集（通道 B）：画面含 ah-bi- 图元时才启动——普通 HMI 画面零开销。
  // 必须在 setImportJson 之后（写回按画布元素 id 定位，元素需已装载）。
  startBiCollect(inst)
}

/**
 * BI 聚合采集（通道 B，P2）：宿主扫描画面里的 ah-bi- 图元 → 合并查询 →
 * /history/batch → 结果按面板组装信封 → 写回图元 props.data.val。
 * 画面含 ah-bi-alarms 面板时同拍拉活动告警快照写告警信封（fetchAlarms 注入）。
 *
 * 拉模式刷新（30s）：历史分析对实时性不敏感；SSE 通道（A）继续承担实时刷新。
 * 图元不自发请求（架构裁定），故本方法是 BI 数据的唯一出口。
 */
const BI_REFRESH_MS = 30_000
let biTimer: ReturnType<typeof setInterval> | undefined
let biRunning = false
/** 在飞期间收到触发（如窗口切换）→ 记账，本轮结束后立即补跑（不等下一拍） */
let biPending = false
/** 当前采集轮（窗口切换器切换后立即触发一轮，不等下一拍） */
let biTick: () => Promise<void> = async () => {}
/** 当前采集的画面 doc（窗口切换器回显写回的扫描源） */
let biDone: unknown
/** 窗口切换器（ah-bi-window）的生效覆盖窗（秒）；null = 各面板用自己配置的窗 */
const biWindowOverride = ref<number | null>(null)

function stopBiCollect(): void {
  if (biTimer !== undefined) { clearInterval(biTimer); biTimer = undefined }
}

/** 窗口切换器回显：把当前生效档写回画面里全部 ah-bi-window 的 props.data.val。 */
function syncBiWindowControls(): void {
  const payload = JSON.stringify({ activeSecs: biWindowOverride.value ?? 0 })
  for (const c of collectBiWindowControls(biDone)) {
    previewRef.value?.setItemAttrByID(c.id, 'props.data.val', payload)
  }
}

/** 窗口切换器上行事件（图元 → 宿主）：改覆盖窗 → 回显 → 立即重采一轮。 */
function onBiWindowChange(e: Event): void {
  const n = Number((e as CustomEvent<{ secs?: unknown }>).detail?.secs)
  biWindowOverride.value = Number.isFinite(n) && n > 0 ? Math.floor(n) : null
  syncBiWindowControls()
  void biTick()
}

/** 启动采集：无 BI 图元则 collect 内部判空返回，普通 HMI 画面零开销。 */
function startBiCollect(done: IExportJson): void {
  stopBiCollect()
  biDone = done
  const collector = createBiCollector({
    fetchBatch: async (body) => {
      const res = await api().post('/api/v1/history/batch', body)
      return (res ?? {}) as { results?: never[] }
    },
    // 告警快照（ah-bi-alarms 面板在画面才被调用）：与 AlarmBanner 同一 REST 源
    fetchAlarms: async () => await api().get('/api/v1/alarms'),
    // 写回 maotu 画布元素：props.data.val 是 props 直写路径（jT 平面化喂给图元）
    write: (itemId, payload, attr) => { previewRef.value?.setItemAttrByID(itemId, attr, payload) },
    now: () => Math.floor(Date.now() / 1000),
  }, { windowOverride: () => biWindowOverride.value })
  const tick = async (): Promise<void> => {
    if (biRunning) { biPending = true; return } // 上一轮未完不叠加——记账，结束后补跑
    biRunning = true
    try {
      await collector.collect(done)
    } catch {
      /* 采集失败不打断画面——图元保留上一轮信封 */
    } finally {
      biRunning = false
    }
    if (biPending) { biPending = false; void tick() }
  }
  biTick = tick
  void tick()
  syncBiWindowControls() // 跳转后新画面的切换器立即回显当前生效档
  biTimer = setInterval(() => { void tick() }, BI_REFRESH_MS)
}

function setDev(dev: string): void {
  if (!templateDone.value || !dev || dev === activeDev.value) return
  activeDev.value = dev
  void router.replace({ path: `/view/${currentSlug.value}`, query: { ...route.query, dev } })
  const inst = applyDevContext(templateDone.value, dev)
  twinDoc.value = inst
  previewRef.value?.setImportJson(inst)
  previewRef.value?.setDevicePointByID(META_DEV_FIELD, dev)
  resubscribe(inst)
}

/** SSE 按新画面 bind 集重订（挂载/跳转共用）：关旧流（或改订）+ 清收数；无绑定 → 关流离线 */
const resubscribe = (done: IExportJson): void => {
  const { fields, devs } = collectBinds(done)
  bindFields.value = fields
  subscribedDevs.value = devs
  received.clear()
  deadFields.value = []
  if (devs.length === 0) {
    stream?.close()
    stream = undefined
    state.value = 'offline'
    pushSynthetic()
    return
  }
  if (stream) stream.resubscribe(devs)
  else stream = createRtdataStream({
    devs,
    getToken: tokenStore.get,
    onPoint,
    onState: onStreamState,
  })
  pushSynthetic()
}

/** 状态桥 + 凭证失效登出链（T16 relogin 选型）：SSE 探测 401 → 走全局同款登出（不存凭据自动重登录） */
function onStreamState(s: StreamState): void {
  state.value = s
  pushSynthetic()
  if (s === 'auth-failed') doLogout()
}

/** 容器内跳转：目标可为 `slug` 或 `slug?dev=<devid>`（工业画面 L2→L3 带设备上下文）。
 *  GET 目标 doc → mountScreen（W11 参数化重映射同管线，dev 显式下传）→ URL 同步（replace）
 *  → SSE 重订；404 报错停留当前画面。
 *  在飞互斥（P2 竞态）：连点不同目标时响应乱序会"后返回者被先返回者覆盖"（画面/URL/历史栈
 *  三者错乱）——序号守卫丢弃过期响应；mount 失败回退 currentSlug，避免同目标重跳被拦成死锁。
 *  同 slug 不同 dev：只切设备上下文（不重载画面、不压栈），与选择器/设备按钮语义一致。 */
let jumpSeq = 0
const jump = async (target: string): Promise<boolean> => {
  const { slug: targetSlug, dev: targetDev } = parseNavTarget(target)
  if (!targetSlug) return false
  if (targetSlug === currentSlug.value) {
    if (targetDev && templateDone.value && isDevParamScreen(templateDone.value)) setDev(targetDev)
    return false
  }
  const seq = ++jumpSeq
  const prev = currentSlug.value
  try {
    const { doc, version } = await sApi.get(targetSlug)
    if (disposed || seq !== jumpSeq) return false
    const { done, meta: m } = unwrapDoc(doc)
    meta.value = m
    setAgentPageScreenInfo({ name: m.name, group: m.group, version })
    currentSlug.value = targetSlug
    screenStale.value = '' // 跳到新画面：旧画面的"已更新/已删除"横幅不再适用
    void router.replace({
      path: `/view/${targetSlug}`,
      query: { ...(targetDev ? { dev: targetDev } : {}), ...(viewMode.value !== '2d' ? { mode: viewMode.value } : {}) },
    })
    await mountScreen(done, targetDev)
    return true
  } catch {
    if (currentSlug.value === targetSlug) currentSlug.value = prev
    ElMessage.error(`画面 ${target} 加载失败`)
    return false
  }
}

/** 页面级「返回」：先回 HMI 内部上一幅画面；没有内部历史时再走浏览器历史/列表兜底。 */
function navigateBack(): void {
  if (navStack.size() > 1) {
    const dest = navStack.back()
    if (dest === '/') void router.push('/')
    else void jump(dest)
    return
  }
  goBackOrHome(router)
}

const dispatcher = createDispatcher({
  onNav(target) {
    // 组头哨兵（W9b：目标下拉树形视觉的组头条目被误选）——提示后忽略，不发起请求
    if (target.startsWith('__group__:')) {
      ElMessage.warning('请选择组内的具体画面')
      return
    }
    void jump(target).then((ok) => {
      if (!ok) return
      navStack.nav(target)
      // E2E 钩子（G-M2 跳转段）：__navCount 递增证明容器内跳转无整页刷新（刷新会清零 window）
      const w = window as Window & { __navCount?: number }
      w.__navCount = (w.__navCount ?? 0) + 1
    })
  },
  onDev(devid) {
    // W11：设备参数化画面切设备（canvas 按钮/选择器 → 词表 dev）；非参数屏忽略
    if (templateDone.value && isDevParamScreen(templateDone.value)) setDev(devid)
  },
  onBack: navigateBack,
  onHome() { void router.push('/') },
  onAlarm() { drawerOpen.value = true },
})

/** $mtEventCallBack(type, id, ...rest) → emit onEventCallBack(type, id, ...rest) → 词表分发。
 *  监听必须写 @onEventCallBack（kebab 写法大小写失配收不到事件——见 nav.ts 文件头实证） */
const onMtEvent = (type: unknown, id: unknown, ...rest: unknown[]): void => {
  dispatcher.dispatch([type, id, ...rest])
}

/** R51：2D 图元点击 → 打开与 3D 同款的操作面板。MtPreview 上抛 (itemId, item)；
 *  只有"投影成设备"的图元（连线/文字/区域没有对应 TwinItem）才开面板。 */
function onMtItemClick(itemId: unknown): void {
  const id = typeof itemId === 'string' ? itemId : ''
  if (!id) return
  const hit = twinLayout.value?.items.find((it) => it.id === id)
  if (hit) panelSide.value = '2d'
  twinSelected.value = hit ? id : null
}

/** hmi-core B1 动作表上抛：emit('onAction', { itemId, action }) → 宿主消费。
 *  内核不做 IO/导航——window.open 与画面跳转都在本页落地。
 *  监听同样必须 camelCase 原样（@onAction），kebab 收不到（同 onEventCallBack 实证）。 */
interface MtActionPayload {
  itemId: string
  action: { type: string; target?: string; payload?: { params?: unknown; key?: string; value?: unknown; code?: string } }
}
const onMtAction = (raw: unknown): void => {
  const { action } = (raw ?? {}) as MtActionPayload
  if (!action) return
  switch (action.type) {
    // 画面跳转：与 $rsiot.nav / nav-button 同一 jump 通道（含深链/设备参数化语义）
    case 'navigate':
      if (action.target) void jump(action.target)
      break
    // 外链：新开标签（blank 由浏览器策略决定；内核不给 window 语义）
    case 'link':
      if (action.target && /^https?:\/\//.test(action.target)) window.open(action.target, '_blank', 'noopener')
      break
    // 弹窗：简化为内嵌新标签打开（工业场景多为子面板页；真正模态弹窗待 UI 需求立项）
    case 'dialog':
      if (action.target && /^https?:\/\//.test(action.target)) window.open(action.target, '_blank', 'noopener')
      break
    // 图元动作事件 → 命令桥词表分发（与 $mtEventCallBack 同路，bridge 历史可见）
    case 'emit':
      dispatcher.dispatch([action.target ?? '', '', action.payload?.params])
      break
    default:
      break // setProps/js 已由内核执行，不会到达这里
  }
}

const bridge = installBridge({
  mode: 'view',
  router,
  // $rsiot.nav/back/home 与 $mtEventCallBack('nav') 同源同栈（设计 §5 等价别名）
  navHandler: {
    nav: (target) => dispatcher.dispatch(['nav', '', target]),
    back: () => dispatcher.dispatch(['back', '']),
    home: () => dispatcher.dispatch(['home']),
  },
})

// ---- T16 状态栏：命令历史（bridge 环形 20 条）----
const cmdHistory = bridge.history
const fmtTime = (ts: number): string =>
  new Date(ts).toLocaleTimeString('zh-CN', { hour12: false })
const stateTagType = (s: string): 'success' | 'danger' | 'warning' | 'info' =>
  s === 'confirmed' ? 'success' : s === 'error' ? 'danger' : s === 'timeout' ? 'warning' : 'info'

onMounted(async () => {
  resizeObs = new ResizeObserver(applyFit)
  if (viewportRef.value) resizeObs.observe(viewportRef.value)
  // 窗口切换器上行事件（ah-bi-window 图元 → 本页）：全局 DOM 事件，卸载时摘除
  window.addEventListener(BI_WINDOW_EVENT, onBiWindowChange)
  // 自绘图元注册（幂等）：MtPreview 渲染 svg 图元同样查注册表——不注册则自绘图元静默空白
  registerSymbols()
  // 插件目录装载（P3b）——**不 await**：SSE/告警流必须先行（晚建流会漏 screen 帧，
  // screen-versioning 双事件实测回归）；仅在 mountScreen 前 await pluginsReady
  //（挂画面/降级判定需要插件 tag 面）
  const pluginsReady = loadPlugins(undefined, {
    onNotify: (msg) => ElMessage.warning(msg),
  })
  // 告警双源（与画面加载独立——画面失败告警仍可见）：REST 快照 + events SSE 命名事件
  void api().get('/api/v1/alarms')
    .then((items) => { alarmStore.applySnapshot((items as AlarmItem[]) ?? []); refreshAlarms() })
    .catch(() => { /* 告警源不可达不阻断画面——横幅保持隐藏 */ })
  alarmStream = createAlarmStream({
    getToken: tokenStore.get,
    onEvent: (e) => { alarmStore.applyEvent(e); refreshAlarms() },
    // P0：同一连接收 screen 帧（画面被他人/AI 修改 → 顶部横幅提示刷新）
    onScreen: onScreenEvent,
    // 凭证失效链与数据流同款（T16 relogin 选型）：画面无绑定点位时告警流是唯一失效信号源
    onState: (st) => { if (st === 'auth-failed') doLogout() },
  })

  let done: IExportJson
  try {
    const { doc, version } = await sApi.get(slug)
    const unwrapped = unwrapDoc(doc)
    done = unwrapped.done
    meta.value = unwrapped.meta
    // AI 页面上下文（[页面上下文] 块）：画面名/组/版本注入（保护状态由 slug 判定）
    setAgentPageScreenInfo({ name: unwrapped.meta.name, group: unwrapped.meta.group, version })
  } catch {
    ElMessage.error('画面加载失败')
    return
  }
  // 插件装载汇合（P3b）：与 GET 并行（上面已发起），挂画面前收口；插件面是可选增强——
  // 任何失败都不得阻断画面渲染（loadPlugins 已按插件隔离，此处 catch 是最后兜底）
  await pluginsReady.catch(() => { /* 降级 = 无插件，画面照挂 */ })
  await mountScreen(done)
  navStack.nav(slug) // 历史栈起点（back 弹空 → '/' 画面列表）
})

onUnmounted(() => {
  disposed = true
  setGlbSelection(null) // 离开运行页：别把"选中即开门"的状态留在模块里（否则下次进来柜门是开着的）
  setAgentPageScreenInfo(undefined) // 离开画面页：不把旧画面元数据带进下一次提问
  resizeObs?.disconnect()
  window.removeEventListener(BI_WINDOW_EVENT, onBiWindowChange)
  stream?.close()
  alarmStream?.close()
  stopBiCollect()
  bridge.uninstall()
})
</script>

<template>
  <main class="view-page">
    <AlarmBanner :alarm="currentAlarm" @open="drawerOpen = true" />
    <!-- P0 画面变更感知横幅：screen 事件（编辑器/AI 改了本画面 / 删除了本画面）→ 提示 -->
    <div v-if="screenStale" class="stale-banner" data-testid="screen-stale-banner" @click="onStaleClick">
      {{ screenStale === 'deleted' ? '画面已被删除——点击返回画面列表' : '画面已更新（他人或 AI 修改）——点击刷新' }}
    </div>
    <!-- 运行视图顶部导航（与 hmi-core verification 演示页同款交互）：并排 / 2D / 3D -->
    <nav class="view-modes" data-testid="view-modes">
      <HmiNavButtons :back-handler="navigateBack" />
      <span class="vm-name">{{ meta.name ?? currentSlug }}</span>
      <button class="vm-btn" :class="{ on: viewMode === 'both' }" data-testid="mode-both" @click="setViewMode('both')">并排</button>
      <button class="vm-btn" :class="{ on: viewMode === '2d' }" data-testid="mode-2d" @click="setViewMode('2d')">2D</button>
      <button class="vm-btn" :class="{ on: viewMode === '3d' }" data-testid="mode-3d" @click="setViewMode('3d')">3D</button>
      <span v-if="viewMode !== '3d'" class="vm-zoom" data-testid="view-zoom">
        <span class="vm-zoom-label">2D 缩放</span>
        <button
          v-for="z in ZOOM_LEVELS"
          :key="String(z.value)"
          class="vm-btn vm-zoom-btn"
          :class="{ on: zoomPreset === z.value }"
          :data-testid="`zoom-${z.value === 'fit' ? 'fit' : String(z.value * 100)}`"
          :aria-pressed="zoomPreset === z.value"
          @click="setZoomPreset(z.value)"
        >{{ z.label }}</button>
      </span>
    </nav>
    <!-- 运行主体：2D / 3D / 并排（同一容器内分栏，顶部导航切换） -->
    <div class="view-main" :class="`mode-${viewMode}`">
      <div v-show="viewMode !== '3d'" ref="viewportRef" class="fit-viewport" :class="{ 'manual-zoom': manualZoom }">
        <div class="fit-stage" :style="stageStyle" :data-fit="fit.scale.toFixed(4)" :data-zoom="manualZoom ? String(zoomPreset) : 'fit'">
          <MtPreview ref="previewRef" :points="pointStore" :show-popover="false" class="view-body" @onEventCallBack="onMtEvent" @onAction="onMtAction" @onItemClick="onMtItemClick" />
        </div>
        <!-- 2D 里的操作面板（R53）：点 2D 图元就开在这一侧 -->
        <aside v-if="twinItem && panelSide === '2d'" class="twin-panel" data-testid="twin-panel">
          <div class="tp-head">
            <span class="tp-label">{{ twinItem.label || twinItem.id }}</span>
            <button class="tp-close" data-testid="twin-panel-close" @click="twinSelected = null">×</button>
          </div>
          <div class="tp-status">{{ twinStatus(twinItem) }}</div>
          <ul class="tp-fields">
            <li v-for="(f, role) in twinItem.fields" :key="role">
              <span class="tp-role">{{ ROLE_LABEL[role] ?? role }}</span>
              <code>{{ f }}</code>
              <b>{{ twinLiveText(f) }}</b>
            </li>
          </ul>
          <div v-if="twinRunWritable(twinItem)" class="tp-actions">
            <button class="tp-btn on" data-testid="twin-open" @click="twinCommand(twinItem, 1)">开</button>
            <button class="tp-btn off" data-testid="twin-close" @click="twinCommand(twinItem, 0)">关</button>
          </div>
        </aside>
      </div>
      <!-- 3D 孪生：与 2D 共用同一份 doc + 同一张点位表（PointStore 由 MtPreview 直写填充） -->
      <div v-if="viewMode !== '2d'" class="twin-pane" data-testid="twin-pane">
        <MtTwinViewer
          v-if="twinDoc"
          :key="'spec-rev-' + modelsRev"
          :doc="twinDoc"
          :classify="classifyTwin"
          :points="pointStore"
          :fault-of="twinFaultOf"
          :kpis="twinKpis"
          :title="meta.name ?? currentSlug"
          :background="twinBackground"
          :scene-background="twinSceneBackground"
          :ground-color="twinSceneBackground"
          @select="(id: string | null) => { if (id) panelSide = '3d'; twinSelected = id }"
        />
        <div v-else class="twin-empty">画面加载中…</div>
        <!-- 3D 里的操作面板（R53）：点 3D 铭牌就开在这一侧 -->
        <aside v-if="twinItem && panelSide === '3d'" class="twin-panel" data-testid="twin-panel">
          <div class="tp-head">
            <span class="tp-label">{{ twinItem.label || twinItem.id }}</span>
            <button class="tp-close" data-testid="twin-panel-close" @click="twinSelected = null">×</button>
          </div>
          <div class="tp-status">{{ twinStatus(twinItem) }}</div>
          <ul class="tp-fields">
            <li v-for="(f, role) in twinItem.fields" :key="role">
              <span class="tp-role">{{ ROLE_LABEL[role] ?? role }}</span>
              <code>{{ f }}</code>
              <b>{{ twinLiveText(f) }}</b>
            </li>
          </ul>
          <div v-if="twinRunWritable(twinItem)" class="tp-actions">
            <button class="tp-btn on" data-testid="twin-open" @click="twinCommand(twinItem, 1)">开</button>
            <button class="tp-btn off" data-testid="twin-close" @click="twinCommand(twinItem, 0)">关</button>
          </div>
        </aside>
      </div>
    </div>
    <AlarmDrawer v-model="drawerOpen" :active="activeAlarms" :history="historyAlarms" @clear="clearAlarm" />

    <!-- T16 底部状态栏：左 画面名/在线灯/订阅点数/deadFields；右 命令历史/用户/登出。
         offline 时整条警示色（断线 UX）。 -->
    <footer class="view-statusbar" :class="{ offline: state !== 'online' }" data-testid="status-bar">
      <span class="sb-name">{{ meta.name ?? currentSlug }}</span>
      <span class="sb-slug">{{ currentSlug }}</span>
      <span v-if="activeDev" class="sb-dev" data-testid="active-dev">设备 {{ activeDev }}</span>
      <span class="state" :class="state" :data-state="state">{{ stateLabel() }}</span>
      <span class="sb-points" title="订阅点位数（去重 field）">订阅 {{ bindFields.length }} 点</span>
      <el-popover v-if="twinReportInfo" trigger="click" :width="380" popper-class="twin-quality-popper">
        <template #reference>
          <button
            class="sb-btn" :class="{ 'sb-degraded': twinReportInfo.blocking > 0 }"
            data-testid="twin-quality"
            title="3D 投影质量：有兜底/未注册模型/未投影项时着色，点开看报告"
          >
            3D 质量<span v-if="twinReportInfo.blocking" class="sb-badge">{{ twinReportInfo.blocking }}</span>
          </button>
        </template>
        <div class="tq-sum">{{ twinReportInfo.devices }} 台设备 · {{ twinReportInfo.links }} 条管线 · {{ twinReportInfo.areas }} 个区域</div>
        <div v-if="!twinReportInfo.rows.length" class="tq-ok">报告零缺漏</div>
        <ul v-else class="tq-list">
          <li v-for="r in twinReportInfo.rows" :key="`${r.id}:${r.reason}`">
            <code>{{ r.id }}</code><span class="tq-tag">{{ r.tag }}</span>
            <div class="tq-text">{{ r.text }}</div>
          </li>
        </ul>
      </el-popover>
      <el-popover v-if="deadFields.length" trigger="click" :width="280">
        <template #reference>
          <button class="sb-btn sb-dead" data-testid="dead-trigger">无数据 {{ deadFields.length }} 点</button>
        </template>
        <ul class="dead-list">
          <li v-for="f in deadFields" :key="f">{{ f }}</li>
        </ul>
      </el-popover>
      <span class="sb-flex" />
      <el-popover trigger="click" :width="420">
        <template #reference>
          <button class="sb-btn" data-testid="history-trigger">
            命令历史<span v-if="cmdHistory.length" class="sb-badge">{{ cmdHistory.length }}</span>
          </button>
        </template>
        <el-table v-if="cmdHistory.length" :data="cmdHistory" size="small" max-height="260">
          <el-table-column label="时间" width="88">
            <template #default="{ row }">{{ fmtTime(row.ts) }}</template>
          </el-table-column>
          <el-table-column label="点位">
            <template #default="{ row }">{{ row.devid }}.{{ row.tag }}</template>
          </el-table-column>
          <el-table-column label="值" width="70">
            <template #default="{ row }">{{ JSON.stringify(row.value) }}</template>
          </el-table-column>
          <el-table-column label="状态" width="92">
            <template #default="{ row }">
              <el-tag :type="stateTagType(row.state)" size="small">{{ row.state }}</el-tag>
            </template>
          </el-table-column>
        </el-table>
        <el-empty v-else description="暂无命令" :image-size="40" />
      </el-popover>
      <ThemeToggle />
      <span v-if="userName" class="sb-user">{{ userName }}</span>
      <el-button class="sb-logout" link size="small" @click="doLogout">登出</el-button>
    </footer>
  </main>
</template>

<style scoped>
.view-page { height: 100vh; display: flex; flex-direction: column; }
/* P0 画面变更横幅：醒目但不遮挡（顶部细条，点击刷新） */
.stale-banner {
  flex-shrink: 0; cursor: pointer; text-align: center;
  padding: 4px 12px; font-size: 12px;
  color: var(--el-color-warning); 
  background: color-mix(in srgb, var(--el-color-warning) 14%, var(--el-bg-color));
  border-bottom: 1px solid color-mix(in srgb, var(--el-color-warning) 40%, transparent);
}
.stale-banner:hover { background: color-mix(in srgb, var(--el-color-warning) 22%, var(--el-bg-color)); }
/* 顶部导航：并排 / 2D / 3D（与验证页同款分段按钮） */
.view-modes {
  display: flex; align-items: center; gap: 6px; flex-shrink: 0;
  height: 34px; padding: 0 14px;
  border-bottom: 1px solid var(--el-border-color-light);
  background: var(--el-fill-color-lighter);
  font-size: 12px;
}
.vm-name { font-weight: 600; margin-right: 10px; }
.vm-btn {
  border: 1px solid var(--el-border-color); background: transparent; color: var(--el-text-color-regular);
  padding: 2px 10px; border-radius: 4px; font-size: 12px; cursor: pointer;
}
.vm-btn:hover { background: var(--el-fill-color-light); }
.vm-btn.on { background: var(--el-color-primary); border-color: var(--el-color-primary); color: #fff; }
.vm-zoom { display: inline-flex; align-items: center; gap: 4px; margin-left: 8px; padding-left: 10px; border-left: 1px solid var(--el-border-color); }
.vm-zoom-label { color: var(--el-text-color-secondary); margin-right: 2px; }
.vm-zoom-btn { padding: 2px 7px; }
/* 运行主体：并排时左右各半；单视图时独占 */
.view-main { flex: 1; min-height: 0; display: flex; position: relative; }
.view-main.mode-both > .fit-viewport,
.view-main.mode-both > .twin-pane { flex: 1 1 50%; min-width: 0; }
/* 2D 侧视口底色跟画布（浅色，CANVAS_BG）——画布缩放后的残留 letterbox 与画面同色，不再突兀。
 * 3D 侧仍是深色舞台（twinBackground #10151b）：2D 是「屏幕」、3D 是「舞台」，两边各按自己的语义配色。 */
.fit-viewport { flex: 1; min-height: 0; position: relative; overflow: hidden; background: v-bind('canvasBackground'); }
.fit-viewport.manual-zoom { overflow: auto; }
.twin-pane { flex: 1; min-height: 0; position: relative; overflow: hidden; background: #10151b; border-left: 1px solid var(--el-border-color-light); }
.twin-empty { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: #8b95a1; font-size: 13px; }
/* R51：2D 外围浮层——与 3D 面板同一套样式（背景/圆角/边框/字号逐条对齐 mt-twin-viewer 的 .twin-*） */
.twin-card {
  position: absolute; z-index: 20; padding: 8px 12px; border-radius: 6px;
  background: rgba(13, 15, 18, 0.78); border: 1px solid rgba(255, 255, 255, 0.08);
  backdrop-filter: blur(4px); color: #e8edf2;
  font-family: Inter, 'Noto Sans SC', 'Microsoft YaHei', sans-serif;
}
.twin-title { top: 12px; left: 14px; }
.twin-title-name { font-size: 16px; font-weight: 700; }
.twin-title-sub { margin-top: 3px; display: flex; align-items: center; gap: 6px; font-size: 11px; color: #8b95a1; }
.twin-dot { width: 7px; height: 7px; border-radius: 4px; background: #34c47a; }
.twin-kpis { position: absolute; z-index: 20; top: 12px; right: 12px; display: flex; gap: 8px; max-width: 72%; justify-content: flex-end; }
.twin-kpi { position: static; min-width: 104px; max-width: 132px; flex: 0 0 auto; padding: 6px 9px; }
.twin-kpi-label { font-size: 9px; font-weight: 700; letter-spacing: 0.08em; color: #8b95a1; white-space: nowrap; }
.twin-kpi-value { font-family: 'JetBrains Mono', Consolas, monospace; font-size: 17px; font-weight: 700; }
.twin-kpi-value small { font-size: 11px; font-weight: 500; color: #8b95a1; }
.twin-legend { left: 14px; bottom: 12px; display: flex; gap: 12px; font-size: 11px; color: #c4ccd4; }
.twin-sw { display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 5px; vertical-align: -1px; }
/* 操作面板（R53）：渲染在**点击的那一侧 pane** 里，绝对定位到该 pane 右侧 */
.twin-panel {
  position: absolute; z-index: 30; top: 30%; right: 12px; width: 232px;
  padding: 10px 12px; border-radius: 6px; font-size: 12px; color: #e8edf2;
  background: rgba(13, 15, 18, 0.88); border: 1px solid rgba(255, 255, 255, 0.1);
  backdrop-filter: blur(4px);
}
.tp-head { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 6px; }
.tp-label { font-weight: 700; }
.tp-close { border: none; background: transparent; color: #8b95a1; cursor: pointer; font-size: 14px; line-height: 1; }
.tp-status { margin-bottom: 6px; color: #c4ccd4; }
.tp-fields { margin: 0; padding: 0; list-style: none; }
.tp-fields li { display: flex; align-items: center; gap: 6px; padding: 3px 0; border-top: 1px solid rgba(255, 255, 255, 0.06); }
.tp-role { color: #8b95a1; flex-shrink: 0; }
.tp-fields code { flex: 1; font-family: Consolas, monospace; color: #c4ccd4; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tp-fields b { font-family: Consolas, monospace; }
.tp-actions { display: flex; gap: 8px; margin-top: 8px; }
.tp-btn { flex: 1; border: 1px solid rgba(255, 255, 255, 0.18); background: rgba(255, 255, 255, 0.06); color: #e8edf2; border-radius: 4px; padding: 4px 0; font-size: 12px; cursor: pointer; }
.tp-btn:hover { background: rgba(255, 255, 255, 0.12); }
.tp-btn.on { border-color: #34c47a; color: #34c47a; }
.tp-btn.off { border-color: #8b95a1; color: #c4ccd4; }
.fit-stage { position: absolute; left: 0; top: 0; transform-origin: top left; }
.view-body { width: 100%; height: 100%; }
.view-statusbar {
  display: flex; align-items: center; gap: 12px;
  height: 32px; padding: 0 16px; flex-shrink: 0;
  border-top: 1px solid var(--el-border-color-light);
  background: var(--el-fill-color-lighter);
  font-size: 12px;
}
/* 断线 UX：offline 整条警示色 */
.view-statusbar.offline {
  background: color-mix(in srgb, var(--el-color-warning) 18%, var(--el-bg-color));
  border-top-color: color-mix(in srgb, var(--el-color-warning) 45%, transparent);
}
.sb-name { font-weight: 600; }
.sb-slug { color: var(--el-text-color-secondary); font-family: monospace; }
.sb-dev { color: var(--el-color-primary); font-family: monospace; }
.state { display: inline-flex; align-items: center; }
.state::before { content: ''; display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 4px; }
.state.online { color: var(--el-color-success); }
.state.online::before { background: var(--el-color-success); }
.state.offline { color: var(--el-color-warning); }
.state.offline::before { background: var(--el-color-warning); }
.state.auth-failed { color: var(--el-color-danger); }
.state.auth-failed::before { background: var(--el-color-danger); }
.sb-points { color: var(--el-text-color-secondary); }
.sb-flex { flex: 1; }
.sb-btn {
  display: inline-flex; align-items: center; gap: 4px;
  border: none; padding: 2px 6px; border-radius: 4px; font-size: 12px;
  background: transparent; color: var(--el-text-color-regular); cursor: pointer;
}
.sb-btn:hover { background: var(--el-fill-color-light); }
.sb-dead { color: var(--el-color-warning); }
.sb-badge {
  min-width: 16px; height: 16px; padding: 0 4px; border-radius: 8px;
  background: var(--el-color-primary); color: #fff;
  font-size: 11px; line-height: 16px; text-align: center;
}
.sb-user { color: var(--el-text-color-secondary); }
.dead-list { margin: 0; padding: 0 0 0 4px; list-style: none; font-family: monospace; }
.dead-list li { padding: 2px 0; }
.sb-degraded { color: var(--el-color-warning); border-color: var(--el-color-warning); }
</style>

<style>
/* E6 的 popover 内容挂在 body（teleport），scoped 够不着——用 popper-class 命名空间 */
.twin-quality-popper .tq-sum { font-size: 12px; color: var(--el-text-color-regular); margin-bottom: 6px; }
.twin-quality-popper .tq-ok { font-size: 12px; color: var(--el-color-success); }
.twin-quality-popper .tq-list { list-style: none; margin: 0; padding: 0; max-height: 320px; overflow: auto; }
.twin-quality-popper .tq-list li { padding: 6px 4px; border-bottom: 1px solid var(--el-border-color-lighter); font-size: 12px; }
.twin-quality-popper .tq-tag { color: var(--el-text-color-secondary); font-size: 11px; margin-left: 6px; font-family: monospace; }
.twin-quality-popper .tq-text { color: var(--el-text-color-secondary); margin-top: 3px; line-height: 1.5; }
</style>
