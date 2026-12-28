/**
 * 3D 模型键目录（宿主侧，2026-12-08）。
 *
 * 回答"这个 2D 图元有没有**唯一对应**的 3D 模型"，代码里原来没有这个概念：
 * 模型键只是 `switch` 里的一个字符串，`instrument` 被 7 个图元共用、`tank` 被 8 个共用，
 * 谁都不知道这是"专属形状被偷用"还是"通用类别形状"。
 *
 * 这里把人工判断一次性写下来（只有 17 行），之后由 `symbol-twin-map.ts` 自动出全库清单：
 *
 * - `dedicated`：形状是**为这类物件**做的（球阀就是球阀的球体+扳手）。同类物件可以共用
 *   （宿主 `ah-ball-valve` 与行业包 `pi-valve-ball` 都是球阀，共用是对的）；
 * - `family`：**通用类别**形状（泵/罐/仪表/控制阀），不同物件共用一个近似形是已知妥协，
 *   清单里会显式列出来，供人判断"这个共用能不能接受"。
 *
 * 为什么放宿主而不是内核：中文名与"行业分类"属行业语义，内核 `./twin` 有 purity 门禁
 * （零行业词），这类表必须在应用层。内核只需要给出键的枚举（`BUILTIN_MODEL_KEYS` /
 * `registeredTwinModelKeys()`），已经在 `./twin` 导出了。
 */
export type TwinModelKind = 'dedicated' | 'family'

export interface TwinModelMeta {
  /** 显示名（清单页用） */
  title: string
  kind: TwinModelKind
  /** 族名（family 才有）：同一族的键在清单里归到一起看 */
  family?: string
  /** 一句备注：为什么这么判 / 已知的近似 */
  note?: string
}

export const MODEL_CATALOG: Record<string, TwinModelMeta> = {
  // —— 专属形状：为这类物件定做 ——
  'valve:ball': { title: '球阀', kind: 'dedicated', note: '球体阀体 + 长扳手（2D 翼柄同源）' },
  'valve:butterfly': { title: '蝶阀', kind: 'dedicated', note: '薄对夹阀体 + 可转阀板 + 横杆' },
  'valve:safety': { title: '安全阀', kind: 'dedicated', note: '角式阀体 + 弹簧罩 + 提升杠杆' },
  'valve:solenoid': { title: '电磁阀', kind: 'dedicated', note: '领结阀体 + 线圈盒 + 动铁芯' },
  'valve:gate': { title: '闸阀', kind: 'dedicated', note: '手轮 + 上升阀杆（内核内置）' },
  'valve:check': { title: '止回阀', kind: 'dedicated', note: '单向阀体；过滤器/法兰若共用属错配（清单会暴露）' },
  'flow-meter': { title: '流量计', kind: 'dedicated', note: '管段式表体' },

  // —— 通用类别形状：不同物件共用近似形 ——
  pump: { title: '泵（离心式）', kind: 'family', family: '旋转机械', note: '离心泵外形；计量泵/齿轮泵等只能近似' },
  fan: { title: '风机', kind: 'family', family: '旋转机械' },
  motor: { title: '电机', kind: 'family', family: '旋转机械', note: '减速机也落这里' },
  agitator: { title: '搅拌器', kind: 'family', family: '旋转机械' },
  tank: { title: '立式容器', kind: 'family', family: '容器', note: '换热器/塔/过滤器也落这里（立式筒体近似）' },
  instrument: { title: '仪表（立柱式）', kind: 'family', family: '仪表', note: '压力表/温度计/水表/燃气表/电表共用立柱表头' },
  'valve:control': { title: '控制阀（通用）', kind: 'family', family: '阀门', note: '截止阀/调节阀/三通阀共用圆顶执行器形' },
  compressor: { title: '压缩机', kind: 'family', family: '旋转机械', note: '螺杆机示意（宿主 registerTwinModel 注册）' },
  'wt-turbine': { title: '风力发电机', kind: 'dedicated', note: 'img2threejs 管线产物：上风向三叶 HAWT（塔筒+机舱+叶轮 loft）' },
  'forma-bracket': { title: 'Sculta 支架（GLB）', kind: 'dedicated', note: 'Sculta 建模引擎（原名 Forma）产出 GLB，经 glb-models.ts B2 桥注册' },
  'cabinet': { title: '电气柜（GLB · 铰链门）', kind: 'dedicated', note: 'Sculta 产 GLB：柜门是铰链件，选中即绕铰链摆开，露出柜内元件' },
  // —— 新能源（2026-12-09，光伏电站示例）：六件各自定做，互不共用 ——
  'pv-array': { title: '光伏阵列', kind: 'dedicated', note: '四腿 + 倾斜框架 + 2×4 深蓝面板' },
  'pv-inverter': { title: '组串逆变器', kind: 'dedicated', note: '立柜 + 三道散热格栅 + LCD + 双灯' },
  'pv-transformer': { title: '配电变压器', kind: 'dedicated', note: '油箱 + 两侧散热片 + 3 组套管 + 冷却箱' },
  'pv-breaker': { title: '开关柜（断路器）', kind: 'dedicated', note: '柜体 + 门面 + 分合闸手柄 + 双灯' },
  'pv-busbar': { title: '汇流母线', kind: 'dedicated', note: '2.6 m 桥架 + 发光铜排 + 支柱（层高固定）' },
  'pv-battery': { title: '储能电池柜', kind: 'dedicated', note: '三层模组 + SoC 条按 level 缩放' },
  // —— 场景设备（2026-12-28，voltrus 垂直场景四件）：各自定做，互不共用 ——
  genset: { title: '柴油发电机组', kind: 'dedicated', note: 'skid + 发动机机体 + 发电机圆筒 + 散热器格栅 + 冷却风扇随运行转 + 排气管 + 控制箱' },
  'tank-horizontal': { title: '卧式罐', kind: 'dedicated', note: '两个鞍座 + 卧式半透明筒体 + 封头 + 人孔 + 爬梯；液位按 level 自底缩放' },
  'power-meter': { title: '电表', kind: 'dedicated', note: '立柱表箱 + LCD + 刻度弧 + 三色灯（运行 / 脉冲 / 故障）+ 3 个铜端子' },
  conveyor: { title: '皮带输送机', kind: 'dedicated', note: '纵梁 + 皮带 + 支腿 + 两端滚筒随运行转（带对比色条）+ 托辊 + 箱子前行' },
  // —— 水厂设备（2026-12-28，voltrus WTP 三张画面）：三件各自定做，互不共用 ——
  clarifier: { title: '澄清池', kind: 'dedicated', note: '混凝土圆池 + 中心竖轴 + 横跨池面的传动桥随运行绕 y 转 + 桥端走道 + 池底斜刮泥臂 + 出水堰薄边' },
  'gravity-filter': { title: '重力滤池', kind: 'dedicated', note: '敞口方池 + 顶部堰 + 中部深色砂层 + 底部集水管排 + 反洗进水管；水头损失条按 live.value/3 缩放' },
  'air-blower': { title: '罗茨鼓风机', kind: 'dedicated', note: '机座 + 双转子腔机壳 + 电机 + 皮带护罩 + 立式出口消音器；两转子反向旋转' },
  switch: { title: '开关', kind: 'family', family: '电气', note: '内核内置键；当前无图元使用（清单会标"未使用"）' },
}

/** 查一个键的目录条目（未登记返回 undefined——清单会标 `uncatalogued`） */
export function modelCatalogOf(key: string | null | undefined): TwinModelMeta | undefined {
  return key ? MODEL_CATALOG[key] : undefined
}
