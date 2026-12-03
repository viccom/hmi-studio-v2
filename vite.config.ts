import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// hmi-studio-v2：2D HMI 复刻（自研 @iotgit/hmi-core 驱动）
// 不装 UnoCSS/svg-icons：hmi-core 的 build 产物（dist/style.css）已含原子类与 sprite 注册。
export default defineConfig(({ mode }) => ({
  base: mode === 'production' ? '/hmi/' : '/',
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
    dedupe: ['vue'],
  },
  plugins: [vue()],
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
      '/api': { target: process.env.RSIOT_BASE ?? 'http://127.0.0.1:20000', changeOrigin: true },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],
  },
} as never))
