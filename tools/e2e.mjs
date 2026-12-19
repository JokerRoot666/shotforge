import { chromium } from 'playwright-core';
import fs from 'node:fs';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-gpu-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 940 }, acceptDownloads: true });
const page = await ctx.newPage();
const logs = [];
page.on('console', m => { if (m.type() === 'error') logs.push('ERR: ' + m.text().slice(0,260)); });
page.on('pageerror', e => logs.push('PAGEERROR: ' + e.message.slice(0,400)));
await page.goto('file:///E:/DSH/Weap/index.html', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.__shotforgeReady === true, null, { timeout: 45000 });
const snap = async (name, wait=1300) => { await page.waitForTimeout(wait); await page.screenshot({ path: 'E:/DSH/Weap/.tmp/' + name + '.png' }); };
const card = async () => page.evaluate(() => ({ name: document.querySelector('.wc-name')?.textContent, badge: document.querySelector('.wc-badge')?.textContent, sub: document.querySelector('.wc-sub')?.textContent, vals: [...document.querySelectorAll('.s-val')].map(e=>e.textContent), ammo: document.querySelector('.ammo-tag')?.textContent, note: document.getElementById('genNote')?.textContent, parts: window.__sf.app.activeParts.size, feedMode: window.__sf.app.weapon.feedMode, rar: window.__sf.C.calcStats(window.__sf.app.weapon).rarity }));
console.log('START', JSON.stringify(await card()));
// 1) генератор: легендарный, любой тип
await page.click('[data-mode=gen]');
await page.click('#rarPicker [data-rarity="5"]');
await page.click('#btnGenerate');
await snap('g1_legendary', 2200);
console.log('LEGENDARY', JSON.stringify(await card()));
// 2) рецепт Гнев Зевса (4 ствола)
await page.click('[data-recipe=zeuswrath]');
await snap('g2_zeus', 2400);
console.log('ZEUS', JSON.stringify(await card()));
// перезарядка через кнопку
await page.click('#btnReload'); await page.waitForTimeout(450); await page.screenshot({ path: 'E:/DSH/Weap/.tmp/g3_reload_mid.png' }); await page.waitForTimeout(1400);
console.log('RELOAD_STATUS', await page.textContent('#vpStatus'));
// 3) генератор: дробовик редкий (3), сид 42
await page.click('#rarPicker [data-rarity="3"]'); await page.click('#typePicker [data-type=shotgun]');
await page.fill('#genSeed', '42'); await page.click('#btnGenerate'); await snap('g4_shotgun_t3', 2200);
console.log('SHOTGUN', JSON.stringify(await card()));
// 4) ручной конструктор: вкладка стволы, добавить 2-й ствол, поставить элементальный
await page.click('[data-mode=build]'); await page.waitForTimeout(300);
await page.click('#typeTabs [data-tab=barrel]');
await page.click('#composition [data-step="barrel"] [data-n="2"]'); await page.waitForTimeout(700);
await page.click('[data-part=barrel_elemental]'); await page.waitForTimeout(900);
console.log('AFTER_ELECTRIC', JSON.stringify(await card()));
await page.click('#typeTabs [data-tab=battery]'); await snap('b1_battery_tab', 700);
await page.click('[data-part=battery_magnetic]'); await page.waitForTimeout(900);
await page.click('#typeTabs [data-tab=barrel]'); await page.click('[data-part=barrel_legend_zeus]'); await snap('b2_manual_zeus', 1900);
console.log('MANUAL_ZEUS', JSON.stringify(await card()));
// 5) экспорт glb
const [download] = await Promise.all([ page.waitForEvent('download', { timeout: 20000 }), page.click('#btnTopExport') ]);
const dlPath = 'E:/DSH/Weap/.tmp/' + download.suggestedFilename(); await download.saveAs(dlPath);
console.log('EXPORT', download.suggestedFilename(), fs.statSync(dlPath).size);
// 6) фильтры
await page.click('#typeTabs [data-tab=grip]'); await page.selectOption('#filterMan', 'molot'); await page.waitForTimeout(300);
console.log('FILTER_GRIPS', await page.locator('#partsGrid .part-card').count(), await page.locator('#partsGrid .pc-name').allTextContents());
await page.selectOption('#filterMan', ''); await page.selectOption('#filterRar', '5'); await page.waitForTimeout(200);
console.log('FILTER_R5_GRIPS', await page.locator('#partsGrid .pc-name').allTextContents());
// 7) схема
await page.click('#btnSchema'); await page.waitForTimeout(300); await page.screenshot({ path: 'E:/DSH/Weap/.tmp/b3_schema.png' }); await page.keyboard.press('Escape');
console.log('LOGS', JSON.stringify(logs));
await browser.close();