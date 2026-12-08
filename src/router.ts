import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'
import { tokenStore } from './lib/api'

// /dev/* 是研究资产（spike/probe），不进导航不进守卫
const routes: RouteRecordRaw[] = [
  { path: '/login', component: () => import('./views/LoginView.vue') },
  // 2D 画面：列表 / 运行（3D 与 AI 均已是静态注册/全局挂载，不再有可选模块贡献路由）
  { path: '/', component: () => import('./views/ScreenListView.vue') },
  { path: '/view/:id', component: () => import('./views/ViewView.vue') },
  // 3D 孪生已并入运行页顶部导航（并排 / 2D / 3D）；旧深链 /twin/:id 保留兼容 → 运行页 3D 模式
  {
    path: '/twin/:id',
    redirect: (to) => ({ path: `/view/${String(to.params.id)}`, query: { ...to.query, mode: '3d' } }),
  },
  { path: '/edit/:id', component: () => import('./views/EditView.vue') },
  // 3D 模型映射（工具页，2026-12-08）：全库图元的 专属/族共用/灰盒/不进 3D 四类清单。
  // 路径用 /twin-models 而不是 /twin/models —— /twin/:id 是旧深链重定向，会抢走 id='models'
  { path: '/twin-models', component: () => import('./views/TwinModelsView.vue') },
  // 3D 组态（里程碑 B3）：页面壳在本仓，编辑/运行组件来自内核 ./3d
  { path: '/screens3d', component: () => import('./modules3d/views/ScreenList3DView.vue') },
  { path: '/view3d/:id', component: () => import('./modules3d/views/Scene3DHost.vue') },
  { path: '/edit3d/:id', component: () => import('./views/Scene3DEditHost.vue') },
]

// BASE_URL 随部署形态：dev '/'；build '/hmi/'（gateway hmi_dist 前缀——T18 vite.config）
export const router = createRouter({ history: createWebHistory(import.meta.env.BASE_URL), routes })

router.beforeEach((to) => {
  const publicPath = to.path === '/login' || to.path.startsWith('/dev/')
  if (!publicPath && !tokenStore.get()) return '/login'
  // 已登录不再回登录页（登录成功 replace('/') 后守卫兜底）
  if (to.path === '/login' && tokenStore.get()) return '/'
})
