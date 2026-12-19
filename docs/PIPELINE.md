# 3D-пайплайн SHOTFORGE

Все 32 GLB-модели генерируются процедурно скриптом [`tools/blender_build.py`](../tools/blender_build.py) в Blender 5.3.1 (headless) и затем встраиваются в `index.html` в base64.

```bash
# 1. Перегенерировать модели (≈5 секунд, пишет в assets/models/ и assets/models_manifest.json)
"C:/Program Files (x86)/Steam/steamapps/common/Blender/blender.exe" -b --factory-startup -P tools/blender_build.py

# 2. Пересобрать единый index.html (проверяет, что для каждого model_path есть GLB)
node tools/build.mjs

# 3. Проверить
node tools/test_core.mjs
node tools/smoke.mjs
```

## Система координат и масштаб

- 1 unit = 1 метр, единый масштаб всех частей. Длина пистолета — примерно 0,30–0,45 м.
- В Blender: `X` вправо, `Y` вперёд (дуло), `Z` вверх. При экспорте `export_yup=True` glTF получает `Y` вверх, дуло в `−Z`, `X` вправо.
- `Origin` каждой детали — в точке крепления к основе. У основы (body) Origin — центр рамы; у ствола — ось канала в месте входа в порт; у магазина/батареи — верхний торец (вставная часть заходит в шахту на 1,4 см выше Origin); у револьверного барабана — центр задней грани; у рукояти — верхний торец; у прицела — подошва; у обвеса — точка крепления.
- Все вершины строятся в локальных координатах детали, объект остаётся в (0,0,0), поэтому GLB содержит ровно нужный Origin.

## Посадочные слоты основы (`BODY_SNAP`, Three.js-координаты)

| Слот | Координаты [x, y, z] | Примечание |
|---|---|---|
| `barrel[0]` | `[0, 0.008, −0.118]` | основной ствол |
| `barrel[1]`, `barrel[2]` | `[±0.038, 0.008, −0.118]` | правый и левый порты в ряд |
| `barrel[3]` | `[0, 0.046, −0.118]` | верхний порт (для 4 стволов) |
| `feed[0..2]` | `[0, −0.030, −0.058 / −0.092 / −0.026]` | шахты магазинов и кассетных батарей |
| `revolver` | `[0, 0.010, −0.028]` | ось револьверного барабана |
| `grip` | `[0, −0.012, 0.056]` | хвостовик рукояти |
| `sight` | `[0, 0.042, −0.020]` | планка сверху |
| `accessory_under` | `[0, −0.030, −0.108]` | подствольник / модуль «Ярость» |
| `accessory_side` | `[0.021, 0.010, −0.030]` | лазер на правом борту |
| `magnetic[0..2]` | `[0.020, 0.012, 0.036]`, `[−0.020, 0.012, 0.036]` (поворот 180°), `[0.020, 0.012, 0]` | магнитные батареи |

Использование слотов стволов: 1 ствол → `[0]`; 2 → `[0,1]`; 3 → `[0,1,2]`; 4 → `[0,1,2,3]`.

Стыковка без швов: у ствола юбка (r = 0.0165) длиной 3,5 см заходит в порт-раструб (r = 0.0185, тёмное отверстие r = 0.0148) на передней грани ствольного блока; горловина магазина/батареи (0,026×0,028) входит в приёмник (0,034×0,031) с тёмной щелью под блоком; револьверный барабан ставится в окно рамы под балкой; магнитная батарея прилегает контактной пластиной к борту.

## Модели

| id | тип | примечание |
|---|---|---|
| `body_classic`, `body_tactical`, `body_futuristic` | body | 3 основы с 4 портами стволов; разная геометрия и стиль |
| `barrel_short`, `barrel_long`, `barrel_suppressor`, `barrel_shotgun`, `barrel_elemental` | barrel | 5 базовых стволов |
| `barrel_legend_cerberus`, `barrel_legend_zeus` | barrel | легендарные: трёхдульный «Цербер» и длинное «Копьё Зевса» |
| `mag_small`, `mag_medium`, `mag_large` | magazine | прямые магазины 7 / 12 / 18 патронов |
| `mag_drum_small`, `mag_drum_large` | magazine | нижние барабаны «Улитка» (24) и «Вихрь» (40); та же модель для «Адского жерла» |
| `drum_6`, `drum_9`, `drum_12` | drum | револьверные барабаны; радиус 0,027 / 0,031 / 0,035 м, длина 0,034 / 0,036 / 0,038 м |
| `battery_small`, `battery_large` | battery | кассетные батареи 24 / 48 зарядов |
| `battery_magnetic` | battery | магнитная батарея 36 зарядов (та же модель у «Сингулярности») |
| `grip_straight`, `grip_ergo`, `grip_wood`, `grip_legend_tyrant` | grip | рукояти; наклон и форма различаются |
| `sight_iron`, `sight_holo`, `sight_scope`, `sight_legend_omen` | sight | мушка, коллиматор, оптика, легендарный тандемный прицел |
| `acc_laser`, `acc_launcher`, `acc_legend_rage` | accessory | ЛЦУ, подствольник, легендарный модуль |

Детали-двойники: `feed_legend_hell` → `models/mag_drum_large.glb`, `battery_legend_core` → `models/battery_magnetic.glb`. Для этого в `PARTS` используется поле `model` (в Part оно попадает как `model_path`).

## Материалы

Текстуры генерируются в `tools/_tex/` (PNG 128×128, затем Blender упаковывает их в GLB как JPEG q80). Наборы:

- `gunmetal`, `steel`, `polymer`, `accent` (оранжевый), `brass`, `wood`, `red`, `black`, `glass` — 4 карты: albedo (sRGB), normal (Non-Color), ORM (R=1, G=roughness, B=metallic; подключается через `Separate Color` к Roughness/Metallic, экспортёр кладёт в `metallicRoughnessTexture`).
- `em_cyan`, `em_orange`, `em_red`, `em_green` — те же PBR-карты плюс `emissiveTexture` и `KHR_materials_emissive_strength` (5,5–6,0). В Three.js интенсивность умножается на 0,42 при загрузке, чтобы Bloom не заливал кадр; в цикле рендера emissive-материалы пульсируют (0,72–1,22 от базовой).

В Blender материал собирается на Principled BSDF: `Base Color ← albedo`, `Roughness ← ORM.G`, `Metallic ← ORM.B`, `Normal Map ← normal`, `Emission Color ← emissive`, `Emission Strength ← 5.5–6`.

## Как добавить новую деталь

1. Добавьте модель в `tools/blender_build.py` (или принесите свой GLB в `assets/models/` с Origin в точке крепления и PBR-материалами).
2. Опишите деталь в `PARTS` в `src/core.js` (поля схемы `Part`: `id`, `type`, `manufacturer`, `rarity_tier`, `stat_modifiers`, `model_path`, `snap_points`, `ammo_type`, `capacity`; плюс `name`, `prefix`, `desc`, `ui`).
3. Перегенерируйте `index.html`: `node tools/build.mjs`.
4. Прогоните `node tools/test_core.mjs` — валидатор схемы и генератор подхватят деталь автоматически.

## Ограничения

- `RoomEnvironment` и `PMREMGenerator` используются для IBL; при недоступности WebGL2 приложение выводит сообщение об ошибке в оверлее загрузки.
- Three.js r187 и addons подключаются с `cdn.jsdelivr.net`; без сети останется только интерфейс без 3D.
- GLTFLoader не требуется DRACO/KTX2: GLB без сжатия геометрии.
