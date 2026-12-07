import { createApp } from 'vue'
import App from './App.vue'
import { router } from './router'
import { setOnUnauthorized } from './lib/api'
import { logout, bootstrapCookieSession } from './lib/auth'
import { initTheme } from './lib/theme'
import { registerSymbolComponents } from './symbols'
import { applyTwinLeftTitles } from './twin/left-titles'
import { registerDemoTwinModels } from './twin/custom-models'
import { setPluginHost } from './symbols/plugin-loader'
import ElementPlus from 'element-plus'
import 'element-plus/dist/index.css'
// element-plus 深色变量（html.dark 挂载生效；T16 工业深色默认）
import 'element-plus/theme-chalk/dark/css-vars.css'
import '@iotgit/hmi-core/dist/style.css'
// 3D 组件（MtSceneEditor/MtSceneViewer）的 scoped css 打进 hmi-core.css（B2 拆包子构建产物）
import '@iotgit/hmi-core/dist/hmi-core.css'
// 孪生视图（MtTwinViewer）的 scoped css 单独成包（./twin ESM 子出口的配套样式，0.16 新增）
import '@iotgit/hmi-core/dist/hmi-twin.css'
// 全局盒模型 reset（R50）：去浏览器默认 body margin=8px，100vh 页面不再溢出裁切底部状态栏
import './styles/reset.css'
// 画面列表页共享样式（2D / 3D 两页共用：顶栏/卡片墙/分组/新建卡）
import './styles/screen-list.css'
// 主题桥（最后加载保证覆盖优先级）：--el-* 色板对齐控制台 main.css——两前端视觉单点统一
import './styles/theme-bridge.css'

// 主题先于挂载应用（防首帧闪白）：读 webhmi_theme（默认 dark，与控制台共享）→ html.dark
initTheme()

// 401 全局兜底：任何 api() 调用未显式传回调时，token 失效即清态回登录页
setOnUnauthorized(() => { logout(); router.replace('/login') })

// 旧会话自愈：镜像 token 在而 cookie 缺失时静默换发（SSE 依赖 cookie）
bootstrapCookieSession()

// vue/custom-svg 型图元全局组件注册（批 B）：持 app 实例处——先于任何视图的
// registerSymbols()（registerConfig），maotu bs(tag) 拖入/渲染时可达（见 symbols/index.ts）
const app = createApp(App)
registerSymbolComponents(app)
// 左面板两条系统连线的显示名（K2）：内核零行业词，名字由宿主决定；漏改竖向那条就会留下两个'管线'
applyTwinLeftTitles()
// K4：宿主自带的 3D 形状（行业包 pi-compressor 的模型键指向这里；插件包同款用法）
registerDemoTwinModels()
// 插件宿主（P3b）：app.component 续注的持有者（loader 注册 vue 型插件组件用）
setPluginHost(app)
import { createPinia } from 'pinia'
app.use(router).use(ElementPlus).use(createPinia()).mount('#app')

