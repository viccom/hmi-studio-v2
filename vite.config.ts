import { fileURLToPath, URL, pathToFileURL } from 'node:url'
import { join } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'

// hmi-studio-v2：2D HMI 复刻（自研 @iotgit/hmi-core 驱动）
// 不装 UnoCSS/svg-icons：hmi-core 的 build 产物（dist/style.css）已含原子类与 sprite 注册。

// 仿真后端（docs/plans/2026-12-07-sim-backend.md）：RSIOT_SIM=1 时 /api → 内置 sim server，
// 无需 rs-iot 即可跑全流程（dev 与 e2e:sim 共用）。同进程启动（vite 退出即停）；
// 画面/实时/告警/命令全部由 src/mock-backend 的确定性仿真提供。
const SIM = process.env.RSIOT_SIM === '1'
const SIM_PORT = Number(process.env.SIM_PORT ?? 21000)

function simBackend(): Plugin {
  return {
    name: 'hmi-sim-backend',
    apply: 'serve',
    async configureServer(server) {
      // vite 会把 config 打包到临时文件执行——相对 import 会指向临时目录，必须走 cwd 绝对路径
      const { startSim } = await import(pathToFileURL(join(process.cwd(), 'scripts/sim-server.mjs')).href)
      const h = await startSim({ port: SIM_PORT, interval: Number(process.env.SIM_INTERVAL ?? 1000) })
      server.config.logger.info(`[sim-backend] ${h.url}（RSIOT_SIM=1，rs-iot 不需要）`, { timestamp: true })
      // vite 退出时同进程收尾（存 stop 引用——注意不能写成 h.stop() 立即调用）
      server.httpServer?.once('close', () => { void h.stop() })
    },
  }
}

export default defineConfig(({ mode }) => ({
  base: mode === 'production' ? '/hmi/' : '/',
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
    dedupe: ['vue'],
  },
  plugins: [vue(), ...(SIM ? [simBackend()] : [])],
  // 关键：排除 hmi-core 预打包——否则裸 import 走 .vite/deps 副本、
  // 而动态 import 走 dist 原件，出现双 leftAsideStore 实例（注册表不共享，
  // 左侧面板只剩内置 7 图元）。排除后全仓共用同一个 dist 模块实例。
  optimizeDeps: { exclude: ['@iotgit/hmi-core'] },
  server: {
    port: 5274,
    host: true,
    proxy: {
      // 声明顺序：具体前缀必须在通配 /api 之前
      // /api/agent：AI 助手（生产经 gateway 反代到 reasonix serve）。
      // AGENT_BASE 仅本机联调用：可指向 warden 的 token 注入桥（见 warden/reasonix-rsiot/agent-bridge.mjs）。
      '/api/agent': { target: process.env.AGENT_BASE ?? 'http://127.0.0.1:18080', changeOrigin: true },
      '/api/gw': { target: 'http://127.0.0.1:18080', changeOrigin: true },
      '/api': { target: SIM ? `http://127.0.0.1:${SIM_PORT}` : (process.env.RSIOT_BASE ?? 'http://127.0.0.1:20000'), changeOrigin: true },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],
  },
} as never))
