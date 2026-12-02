import { chromium } from 'playwright'
const b = await chromium.launch({ executablePath: '/home/ncpe/.local/bin/chromium' })
const p = await b.newPage()
await p.goto('http://127.0.0.1:5298/login')
await p.fill('input[type="text"]','admin'); await p.fill('input[type="password"]','admin')
await p.click('button:has-text("登录")'); await p.waitForURL('**/')
await p.evaluate(() => localStorage.setItem('webhmi_theme','dark'))
await p.goto('http://127.0.0.1:5298/edit3d/iot-plant-3d')
await p.waitForSelector('.mt-scene-editor'); await p.waitForTimeout(2000)
const r = await p.evaluate(() => {
  const el = document.querySelector('.mt-scene-editor')
  const sheets = []
  for (const sheet of document.styleSheets) {
    let list; try { list = sheet.cssRules } catch { continue }
    for (const rule of list) {
      if (rule.selectorText?.includes('mt-scene-editor') && rule.style?.background) {
        sheets.push({ sel: rule.selectorText.slice(0,80), bg: rule.style.background, cssText: rule.cssText.slice(0,150) })
      }
    }
  }
  return { computed: getComputedStyle(el).backgroundColor, tag: el.tagName, attrs: [...el.attributes].map(a=>a.name).join(','), rules: sheets.slice(0,4) }
})
console.log(JSON.stringify(r, null, 1))
await b.close()
