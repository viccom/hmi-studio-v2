import { chromium } from 'playwright'
const b = await chromium.launch({ executablePath: '/home/ncpe/.local/bin/chromium' })
const p = await b.newPage()
await p.goto('http://127.0.0.1:5294/login')
await p.fill('input[type="text"]','admin'); await p.fill('input[type="password"]','admin')
await p.click('button:has-text("登录")'); await p.waitForURL('**/')
await p.evaluate(() => localStorage.setItem('webhmi_theme','dark'))
await p.goto('http://127.0.0.1:5294/edit3d/iot-plant-3d')
await p.waitForSelector('.mt-scene-editor'); await p.waitForTimeout(2000)
const r = await p.evaluate(() => {
  const el = document.querySelector('.mt-scene-editor')
  // 找到所有 bg 规则 + 计算值 + 看看 element 上有没有别的 bg 声明
  const rules = []
  for (const sheet of document.styleSheets) {
    let list; try { list = sheet.cssRules } catch { continue }
    for (const rule of list) {
      const sel = rule.selectorText || ''
      if (sel.includes('mt-scene-editor') && rule.style?.backgroundColor) {
        rules.push({ sel: sel.slice(0,90), bg: rule.style.backgroundColor })
      }
    }
  }
  return { computed: getComputedStyle(el).backgroundColor, rules, hmi: getComputedStyle(el).getPropertyValue('--hmi-chrome-bg') }
})
console.log(JSON.stringify(r, null, 1))
await b.close()
