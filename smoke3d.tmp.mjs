import { chromium } from 'playwright'
const browser = await chromium.launch({ executablePath: '/home/ncpe/.local/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
const errors = []
page.on('pageerror', e => errors.push(e.message.slice(0,150)))
page.on('console', m => { if (m.type()==='error' && !/favicon|widgets/.test(m.text())) errors.push(m.text().slice(0,150)) })
await page.goto('http://127.0.0.1:5297/login')
await page.fill('input[type="text"]','admin'); await page.fill('input[type="password"]','admin')
await page.click('button:has-text("登录")'); await page.waitForURL('http://127.0.0.1:5297/')
// 3D 列表页
await page.goto('http://127.0.0.1:5297/screens3d'); await page.waitForTimeout(2500)
const cards = await page.locator('.screen-card').count()
console.log('3D LIST cards =', cards)
// 3D 编辑页（iot-plant-3d 或任一场景；先看列表页第一个卡片名）
const firstName = await page.locator('.screen-card .name, .screen-card').first().textContent().catch(()=> 'n/a')
console.log('first 3D card text =', (firstName||'').trim().slice(0,40))
await page.goto('http://127.0.0.1:5297/edit3d/iot-plant-3d'); await page.waitForTimeout(6000)
const canvas = await page.locator('canvas').count()
const viewport = await page.locator('.viewport-container, canvas').count()
const tree = await page.locator('.scene-tree-panel, [class*="scene-tree"]').count()
console.log('3D EDIT canvas =', canvas, 'viewport/tree =', viewport, tree)
await page.screenshot({ path: '/tmp/v2-3d-edit.png' })
// 3D 运行页
await page.goto('http://127.0.0.1:5297/view3d/iot-plant-3d'); await page.waitForTimeout(8000)
const rcanvas = await page.locator('canvas').count()
console.log('3D RUN canvas =', rcanvas)
await page.screenshot({ path: '/tmp/v2-3d-run.png' })
console.log('PAGE ERRORS =', errors.length, errors.slice(0,5))
await browser.close()
