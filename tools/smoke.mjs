import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-gpu-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 940 }, deviceScaleFactor: 1 });
const logs = [];
page.on('console', m => { if (['error','warning'].includes(m.type())) logs.push(m.type().toUpperCase() + ': ' + m.text().slice(0,300)); });
page.on('pageerror', e => logs.push('PAGEERROR: ' + e.message.slice(0,500)));
page.on('requestfailed', r => logs.push('REQFAIL: ' + r.url().slice(0,120) + ' ' + (r.failure()?.errorText || '')));
await page.goto('file:///E:/DSH/Weap/index.html', { waitUntil: 'load', timeout: 60000 });
try { await page.waitForFunction(() => window.__shotforgeReady === true, null, { timeout: 45000 }); } catch (e) { logs.push('READY_TIMEOUT: ' + await page.evaluate(() => (document.getElementById('loaderText')?.textContent || '')).catch(()=> '')); }
await page.waitForTimeout(2500);
await page.screenshot({ path: 'E:/DSH/Weap/.tmp/shot1.png' });
const info = await page.evaluate(() => ({ ready: window.__shotforgeReady, hasSF: !!window.__sf, drawCalls: window.__sf?.renderer?.info.render.calls, tris: window.__sf?.renderer?.info.render.triangles, geos: window.__sf?.renderer?.info.memory.geometries, tex: window.__sf?.renderer?.info.memory.textures, parts: window.__sf?.app?.activeParts?.size, previews: Object.keys(window.__sf?.app?.previews || {}).length, templates: Object.keys(window.__sf?.app?.templates || {}).length, cardName: document.querySelector('.wc-name')?.textContent, cardRarity: document.querySelector('.wc-badge')?.textContent }));
console.log(JSON.stringify({ info, logs }, null, 1));
await browser.close();