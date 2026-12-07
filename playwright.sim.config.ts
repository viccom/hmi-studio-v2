import { existsSync } from 'node:fs'
import { defineConfig } from '@playwright/test'

/** 浏览器定位：CHROME_PATH > 本机常见安装位 > playwright 自带（缺 executablePath） */
function chromePath(): string | undefined {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH
  const candidates = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/home/ncpe/.local/bin/chromium',
  ]
  return candidates.find((c) => existsSync(c))
}

/**
 * 仿真模式 e2e（docs/plans/2026-12-07-sim-backend.md M5）：不依赖 rs-iot。
 * - webServer 用 `RSIOT_SIM=1` 起 vite（vite 插件同进程拉起 sim backend :21095）
 * - 端口 5295 与真后端 e2e（5294）错开，两套可同时在场
 * - 只跑 e2e/sim/*.spec.ts（写断言用 e2e-sim-* 命名空间；内存态重启即回 seed）
 *
 * 用法：npm run e2e:sim
 */
const exec = chromePath()
export default defineConfig({
  testDir: './e2e/sim',
  timeout: 120_000,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:5295',
    ...(exec ? { launchOptions: { executablePath: exec } } : {}),
  },
  webServer: {
    command: 'node scripts/sim-vite-server.mjs',
    url: 'http://127.0.0.1:5295',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
})
