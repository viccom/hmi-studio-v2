import { chromium } from 'playwright'
const b = await chromium.launch({ executablePath: '/home/ncpe/.local/bin/chromium' })
const p = await b.newPage()
await p.goto('http://127.0.0.1:5298/login')
await p.fill('input[type="text"]','admin'); await p.fill('input[type="password"]','admin')
await p.click('button:has-text("登录")'); await p.waitForURL('**/')
await p.evaluate(() => localStorage.setItem('webhmi_theme','dark'))
await p.goto('http://127.0.0.1:5298/edit3d/iot-plant-3d')
await p.waitForSelector('.mt-scene-editor'); await p.waitForTimeout(2500)
const r = await p.evaluate(() => {
  const el = document.querySelector('.mt-scene-editor')
  const cs = getComputedStyle(el)
  return { bg: cs.backgroundColor, elBg: cs.getPropertyValue('--el-bg-color'), hmi: cs.getPropertyValue('--hmi-chrome-bg'), dark: document.documentElement.classList.contains('dark') }
})
console.log(JSON.stringify(r))
await b.close()
