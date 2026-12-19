// Сборка одного самодостаточного index.html: CSS + ядро + base64-модели + модуль приложения.
// Это не сборщик фреймворка: исходники остаются чистыми HTML/CSS/JS, Three.js грузится с CDN.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const src = path.join(root, 'src');
const modelsDir = path.join(root, 'assets', 'models');
const read = (p) => fs.readFileSync(p, 'utf8');

let html = read(path.join(src, 'app.html'));
const css = read(path.join(src, 'style.css'));
const core = read(path.join(src, 'core.js'));
const app = read(path.join(src, 'app.js'));
const manifest = JSON.parse(read(path.join(root, 'assets', 'models_manifest.json')));

const modelData = {};
for (const m of manifest) {
  const file = m.id + '.glb';
  const p = path.join(modelsDir, file);
  if (!fs.existsSync(p)) throw new Error('Нет модели: ' + p);
  modelData['models/' + file] = fs.readFileSync(p).toString('base64');
}

// Проверка: каждая model_path из PARTS должна иметь встроенную модель
const paths = [...core.matchAll(/model_path:\s*'([^']+)'|model:\s*'([^']+)'/g)].map((m) => m[1] || m[2]);
for (const p of new Set(paths)) {
  if (!modelData[p]) throw new Error('Для model_path нет встроенной модели: ' + p);
}

for (const [needle, value] of [['/*__CSS__*/', css], ['/*__CORE__*/', core], ['/*__MODELS__*/', JSON.stringify(modelData)], ['/*__APP__*/', app]]) {
  if (!html.includes(needle)) throw new Error('Нет плейсхолдера ' + needle);
  html = html.replace(needle, () => value);
}

const out = path.join(root, 'index.html');
fs.writeFileSync(out, html, 'utf8');
console.log('index.html:', (fs.statSync(out).size / 1048576).toFixed(2), 'MB;', Object.keys(modelData).length, 'моделей;', 'js', Math.round(app.length / 1024), 'KB');
