import { defineConfig } from '@playwright/test'

// hmi-studio-v2：2D HMI 复刻验收
// 关键：**不设 globalSetup**——hmi-studio 的 globalSetup 会无条件 PUT 覆盖 27 个长期资产。
// v2 只播种自己的 e2e-v2-* 画面（各 spec 内 beforeEach/afterAll 自行管理）。
export default defineConfig({
  testDir: 'e2e',
  // e2e/sim/ = 仿真模式套件（不需要 rs-iot），只归 playwright.sim.config.ts 跑
  testIgnore: ['**/sim/**'],
  timeout: 120_000,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:5294',
    // 复用本机 Chromium，避免下载 Playwright 自带浏览器
    launchOptions: { executablePath: process.env.CHROME_PATH ?? '/home/ncpe/.local/bin/chromium' },
  },
  webServer: {
    command: 'npx vite --port 5294 --strictPort',
    url: 'http://127.0.0.1:5294',
    reuseExistingServer: !process.env.CI,
    timeout: 40_000,
  },
})
