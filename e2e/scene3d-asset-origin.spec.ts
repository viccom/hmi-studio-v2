import { expect, test } from '@playwright/test'
import { loginAsAdmin } from './helpers'

/**
 * 3D 模型资产 origin 契约（2026-12-03）：GLTF 模型已入库 `public/models/`，
 * 数据入口把 v1 制作期的遗留绝对 URL（meteor3d-server :3002，已退役）重写到同源。
 *
 * 锁两件事：①不得再向遗留 origin 发请求（服务器不在了，发了就是加载失败）；
 * ②机器人场景全量恢复（43/43，无「场景未完整加载」对话框）。用真实长期资产
 * `iot-robot-hall-3d`（只读 GET，符合数据隔离约定）。
 */

const SCENE = 'iot-robot-hall-3d'

test.describe('3D 模型资产 origin（遗留 3002 → 仓库同源）', () => {
  for (const path of [`/view3d/${SCENE}`, `/edit3d/${SCENE}`]) {
    test(`${path}：零遗留请求 + 43/43 全量恢复`, async ({ page }) => {
      const legacyRequests: string[] = []
      page.on('request', (r) => {
        if (r.url().includes(':3002')) legacyRequests.push(r.url())
      })
      await loginAsAdmin(page)
      await page.goto(path)
      await expect(page.locator('canvas').first()).toBeVisible({ timeout: 60_000 })
      await page.waitForTimeout(2500)

      const text = (await page.locator('body').innerText()).replace(/\s+/g, ' ')
      expect(text).not.toContain('场景未完整加载')
      expect(text).not.toMatch(/失败 [1-9]/)
      expect(legacyRequests, 'GLTF 必须从仓库同源加载，不得再打遗留 origin').toEqual([])
    })
  }
})
