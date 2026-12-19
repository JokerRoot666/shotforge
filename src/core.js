/* ============================================================================
   SHOTFORGE — ядро конструктора: JSON-схема деталей, данные, расчёт, генератор.
   Не зависит от DOM и Three.js: используется браузером и Node-тестами.
   ========================================================================== */
(function (root) {
'use strict';

var MANUFACTURERS = {
  molot:   { id: 'molot',   name: 'МОЛОТ',   tag: 'Тяжёлый калибр · урон',          color: '#e0532f' },
  bastion: { id: 'bastion', name: 'БАСТИОН', tag: 'Надёжность · точность',          color: '#e2b23c' },
  kobalt:  { id: 'kobalt',  name: 'КОБАЛЬТ', tag: 'Энергетика · электроника',       color: '#2fb8e6' },
  shkval:  { id: 'shkval',  name: 'ШКВАЛ',   tag: 'Скорострельность',              color: '#9be04a' },
  fantom:  { id: 'fantom',  name: 'ФАНТОМ',  tag: 'Экспериментальные серии',       color: '#b06bff' }
};

var RARITIES = [
  { tier: 1, name: 'Обычное',     label: 'ОБЫЧНОЕ',     color: '#d9dde2', glow: 'rgba(217,221,226,.35)' },
  { tier: 2, name: 'Необычное',   label: 'НЕОБЫЧНОЕ',   color: '#4fd63a', glow: 'rgba(79,214,58,.40)' },
  { tier: 3, name: 'Редкое',      label: 'РЕДКОЕ',      color: '#2f9bff', glow: 'rgba(47,155,255,.45)' },
  { tier: 4, name: 'Эпическое',   label: 'ЭПИЧЕСКОЕ',   color: '#b45bff', glow: 'rgba(180,91,255,.50)' },
  { tier: 5, name: 'Легендарное', label: 'ЛЕГЕНДАРНОЕ', color: '#ff8a1e', glow: 'rgba(255,138,30,.60)' }
];
var RARITY_NOUNS = { 1: 'Пепел', 2: 'Всполох', 3: 'Разлом', 4: 'Погибель', 5: 'Легенда' };

var PART_TYPES = ['body', 'barrel', 'magazine', 'drum', 'battery', 'grip', 'sight', 'accessory'];
var TYPE_LABELS = {
  body: 'Основа', barrel: 'Стволы', magazine: 'Магазины', drum: 'Барабаны', battery: 'Батареи',
  grip: 'Рукояти', sight: 'Прицелы', accessory: 'Обвесы'
};
var ELEMENT_LABELS = { electric: 'Электричество', fire: 'Огонь' };
var FEED_MODE_LABELS = { magazine: 'Магазин', drum: 'Револьверный барабан', battery: 'Батарея' };

/* ---------------------------------------------------------------------------
   JSON-схема детали (draft-07). Валидатор validatePart реализует её правила.
   ------------------------------------------------------------------------- */
var PART_SCHEMA = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  $id: 'shotforge/part.schema.json',
  title: 'Part',
  description: 'Съёмная деталь оружия. Origin модели — в точке крепления к основе.',
  type: 'object',
  required: ['id', 'type', 'manufacturer', 'rarity_tier', 'stat_modifiers', 'model_path', 'snap_points', 'ammo_type', 'capacity'],
  properties: {
    id: { type: 'string', minLength: 1, pattern: '^[a-z][a-z0-9_]+$' },
    type: { type: 'string', enum: PART_TYPES },
    manufacturer: { type: 'string', enum: Object.keys(MANUFACTURERS) },
    rarity_tier: { type: 'integer', minimum: 1, maximum: 5 },
    stat_modifiers: {
      type: 'object',
      description: 'Множители характеристик; перемножаются с базой основы.',
      additionalProperties: { type: 'number', exclusiveMinimum: 0 }
    },
    model_path: { type: 'string', pattern: '^models/[a-z0-9_]+\\.glb$' },
    snap_points: { type: 'object', description: 'Точки привязки: для основы — слоты, для детали — тип разъёма.' },
    ammo_type: { type: 'string', enum: ['bullet', 'shotgun'] },
    capacity: { type: 'integer', minimum: 0 },
    name: { type: 'string' },
    prefix: { type: 'string' },
    desc: { type: 'string' },
    ui: { type: 'object' }
  }
};

function validatePart(p) {
  var errors = [];
  if (!p || typeof p !== 'object') return ['part is not an object'];
  PART_SCHEMA.required.forEach(function (k) { if (!(k in p)) errors.push('missing ' + k); });
  if (typeof p.id !== 'string' || !/^[a-z][a-z0-9_]+$/.test(p.id)) errors.push('bad id');
  if (PART_TYPES.indexOf(p.type) < 0) errors.push('bad type');
  if (!MANUFACTURERS[p.manufacturer]) errors.push('bad manufacturer');
  if (!(Number.isInteger(p.rarity_tier) && p.rarity_tier >= 1 && p.rarity_tier <= 5)) errors.push('bad rarity_tier');
  if (!p.stat_modifiers || typeof p.stat_modifiers !== 'object') errors.push('bad stat_modifiers');
  else Object.keys(p.stat_modifiers).forEach(function (k) {
    if (!['damage', 'accuracy', 'fireRate', 'capacity'].includes(k)) errors.push('unknown modifier ' + k);
    if (!(typeof p.stat_modifiers[k] === 'number' && p.stat_modifiers[k] > 0)) errors.push('modifier must be > 0: ' + k);
  });
  if (typeof p.model_path !== 'string' || !/^models\/[a-z0-9_]+\.glb$/.test(p.model_path)) errors.push('bad model_path');
  if (!p.snap_points || typeof p.snap_points !== 'object') errors.push('bad snap_points');
  if (['bullet', 'shotgun'].indexOf(p.ammo_type) < 0) errors.push('bad ammo_type');
  if (!(Number.isInteger(p.capacity) && p.capacity >= 0)) errors.push('bad capacity');
  if (p.type === 'body') {
    var sp = p.snap_points || {};
    if (!Array.isArray(sp.barrel) || sp.barrel.length !== 4) errors.push('body.snap_points.barrel must have 4 slots');
    if (!Array.isArray(sp.feed) || sp.feed.length !== 3) errors.push('body.snap_points.feed must have 3 slots');
    ['revolver', 'grip', 'sight', 'accessory_under', 'accessory_side'].forEach(function (k) { if (!sp[k]) errors.push('body.snap_points.' + k + ' missing'); });
    if (!Array.isArray(sp.magnetic) || sp.magnetic.length < 2) errors.push('body.snap_points.magnetic missing');
    if (!p.base_stats || !(p.base_stats.damage > 0 && p.base_stats.accuracy > 0 && p.base_stats.fireRate > 0)) errors.push('body.base_stats invalid');
  } else if (!p.snap_points || !p.snap_points.mount) errors.push('non-body part needs snap_points.mount');
  return errors;
}

/* ---------------------------------------------------------------------------
   Точки привязки основы (Three.js: X вправо, Y вверх, дуло в -Z; метры).
   ------------------------------------------------------------------------- */
var BODY_SNAP = {
  barrel: [
    { pos: [0.0, 0.008, -0.118], rot: [0, 0, 0] },
    { pos: [0.038, 0.008, -0.118], rot: [0, 0, 0] },
    { pos: [-0.038, 0.008, -0.118], rot: [0, 0, 0] },
    { pos: [0.0, 0.046, -0.118], rot: [0, 0, 0] }
  ],
  feed: [
    { pos: [0.0, -0.030, -0.058], rot: [0, 0, 0] },
    { pos: [0.0, -0.030, -0.092], rot: [0, 0, 0] },
    { pos: [0.0, -0.030, -0.026], rot: [0, 0, 0] }
  ],
  revolver: { pos: [0.0, 0.010, -0.028], rot: [0, 0, 0] },
  grip: { pos: [0.0, -0.012, 0.056], rot: [0, 0, 0] },
  sight: { pos: [0.0, 0.042, -0.020], rot: [0, 0, 0] },
  accessory_under: { pos: [0.0, -0.030, -0.108], rot: [0, 0, 0] },
  accessory_side: { pos: [0.021, 0.010, -0.030], rot: [0, 0, 0] },
  magnetic: [
    { pos: [0.020, 0.012, 0.036], rot: [0, 0, 0] },
    { pos: [-0.020, 0.012, 0.036], rot: [0, Math.PI, 0] },
    { pos: [0.020, 0.012, 0.000], rot: [0, 0, 0] }
  ],
  barrelSlotsByCount: { 1: [0], 2: [0, 1], 3: [0, 1, 2], 4: [0, 1, 2, 3] }
};

/* ---------------------------------------------------------------------------
   Детали. Каждая проходит validatePart.
   ------------------------------------------------------------------------- */
function P(o) {
  return {
    id: o.id, type: o.type, name: o.name, prefix: o.prefix || '',
    manufacturer: o.manufacturer, rarity_tier: o.rarity_tier,
    stat_modifiers: o.mods || {}, model_path: o.model || ('models/' + o.id + '.glb'),
    snap_points: o.snap || { mount: o.type }, ammo_type: o.ammo || 'bullet',
    capacity: o.capacity || 0, desc: o.desc || '', ui: o.ui || {}, base_stats: o.base || null
  };
}

var PARTS = [
  /* ----------------------------- Основы ------------------------------- */
  P({ id: 'body_classic', type: 'body', name: 'Основа «Классика»', prefix: 'Ястреб', manufacturer: 'molot', rarity_tier: 1,
    model: 'models/body_classic.glb', snap: BODY_SNAP, base: { damage: 25, accuracy: 70, fireRate: 3.0 },
    ui: { reload: 1.35, tagline: 'Старая школа: сталь, дерево и латунь.' },
    desc: 'Тяжёлая рама с четырьмя посадочными портами. Высокий урон, умеренный темп, классический силуэт.' }),
  P({ id: 'body_tactical', type: 'body', name: 'Основа «Тактика»', prefix: 'Вектор', manufacturer: 'bastion', rarity_tier: 1,
    model: 'models/body_tactical.glb', snap: BODY_SNAP, base: { damage: 21, accuracy: 78, fireRate: 4.0 },
    ui: { reload: 1.2, tagline: 'Полимер, рельсы и холодный расчёт.' },
    desc: 'Сбалансированная тактическая рама: точнее и быстрее классики, но слабее в базовом уроне.' }),
  P({ id: 'body_futuristic', type: 'body', name: 'Основа «Футуризм»', prefix: 'Квант', manufacturer: 'shkval', rarity_tier: 1,
    model: 'models/body_futuristic.glb', snap: BODY_SNAP, base: { damage: 18, accuracy: 82, fireRate: 5.2 },
    ui: { reload: 1.05, tagline: 'Скорость выше здравого смысла.' },
    desc: 'Облегчённая рама из будущего: самая высокая базовая скорострельность и точность.' }),

  /* ------------------------------ Стволы ------------------------------ */
  P({ id: 'barrel_short', type: 'barrel', name: 'Короткий ствол «Клык»', prefix: 'Клык', manufacturer: 'bastion', rarity_tier: 1,
    mods: { damage: 1.08, accuracy: 0.95, fireRate: 1.06 }, ammo: 'bullet', ui: { pellets: 1, element: null, maxCopies: 4 },
    desc: 'Компактный ствол с вентилируемым кожухом. Быстрый, но не любит дальние дистанции.' }),
  P({ id: 'barrel_long', type: 'barrel', name: 'Длинный ствол «Копьё»', prefix: 'Копьё', manufacturer: 'molot', rarity_tier: 2,
    mods: { damage: 1.22, accuracy: 1.12, fireRate: 0.92 }, ammo: 'bullet', ui: { pellets: 1, element: null, maxCopies: 4 },
    desc: 'Длинное дуло в рёбристом кожухе. Точность и урон в обмен на темп.' }),
  P({ id: 'barrel_suppressor', type: 'barrel', name: 'Глушитель «Шёпот»', prefix: 'Шёпот', manufacturer: 'fantom', rarity_tier: 3,
    mods: { damage: 1.05, accuracy: 1.15, fireRate: 0.98 }, ammo: 'bullet', ui: { pellets: 1, element: null, maxCopies: 4 },
    desc: 'Толстый перфорированный глушитель. Тихо, точно, почти без потери урона.' }),
  P({ id: 'barrel_shotgun', type: 'barrel', name: 'Дробовой ствол «Гром»', prefix: 'Гром', manufacturer: 'molot', rarity_tier: 2,
    mods: { damage: 1.42, accuracy: 0.78, fireRate: 0.86 }, ammo: 'shotgun', ui: { pellets: 7, element: null, maxCopies: 4 },
    desc: 'Раструб, подствольная трубка и помпа. Выстреливает 7 дробин за раз.' }),
  P({ id: 'barrel_elemental', type: 'barrel', name: 'Элементальный ствол «Искра»', prefix: 'Искра', manufacturer: 'kobalt', rarity_tier: 4,
    mods: { damage: 1.16, accuracy: 1.02, fireRate: 1.08 }, ammo: 'bullet', ui: { pellets: 1, element: 'electric', maxCopies: 4 },
    desc: 'Электромагнитные катушки с эмиссивной картой. Требует батарейное питание.' }),
  P({ id: 'barrel_legend_cerberus', type: 'barrel', name: '«Цербер»', prefix: 'Цербер', manufacturer: 'fantom', rarity_tier: 5,
    mods: { damage: 1.75, accuracy: 0.82, fireRate: 0.84 }, ammo: 'shotgun', ui: { pellets: 9, element: 'fire', maxCopies: 4, unique: true },
    desc: 'Легендарный трёхдульный дробовик с раскалёнными кольцами. 9 дробин, испепеляющий залп.' }),
  P({ id: 'barrel_legend_zeus', type: 'barrel', name: '«Копьё Зевса»', prefix: 'Зевс', manufacturer: 'kobalt', rarity_tier: 5,
    mods: { damage: 1.50, accuracy: 1.08, fireRate: 1.18 }, ammo: 'bullet', ui: { pellets: 1, element: 'electric', maxCopies: 4, unique: true },
    desc: 'Легендарный электрический ствол с восемью эмиссивными кольцами и электродами на дульном срезе.' }),

  /* ---------------------------- Магазины ------------------------------ */
  P({ id: 'mag_small', type: 'magazine', name: 'Малый магазин «Обойма»', prefix: 'Обойма', manufacturer: 'bastion', rarity_tier: 1,
    capacity: 7, snap: { mount: 'cassette' }, ui: { maxCopies: 3, drum: false },
    desc: 'Прямой магазин на 7 патронов. Ничего лишнего.' }),
  P({ id: 'mag_medium', type: 'magazine', name: 'Средний магазин «Стандарт»', prefix: 'Стандарт', manufacturer: 'bastion', rarity_tier: 2,
    capacity: 12, snap: { mount: 'cassette' }, ui: { maxCopies: 3, drum: false },
    desc: 'Прямой магазин на 12 патронов — золотая середина.' }),
  P({ id: 'mag_large', type: 'magazine', name: 'Большой магазин «Арсенал»', prefix: 'Арсенал', manufacturer: 'molot', rarity_tier: 3,
    capacity: 18, mods: { fireRate: 0.97 }, snap: { mount: 'cassette' }, ui: { maxCopies: 3, drum: false },
    desc: 'Высокий прямой магазин на 18 патронов. Немного тяжелее.' }),
  P({ id: 'mag_drum_small', type: 'magazine', name: 'Нижний барабан «Улитка»', prefix: 'Улитка', manufacturer: 'shkval', rarity_tier: 3,
    capacity: 24, mods: { fireRate: 0.93, accuracy: 0.98 }, snap: { mount: 'cassette' }, ui: { maxCopies: 1, drum: true },
    desc: 'Магазин с нижним барабаном на 24 патрона. Только один такой на оружие.' }),
  P({ id: 'mag_drum_large', type: 'magazine', name: 'Нижний барабан «Вихрь»', prefix: 'Вихрь', manufacturer: 'molot', rarity_tier: 4,
    capacity: 40, mods: { fireRate: 0.88, accuracy: 0.95, damage: 1.04 }, snap: { mount: 'cassette' }, ui: { maxCopies: 1, drum: true },
    desc: 'Огромный нижний барабан на 40 патронов. Тяжёлый, зато щедрый.' }),
  P({ id: 'feed_legend_hell', type: 'magazine', name: '«Адское жерло»', prefix: 'Жерло', manufacturer: 'fantom', rarity_tier: 5,
    capacity: 30, mods: { damage: 1.06, fireRate: 0.95, accuracy: 0.98 }, model: 'models/mag_drum_large.glb',
    snap: { mount: 'cassette' }, ui: { maxCopies: 1, drum: true, unique: true },
    desc: 'Легендарный нижний барабан на 30 патронов с раскалённой осью.' }),

  /* ------------------------ Револьверные барабаны --------------------- */
  P({ id: 'drum_6', type: 'drum', name: 'Барабан на 6 пуль', prefix: 'Шестёрка', manufacturer: 'molot', rarity_tier: 1,
    capacity: 6, mods: { fireRate: 0.98 }, snap: { mount: 'revolver' }, ui: { chambers: 6 },
    desc: 'Компактный револьверный барабан на 6 камор.' }),
  P({ id: 'drum_9', type: 'drum', name: 'Барабан на 9 пуль', prefix: 'Девятка', manufacturer: 'shkval', rarity_tier: 2,
    capacity: 9, mods: { fireRate: 0.97, damage: 1.04 }, snap: { mount: 'revolver' }, ui: { chambers: 9 },
    desc: 'Револьверный барабан на 9 камор — крупнее шестизарядного.' }),
  P({ id: 'drum_12', type: 'drum', name: 'Барабан на 12 пуль', prefix: 'Дюжина', manufacturer: 'fantom', rarity_tier: 3,
    capacity: 12, mods: { fireRate: 0.95, damage: 1.06 }, snap: { mount: 'revolver' }, ui: { chambers: 12 },
    desc: 'Массивный барабан на 12 камор. Самый большой из револьверных.' }),

  /* ----------------------------- Батареи ------------------------------ */
  P({ id: 'battery_small', type: 'battery', name: 'Кассетная батарея «Кассета-М»', prefix: 'Кассета', manufacturer: 'kobalt', rarity_tier: 2,
    capacity: 24, mods: { fireRate: 1.04 }, snap: { mount: 'cassette' }, ui: { maxCopies: 3, magnetic: false },
    desc: 'Малая кассета на 24 заряда. Вставляется в шахту питания.' }),
  P({ id: 'battery_large', type: 'battery', name: 'Кассетная батарея «Кассета-Б»', prefix: 'Кассета', manufacturer: 'kobalt', rarity_tier: 3,
    capacity: 48, mods: { fireRate: 1.0, accuracy: 1.02 }, snap: { mount: 'cassette' }, ui: { maxCopies: 3, magnetic: false },
    desc: 'Большая кассета на 48 зарядов с тройными эмиссивными шинами.' }),
  P({ id: 'battery_magnetic', type: 'battery', name: 'Магнитная батарея «Магнит»', prefix: 'Магнит', manufacturer: 'fantom', rarity_tier: 4,
    capacity: 36, mods: { fireRate: 1.08, accuracy: 1.03 }, snap: { mount: 'magnetic' }, ui: { maxCopies: 2, magnetic: true },
    desc: 'Примагничивается к борту корпуса. Держит 36 зарядов и ускоряет темп.' }),
  P({ id: 'battery_legend_core', type: 'battery', name: '«Сингулярность»', prefix: 'Сингулярность', manufacturer: 'fantom', rarity_tier: 5,
    capacity: 64, mods: { damage: 1.08, fireRate: 1.06, accuracy: 1.02 }, model: 'models/battery_magnetic.glb',
    snap: { mount: 'magnetic' }, ui: { maxCopies: 1, magnetic: true, unique: true },
    desc: 'Легендарная магнитная батарея на 64 заряда. Сердце «Гнева Зевса».' }),

  /* ----------------------------- Рукояти ------------------------------ */
  P({ id: 'grip_straight', type: 'grip', name: 'Прямая рукоять', prefix: 'Прямая', manufacturer: 'bastion', rarity_tier: 1,
    mods: { accuracy: 1.05, fireRate: 1.03 }, snap: { mount: 'grip' }, ui: { maxCopies: 1 },
    desc: 'Прямая полимерная рукоять с насечками. Дёшево и сердито.' }),
  P({ id: 'grip_ergo', type: 'grip', name: 'Эргономичная рукоять', prefix: 'Эргономичная', manufacturer: 'shkval', rarity_tier: 2,
    mods: { accuracy: 1.10, fireRate: 1.0 }, snap: { mount: 'grip' }, ui: { maxCopies: 1 },
    desc: 'Утолщённая накладка под ладонь и рёбра для хвата. Точнее в очереди.' }),
  P({ id: 'grip_wood', type: 'grip', name: 'Деревянная рукоять', prefix: 'Деревянная', manufacturer: 'molot', rarity_tier: 3,
    mods: { accuracy: 1.04, damage: 1.04 }, snap: { mount: 'grip' }, ui: { maxCopies: 1 },
    desc: 'Ореховая накладка в стальном каркасе с латунной медалью.' }),
  P({ id: 'grip_legend_tyrant', type: 'grip', name: '«Хват Тирана»', prefix: 'Тиран', manufacturer: 'fantom', rarity_tier: 5,
    mods: { accuracy: 1.12, damage: 1.10, fireRate: 1.05 }, snap: { mount: 'grip' }, ui: { maxCopies: 1, unique: true },
    desc: 'Легендарная рукоять с эмиссивными полосами и утяжелителем.' }),

  /* ----------------------------- Прицелы ------------------------------ */
  P({ id: 'sight_iron', type: 'sight', name: 'Мушка', prefix: 'Мушка', manufacturer: 'molot', rarity_tier: 1,
    mods: { accuracy: 1.04 }, snap: { mount: 'sight' }, ui: { maxCopies: 1 },
    desc: 'Открытая мушка со светящейся точкой.' }),
  P({ id: 'sight_holo', type: 'sight', name: 'Коллиматор', prefix: 'Коллиматор', manufacturer: 'bastion', rarity_tier: 2,
    mods: { accuracy: 1.10, fireRate: 1.02 }, snap: { mount: 'sight' }, ui: { maxCopies: 1 },
    desc: 'Голографический прицел с зелёной маркой.' }),
  P({ id: 'sight_scope', type: 'sight', name: 'Оптический прицел', prefix: 'Оптика', manufacturer: 'fantom', rarity_tier: 4,
    mods: { accuracy: 1.18, fireRate: 0.96 }, snap: { mount: 'sight' }, ui: { maxCopies: 1 },
    desc: 'Трубчатая оптика с просветлённой линзой и эмиссивным ободом.' }),
  P({ id: 'sight_legend_omen', type: 'sight', name: '«Око Бури»', prefix: 'Око', manufacturer: 'fantom', rarity_tier: 5,
    mods: { accuracy: 1.22, damage: 1.05 }, snap: { mount: 'sight' }, ui: { maxCopies: 1, unique: true },
    desc: 'Легендарный тандемный прицел с двумя объективами и раскалённой оправой.' }),

  /* ------------------------------ Обвесы ----------------------------- */
  P({ id: 'acc_laser', type: 'accessory', name: 'ЛЦУ «Луч»', prefix: 'Луч', manufacturer: 'shkval', rarity_tier: 1,
    mods: { accuracy: 1.08 }, snap: { mount: 'side' }, ui: { maxCopies: 1, side: true },
    desc: 'Боковой лазерный целеуказатель с красной линзой.' }),
  P({ id: 'acc_launcher', type: 'accessory', name: 'Подствольник «Аргумент»', prefix: 'Аргумент', manufacturer: 'molot', rarity_tier: 2,
    mods: { damage: 1.12, fireRate: 0.97 }, snap: { mount: 'under' }, ui: { maxCopies: 1, side: false },
    desc: 'Подствольный гранатомёт. Тяжелее, но убедительнее.' }),
  P({ id: 'acc_legend_rage', type: 'accessory', name: 'Модуль «Ярость»', prefix: 'Ярость', manufacturer: 'fantom', rarity_tier: 5,
    mods: { damage: 1.15, accuracy: 1.08, fireRate: 1.02 }, snap: { mount: 'under' }, ui: { maxCopies: 1, side: false, unique: true },
    desc: 'Легендарный подствольный модуль с двумя лазерами и раскалёнными рёбрами.' })
];

var PART_BY_ID = {};
PARTS.forEach(function (p) { PART_BY_ID[p.id] = p; });

function getPart(id) { return PART_BY_ID[id] || null; }

/* ---------------------------------------------------------------------------
   Легендарные рецепты: фиксированные наборы уникальных деталей.
   ------------------------------------------------------------------------- */
var LEGENDARY_RECIPES = [
  {
    id: 'cerberus666', name: 'ЦЕРБЕР-666', type: 'shotgun',
    subtitle: 'Три ствола «Цербер», «Адское жерло» и «Хват Тирана»',
    state: {
      bodyId: 'body_tactical', barrelIds: ['barrel_legend_cerberus', 'barrel_legend_cerberus', 'barrel_legend_cerberus'],
      barrelCount: 3, feedMode: 'magazine', feedIds: ['feed_legend_hell'], feedCount: 1,
      gripId: 'grip_legend_tyrant', sightId: 'sight_legend_omen', accessoryIds: ['acc_legend_rage']
    }
  },
  {
    id: 'zeuswrath', name: 'ГНЕВ ЗЕВСА', type: 'electric',
    subtitle: 'Четыре «Копья Зевса», «Сингулярность» и большая кассета',
    state: {
      bodyId: 'body_futuristic', barrelIds: ['barrel_legend_zeus', 'barrel_legend_zeus', 'barrel_legend_zeus', 'barrel_legend_zeus'],
      barrelCount: 4, feedMode: 'battery', feedIds: ['battery_legend_core', 'battery_large'], feedCount: 2,
      gripId: 'grip_legend_tyrant', sightId: 'sight_legend_omen', accessoryIds: []
    }
  },
  {
    id: 'lastword', name: 'ПОСЛЕДНИЙ ДОВОД', type: 'shotgun',
    subtitle: '«Цербер» + «Гром», три магазина и подствольник',
    state: {
      bodyId: 'body_classic', barrelIds: ['barrel_legend_cerberus', 'barrel_shotgun'],
      barrelCount: 2, feedMode: 'magazine', feedIds: ['feed_legend_hell', 'mag_large', 'mag_medium'], feedCount: 3,
      gripId: 'grip_legend_tyrant', sightId: 'sight_scope', accessoryIds: ['acc_launcher']
    }
  }
];

/* ---------------------------------------------------------------------------
   Состояние оружия — обычный JS-объект.
   ------------------------------------------------------------------------- */
function createDefaultState() {
  return {
    bodyId: 'body_tactical',
    barrelIds: ['barrel_long'], barrelCount: 1,
    feedMode: 'magazine', feedIds: ['mag_medium'], feedCount: 1,
    gripId: 'grip_ergo', sightId: 'sight_holo', accessoryIds: ['acc_laser'],
    activeBarrelSlot: 0, activeFeedSlot: 0,
    recipeId: null, source: 'manual', seed: 0
  };
}

function clampInt(v, lo, hi) { v = Math.round(Number(v)); if (!isFinite(v)) v = lo; return Math.max(lo, Math.min(hi, v)); }
var FEED_TYPE_BY_MODE = { magazine: 'magazine', drum: 'drum', battery: 'battery' };
var DEFAULT_FEED_BY_MODE = { magazine: 'mag_small', drum: 'drum_6', battery: 'battery_small' };

function hasElectricBarrel(state) {
  return (state.barrelIds || []).some(function (id) { var p = getPart(id); return p && p.ui && p.ui.element === 'electric'; });
}

function countCopies(state, partId, exceptType, exceptIdx) {
  var n = 0, i;
  for (i = 0; i < state.barrelIds.length; i++) if (state.barrelIds[i] === partId && !(exceptType === 'barrel' && exceptIdx === i)) n++;
  for (i = 0; i < state.feedIds.length; i++) if (state.feedIds[i] === partId && !(exceptType === 'feed' && exceptIdx === i)) n++;
  if (state.gripId === partId) n++;
  if (state.sightId === partId) n++;
  (state.accessoryIds || []).forEach(function (a) { if (a === partId) n++; });
  return n;
}

/** Приводит state к согласованному виду. Возвращает тот же объект. */
function normalizeState(state) {
  var s = state || {};
  if (!getPart(s.bodyId) || getPart(s.bodyId).type !== 'body') s.bodyId = 'body_tactical';

  if (!Array.isArray(s.barrelIds)) s.barrelIds = [];
  s.barrelCount = clampInt(s.barrelCount || s.barrelIds.length || 1, 1, 4);
  s.barrelIds.length = Math.min(s.barrelIds.length, Math.max(4, s.barrelCount));
  var lastBarrel = null;
  for (var i = 0; i < s.barrelIds.length; i++) {
    var bp = getPart(s.barrelIds[i]);
    if (!bp || bp.type !== 'barrel') s.barrelIds[i] = lastBarrel || 'barrel_short';
    lastBarrel = s.barrelIds[i];
  }
  s.barrelIds.length = s.barrelCount;
  while (s.barrelIds.length < s.barrelCount) s.barrelIds.push(s.barrelIds[s.barrelIds.length - 1] || 'barrel_short');

  var electric = hasElectricBarrel(s);
  if (s.feedMode !== 'magazine' && s.feedMode !== 'drum' && s.feedMode !== 'battery') s.feedMode = 'magazine';
  if (s.feedMode === 'battery' && !electric) s.feedMode = 'magazine';
  if (electric && s.feedMode !== 'battery') {
    s.feedMode = 'battery';
    s.feedIds = [];
  }
  if (!Array.isArray(s.feedIds)) s.feedIds = [];
  s.feedCount = clampInt(s.feedCount || s.feedIds.length || 1, 1, 3);
  if (s.feedMode === 'drum') s.feedCount = 1;
  var wantType = FEED_TYPE_BY_MODE[s.feedMode], defFeed = DEFAULT_FEED_BY_MODE[s.feedMode];
  var cleanFeed = [];
  var copies = {};
  for (i = 0; i < s.feedIds.length && cleanFeed.length < s.feedCount; i++) {
    var fp = getPart(s.feedIds[i]);
    if (fp && fp.type === wantType) {
      var maxC = (fp.ui && fp.ui.maxCopies) || 1;
      if ((copies[fp.id] || 0) < maxC) { cleanFeed.push(fp.id); copies[fp.id] = (copies[fp.id] || 0) + 1; }
    }
  }
  while (cleanFeed.length < s.feedCount) {
    var dp = getPart(defFeed);
    var maxD = (dp.ui && dp.ui.maxCopies) || 1;
    if ((copies[defFeed] || 0) >= maxD) { defFeed = (s.feedMode === 'battery') ? 'battery_small' : 'mag_small'; if (s.feedMode === 'drum') defFeed = 'drum_6'; }
    cleanFeed.push(defFeed); copies[defFeed] = (copies[defFeed] || 0) + 1;
  }
  s.feedIds = cleanFeed;
  s.feedCount = cleanFeed.length;

  if (!getPart(s.gripId) || getPart(s.gripId).type !== 'grip') s.gripId = 'grip_straight';
  if (s.sightId && (!getPart(s.sightId) || getPart(s.sightId).type !== 'sight')) s.sightId = null;
  if (s.sightId === undefined) s.sightId = null;
  if (!Array.isArray(s.accessoryIds)) s.accessoryIds = [];
  var seenAcc = {}, sideUsed = false, underUsed = false, accOut = [];
  s.accessoryIds.forEach(function (id) {
    var ap = getPart(id);
    if (!ap || ap.type !== 'accessory' || seenAcc[id]) return;
    var isSide = !!(ap.ui && ap.ui.side);
    if (isSide ? sideUsed : underUsed) return;
    if (isSide) sideUsed = true; else underUsed = true;
    seenAcc[id] = true; accOut.push(id);
  });
  s.accessoryIds = accOut;

  s.activeBarrelSlot = clampInt(s.activeBarrelSlot || 0, 0, s.barrelCount - 1);
  s.activeFeedSlot = clampInt(s.activeFeedSlot || 0, 0, s.feedCount - 1);
  if (!s.recipeId) s.recipeId = null;
  return s;
}

function cloneState(state) { return JSON.parse(JSON.stringify(state)); }

/* ------------------------------ Мутации ---------------------------------- */
function modifyStateForBarrels(s) {
  if (hasElectricBarrel(s)) {
    if (s.feedMode !== 'battery') { s.feedMode = 'battery'; s.feedIds = ['battery_small']; s.feedCount = 1; }
  } else if (s.feedMode === 'battery') {
    s.feedMode = 'magazine'; s.feedIds = ['mag_small']; s.feedCount = 1;
  }
  s.recipeId = null;
  return s;
}

function setBarrelCount(s, n) {
  n = clampInt(n, 1, 4);
  s.barrelCount = n;
  while (s.barrelIds.length < n) s.barrelIds.push(s.barrelIds[s.barrelIds.length - 1] || 'barrel_short');
  s.barrelIds.length = n;
  s.activeBarrelSlot = clampInt(s.activeBarrelSlot, 0, n - 1);
  s.recipeId = null;
  return s;
}

function setFeedCount(s, n) {
  if (s.feedMode === 'drum') n = 1;
  n = clampInt(n, 1, 3);
  s.feedCount = n;
  var def = DEFAULT_FEED_BY_MODE[s.feedMode];
  var maxC = (getPart(def).ui && getPart(def).ui.maxCopies) || 3;
  while (s.feedIds.length < n) {
    var last = s.feedIds[s.feedIds.length - 1];
    var lp = getPart(last);
    var copies = s.feedIds.filter(function (x) { return x === last; }).length;
    if (lp && copies < ((lp.ui && lp.ui.maxCopies) || 1)) s.feedIds.push(last);
    else s.feedIds.push(def);
  }
  s.feedIds.length = n;
  s.activeFeedSlot = clampInt(s.activeFeedSlot, 0, n - 1);
  s.recipeId = null;
  return s;
}

function setFeedMode(s, mode, preferredId) {
  if (mode === 'battery' && !hasElectricBarrel(s)) {
    return { ok: false, reason: 'Батареи питают только электрические стволы («Искра», «Копьё Зевса»). Установите такой ствол.' };
  }
  if ((mode === 'magazine' || mode === 'drum') && hasElectricBarrel(s)) {
    return { ok: false, reason: 'Электрический ствол требует батарейного питания. Замените ствол, чтобы использовать магазин или барабан.' };
  }
  if (mode === 'battery' && preferredId && getPart(preferredId) && getPart(preferredId).type !== 'battery') preferredId = null;
  s.feedMode = mode;
  s.feedCount = mode === 'drum' ? 1 : Math.min(3, Math.max(1, s.feedCount));
  var def = preferredId || DEFAULT_FEED_BY_MODE[mode];
  var pool = mode === 'battery' ? ['battery_small', 'battery_large', 'battery_magnetic'] : (mode === 'drum' ? ['drum_6', 'drum_9', 'drum_12'] : ['mag_small', 'mag_medium', 'mag_large']);
  var ids = [def];
  for (var i = 1; i < s.feedCount; i++) {
    var prev = ids[ids.length - 1], pp = getPart(prev);
    var used = ids.filter(function (x) { return x === prev; }).length;
    if (pp && used < ((pp.ui && pp.ui.maxCopies) || 1) && mode !== 'drum') ids.push(prev);
    else ids.push(pool[0]);
  }
  if (mode === 'drum') ids = [def];
  s.feedIds = ids; s.feedCount = ids.length;
  s.activeFeedSlot = clampInt(s.activeFeedSlot, 0, s.feedCount - 1);
  s.recipeId = null;
  return { ok: true };
}

/** Установить деталь из панели (по активному слоту). Возвращает {ok, message, changed}. */
function assignPart(s, partId) {
  var p = getPart(partId);
  if (!p) return { ok: false, reason: 'Деталь не найдена.' };
  var copiesLimit = (p.ui && p.ui.maxCopies) || 1;
  if (p.type === 'body') { s.bodyId = p.id; s.recipeId = null; return { ok: true, slot: 'body' }; }

  if (p.type === 'barrel') {
    var slot = clampInt(s.activeBarrelSlot, 0, s.barrelCount - 1);
    var others = s.barrelIds.filter(function (x, i) { return x === p.id && i !== slot; }).length;
    if (others >= copiesLimit) return { ok: false, reason: 'Этот ствол уже установлен максимальное число раз (' + copiesLimit + ').' };
    s.barrelIds[slot] = p.id;
    modifyStateForBarrels(s);
    return { ok: true, slot: slot };
  }
  if (p.type === 'grip') {
    s.gripId = p.id; s.recipeId = null; return { ok: true, slot: 'grip' };
  }
  if (p.type === 'sight') {
    s.sightId = p.id; s.recipeId = null; return { ok: true, slot: 'sight' };
  }
  if (p.type === 'accessory') {
    var isSide = !!(p.ui && p.ui.side);
    var idx = -1;
    for (var a = 0; a < s.accessoryIds.length; a++) {
      var ap = getPart(s.accessoryIds[a]);
      if (ap && !!ap.ui.side === isSide) idx = a;
    }
    if (idx >= 0) s.accessoryIds[idx] = p.id; else s.accessoryIds.push(p.id);
    s.recipeId = null;
    return { ok: true, slot: idx >= 0 ? idx : s.accessoryIds.length - 1 };
  }
  if (p.type === 'magazine' || p.type === 'drum' || p.type === 'battery') {
    var wantMode = p.type === 'drum' ? 'drum' : (p.type === 'battery' ? 'battery' : 'magazine');
    if (wantMode === 'battery' && !hasElectricBarrel(s)) {
      return { ok: false, reason: 'Батареи питают только электрические стволы («Искра», «Копьё Зевса»). Установите такой ствол.' };
    }
    if (wantMode !== 'battery' && hasElectricBarrel(s)) {
      return { ok: false, reason: 'Электрический ствол требует батарейного питания. Замените ствол, чтобы использовать магазин или барабан.' };
    }
    if (wantMode === 'drum') {
      s.feedMode = 'drum'; s.feedIds = [p.id]; s.feedCount = 1; s.activeFeedSlot = 0; s.recipeId = null;
      return { ok: true, slot: 0 };
    }
    if (s.feedMode !== wantMode) {
      // смена класса питания: слоты заполняются базовыми деталями нового класса, выбранная деталь встаёт в активный слот
      s.feedMode = wantMode;
      s.feedCount = clampInt(s.feedCount || 1, 1, 3);
      var baseDef = wantMode === 'battery' ? 'battery_small' : 'mag_small';
      var arr = [];
      for (var k = 0; k < s.feedCount; k++) arr.push(baseDef);
      s.feedIds = arr;
      s.activeFeedSlot = clampInt(s.activeFeedSlot, 0, s.feedIds.length - 1);
    }
    var fslot = clampInt(s.activeFeedSlot, 0, s.feedCount - 1);
    var other = s.feedIds.filter(function (x, i) { return x === p.id && i !== fslot; }).length;
    if (other >= copiesLimit) return { ok: false, reason: 'Эту деталь можно установить не более ' + copiesLimit + ' раз(а).' };
    s.feedIds[fslot] = p.id;
    s.recipeId = null;
    return { ok: true, slot: fslot };
  }
  return { ok: false, reason: 'Неизвестный тип детали.' };
}

function removeAt(s, kind, index) {
  if (kind === 'sight') { s.sightId = null; s.recipeId = null; return true; }
  if (kind === 'accessory') { s.accessoryIds.splice(index, 1); s.recipeId = null; return true; }
  if (kind === 'feed') {
    if (s.feedCount <= 1) return false;
    s.feedIds.splice(index, 1); s.feedCount = s.feedIds.length;
    s.activeFeedSlot = clampInt(s.activeFeedSlot, 0, s.feedCount - 1); s.recipeId = null; return true;
  }
  return false;
}

/* ---------------------------------------------------------------------------
   Размещение деталей: [{ key, kind, index, partId, modelPath, pos, rot }]
   ------------------------------------------------------------------------- */
function computePlacements(s) {
  var out = [], body = getPart(s.bodyId), snap = body.snap_points;
  out.push({ key: 'body', kind: 'body', index: 0, partId: body.id, modelPath: body.model_path, pos: [0, 0, 0], rot: [0, 0, 0] });
  var map = snap.barrelSlotsByCount[s.barrelCount] || snap.barrelSlotsByCount[1];
  for (var i = 0; i < s.barrelIds.length; i++) {
    var bp = getPart(s.barrelIds[i]), bs = snap.barrel[map[i]] || snap.barrel[0];
    if (bp) out.push({ key: 'barrel-' + i, kind: 'barrel', index: i, partId: bp.id, modelPath: bp.model_path, pos: bs.pos.slice(), rot: (bs.rot || [0, 0, 0]).slice() });
  }
  var mCount = 0, cCount = 0;
  for (i = 0; i < s.feedIds.length; i++) {
    var fp = getPart(s.feedIds[i]); if (!fp) continue;
    var fs;
    if (s.feedMode === 'drum') fs = snap.revolver;
    else if (s.feedMode === 'battery' && fp.snap_points && fp.snap_points.mount === 'magnetic') { fs = snap.magnetic[Math.min(mCount, snap.magnetic.length - 1)]; mCount++; }
    else { fs = snap.feed[Math.min(cCount, snap.feed.length - 1)]; cCount++; }
    out.push({ key: 'feed-' + i, kind: 'feed', index: i, partId: fp.id, modelPath: fp.model_path, pos: fs.pos.slice(), rot: (fs.rot || [0, 0, 0]).slice() });
  }
  var gp = getPart(s.gripId);
  if (gp) out.push({ key: 'grip', kind: 'grip', index: 0, partId: gp.id, modelPath: gp.model_path, pos: snap.grip.pos.slice(), rot: snap.grip.rot.slice() });
  var sp = s.sightId ? getPart(s.sightId) : null;
  if (sp) out.push({ key: 'sight', kind: 'sight', index: 0, partId: sp.id, modelPath: sp.model_path, pos: snap.sight.pos.slice(), rot: snap.sight.rot.slice() });
  for (i = 0; i < (s.accessoryIds || []).length; i++) {
    var ap = getPart(s.accessoryIds[i]); if (!ap) continue;
    var side = !!(ap.ui && ap.ui.side), as = side ? snap.accessory_side : snap.accessory_under;
    out.push({ key: 'acc-' + i, kind: 'accessory', index: i, partId: ap.id, modelPath: ap.model_path, pos: as.pos.slice(), rot: as.rot.slice() });
  }
  return out;
}

/* ---------------------------------------------------------------------------
   Расчёт характеристик.
   ------------------------------------------------------------------------- */
function round1(x) { return Math.round(x * 10) / 10; }
function round2(x) { return Math.round(x * 100) / 100; }

function attachedParts(s) {
  var list = [];
  var push = function (id, slot, index) { var p = getPart(id); if (p) list.push({ part: p, slot: slot, index: index }); };
  push(s.bodyId, 'body', 0);
  s.barrelIds.forEach(function (id, i) { push(id, 'barrel', i); });
  s.feedIds.forEach(function (id, i) { push(id, 'feed', i); });
  push(s.gripId, 'grip', 0);
  if (s.sightId) push(s.sightId, 'sight', 0);
  s.accessoryIds.forEach(function (id, i) { push(id, 'accessory', i); });
  return list;
}

function calcStats(s) {
  var body = getPart(s.bodyId) || PARTS[0];
  var attached = attachedParts(s);
  var mods = { damage: 1, accuracy: 1, fireRate: 1, capacity: 1 };
  attached.forEach(function (e) {
    var m = e.part.stat_modifiers || {};
    ['damage', 'accuracy', 'fireRate', 'capacity'].forEach(function (k) { if (typeof m[k] === 'number') mods[k] *= m[k]; });
  });
  var barrels = s.barrelIds.map(getPart).filter(Boolean);
  var feeds = s.feedIds.map(getPart).filter(Boolean);
  var damage = round1(body.base_stats.damage * mods.damage);
  var accuracy = Math.min(100, round1(body.base_stats.accuracy * mods.accuracy));
  var fireRate = round2(body.base_stats.fireRate * mods.fireRate);
  var capacityRaw = feeds.reduce(function (sum, p) { return sum + (p.capacity || 0); }, 0);
  var capacity = Math.round(capacityRaw * mods.capacity);
  var dps = round1(damage * fireRate);
  var kinds = {};
  barrels.forEach(function (b) { kinds[b.ammo_type] = true; });
  var ammoType = (kinds.bullet && kinds.shotgun) ? 'mixed' : (kinds.shotgun ? 'shotgun' : 'bullet');
  var element = null;
  if (barrels.some(function (b) { return b.ui && b.ui.element === 'electric'; })) element = 'electric';
  else if (barrels.some(function (b) { return b.ui && b.ui.element === 'fire'; })) element = 'fire';
  var maxRarity = Math.max.apply(null, attached.map(function (e) { return e.part.rarity_tier; }));
  var maxPellets = Math.max.apply(null, barrels.map(function (b) { return (b.ui && b.ui.pellets) || 1; }).concat([1]));
  var pulses = 0;
  barrels.forEach(function (b) { pulses += (b.ui && b.ui.pellets) || 1; });
  var reload = body.ui && body.ui.reload ? body.ui.reload : 1.3;
  var ammoTitle = ammoType === 'shotgun' ? 'Дробь' : (ammoType === 'mixed' ? 'Пули + дробь' : 'Пули');
  var ammoDetail;
  if (element === 'electric') ammoDetail = 'Электрические пули · ' + capacity + ' заряд(ов)';
  else if (ammoType === 'shotgun') ammoDetail = '12 калибр · ' + maxPellets + ' дробин в залпе';
  else if (ammoType === 'mixed') ammoDetail = 'Комбинированный боекомплект';
  else ammoDetail = '9×19 мм';
  var modes = { mode: s.feedMode };
  var feedLabel = { magazine: 'Магазин', drum: 'Револьверный барабан', battery: 'Батарея' }[s.feedMode] || 'Магазин';
  return {
    damage: damage, accuracy: accuracy, fireRate: fireRate, capacity: capacity, dps: dps,
    reload: reload, ammoType: ammoType, ammoTitle: ammoTitle, ammoDetail: ammoDetail,
    element: element, elementLabel: element ? ELEMENT_LABELS[element] : '—',
    rarity: maxRarity, mods: mods, partsCount: attached.length, nonBodyParts: attached.length - 1,
    barrelsCount: barrels.length, feedsCount: feeds.length, feedLabel: feedLabel,
    pellets: maxPellets, shotsPerSecond: fireRate
  };
}

function buildName(s, stats) {
  stats = stats || calcStats(s);
  var body = getPart(s.bodyId), main = getPart(s.barrelIds[0]) || { prefix: 'Ствол' };
  var base = body.prefix + '-' + main.prefix + (s.barrelIds.length > 1 ? ' ' + s.barrelIds.length + '×' : '');
  if (s.recipeId) {
    var rec = LEGENDARY_RECIPES.filter(function (r) { return r.id === s.recipeId; })[0];
    if (rec) return rec.name + ' • ' + base;
  }
  return base + ' «' + (RARITY_NOUNS[stats.rarity] || 'Пепел') + '»';
}

/* ---------------------------------------------------------------------------
   Генератор экземпляров с учётом редкости.
   ------------------------------------------------------------------------- */
function mulberry32(a) {
  a = a >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function pickRng(rng, arr) { return arr[Math.floor(rng() * arr.length) % arr.length]; }

var WEAPON_TYPES = [
  { id: 'any', name: 'Любой тип', hint: 'Случайный класс оружия под целевую редкость' },
  { id: 'pistol', name: 'Пистолет', hint: 'Пули, один ствол, прямые магазины и нижние барабаны' },
  { id: 'revolver', name: 'Револьвер', hint: 'Пули, револьверный барабан на 6–12 патронов' },
  { id: 'shotgun', name: 'Дробовик', hint: 'Дробь; с редкости «Необычное»' },
  { id: 'electric', name: 'Электрический', hint: 'Электрический ствол и батареи; с редкости «Эпическое»' }
];

var MIN_RARITY_BY_TYPE = { any: 1, pistol: 1, revolver: 1, shotgun: 2, electric: 4 };

function generateWeapon(targetRarity, weaponType, seed) {
  var target = clampInt(targetRarity, 1, 5);
  var type = weaponType || 'any';
  var notes = [];
  var s = (seed === undefined || seed === null || seed === '' || !isFinite(Number(seed)))
    ? ((Date.now() ^ Math.floor(Math.random() * 0xFFFFFFFF)) >>> 0)
    : (Number(seed) >>> 0);
  var rng = mulberry32((s ^ 0x9E3779B9) >>> 0);

  /* --- Легендарный уровень: только фиксированные рецепты --- */
  if (target === 5) {
    var pool = LEGENDARY_RECIPES.filter(function (r) { return type === 'any' || r.type === type; });
    if (!pool.length) {
      pool = LEGENDARY_RECIPES.slice();
      notes.push('Для выбранного типа нет легендарного рецепта — взят один из доступных.');
    }
    var rec = pickRng(rng, pool);
    var st = normalizeState(cloneState(rec.state));
    st.recipeId = rec.id; st.source = 'legendary'; st.seed = s;
    st.activeBarrelSlot = 0; st.activeFeedSlot = 0;
    return { state: st, seed: s, type: rec.type, requestedRarity: clampInt(targetRarity, 1, 5), targetRarity: 5, note: 'Легендарный рецепт «' + rec.name + '».' + (notes.length ? ' ' + notes.join(' ') : '') };
  }

  /* --- Автоподъём редкости для типов с минимальным тиром --- */
  var minR = MIN_RARITY_BY_TYPE[type] || 1;
  if (target < minR) {
    notes.push('Для типа «' + (WEAPON_TYPES.filter(function (w) { return w.id === type; })[0] || { name: type }).name + '» минимальная редкость — ' + RARITIES[minR - 1].name + '. Редкость повышена.');
    target = minR;
  }
  if (type === 'any') {
    var opts = target >= 4 ? ['pistol', 'revolver', 'shotgun', 'electric'] : ['pistol', 'revolver', 'shotgun'];
    type = pickRng(rng, opts);
  }
  if (type === 'electric' && target < 4) {
    notes.push('Электрический тип доступен с редкости «Эпическое» — редкость повышена.');
    target = 4;
  }
  if (type === 'shotgun' && target < 2) {
    notes.push('Дробовики начинаются с редкости «Необычное» — редкость повышена.');
    target = 2;
  }

  var nonLeg = function (p) { return p.rarity_tier <= target && p.rarity_tier <= 4; };
  var defs = {
    body: PARTS.filter(function (p) { return p.type === 'body'; }),
    grip: PARTS.filter(function (p) { return p.type === 'grip' && nonLeg(p); }),
    sight: PARTS.filter(function (p) { return p.type === 'sight' && nonLeg(p); }),
    acc: PARTS.filter(function (p) { return p.type === 'accessory' && nonLeg(p); }),
    straightMag: PARTS.filter(function (p) { return p.type === 'magazine' && nonLeg(p) && !(p.ui && p.ui.drum); }),
    drumMag: PARTS.filter(function (p) { return p.type === 'magazine' && nonLeg(p) && p.ui && p.ui.drum; }),
    revolver: PARTS.filter(function (p) { return p.type === 'drum' && nonLeg(p); }),
    battery: PARTS.filter(function (p) { return p.type === 'battery' && nonLeg(p); }),
    barrelBullet: PARTS.filter(function (p) { return p.type === 'barrel' && nonLeg(p) && p.ammo_type === 'bullet' && !(p.ui && p.ui.element === 'electric'); }),
    barrelShotgun: PARTS.filter(function (p) { return p.type === 'barrel' && nonLeg(p) && p.ammo_type === 'shotgun'; }),
    barrelElectric: PARTS.filter(function (p) { return p.type === 'barrel' && nonLeg(p) && p.ammo_type === 'bullet' && p.ui && p.ui.element === 'electric'; })
  };
  var barrelPool = type === 'shotgun' ? defs.barrelShotgun : (type === 'electric' ? defs.barrelElectric : defs.barrelBullet);
  if (!barrelPool.length) barrelPool = defs.barrelBullet;

  var bodyId = pickRng(rng, defs.body).id;
  var nBar = target >= 3 ? (rng() < 0.45 ? 2 : 1) : 1;
  var barrelIds = [];
  for (var i = 0; i < nBar; i++) barrelIds.push(pickRng(rng, barrelPool).id);

  var feedMode, feedIds = [];
  if (type === 'electric') {
    feedMode = 'battery';
    feedIds.push(pickRng(rng, defs.battery).id);
    if (target >= 4 && rng() < 0.35) {
      var cand = pickRng(rng, defs.battery).id;
      var cp = getPart(cand), used = feedIds.filter(function (x) { return x === cand; }).length;
      if (used < ((cp.ui && cp.ui.maxCopies) || 1)) feedIds.push(cand);
    }
  } else if (type === 'revolver') {
    feedMode = 'drum';
    feedIds.push(pickRng(rng, defs.revolver).id);
  } else {
    feedMode = 'magazine';
    var magPool = target >= 3 ? defs.straightMag.concat(defs.drumMag) : defs.straightMag;
    feedIds.push(pickRng(rng, magPool).id);
    if (target >= 3 && rng() < 0.35) {
      var cand2 = pickRng(rng, defs.straightMag).id;
      var cp2 = getPart(cand2), used2 = feedIds.filter(function (x) { return x === cand2; }).length;
      if (used2 < ((cp2.ui && cp2.ui.maxCopies) || 1)) feedIds.push(cand2);
    }
  }

  var gripId = pickRng(rng, defs.grip).id;
  var sightId = null, accessoryIds = [];
  var remaining = 5 - (barrelIds.length + feedIds.length + 1);
  if (target <= 2) {
    // 3–4 детали: ствол + питание + рукоять, и по желанию четвёртая — прицел или обвес
    if (rng() < 0.62) {
      if (rng() < 0.65) sightId = pickRng(rng, defs.sight).id;
      else accessoryIds.push(pickRng(rng, defs.acc).id);
    }
  } else {
    if (remaining >= 1) { sightId = pickRng(rng, defs.sight).id; remaining--; }
    if (remaining >= 1 && rng() < 0.55) { accessoryIds.push(pickRng(rng, defs.acc).id); remaining--; }
  }

  var raw = {
    bodyId: bodyId, barrelIds: barrelIds, barrelCount: barrelIds.length,
    feedMode: feedMode, feedIds: feedIds, feedCount: feedIds.length,
    gripId: gripId, sightId: sightId, accessoryIds: accessoryIds,
    activeBarrelSlot: 0, activeFeedSlot: 0, recipeId: null, source: 'generated', seed: s
  };
  var state = normalizeState(raw);

  // Гарантия целевой редкости: хотя бы одна деталь тира target, ни одной выше.
  var maxT = Math.max.apply(null, attachedParts(state).map(function (e) { return e.part.rarity_tier; }));
  if (maxT < target) {
    var upgraded = false;
    var fits = function (p, exceptKind, exceptIdx) {
      var lim = (p.ui && p.ui.maxCopies) || 1;
      var used = countCopies(state, p.id, exceptKind, exceptIdx);
      return used < lim;
    };
    // 1) слоты питания
    var feedType = FEED_TYPE_BY_MODE[state.feedMode];
    var feedCand = PARTS.filter(function (p) { return p.type === feedType && p.rarity_tier === target; });
    for (i = 0; i < state.feedIds.length && !upgraded; i++) {
      for (var fi = 0; fi < feedCand.length; fi++) {
        if (fits(feedCand[fi], 'feed', i)) { state.feedIds[i] = feedCand[fi].id; upgraded = true; break; }
      }
    }
    // 2) стволы
    if (!upgraded) {
      var bCand = barrelPool.filter(function (p) { return p.rarity_tier === target; });
      for (i = 0; i < state.barrelIds.length && !upgraded; i++) {
        for (var bi = 0; bi < bCand.length; bi++) {
          if (fits(bCand[bi], 'barrel', i)) { state.barrelIds[i] = bCand[bi].id; upgraded = true; break; }
        }
      }
    }
    // 3) прицел: заменить или добавить, если есть место в бюджете
    if (!upgraded) {
      var sCand = defs.sight.filter(function (p) { return p.rarity_tier === target; });
      if (sCand.length) {
        if (state.sightId) { state.sightId = sCand[0].id; upgraded = true; }
        else if (state.nonBodyParts === undefined && (state.barrelIds.length + state.feedIds.length + 1 + 1) <= 5) {
          state.sightId = sCand[0].id; upgraded = true;
        }
      }
    }
    // 4) рукоять
    if (!upgraded) {
      var gCand = defs.grip.filter(function (p) { return p.rarity_tier === target; });
      if (gCand.length) { state.gripId = gCand[0].id; upgraded = true; }
    }
    // 5) обвес (заменить или добавить)
    if (!upgraded) {
      var aCand = defs.acc.filter(function (p) { return p.rarity_tier === target; });
      if (aCand.length) {
        if (state.accessoryIds.length) state.accessoryIds[0] = aCand[0].id;
        else if ((state.barrelIds.length + state.feedIds.length + 1 + 1) <= 5) state.accessoryIds = [aCand[0].id];
        upgraded = true;
      }
    }
    if (!upgraded) {
      // крайний случай: снизить планку (не должно случаться на текущих данных)
      notes.push('Не удалось подобрать деталь целевой редкости — итоговая редкость ниже.');
    }
  }
  state = normalizeState(state);
  var stats = calcStats(state);
  return {
    state: state, seed: s, type: type, requestedRarity: clampInt(targetRarity, 1, 5), targetRarity: target,
    rarity: stats.rarity, note: notes.join(' ')
  };
}

/* ---------------------------------------------------------------------------
   Экспорт API
   ------------------------------------------------------------------------- */
root.GunCore = {
  MANUFACTURERS: MANUFACTURERS, RARITIES: RARITIES, RARITY_NOUNS: RARITY_NOUNS, PART_TYPES: PART_TYPES,
  TYPE_LABELS: TYPE_LABELS, ELEMENT_LABELS: ELEMENT_LABELS, FEED_MODE_LABELS: FEED_MODE_LABELS,
  PART_SCHEMA: PART_SCHEMA, PARTS: PARTS, PART_BY_ID: PART_BY_ID, LEGENDARY_RECIPES: LEGENDARY_RECIPES,
  WEAPON_TYPES: WEAPON_TYPES, BODY_SNAP: BODY_SNAP,
  getPart: getPart, validatePart: validatePart, createDefaultState: createDefaultState,
  normalizeState: normalizeState, cloneState: cloneState, setBarrelCount: setBarrelCount,
  setFeedCount: setFeedCount, setFeedMode: setFeedMode, assignPart: assignPart, removeAt: removeAt,
  hasElectricBarrel: hasElectricBarrel, computePlacements: computePlacements,
  attachedParts: attachedParts, calcStats: calcStats, buildName: buildName, round1: round1, round2: round2,
  mulberry32: mulberry32, generateWeapon: generateWeapon
};
})(typeof window !== 'undefined' ? window : globalThis);
