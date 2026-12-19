// Модульные тесты ядра SHOTFORGE (Node, без внешних зависимостей).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const ctx = { console }; ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'src', 'core.js'), 'utf8'), ctx);
const C = ctx.GunCore;
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'assets', 'models_manifest.json'), 'utf8'));
const M = Object.fromEntries(manifest.map((m) => [m.id, m]));
let checks = 0;
const ok = (cond, msg) => { checks++; assert.ok(cond, msg); };
const eq = (a, b, msg) => { checks++; const ja = JSON.stringify(a), jb = JSON.stringify(b); assert.ok(ja === jb, (msg || 'eq') + ': получено ' + ja + ', ожидалось ' + jb); };

/* --- 1. Схема и целостность деталей --- */
for (const p of C.PARTS) eq(C.validatePart(p), [], 'schema: ' + p.id);
eq(C.PARTS.length, 34, 'всего деталей (3 основы + 31 съёмная/уникальная)');
ok(Object.keys(C.PART_BY_ID).length === C.PARTS.length, 'уникальные id');
const byType = (t) => C.PARTS.filter((p) => p.type === t);
eq(byType('body').length, 3, '3 основы');
for (const id of ['body_classic', 'body_tactical', 'body_futuristic']) ok(C.getPart(id), 'основа ' + id);
for (const id of ['barrel_short', 'barrel_long', 'barrel_suppressor', 'barrel_shotgun', 'barrel_elemental']) ok(C.getPart(id), 'ствол ' + id);
for (const id of ['mag_small', 'mag_medium', 'mag_large']) ok(C.getPart(id) && !C.getPart(id).ui.drum, 'прямой магазин ' + id);
eq(byType('magazine').filter((p) => p.ui.drum && p.rarity_tier < 5).length, 2, '2 базовых магазина с нижним барабаном');
ok(byType('magazine').some((p) => p.ui.drum && p.rarity_tier === 5 && p.ui.unique), 'легендарный магазин с нижним барабаном');
eq(byType('drum').map((p) => p.capacity).sort((a, b) => a - b), [6, 9, 12], 'барабаны 6/9/12');
for (const id of ['battery_small', 'battery_large', 'battery_magnetic']) ok(C.getPart(id), 'батарея ' + id);
ok(C.getPart('battery_magnetic').snap_points.mount === 'magnetic', 'магнитное крепление батареи');
for (const id of ['grip_straight', 'grip_ergo', 'grip_wood']) ok(C.getPart(id), 'рукоять ' + id);
for (const id of ['sight_iron', 'sight_holo', 'sight_scope']) ok(C.getPart(id), 'прицел ' + id);
for (const id of ['acc_laser', 'acc_launcher']) ok(C.getPart(id), 'обвес ' + id);
ok(C.PARTS.every((p) => ['bullet', 'shotgun'].includes(p.ammo_type)), 'ammo_type только bullet/shotgun');
ok(C.PARTS.every((p) => p.rarity_tier >= 1 && p.rarity_tier <= 5), 'редкость 1..5');
ok(C.PARTS.every((p) => M[p.model_path.replace('models/', '').replace('.glb', '')] || fs.existsSync(path.join(root, 'assets', 'models', path.basename(p.model_path)))), 'у каждой детали есть GLB');
for (const m of manifest) ok(fs.existsSync(path.join(root, 'assets', 'models', m.id + '.glb')), 'GLB на диске ' + m.id);

/* --- 2. Точки привязки и размеры моделей --- */
const bs = C.BODY_SNAP;
eq(bs.barrel.length, 4, '4 слота стволов');
eq(bs.feed.length, 3, '3 слота питания');
ok(bs.magnetic.length >= 2 && bs.revolver && bs.grip && bs.sight && bs.accessory_under && bs.accessory_side, 'все слоты основы');
const rx = (id) => Math.max(Math.abs(M[id].bbox_blender[0][0]), Math.abs(M[id].bbox_blender[1][0]));
ok(rx('drum_6') < rx('drum_9') && rx('drum_9') < rx('drum_12'), 'барабан 12 крупнее 9 и 6: ' + [rx('drum_6'), rx('drum_9'), rx('drum_12')].map((v) => v.toFixed(4)).join(' < '));
ok(rx('mag_drum_large') > rx('mag_drum_small'), 'нижний барабан «Вихрь» крупнее «Улитки»');
for (const m of manifest) ok(m.bytes > 2000 && m.polys > 100, 'модель не пустая: ' + m.id);

/* --- 3. Расчёт характеристик --- */
const st0 = C.normalizeState(C.createDefaultState());
const s0 = C.calcStats(st0);
ok(Math.abs(s0.damage - 25.6) < 0.051, 'урон 21×1.22 = 25.6');
eq(s0.accuracy, 100, 'точность ограничена 100%');
ok(Math.abs(s0.fireRate - 3.75) < 0.011, 'темп 4.0×0.92×1.02 = 3.75');
eq(s0.capacity, 12, 'ёмкость 12');
eq(s0.ammoType, 'bullet', 'тип боеприпаса — пули');
eq(s0.rarity, 2, 'итоговая редкость = max тиров');
eq(s0.barrelsCount, 1, 'один ствол');
eq(s0.partsCount, 6, '6 деталей с основой');
eq(C.buildName(st0), 'Вектор-Копьё «Всполох»', 'название из префиксов');

const st1 = C.normalizeState({ bodyId: 'body_classic', barrelIds: ['barrel_shotgun', 'barrel_shotgun'], barrelCount: 2, feedMode: 'magazine', feedIds: ['mag_large', 'mag_drum_small', 'mag_small'], feedCount: 3, gripId: 'grip_wood', sightId: 'sight_scope', accessoryIds: ['acc_laser', 'acc_launcher'] });
const s1 = C.calcStats(st1);
eq(s1.ammoType, 'shotgun', 'дробовой боеприпас');
eq(s1.capacity, 18 + 24 + 7, 'ёмкость = сумма магазинов');
eq(s1.barrelsCount, 2, '2 ствола');
eq(s1.feedsCount, 3, '3 магазина');
ok(Math.abs(s1.damage - Math.round(25 * 1.42 * 1.42 * 1.04 * 1.12 * 10) / 10) < 0.06, 'урон = база × модификаторы всех частей');
eq(s1.rarity, 4, 'редкость по самой редкой детали (sight_scope, 4)');
ok(s1.element === null, 'без стихии');

// электрический ствол → только батареи и стихия «электричество»
const st2 = C.normalizeState({ bodyId: 'body_futuristic', barrelIds: ['barrel_elemental'], barrelCount: 1, feedMode: 'battery', feedIds: ['battery_large', 'battery_magnetic'], feedCount: 2, gripId: 'grip_ergo', sightId: 'sight_holo', accessoryIds: [] });
const s2 = C.calcStats(st2);
eq(s2.element, 'electric', 'стихия — электричество');
eq(s2.feedsCount, 2, '2 батареи');
eq(s2.capacity, 48 + 36, 'ёмкость батарей 84');
eq(st2.feedMode, 'battery', 'режим — батареи');

/* --- 4. Мутации состояния --- */
let t = C.createDefaultState();
let r = C.assignPart(t, 'barrel_elemental');
ok(r.ok && t.feedMode === 'battery' && t.feedIds.every((id) => C.getPart(id).type === 'battery'), 'электроствол переключает на батареи');
r = C.assignPart(t, 'mag_large'); ok(!r.ok, 'магазин при электростволе запрещён');
const snapT = JSON.stringify(t); r = C.assignPart(t, 'mag_large'); eq(JSON.stringify(t), snapT, 'отказ не мутирует состояние');
r = C.assignPart(t, 'barrel_long'); ok(r.ok && t.feedMode === 'magazine', 'замена электроствола возвращает магазины');
r = C.assignPart(t, 'battery_small'); ok(!r.ok, 'батарея без электроствола запрещена');
r = C.assignPart(t, 'drum_12'); ok(r.ok && t.feedMode === 'drum' && t.feedCount === 1 && t.feedIds[0] === 'drum_12', 'ревоольверный барабан ставится один');
C.setFeedCount(t, 3); eq(t.feedCount, 1, 'у барабана количество всегда 1');
ok(C.setFeedMode(t, 'magazine').ok && t.feedMode === 'magazine', 'переключение на магазин');
C.setFeedCount(t, 3); eq(t.feedCount, 3, '3 магазина');
r = C.assignPart(t, 'mag_drum_small'); ok(r.ok && t.feedIds.includes('mag_drum_small'), 'нижний барабан установлен');
C.normalizeState(t); eq(t.feedIds.filter((id) => id === 'mag_drum_small').length, 1, 'нижний барабан не дублируется');
C.setBarrelCount(t, 4); eq(t.barrelIds.length, 4, '4 ствола');
eq(C.hasElectricBarrel(t), false, 'электроствола нет');
t = C.normalizeState({ bodyId: 'bad', barrelIds: ['x', 'y'], barrelCount: 9, feedMode: 'bogus', feedIds: ['mag_small'], feedCount: 7, gripId: 'nope', sightId: 'barrel_short', accessoryIds: ['acc_laser', 'acc_laser', 'acc_launcher', 'acc_legend_rage', 'nope'] });
ok(t.barrelCount === 4 && t.barrelIds.length === 4 && t.bodyId === 'body_tactical' && t.gripId === 'grip_straight' && t.sightId === null && t.accessoryIds.length <= 2, 'normalizeState чинит битые данные');

/* --- 5. Размещение деталей --- */
let pl = C.computePlacements(st1);
eq(new Set(pl.map((p) => p.key)).size, pl.length, 'ключи размещения уникальны');
eq(pl.filter((p) => p.kind === 'barrel').length, 2, '2 ствола размещены');
eq(pl.filter((p) => p.kind === 'feed').length, 3, '3 магазина размещены');
ok(pl.find((p) => p.kind === 'body').pos.every((v) => v === 0), 'основа в начале координат');
let plRev = C.computePlacements(C.normalizeState({ bodyId: 'body_tactical', barrelIds: ['barrel_short'], barrelCount: 1, feedMode: 'drum', feedIds: ['drum_12'], feedCount: 1, gripId: 'grip_ergo', sightId: null, accessoryIds: [] }));
ok(JSON.stringify(plRev.find((p) => p.kind === 'feed').pos) === JSON.stringify(C.BODY_SNAP.revolver.pos), 'барабан в револьверном слоте');
let plBat = C.computePlacements(C.normalizeState({ bodyId: 'body_tactical', barrelIds: ['barrel_elemental'], barrelCount: 1, feedMode: 'battery', feedIds: ['battery_small', 'battery_magnetic', 'battery_small'], feedCount: 3, gripId: 'grip_ergo', sightId: null, accessoryIds: [] }));
const magPart = plBat.find((p) => p.partId === 'battery_magnetic');
ok(magPart && JSON.stringify(magPart.pos) === JSON.stringify(C.BODY_SNAP.magnetic[0].pos), 'магнитная батарея крепится к борту корпуса');

/* --- 6. Генератор: правила редкости --- */
const recipesSeen = new Set();
let genCount = 0;
for (const type of ['any', 'pistol', 'revolver', 'shotgun', 'electric']) {
  for (let target = 1; target <= 5; target++) {
    for (let seed = 1; seed <= 150; seed++) {
      const res = C.generateWeapon(target, type, seed * 7919 + target);
      genCount++;
      const s = C.normalizeState(res.state);
      const stats = C.calcStats(s);
      const parts = C.attachedParts(s).filter((e) => e.slot !== 'body');
      const copies = {};
      for (const e of C.attachedParts(s)) copies[e.part.id] = (copies[e.part.id] || 0) + 1;
      for (const e of C.attachedParts(s)) ok(copies[e.part.id] <= ((e.part.ui && e.part.ui.maxCopies) || 1), 'лимит копий ' + e.part.id + ' @ ' + target + ' ' + type);
      ok(s.barrelCount >= 1 && s.barrelCount <= 4 && s.barrelIds.length === s.barrelCount, 'стволов 1..4');
      ok(s.feedCount >= 1 && s.feedCount <= 3 && s.feedIds.length === s.feedCount, 'питаний 1..3');
      eq(stats.rarity, res.targetRarity, 'итоговая редкость = целевой (' + target + '/' + type + ')');
      if (target === 5) {
        ok(!!s.recipeId, 'легендарный — только из рецепта');
        recipesSeen.add(s.recipeId);
        ok(stats.rarity === 5, 'редкость 5');
        ok(stats.barrelsCount <= 4 && stats.feedsCount <= 3, 'легенда: до 4 стволов и 3 питаний');
        ok(parts.some((e) => e.part.rarity_tier === 5 && e.part.ui.unique), 'есть уникальная деталь');
      } else {
        ok(stats.rarity <= 4, 'без легендарных деталей');
        ok(!s.recipeId, 'рецепт не используется');
        if (res.targetRarity <= 2) { eq(s.barrelIds.length, 1, 'белый/зелёный: 1 ствол'); ok(parts.length >= 3 && parts.length <= 4, 'белый/зелёный: 3–4 детали, а не ' + parts.length); }
        else { ok(s.barrelIds.length <= 2, 'синий/фиолетовый: до 2 стволов'); ok(parts.length <= 5, 'синий/фиолетовый: до 5 деталей'); }
        if (res.type === 'electric') { eq(s.feedMode, 'battery', 'электрический — батареи'); ok(parts.some((e) => e.slot === 'barrel' && e.part.ui.element === 'electric'), 'электрический ствол'); }
        if (res.type === 'revolver') { eq(s.feedMode, 'drum', 'револьвер — барабан'); eq(s.feedIds.length, 1, 'один барабан'); }
        if (res.type === 'shotgun') ok(parts.filter((e) => e.slot === 'barrel').every((e) => e.part.ammo_type === 'shotgun'), 'дробовик — дробовые стволы');
        if (res.type === 'pistol') ok(parts.filter((e) => e.slot === 'barrel').every((e) => e.part.ammo_type === 'bullet' && e.part.ui.element !== 'electric'), 'пистолет — пулевые стволы');
      }
    }
  }
}
ok(recipesSeen.size === 3, 'встречены все 3 легендарных рецепта: ' + [...recipesSeen].join(','));
ok(genCount === 5 * 5 * 150, 'прогон генератора ' + genCount);
// сид детерминирует результат
eq(JSON.stringify(C.generateWeapon(3, 'pistol', 424242).state), JSON.stringify(C.generateWeapon(3, 'pistol', 424242).state), 'сид воспроизводим');
ok(JSON.stringify(C.generateWeapon(3, 'pistol', 1).state) !== JSON.stringify(C.generateWeapon(3, 'pistol', 2).state), 'разные сиды — разные экземпляры');
// автоподъём редкости для электрики и дробовика
eq(C.generateWeapon(1, 'electric', 5).targetRarity, 4, 'электрика поднимает редкость до 4');
eq(C.generateWeapon(1, 'shotgun', 5).targetRarity, 2, 'дробовик поднимает редкость до 2');

/* --- 7. Легендарные рецепты --- */
for (const rec of C.LEGENDARY_RECIPES) {
  const s = C.normalizeState(C.cloneState(rec.state)); s.recipeId = rec.id;
  const stats = C.calcStats(s);
  eq(stats.rarity, 5, 'рецепт ' + rec.id + ': редкость 5');
  ok(stats.barrelsCount <= 4 && stats.feedsCount <= 3, 'рецепт ' + rec.id + ': лимиты');
  ok(C.attachedParts(s).filter((e) => e.slot !== 'body').length >= 5, 'рецепт ' + rec.id + ': не менее 5 съёмных деталей');
  ok(C.buildName(s, stats).startsWith(rec.name), 'название рецепта в имени');
}
const zeus = C.LEGENDARY_RECIPES.find((x) => x.id === 'zeuswrath');
eq(C.normalizeState(C.cloneState(zeus.state)).barrelIds.length, 4, 'Гнев Зевса — 4 ствола');
const last = C.LEGENDARY_RECIPES.find((x) => x.id === 'lastword');
eq(C.normalizeState(C.cloneState(last.state)).feedIds.length, 3, 'Последний довод — 3 магазина');

console.log('OK:', checks, 'проверок; генераций:', genCount, '; деталей:', C.PARTS.length, '; моделей:', manifest.length);
