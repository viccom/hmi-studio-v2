import { chromium } from 'playwright'
const b = await chromium.launch({ executablePath: '/home/ncpe/.local/bin/chromium' })
const p = await b.newPage({ viewport: { width: 1600, height: 900 } })
await p.goto('http://127.0.0.1:5298/login')
await p.fill('input[type="text"]','admin'); await p.fill('input[type="password"]','admin')
await p.click('button:has-text("登录")'); await p.waitForURL('**/')
await p.evaluate(() => localStorage.setItem('webhmi_theme','dark'))
await p.goto('http://127.0.0.1:5298/edit/water-demo-m3')
await p.waitForSelector('#mtCanvasArea'); await p.waitForTimeout(2000)
const r = await p.evaluate(() => {
  const fs = [...document.querySelectorAll('#mt-edit .el-footer, footer.el-footer, .el-footer')]
  return fs.map(f => ({ h: f.getBoundingClientRect().height, visible: f.offsetParent !== null, cls: f.className.slice(0,40), parent: f.parentElement?.className.slice(0,40) }))
})
console.log(JSON.stringify(r, null, 1))
await b.close()
