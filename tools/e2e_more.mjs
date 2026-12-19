import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-gpu-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 940 } });
const page = await ctx.newPage();
const logs = [];
page.on('console', m => { if (m.type() === 'error') logs.push('ERR: ' + m.text().slice(0,260)); });
page.on('pageerror', e => logs.push('PAGEERROR: ' + e.message.slice(0,400)));
await page.goto('file:///E:/DSH/Weap/index.html', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.__shotforgeReady === true, null, { timeout: 45000 });
await page.evaluate(() => localStorage.removeItem('shotforge_v1'));
const state = () => page.evaluate(() => { const s = window.__sf.app.weapon; const st = window.__sf.C.calcStats(s); return { name: window.__sf.C.buildName(s, st), rarity: st.rarity, barrels: s.barrelIds, feedMode: s.feedMode, feeds: s.feedIds, grip: s.gripId, sight: s.sightId, acc: s.accessoryIds, count: s.barrelCount, feedCount: s.feedCount, parts: st.nonBodyParts, card: document.querySelector('.wc-name')?.textContent, toast: document.getElementById('toast')?.textContent, status: document.getElementById('vpStatus')?.textContent }; });
const shot = async (n, w=1300) => { await page.waitForTimeout(w); await page.screenshot({ path: 'E:/DSH/Weap/.tmp/' + n + '.png' }); };
// --- A. Револьвер из генератора
await page.click('[data-mode=gen]'); await page.click('#rarPicker [data-rarity="3"]'); await page.click('#typePicker [data-type=revolver]'); await page.fill('#genSeed','7'); await page.click('#btnGenerate'); await shot('m1_revolver', 2300);
console.log('REVOLVER', JSON.stringify(await state()));
// --- B. Ручной револьвер: барабан 6 → 12
await page.click('[data-mode=build]'); await page.waitForTimeout(300);
await page.click('#composition [data-feedmode] [data-mode=drum]'); await shot('m2_drum6', 1500);
console.log('DRUM6', JSON.stringify(await state()));
await page.click('#typeTabs [data-tab=drum]'); await page.click('[data-part=drum_12]'); await shot('m3_drum12', 1700);
console.log('DRUM12', JSON.stringify(await state()));
// --- C. 4 ствола + 3 магазина вручную (не electric)
await page.click('#typeTabs [data-tab=magazine]'); await page.click('[data-part=mag_small]'); await page.waitForTimeout(400);
await page.click('#composition [data-step="feed"] [data-n="3"]'); await page.waitForTimeout(400);
await page.click('#composition [data-feedmode] [data-mode=magazine]'); await page.waitForTimeout(500);
const st1 = await state(); console.log('MANUAL_MAG', JSON.stringify(st1));
await page.click('#typeTabs [data-tab=barrel]');
await page.click('#composition [data-step="barrel"] [data-n="4"]'); await page.waitForTimeout(500);
await page.click('#composition .chip[data-slot=barrel][data-idx="0"]'); await page.click('[data-part=barrel_long]'); await page.waitForTimeout(300);
await page.click('#composition .chip[data-slot=barrel][data-idx="1"]'); await page.click('[data-part=barrel_shotgun]'); await page.waitForTimeout(300);
await page.click('#composition .chip[data-slot=barrel][data-idx="2"]'); await page.click('[data-part=barrel_shotgun]'); await page.waitForTimeout(300);
await page.click('#composition .chip[data-slot=barrel][data-idx="3"]'); await page.click('[data-part=barrel_suppressor]'); await page.waitForTimeout(400);
await page.click('#composition .chip[data-slot=feed][data-idx="0"]'); await page.waitForTimeout(200);
await page.click('#composition [data-step="feed"] [data-n="3"]'); await page.waitForTimeout(400);
await page.click('#composition .chip[data-slot=feed][data-idx="1"]'); await page.click('[data-part=mag_drum_large]'); await page.waitForTimeout(400);
await shot('m4_4barrels_3mags', 2000);
console.log('MANUAL_4x3', JSON.stringify(await state()));
// --- D. заблокированная батарея (нет electric) — тост
await page.click('#typeTabs [data-tab=battery]'); await page.click('[data-part=battery_small]'); await page.waitForTimeout(500);
console.log('LOCKED_BATTERY', JSON.stringify(await state()));
// --- E. сброс прицела и повторная сборка
await page.click('#composition [data-slot=sight] [data-remove]'); await page.waitForTimeout(600);
console.log('SIGHT_REMOVED', JSON.stringify(await state()));
await page.click('#btnReplay'); await page.waitForTimeout(500); await page.screenshot({ path: 'E:/DSH/Weap/.tmp/m5_replay_mid.png' }); await page.waitForTimeout(1400);
// --- F. сохранение и перезагрузка
const before = await state(); await page.reload({ waitUntil: 'load' }); await page.waitForFunction(() => window.__shotforgeReady === true, null, { timeout: 45000 }); await page.waitForTimeout(1200); const after = await state();
console.log('PERSIST', before.name === after.name && JSON.stringify(before.barrels) === JSON.stringify(after.barrels) && JSON.stringify(before.feeds) === JSON.stringify(after.feeds));
// --- G. адаптив 1280
await page.setViewportSize({ width: 1280, height: 860 }); await shot('m6_1280', 1200);
await page.setViewportSize({ width: 390, height: 844 }); await shot('m7_mobile', 1200);
console.log('LOGS', JSON.stringify(logs));
await browser.close();