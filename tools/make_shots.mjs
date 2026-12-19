import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-gpu-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1680, height: 980 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type()==='error') errs.push(m.text()); });
await page.goto('file:///E:/DSH/Weap/index.html', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.__shotforgeReady === true, null, { timeout: 45000 });
await page.evaluate(() => { localStorage.removeItem('shotforge_v1'); window.__sf.app.weapon = window.__sf.C.createDefaultState(); window.__sf.app.weapon.source = 'manual'; window.__sf.applyWeapon({ animate: false }); window.__sf.frameCamera(); });
await page.waitForTimeout(400);
await page.evaluate(() => { window.__sf.app.autoRotate = false; window.__sf.controls.autoRotate = false; });
await page.waitForTimeout(1600);
await page.screenshot({ path: 'E:/DSH/Weap/docs/screenshots/01-constructor.png' });
// legendary generator
await page.click('[data-mode=gen]'); await page.click('#rarPicker [data-rarity="5"]'); await page.click('#btnGenerate');
await page.waitForTimeout(700);
await page.evaluate(() => { window.__sf.applyRecipe('zeuswrath'); document.querySelector('.panel-left').scrollTop = 0; });
await page.waitForTimeout(2600);
await page.screenshot({ path: 'E:/DSH/Weap/docs/screenshots/02-generator-legendary.png' });
// revolver drum 12
await page.evaluate(() => { const C = window.__sf.C; const s = C.normalizeState({ bodyId:'body_futuristic', barrelIds:['barrel_suppressor','barrel_short'], barrelCount:2, feedMode:'drum', feedIds:['drum_12'], feedCount:1, gripId:'grip_straight', sightId:'sight_holo', accessoryIds:[] }); s.source='manual'; window.__sf.app.weapon = s; window.__sf.app.mode='build'; window.__sf.app.buildTab='drum'; document.querySelectorAll('#modeTabs .mode-tab').forEach(b => b.classList.toggle('active', b.dataset.mode==='build')); document.getElementById('buildPanel').classList.remove('hidden'); document.getElementById('genPanel').classList.add('hidden'); window.__sf.applyWeapon({ animate:false, frameCamera:true }); });
await page.waitForTimeout(1500);
await page.screenshot({ path: 'E:/DSH/Weap/docs/screenshots/03-revolver-drum12.png' });
// manual 4 barrels + 3 magazines
await page.evaluate(() => { const C = window.__sf.C; const s = C.normalizeState({ bodyId:'body_tactical', barrelIds:['barrel_long','barrel_shotgun','barrel_shotgun','barrel_suppressor'], barrelCount:4, feedMode:'magazine', feedIds:['mag_small','mag_drum_large','mag_small'], feedCount:3, gripId:'grip_straight', sightId:'sight_holo', accessoryIds:['acc_laser'] }); s.source='manual'; window.__sf.app.weapon = s; window.__sf.app.buildTab='barrel'; window.__sf.applyWeapon({ animate:false, frameCamera:true }); });
await page.waitForTimeout(1600);
await page.screenshot({ path: 'E:/DSH/Weap/docs/screenshots/04-four-barrels.png' });
console.log('ERR', JSON.stringify(errs));
await browser.close();