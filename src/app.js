/* SHOTFORGE — интерфейс, Three.js-сцена, анимации, экспорт. */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

const C = window.GunCore;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const waitFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

/* =========================================================================
   Состояние приложения
   ========================================================================= */
const app = {
  weapon: C.createDefaultState(),
  mode: 'build',
  buildTab: 'barrel',
  filterMan: '',
  filterRar: '',
  gen: { rarity: 3, type: 'any' },
  history: [],
  previews: {},
  templates: {},
  activeParts: new Map(),
  retiring: [],
  glowMats: new Map(),
  laserMats: [],
  autoRotate: true
};

const RAR = (tier) => C.RARITIES[clamp(tier, 1, 5) - 1];
const MAN = (id) => C.MANUFACTURERS[id] || { name: id, color: '#999' };

/* =========================================================================
   Three.js: сцена
   ========================================================================= */
let renderer, scene, camera, controls, composer, bloomPass;
let weaponRoot, pivot, outlineMat, floorRing, pmrem;
let reloadAnim = null, statusTimer = null, frameTimer = null, lastNow = performance.now();
let phaseShift = 0;

function makeOutlineMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uThick: { value: 1.0 }, uColor: { value: new THREE.Color(0x06070a) } },
    vertexShader: [
      'uniform float uThick;',
      'void main() {',
      '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
      '  vec3 n = normalize(normalMatrix * normal);',
      '  mv.xyz += n * (-mv.z) * 0.0040 * uThick;',
      '  gl_Position = projectionMatrix * mv;',
      '}'
    ].join('\n'),
    fragmentShader: [
      'uniform vec3 uColor;',
      'void main() { gl_FragColor = vec4(uColor, 1.0); }'
    ].join('\n'),
    side: THREE.BackSide
  });
}

function initThree() {
  const canvas = $('#gl');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  scene = new THREE.Scene();
  scene.background = null;

  camera = new THREE.PerspectiveCamera(34, 1, 0.02, 30);
  camera.position.set(0.55, 0.30, 0.62);

  controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 0.16;
  controls.maxDistance = 2.4;
  controls.rotateSpeed = 0.85;
  controls.zoomSpeed = 0.9;
  controls.panSpeed = 0.7;
  controls.screenSpacePanning = true;
  controls.autoRotate = app.autoRotate;
  controls.autoRotateSpeed = 1.5;
  controls.target.set(0, -0.03, -0.06);
  controls.update();

  try {
    pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.95;
  } catch (e) {
    console.warn('PMREM environment fallback:', e);
  }

  const hemi = new THREE.HemisphereLight(0xb8c8ff, 0x2a1c10, 0.55);
  scene.add(hemi);

  const key = new THREE.DirectionalLight(0xfff1dc, 3.0);
  key.position.set(0.65, 1.15, 0.80);
  key.target.position.set(0, -0.05, -0.06);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.near = 0.1;
  key.shadow.camera.far = 4.0;
  key.shadow.camera.left = -0.62;
  key.shadow.camera.right = 0.62;
  key.shadow.camera.top = 0.62;
  key.shadow.camera.bottom = -0.62;
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.004;
  scene.add(key, key.target);

  const fill = new THREE.DirectionalLight(0x8fb4ff, 1.25);
  fill.position.set(-0.8, 0.30, 0.55);
  scene.add(fill);

  const rim = new THREE.DirectionalLight(0xff9a4d, 2.1);
  rim.position.set(-0.25, 0.45, -0.9);
  scene.add(rim);

  // подиум, сетка и цветное кольцо редкости
  const podium = new THREE.Mesh(
    new THREE.CylinderGeometry(0.44, 0.48, 0.02, 72),
    new THREE.MeshStandardMaterial({ color: 0x15171d, roughness: 0.82, metalness: 0.3 })
  );
  podium.position.y = -0.158;
  podium.receiveShadow = true;
  scene.add(podium);

  const grid = new THREE.GridHelper(1.7, 34, 0x3d4456, 0x232833);
  grid.position.y = -0.1465;
  grid.material.transparent = true;
  grid.material.opacity = 0.5;
  grid.material.depthWrite = false;
  scene.add(grid);

  floorRing = new THREE.Mesh(
    new THREE.RingGeometry(0.452, 0.468, 96),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, side: THREE.DoubleSide })
  );
  floorRing.rotation.x = -Math.PI / 2;
  floorRing.position.y = -0.146;
  scene.add(floorRing);

  pivot = new THREE.Group();
  weaponRoot = new THREE.Group();
  weaponRoot.position.set(0, 0.028, 0.078);
  pivot.add(weaponRoot);
  scene.add(pivot);

  outlineMat = makeOutlineMaterial();

  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  bloomPass = new UnrealBloomPass(new THREE.Vector2(2, 2), 0.50, 0.45, 0.82);
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  resizeViewport();
  new ResizeObserver(resizeViewport).observe($('#viewport'));

  // синхронизировать обработку колеса/жестов с прокруткой страницы не требуется: canvas на весь вьюпорт
  renderer.setAnimationLoop(tick);
}

function resizeViewport() {
  if (!renderer) return;
  const vp = $('#viewport');
  const w = Math.max(50, vp.clientWidth), h = Math.max(50, vp.clientHeight);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  composer.setSize(w, h);
  bloomPass.resolution.set(w, h);
}

/* =========================================================================
   Загрузка GLB (base64 из встроенного манифеста)
   ========================================================================= */
function b64ToBuffer(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

async function loadModels() {
  const raw = document.getElementById('model-data').textContent || '{}';
  const data = JSON.parse(raw);
  const entries = Object.entries(data);
  if (!entries.length) throw new Error('Встроенный манифест моделей пуст');
  const loader = new GLTFLoader();
  let done = 0;
  for (const [path, b64] of entries) {
    const buf = b64ToBuffer(b64);
    const gltf = await loader.parseAsync(buf, '');
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m) continue;
        m.envMapIntensity = 1.0;
        if (m.map) m.map.anisotropy = Math.min(8, renderer ? renderer.capabilities.getMaxAnisotropy() : 4);
        if (m.emissive && (m.emissiveMap || m.emissive.r + m.emissive.g + m.emissive.b > 0.05)) {
          m.emissiveIntensity = m.emissiveIntensity * 0.42;
          m.userData.baseEmissive = m.emissiveIntensity;
        }
      }
    });
    app.templates[path] = gltf.scene;
    done++;
    setLoader(4 + Math.round((done / entries.length) * 64), 'Загрузка GLB-моделей: ' + done + ' / ' + entries.length + ' · ' + path.replace('models/', ''));
    if (done % 4 === 0) await waitFrame();
  }
}

/* =========================================================================
   Превью деталей (offscreen-рендер)
   ========================================================================= */
function buildPreviews() {
  const W = 320, H = 240;
  let pr;
  try {
    pr = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  } catch (e) {
    console.warn('Preview renderer unavailable:', e);
    return;
  }
  pr.setPixelRatio(1);
  pr.setSize(W, H, false);
  pr.toneMapping = THREE.ACESFilmicToneMapping;
  pr.toneMappingExposure = 1.12;
  pr.outputColorSpace = THREE.SRGBColorSpace;
  const pscene = new THREE.Scene();
  let ppm;
  try {
    ppm = new THREE.PMREMGenerator(pr);
    pscene.environment = ppm.fromScene(new RoomEnvironment(), 0.04).texture;
    pscene.environmentIntensity = 0.95;
  } catch (e) { /* остаёмся на лампах */ }
  pscene.add(new THREE.HemisphereLight(0xc4d4ff, 0x2a1c10, 0.9));
  const d1 = new THREE.DirectionalLight(0xfff1dc, 2.6); d1.position.set(1.0, 1.2, 0.9); pscene.add(d1);
  const d2 = new THREE.DirectionalLight(0x8fb4ff, 1.2); d2.position.set(-1.0, 0.35, 0.5); pscene.add(d2);
  const d3 = new THREE.DirectionalLight(0xff9a4d, 1.4); d3.position.set(-0.3, 0.5, -1.0); pscene.add(d3);
  const pcam = new THREE.PerspectiveCamera(26, W / H, 0.002, 20);
  const dir = new THREE.Vector3(0.74, 0.38, 0.56).normalize();
  for (const p of C.PARTS) {
    const tpl = app.templates[p.model_path];
    if (!tpl) continue;
    const g = tpl.clone(true);
    pscene.add(g);
    const box = new THREE.Box3().setFromObject(g);
    const sph = box.getBoundingSphere(new THREE.Sphere());
    if (!isFinite(sph.radius) || sph.radius <= 0) { pscene.remove(g); continue; }
    const fov = pcam.fov * Math.PI / 180;
    const distV = sph.radius / Math.sin(fov / 2);
    const distH = sph.radius / Math.sin(Math.atan(Math.tan(fov / 2) * (W / H)));
    const dist = Math.max(distV, distH) * 0.96;
    pcam.position.copy(sph.center).addScaledVector(dir, dist);
    pcam.lookAt(sph.center);
    pcam.updateProjectionMatrix();
    pr.render(pscene, pcam);
    app.previews[p.id] = pr.domElement.toDataURL('image/png');
    pscene.remove(g);
  }
  if (ppm) ppm.dispose();
  pr.dispose();
  if (pr.forceContextLoss) pr.forceContextLoss();
}

/* =========================================================================
   Сборка / разборка деталей в сцене
   ========================================================================= */
const MODE_KEY = {};

function spawnOffsetFor(pl) {
  const s = app.weapon;
  if (pl.kind === 'barrel') return [0, 0.012, 0.075];
  if (pl.kind === 'feed') return s.feedMode === 'drum' ? [0, 0.0, 0.095] : [0, -0.095, 0];
  if (pl.kind === 'grip') return [0, -0.105, 0];
  if (pl.kind === 'sight') return [0, 0.075, 0];
  if (pl.kind === 'accessory') {
    const p = C.getPart(pl.partId);
    return (p && p.ui && p.ui.side) ? [0.07, 0, 0] : [0, -0.07, 0];
  }
  return [0, 0, 0];
}

function retireOffsetFor(entry) {
  if (entry.kind === 'barrel') return [0, 0.012, 0.11];
  if (entry.kind === 'feed') return app.weapon.feedMode === 'drum' ? [0, 0, 0.11] : [0, -0.12, 0];
  if (entry.kind === 'grip') return [0, -0.13, 0];
  if (entry.kind === 'sight') return [0, 0.09, 0];
  if (entry.kind === 'accessory') return [0.08, 0, 0];
  return [0, 0.05, 0];
}

function sameArr(a, b) { return a && b && a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 1e-6); }

function addLaserBeam(group, partId) {
  const spots = partId === 'acc_legend_rage'
    ? [[0.012, 0.0, -0.117], [-0.012, 0.0, -0.117]]
    : [[0.002, 0.0, -0.046]];
  for (const [x, y, z] of spots) {
    const geo = new THREE.CylinderGeometry(0.00035, 0.0007, 0.24, 6, 1, true);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(1.9, 0.12, 0.07), transparent: true, opacity: 0.38,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
    });
    mat.userData.laser = true;
    const beam = new THREE.Mesh(geo, mat);
    beam.position.set(x, y, z - 0.12);
    beam.rotation.x = Math.PI / 2;
    beam.userData.outline = false;
    beam.castShadow = false; beam.receiveShadow = false; beam.renderOrder = 3;
    group.add(beam);
    app.laserMats.push({ mat, phase: Math.random() * 6.28 });
  }
}

function spawnPart(pl, now, delay, animate) {
  const tpl = app.templates[pl.modelPath];
  if (!tpl) { console.warn('Нет модели для', pl.modelPath); return; }
  const group = tpl.clone(true);
  group.name = pl.key;
  const meshes = [];
  group.traverse((o) => { if (o.isMesh) meshes.push(o); });
  for (const m of meshes) {
    m.castShadow = true;
    m.receiveShadow = true;
    m.frustumCulled = false;
    const out = new THREE.Mesh(m.geometry, outlineMat);
    out.userData.outline = true;
    out.castShadow = false;
    out.receiveShadow = false;
    out.frustumCulled = false;
    out.position.copy(m.position);
    out.quaternion.copy(m.quaternion);
    out.scale.copy(m.scale);
    m.parent.add(out);
  }
  if (pl.partId === 'acc_laser' || pl.partId === 'acc_legend_rage') addLaserBeam(group, pl.partId);

  const off = animate ? spawnOffsetFor(pl) : [0, 0, 0];
  group.position.set(pl.pos[0] + off[0], pl.pos[1] + off[1], pl.pos[2] + off[2]);
  group.rotation.set(pl.rot[0], pl.rot[1], pl.rot[2]);
  group.scale.setScalar(animate ? 0.55 : 1);
  group.visible = !animate || delay === 0;

  const entry = {
    key: pl.key, kind: pl.kind, index: pl.index, partId: pl.partId, modelPath: pl.modelPath,
    group, basePos: pl.pos.slice(), baseRot: pl.rot.slice(),
    t0: animate ? now + delay : 0, dur: animate ? 640 : 1,
    spawnOffset: off, settled: !animate
  };
  if (!animate) { group.scale.setScalar(1); group.visible = true; }
  weaponRoot.add(group);
  app.activeParts.set(pl.key, entry);
}

function retireEntry(entry, now, delay) {
  const g = entry.group;
  app.activeParts.delete(entry.key);
  if (reloadAnim) {
    reloadAnim.items = reloadAnim.items.filter((it) => it.group !== g);
    if (!reloadAnim.items.length) { reloadAnim = null; setStatus(''); }
  }
  // убрать лазерные материалы, привязанные к группе
  app.laserMats = app.laserMats.filter((l) => { let found = false; g.traverse((o) => { if (o.material === l.mat) found = true; }); return !found; });
  app.retiring.push({ group: g, basePos: g.position.toArray(), baseScale: g.scale.x, offset: retireOffsetFor(entry), t0: now + delay, dur: 300 });
}

function rebuildGlow() {
  app.glowMats.clear();
  app.activeParts.forEach((entry) => {
    entry.group.traverse((o) => {
      if (!o.isMesh || o.userData.outline) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m || !m.emissive) continue;
        const has = m.emissiveMap || (m.emissive.r + m.emissive.g + m.emissive.b) > 0.05;
        if (!has) continue;
        if (m.userData.baseEmissive === undefined) m.userData.baseEmissive = m.emissiveIntensity;
        app.glowMats.set(m, m.userData.baseEmissive);
      }
    });
  });
}

function updateRarityVisuals() {
  const stats = C.calcStats(app.weapon);
  const rar = RAR(stats.rarity);
  const vp = $('#viewport');
  vp.style.setProperty('--rar', rar.color);
  vp.style.setProperty('--rar-glow', rar.glow);
  if (floorRing) floorRing.material.color.set(rar.color).multiplyScalar(1.85);
  if (bloomPass) bloomPass.strength = stats.rarity >= 5 ? 0.60 : 0.50;
}

function syncWeapon(opts = {}) {
  const animate = opts.animate !== false;
  const full = !!opts.full;
  const now = performance.now();
  C.normalizeState(app.weapon);
  if (full) cancelReload();
  const placements = C.computePlacements(app.weapon);
  const newKeys = new Map(placements.map((p) => [p.key, p]));
  if (full) {
    for (const entry of [...app.activeParts.values()]) retireEntry(entry, now, 0);
  } else {
    for (const entry of [...app.activeParts.values()]) {
      const np = newKeys.get(entry.key);
      if (!np || np.partId !== entry.partId) retireEntry(entry, now, 0);
      else if (!sameArr(np.pos, entry.basePos) || !sameArr(np.rot, entry.baseRot)) {
        entry.basePos = np.pos.slice(); entry.baseRot = np.rot.slice(); entry.settled = !animate;
      }
    }
  }
  let idx = 0;
  for (const pl of placements) {
    if (app.activeParts.has(pl.key)) continue;
    const delay = animate ? (full ? 140 + idx * 75 : idx * 55) : 0;
    spawnPart(pl, now, delay, animate);
    if (animate) idx++;
  }
  rebuildGlow();
  updateRarityVisuals();
}

/* =========================================================================
   Камера
   ========================================================================= */
function frameCamera() {
  if (!camera || !weaponRoot) return;
  weaponRoot.updateMatrixWorld(true);
  const box = new THREE.Box3();
  let has = false;
  const now = performance.now();
  for (const e of app.activeParts.values()) {
    if (e.t0 > now) continue;
    e.group.updateMatrixWorld(true);
    box.expandByObject(e.group);
    has = true;
  }
  if (!has) box.set(new THREE.Vector3(-0.2, -0.12, -0.2), new THREE.Vector3(0.2, 0.1, 0.1));
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  if (!isFinite(sphere.radius) || sphere.radius <= 0) return;
  const fov = camera.fov * Math.PI / 180;
  const aspect = Math.max(0.35, camera.aspect);
  const distV = sphere.radius / Math.sin(fov / 2);
  const distH = sphere.radius / Math.sin(Math.atan(Math.tan(fov / 2) * aspect));
  const dist = Math.max(distV, distH) * 1.03 + sphere.radius * 0.12;
  const dir = new THREE.Vector3(0.62, 0.36, 0.78).normalize();
  controls.target.copy(sphere.center);
  camera.position.copy(sphere.center).addScaledVector(dir, dist);
  camera.near = Math.max(0.004, dist * 0.02);
  camera.far = Math.max(10, dist * 24);
  camera.updateProjectionMatrix();
  controls.update();
}

function requestFrameCamera(delay) {
  clearTimeout(frameTimer);
  frameTimer = setTimeout(frameCamera, delay || 900);
}

/* =========================================================================
   Перезарядка
   ========================================================================= */
function setStatus(text) {
  const el = $('#vpStatus');
  if (el) el.textContent = text || '';
}

function playReload() {
  if (reloadAnim) return;
  const now = performance.now();
  const entries = [...app.activeParts.values()].filter((e) => e.kind === 'feed' && e.t0 <= now);
  if (!entries.length) return;
  reloadAnim = {
    t0: now, dur: 1250 + (entries.length - 1) * 130,
    items: entries.map((e) => ({
      group: e.group, basePos: e.basePos.slice(), baseRot: e.baseRot.slice(),
      isDrum: app.weapon.feedMode === 'drum'
    }))
  };
  setStatus('ПЕРЕЗАРЯДКА…');
  clearTimeout(statusTimer);
}

function cancelReload() {
  if (!reloadAnim) return;
  for (const it of reloadAnim.items) {
    it.group.position.set(it.basePos[0], it.basePos[1], it.basePos[2]);
    it.group.rotation.set(it.baseRot[0], it.baseRot[1], it.baseRot[2]);
    it.group.scale.setScalar(1);
  }
  reloadAnim = null;
  setStatus('');
}

/* =========================================================================
   Главный цикл
   ========================================================================= */
function tick() {
  const now = performance.now();
  const t = now / 1000;
  lastNow = now;

  // активные детали: появление
  for (const e of app.activeParts.values()) {
    const g = e.group;
    if (e.t0 > now) { g.visible = false; continue; }
    const k = e.dur > 0 ? Math.min(1, (now - e.t0) / e.dur) : 1;
    if (k < 1) {
      g.visible = true;
      const ease = easeOutCubic(k);
      g.position.set(
        e.basePos[0] + e.spawnOffset[0] * (1 - ease),
        e.basePos[1] + e.spawnOffset[1] * (1 - ease),
        e.basePos[2] + e.spawnOffset[2] * (1 - ease)
      );
      g.scale.setScalar(0.55 + 0.45 * ease);
      g.rotation.set(e.baseRot[0], e.baseRot[1], e.baseRot[2]);
    } else if (!e.settled) {
      g.visible = true;
      g.position.set(e.basePos[0], e.basePos[1], e.basePos[2]);
      g.scale.setScalar(1);
      g.rotation.set(e.baseRot[0], e.baseRot[1], e.baseRot[2]);
      e.settled = true;
    }
  }

  // уходящие детали
  if (app.retiring.length) {
    for (let i = app.retiring.length - 1; i >= 0; i--) {
      const r = app.retiring[i];
      const k = (now - r.t0) / r.dur;
      if (k < 0) { r.group.visible = false; continue; }
      const g = r.group;
      if (k >= 1) {
        weaponRoot.remove(g);
        app.retiring.splice(i, 1);
        continue;
      }
      g.visible = true;
      const e = k * k;
      g.position.set(r.basePos[0] + r.offset[0] * e, r.basePos[1] + r.offset[1] * e, r.basePos[2] + r.offset[2] * e);
      g.scale.setScalar(Math.max(0.001, r.baseScale * (1 - 0.9 * e)));
    }
  }

  // перезарядка
  if (reloadAnim) {
    const items = reloadAnim.items;
    const n = items.length;
    const span = Math.max(0.4, 1 - 0.12 * (n - 1));
    const p = (now - reloadAnim.t0) / reloadAnim.dur;
    const drop = 0.09;
    for (let i = 0; i < n; i++) {
      const it = items[i];
      const g = it.group;
      const q = clamp((p - i * 0.12) / span, 0, 1);
      let yOff = 0, scale = 1, spin = 0;
      if (q < 0.34) {
        const e = q / 0.34; yOff = -drop * e * e;
      } else if (q < 0.56) {
        yOff = -drop; scale = 0.05;
      } else {
        const e = easeOutCubic((q - 0.56) / 0.44); yOff = -drop * (1 - e);
      }
      if (it.isDrum) {
        spin = Math.PI * 2 * (q < 0.56 ? Math.pow(q / 0.56, 2) * 0.65 : 0.65 + 0.35 * easeInOut((q - 0.56) / 0.44));
      }
      g.visible = true;
      g.position.set(it.basePos[0], it.basePos[1] + yOff, it.basePos[2]);
      g.rotation.set(it.baseRot[0], it.baseRot[1], it.baseRot[2] + spin);
      g.scale.setScalar(scale);
    }
    if (p >= 1) {
      for (const it of items) {
        it.group.position.set(it.basePos[0], it.basePos[1], it.basePos[2]);
        it.group.rotation.set(it.baseRot[0], it.baseRot[1], it.baseRot[2]);
        it.group.scale.setScalar(1);
      }
      reloadAnim = null;
      setStatus('ЗАРЯЖЕНО');
      clearTimeout(statusTimer);
      statusTimer = setTimeout(() => { if (!reloadAnim) setStatus(''); }, 800);
    }
  }

  // пульсация свечения элементальных деталей
  if (app.glowMats.size) {
    const pulse = 0.72 + 0.50 * (0.5 + 0.5 * Math.sin(t * 3.3 + phaseShift));
    for (const [m, base] of app.glowMats) m.emissiveIntensity = base * pulse;
  }
  // лазерные лучи
  if (app.laserMats.length) {
    for (const l of app.laserMats) l.mat.opacity = 0.30 + 0.12 * Math.sin(t * 26 + l.phase);
  }

  controls.update();
  composer.render();
}

/* =========================================================================
   UI: карточка оружия
   ========================================================================= */
function fmtVal(x, digits) {
  const s = Number(x).toFixed(digits);
  return s.replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
}
function signedMul(v) { return (v >= 1 ? '×' : '×') + v.toFixed(2).replace(/0+$/, '').replace(/\.$/, ''); }
function modClass(v) { return v > 1.0001 ? 'up' : (v < 0.9999 ? 'down' : 'base'); }

function renderCard() {
  const s = app.weapon;
  const stats = C.calcStats(s);
  const name = C.buildName(s, stats);
  const rar = RAR(stats.rarity);
  const body = C.getPart(s.bodyId);
  const el = $('#weaponCard');
  el.style.setProperty('--rar', rar.color);
  el.style.setProperty('--rar-glow', rar.glow);
  const pctDmg = clamp(stats.damage / 150 * 100, 2, 100);
  const pctAcc = clamp(stats.accuracy, 2, 100);
  const pctRate = clamp(stats.fireRate / 12 * 100, 2, 100);
  const pctCap = clamp(stats.capacity / 120 * 100, 2, 100);
  const attached = C.attachedParts(s);
  const slotName = (e) => {
    if (e.slot === 'body') return 'Основа';
    if (e.slot === 'barrel') return 'Ствол ' + (e.index + 1);
    if (e.slot === 'feed') return s.feedMode === 'battery' ? ('Батарея ' + (e.index + 1)) : (s.feedMode === 'drum' ? 'Барабан' : ('Магазин ' + (e.index + 1)));
    if (e.slot === 'grip') return 'Рукоять';
    if (e.slot === 'sight') return 'Прицел';
    return 'Обвес';
  };
  const capWord = stats.element === 'electric' ? 'зарядов' : (stats.ammoType === 'shotgun' ? 'патронов (дробь)' : 'патронов');
  const units = stats.element === 'electric' ? 'заряд(ов)' : 'патр.';
  const mods = [['damage', 'Урон'], ['accuracy', 'Точность'], ['fireRate', 'Темп']].map(([k, label]) =>
    '<div class="mod ' + modClass(stats.mods[k]) + '"><span>' + label + '</span>' + signedMul(stats.mods[k]) + '</div>'
  ).join('');
  const partsRows = attached.map((e) => {
    const r = RAR(e.part.rarity_tier);
    return '<li><i style="background:' + r.color + ';box-shadow:0 0 6px ' + r.glow + '"></i><span class="slot">' + esc(slotName(e)) + '</span><span class="nm">' + esc(e.part.name) + '</span></li>';
  }).join('');
  const footBits = [];
  if (s.recipeId) { const rec = C.LEGENDARY_RECIPES.find((r) => r.id === s.recipeId); if (rec) footBits.push('Рецепт: ' + rec.name); }
  if (s.source === 'generated' || s.source === 'legendary') footBits.push('Сид: ' + s.seed);
  footBits.push('Тип: ' + stats.feedLabel);
  el.innerHTML =
    '<div class="wc-top"><span class="wc-badge">' + esc(rar.label) + '</span><span class="wc-stars" style="color:' + rar.color + '">' + '★'.repeat(stats.rarity) + '<span style="opacity:.25">' + '★'.repeat(5 - stats.rarity) + '</span></span></div>' +
    '<h2 class="wc-name">' + esc(name) + '</h2>' +
    '<div class="wc-sub">' + esc(body.name) + ' · стволов: ' + stats.barrelsCount + ' · деталей: ' + stats.nonBodyParts + ' (+ основа)</div>' +
    '<div class="wc-stats">' +
      '<div class="stat stat-big"><span class="s-label">Урон</span><span class="s-val">' + fmtVal(stats.damage, 1) + '</span><div class="meter"><i style="width:' + pctDmg + '%"></i></div></div>' +
      '<div class="stat stat-big"><span class="s-label">Точность</span><span class="s-val">' + fmtVal(stats.accuracy, 1) + '<small>%</small></span><div class="meter"><i style="width:' + pctAcc + '%"></i></div></div>' +
      '<div class="stat"><span class="s-label">Скорострельность</span><span class="s-val">' + stats.fireRate.toFixed(2) + '<small>выстр/с</small></span><div class="meter"><i style="width:' + pctRate + '%"></i></div></div>' +
      '<div class="stat"><span class="s-label">Ёмкость</span><span class="s-val">' + stats.capacity + '<small>' + units + '</small></span><div class="meter"><i style="width:' + pctCap + '%"></i></div></div>' +
      '<div class="ammo-box"><div class="ammo-line"><span class="s-label">Тип боеприпаса</span><span class="ammo-tag">' + esc(stats.ammoTitle) + '</span><span class="ammo-split">' + esc(stats.feedLabel) + ' ×' + stats.feedsCount + '</span></div><span class="ammo-detail">' + esc(stats.ammoDetail) + ' · ёмкость ' + stats.capacity + ' ' + capWord + '</span></div>' +
      '<div class="two-col">' +
        '<div class="stat"><span class="s-label">Урон в секунду</span><span class="s-val">' + fmtVal(stats.dps, 1) + '</span></div>' +
        '<div class="stat"><span class="s-label">Перезарядка</span><span class="s-val">' + stats.reload.toFixed(2) + '<small>с</small></span></div>' +
      '</div>' +
    '</div>' +
    (stats.element ? '<div class="wc-element el-' + stats.element + '">Стихия: ' + esc(stats.elementLabel) + (stats.element === 'electric' ? ' · батарейное питание' : ' · зажигательный заряд') + '</div>' : '') +
    '<div class="wc-mods">' + mods + '</div>' +
    '<div class="wc-section-title">Установленные детали</div>' +
    '<ul class="wc-parts">' + partsRows + '</ul>' +
    '<div class="wc-actions"><button type="button" class="btn btn-accent" data-act="reload">ПЕРЕЗАРЯДИТЬ (R)</button><button type="button" class="btn" data-act="export">ЭКСПОРТ .GLB</button></div>' +
    '<div class="wc-foot"><span>' + esc(footBits.join(' · ')) + '</span><span>' + esc(rar.name) + ' · ур. ' + stats.rarity + '</span></div>';

  const vpR = $('#vpRarity'); vpR.textContent = rar.name.toUpperCase();
  $('#vpName').textContent = name;
  const chip = $('#topRarityChip');
  chip.style.setProperty('--rar', rar.color);
  chip.querySelector('span').textContent = rar.name + ' · ур. ' + stats.rarity;
  const vp = $('#viewport');
  vp.style.setProperty('--rar', rar.color);
  vp.style.setProperty('--rar-glow', rar.glow);
  if (floorRing) floorRing.material.color.set(rar.color).multiplyScalar(1.85);
  document.title = name + ' — SHOTFORGE';
}

/* =========================================================================
   UI: состав, вкладки, сетка
   ========================================================================= */
function isInstalled(p) {
  const s = app.weapon;
  return s.bodyId === p.id || s.barrelIds.includes(p.id) || s.feedIds.includes(p.id) || s.gripId === p.id || s.sightId === p.id || s.accessoryIds.includes(p.id);
}

function chipHtml(slot, idx, part, removable, active) {
  const r = RAR(part.rarity_tier);
  return '<button type="button" class="chip' + (active ? ' active' : '') + '" data-slot="' + slot + '" data-idx="' + idx + '" title="' + esc(part.name) + ' · ' + esc(r.name) + '">' +
    '<i class="dot" style="background:' + r.color + '"></i><b>' + (idx + 1) + '</b>' + esc(part.prefix || part.name) +
    (removable ? '<span class="chip-x" data-remove="1">×</span>' : '') + '</button>';
}

function renderComposition() {
  const s = app.weapon;
  const stats = C.calcStats(s);
  const el = $('#composition');
  let html = '<div class="comp-head"><span class="comp-title">СОСТАВ ОРУЖИЯ</span><span class="comp-count">' + stats.nonBodyParts + ' деталей + основа</span></div>';
  html += '<div class="comp-row"><span class="comp-label">Стволы</span><span class="stepper" data-step="barrel">' +
    [1, 2, 3, 4].map((n) => '<button type="button" data-n="' + n + '" class="' + (n === s.barrelCount ? 'active' : '') + '">' + n + '</button>').join('') + '</span></div>';
  html += '<div class="chips">' + s.barrelIds.map((id, i) => chipHtml('barrel', i, C.getPart(id), false, i === s.activeBarrelSlot)).join('') + '</div>';
  const electric = C.hasElectricBarrel(s);
  html += '<div class="comp-row"><span class="comp-label">Питание</span><span class="seg" data-feedmode>' +
    ['magazine', 'drum', 'battery'].map((m) => {
      const label = m === 'magazine' ? 'Магазин' : (m === 'drum' ? 'Барабан' : 'Батарея');
      const blocked = (m === 'battery' && !electric) || (m !== 'battery' && electric);
      return '<button type="button" data-mode="' + m + '" class="' + (m === s.feedMode ? 'active' : '') + (blocked ? ' soft' : '') + '" style="' + (blocked ? 'opacity:.5' : '') + '">' + label + '</button>';
    }).join('') + '</span></div>';
  html += '<div class="comp-row"><span class="comp-label small">Количество</span><span class="stepper" data-step="feed">' +
    [1, 2, 3].map((n) => '<button type="button" data-n="' + n + '" class="' + (n === s.feedCount ? 'active' : '') + '"' + (s.feedMode === 'drum' && n > 1 ? ' disabled' : '') + '>' + n + '</button>').join('') + '</span></div>';
  html += '<div class="chips">' + s.feedIds.map((id, i) => chipHtml('feed', i, C.getPart(id), s.feedCount > 1, i === s.activeFeedSlot)).join('') + '</div>';
  html += '<div class="comp-row"><span class="comp-label">Рукоять</span><span class="chips" style="margin:0">' + chipHtml('grip', 0, C.getPart(s.gripId), false, false) + '</span></div>';
  html += '<div class="comp-row"><span class="comp-label">Прицел</span><span class="chips" style="margin:0">' +
    (s.sightId ? chipHtml('sight', 0, C.getPart(s.sightId), true, false) : '<button type="button" class="chip add" data-add-slot="sight">+ прицел</button>') + '</span></div>';
  html += '<div class="comp-row"><span class="comp-label">Обвесы</span><span class="chips" style="margin:0">' +
    s.accessoryIds.map((id, i) => chipHtml('accessory', i, C.getPart(id), true, false)).join('') +
    (s.accessoryIds.length < 2 ? '<button type="button" class="chip add" data-add-slot="accessory">+ обвес</button>' : '') + '</span></div>';
  el.innerHTML = html;
}

function renderTypeTabs() {
  const el = $('#typeTabs');
  el.innerHTML = C.PART_TYPES.map((t) => {
    const n = C.PARTS.filter((p) => p.type === t).length;
    return '<button type="button" class="tab' + (t === app.buildTab ? ' active' : '') + '" data-tab="' + t + '" role="tab" aria-selected="' + (t === app.buildTab) + '">' + C.TYPE_LABELS[t] + '<span class="cnt">' + n + '</span></button>';
  }).join('');
}

function modChips(p) {
  const out = [];
  if (p.type === 'body') {
    out.push('<span class="mod base">УРН ' + p.base_stats.damage + '</span>');
    out.push('<span class="mod base">ТЧН ' + p.base_stats.accuracy + '</span>');
    out.push('<span class="mod base">СКР ' + p.base_stats.fireRate.toFixed(1) + '</span>');
    return out.join('');
  }
  const labels = { damage: 'УРН', accuracy: 'ТЧН', fireRate: 'СКР', capacity: 'ЁМК' };
  for (const k of ['damage', 'accuracy', 'fireRate', 'capacity']) {
    const v = p.stat_modifiers[k];
    if (typeof v === 'number' && Math.abs(v - 1) > 0.0001) out.push('<span class="mod ' + modClass(v) + '">' + labels[k] + ' ' + signedMul(v) + '</span>');
  }
  if (p.capacity > 0) out.push('<span class="mod base">ЁМК ' + p.capacity + '</span>');
  if (p.type === 'barrel') {
    if (p.ammo_type === 'shotgun') out.push('<span class="mod base">ДРОБЬ ×' + ((p.ui && p.ui.pellets) || 1) + '</span>');
    if (p.ui && p.ui.element === 'electric') out.push('<span class="mod up">ЭЛЕКТРО</span>');
    if (p.ui && p.ui.element === 'fire') out.push('<span class="mod down">ОГОНЬ</span>');
  }
  if (p.type === 'battery') out.push('<span class="mod ' + (p.ui && p.ui.magnetic ? 'up' : 'base') + '">' + (p.ui && p.ui.magnetic ? 'МАГНИТ' : 'КАССЕТА') + '</span>');
  return out.join('');
}

function renderGrid() {
  const el = $('#partsGrid');
  const hasEl = C.hasElectricBarrel(app.weapon);
  let list = C.PARTS.filter((p) => p.type === app.buildTab);
  if (app.filterMan) list = list.filter((p) => p.manufacturer === app.filterMan);
  if (app.filterRar) list = list.filter((p) => p.rarity_tier === Number(app.filterRar));
  if (!list.length) {
    el.innerHTML = '<div class="grid-empty">Нет деталей под выбранные фильтры.<br><button type="button" class="btn" id="btnResetFilters">СБРОСИТЬ ФИЛЬТРЫ</button></div>';
    return;
  }
  el.innerHTML = list.map((p) => {
    const r = RAR(p.rarity_tier);
    const m = MAN(p.manufacturer);
    const installed = isInstalled(p);
    let locked = false, lockText = '';
    if (p.type === 'battery' && !hasEl) { locked = true; lockText = 'НУЖЕН ЭЛЕКТРОСТВОЛ'; }
    if ((p.type === 'magazine' || p.type === 'drum') && hasEl) { locked = true; lockText = 'НУЖЕН НЕЭЛЕКТРИЧЕСКИЙ СТВОЛ'; }
    return '<button type="button" class="part-card' + (installed ? ' installed' : '') + (locked ? ' locked' : '') + '" data-part="' + p.id + '" style="--rar:' + r.color + '" title="' + esc(p.desc) + '">' +
      (installed ? '<span class="pc-flag">В СБОРЕ</span>' : (locked ? '<span class="pc-lockmark">' + lockText + '</span>' : (p.rarity_tier === 5 ? '<span class="pc-unique">УНИКАЛЬНАЯ</span>' : ''))) +
      '<span class="pc-preview"><img src="' + (app.previews[p.id] || '') + '" alt="" loading="lazy" draggable="false"></span>' +
      '<span class="pc-body">' +
        '<span class="pc-name">' + esc(p.name) + '</span>' +
        '<span class="pc-man"><span style="color:' + r.color + '">' + esc(r.name) + '</span> · <span style="color:' + m.color + '">' + esc(m.name) + '</span></span>' +
        '<span class="pc-mods">' + modChips(p) + '</span>' +
      '</span></button>';
  }).join('');
}

function renderAllUI() {
  renderCard();
  if (app.mode === 'build') {
    renderComposition();
    renderTypeTabs();
    renderGrid();
  }
  renderGenState();
  renderHistory();
  updateRarityVisuals();
}

function syncModeUI() {
  $$('#modeTabs .mode-tab').forEach((b) => b.classList.toggle('active', b.dataset.mode === app.mode));
  $('#buildPanel').classList.toggle('hidden', app.mode !== 'build');
  $('#genPanel').classList.toggle('hidden', app.mode !== 'gen');
}

/* =========================================================================
   UI: генератор
   ========================================================================= */
function renderGenPickers() {
  $('#rarPicker').innerHTML = C.RARITIES.map((r) =>
    '<button type="button" class="rar-opt" data-rarity="' + r.tier + '" style="--rc:' + r.color + '">' +
      '<i class="ro-dot"></i><span class="ro-name">' + esc(r.name) + '</span>' +
      '<span class="ro-stars">' + '★'.repeat(r.tier) + '</span><span class="ro-tag">ур. ' + r.tier + '</span></button>'
  ).join('');
  $('#typePicker').innerHTML = C.WEAPON_TYPES.map((w) =>
    '<button type="button" class="type-opt' + (w.id === 'any' ? ' wide' : '') + '" data-type="' + w.id + '"><b>' + esc(w.name) + '</b><span>' + esc(w.hint) + '</span></button>'
  ).join('');
  $('#recipeList').innerHTML = C.LEGENDARY_RECIPES.map((rec) => {
    const st = C.normalizeState(C.cloneState(rec.state));
    const stats = C.calcStats(st);
    return '<div class="recipe"><b>' + esc(rec.name) + '</b><span>' + esc(rec.subtitle) + '</span>' +
      '<span class="comp-count">стволов: ' + stats.barrelsCount + ' · питаний: ' + stats.feedsCount + ' · деталей: ' + stats.nonBodyParts + '</span>' +
      '<button type="button" class="btn" data-recipe="' + rec.id + '">СОБРАТЬ</button></div>';
  }).join('');
  $('#filterMan').innerHTML = '<option value="">Все производители</option>' + Object.values(C.MANUFACTURERS).map((m) => '<option value="' + m.id + '">' + esc(m.name) + '</option>').join('');
  $('#filterRar').innerHTML = '<option value="">Любая редкость</option>' + C.RARITIES.map((r) => '<option value="' + r.tier + '">' + esc(r.name) + '</option>').join('');
}

function renderGenState() {
  $$('#rarPicker .rar-opt').forEach((b) => b.classList.toggle('active', Number(b.dataset.rarity) === app.gen.rarity));
  $$('#typePicker .type-opt').forEach((b) => b.classList.toggle('active', b.dataset.type === app.gen.type));
}

function renderHistory() {
  const el = $('#historyList');
  if (!app.history.length) {
    el.innerHTML = '<div class="muted-empty">Пока пусто — нажмите «Сгенерировать».</div>';
    return;
  }
  el.innerHTML = app.history.map((h, i) => {
    const r = RAR(h.rarity);
    return '<button type="button" class="hist-item" data-hist="' + i + '"><i style="background:' + r.color + ';box-shadow:0 0 6px ' + r.glow + '"></i><b>' + esc(h.name) + '</b><span>' + esc(r.name) + ' · ' + esc(h.seed) + '</span></button>';
  }).join('');
}

function showGenNote(text) {
  const el = $('#genNote');
  if (!text) { el.classList.remove('show'); el.textContent = ''; return; }
  el.textContent = text; el.classList.add('show');
}

function doGenerate() {
  const seedInput = $('#genSeed');
  const raw = seedInput.value.trim();
  if (raw !== '' && !/^\d+$/.test(raw)) { toast('Сид должен быть целым неотрицательным числом (или оставьте поле пустым).', 'warn'); return; }
  const seed = raw === '' ? undefined : Number(raw);
  const res = C.generateWeapon(app.gen.rarity, app.gen.type, seed);
  app.weapon = res.state;
  app.gen.rarity = res.targetRarity;
  seedInput.value = String(res.seed);
  const stats = C.calcStats(app.weapon);
  const name = C.buildName(app.weapon, stats);
  app.history.unshift({ name, rarity: stats.rarity, seed: res.seed, state: C.cloneState(app.weapon) });
  if (app.history.length > 7) app.history.length = 7;
  showGenNote(res.note || ('Сгенерирован экземпляр «' + name + '»: ' + RAR(stats.rarity).name + ', стволов — ' + stats.barrelsCount + ', деталей — ' + stats.nonBodyParts + '.'));
  const btn = $('#btnGenerate');
  btn.animate ? btn.animate([{ transform: 'scale(1)' }, { transform: 'scale(0.96)' }, { transform: 'scale(1)' }], { duration: 180 }) : null;
  app.mode = 'gen'; syncModeUI();
  applyWeapon({ full: true, frameCamera: true, animate: true });
  toast('Сгенерировано: ' + name, 'ok');
}

function applyRecipe(id) {
  const rec = C.LEGENDARY_RECIPES.find((r) => r.id === id);
  if (!rec) return;
  app.weapon = C.normalizeState(C.cloneState(rec.state));
  app.weapon.recipeId = rec.id; app.weapon.source = 'legendary'; app.weapon.seed = 0;
  app.gen.rarity = 5;
  showGenNote('Легендарный рецепт «' + rec.name + '»: ' + rec.subtitle + '. Набор фиксирован; редкость — «Легендарное».');
  app.mode = 'gen'; syncModeUI();
  applyWeapon({ full: true, frameCamera: true, animate: true });
  toast('Собран легендарный экземпляр «' + rec.name + '»', 'ok');
}

/* =========================================================================
   Действия конструктора
   ========================================================================= */
function pickPart(id) {
  const p = C.getPart(id);
  if (!p) return;
  const prevMode = app.weapon.feedMode;
  const res = C.assignPart(app.weapon, id);
  if (!res.ok) { toast(res.reason, 'warn'); return; }
  C.normalizeState(app.weapon);
  app.weapon.source = 'manual';
  if (p.type === 'barrel') {
    if (prevMode !== app.weapon.feedMode) {
      toast(app.weapon.feedMode === 'battery' ? 'Электрический ствол: питание переключено на батареи.' : 'Ствол без электричества: питание переключено на магазин.', 'info');
    } else {
      toast('Ствол ' + (res.slot + 1) + ': ' + p.name, 'ok');
    }
  } else if (p.type === 'magazine' || p.type === 'drum' || p.type === 'battery') {
    if (prevMode !== app.weapon.feedMode) toast('Питание: ' + C.FEED_MODE_LABELS[app.weapon.feedMode] + '. Установлено: ' + p.name, 'ok');
    else toast((app.weapon.feedMode === 'drum' ? 'Барабан: ' : 'Слот питания ' + (res.slot + 1) + ': ') + p.name, 'ok');
  } else {
    toast('Установлено: ' + p.name, 'ok');
  }
  applyWeapon({ animate: true });
}

function setCount(kind, n) {
  n = Number(n);
  if (kind === 'barrel') C.setBarrelCount(app.weapon, n);
  else {
    if (app.weapon.feedMode === 'drum' && n > 1) { toast('Револьверный барабан всегда один. Для нескольких магазинов выберите режим «Магазин».', 'info'); return; }
    C.setFeedCount(app.weapon, n);
  }
  app.weapon.source = 'manual'; app.weapon.recipeId = null;
  applyWeapon({ animate: true });
}

function setFeedModeUI(mode) {
  const prev = app.weapon.feedMode;
  const res = C.setFeedMode(app.weapon, mode);
  if (!res.ok) { toast(res.reason, 'warn'); return; }
  app.weapon.source = 'manual';
  if (prev !== app.weapon.feedMode) toast('Тип питания: ' + C.FEED_MODE_LABELS[app.weapon.feedMode], 'info');
  applyWeapon({ animate: true });
}

function removeSlot(kind, index) {
  const ok = C.removeAt(app.weapon, kind, index);
  if (!ok) { toast('Этот слот обязателен.', 'info'); return; }
  app.weapon.source = 'manual';
  applyWeapon({ animate: true });
}

function applyWeapon(opts = {}) {
  C.normalizeState(app.weapon);
  syncWeapon(opts);
  renderAllUI();
  saveState();
  if (opts.frameCamera) requestFrameCamera(opts.animate === false ? 30 : 980);
}

function saveState() {
  try { localStorage.setItem('shotforge_v1', JSON.stringify({ weapon: app.weapon, buildTab: app.buildTab })); } catch (e) { /* приватный режим */ }
}
function restoreState() {
  try {
    const raw = JSON.parse(localStorage.getItem('shotforge_v1') || 'null');
    if (raw && raw.weapon) {
      app.weapon = C.normalizeState(raw.weapon);
      if (C.PART_TYPES.includes(raw.buildTab)) app.buildTab = raw.buildTab;
    }
  } catch (e) { /* игнорируем повреждённое сохранение */ }
  if (app.weapon.source === undefined || !app.weapon.source) app.weapon.source = 'manual';
}

/* =========================================================================
   Экспорт .glb собранного оружия
   ========================================================================= */
async function exportGlb() {
  try {
    const group = new THREE.Group();
    group.name = 'ShotforgeWeapon';
    const placements = C.computePlacements(app.weapon);
    for (const pl of placements) {
      const tpl = app.templates[pl.modelPath];
      if (!tpl) continue;
      const g = tpl.clone(true);
      g.name = pl.partId;
      g.position.set(pl.pos[0], pl.pos[1], pl.pos[2]);
      g.rotation.set(pl.rot[0], pl.rot[1], pl.rot[2]);
      group.add(g);
    }
    group.updateMatrixWorld(true);
    const exporter = new GLTFExporter();
    const buf = await exporter.parseAsync(group, { binary: true, onlyVisible: true });
    const blob = new Blob([buf], { type: 'model/gltf-binary' });
    const a = document.createElement('a');
    const url = URL.createObjectURL(blob);
    a.href = url;
    const slug = C.buildName(app.weapon).toLowerCase().replace(/[^a-zа-я0-9]+/gi, '-').replace(/^-+|-+$/g, '');
    a.download = 'shotforge_' + (slug || 'weapon') + '.glb';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 5000);
    toast('Файл .glb сформирован: ' + a.download + ' (' + Math.round(buf.byteLength / 1024) + ' КБ)', 'ok');
  } catch (e) {
    console.error(e);
    toast('Не удалось экспортировать .glb: ' + e.message, 'warn');
  }
}

/* =========================================================================
   Сервис: тосты, загрузчик, схема
   ========================================================================= */
let toastTimer = null;
function toast(msg, kind) {
  const el = $('#toast');
  el.textContent = msg;
  el.className = 'toast show' + (kind ? ' ' + kind : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.classList.remove('show'); }, 3200);
}

function setLoader(frac, text) {
  const bar = $('#loaderBar'), t = $('#loaderText');
  if (bar) bar.style.width = clamp(frac, 0, 100) + '%';
  if (t && text) t.textContent = text;
}

function openSchema() {
  const body = $('#schemaBody');
  if (!body.dataset.built) {
    const example = C.getPart('barrel_shotgun');
    body.innerHTML =
      '<p>Каждая деталь в <code>GunCore.PARTS</code> описана схемой <b>Part</b> (JSON Schema draft-07). Обязательные поля: <code>id</code>, <code>type</code>, <code>manufacturer</code>, <code>rarity_tier</code>, <code>stat_modifiers</code>, <code>model_path</code>, <code>snap_points</code>, <code>ammo_type</code>, <code>capacity</code>. Все детали проверены валидатором при загрузке.</p>' +
      '<h4>PART_SCHEMA</h4><pre>' + esc(JSON.stringify(C.PART_SCHEMA, null, 2)) + '</pre>' +
      '<h4>Пример детали: barrel_shotgun</h4><pre>' + esc(JSON.stringify(example, null, 2)) + '</pre>' +
      '<h4>Состояние оружия (обычный JS-объект)</h4><pre>' + esc(JSON.stringify({ bodyId: app.weapon.bodyId, barrelIds: app.weapon.barrelIds, barrelCount: app.weapon.barrelCount, feedMode: app.weapon.feedMode, feedIds: app.weapon.feedIds, feedCount: app.weapon.feedCount, gripId: app.weapon.gripId, sightId: app.weapon.sightId, accessoryIds: app.weapon.accessoryIds }, null, 2)) + '</pre>';
    body.dataset.built = '1';
  }
  $('#schemaModal').classList.remove('hidden');
}
function closeSchema() { $('#schemaModal').classList.add('hidden'); }

/* =========================================================================
   Привязка событий
   ========================================================================= */
function bindUI() {
  $('#modeTabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-mode]');
    if (!b) return;
    app.mode = b.dataset.mode;
    syncModeUI();
    if (app.mode === 'build') renderAllUI();
  });

  $('#typeTabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    app.buildTab = b.dataset.tab;
    renderTypeTabs(); renderGrid();
  });

  $('#partsGrid').addEventListener('click', (e) => {
    const reset = e.target.closest('#btnResetFilters');
    if (reset) { app.filterMan = ''; app.filterRar = ''; $('#filterMan').value = ''; $('#filterRar').value = ''; renderGrid(); return; }
    const card = e.target.closest('[data-part]');
    if (card) pickPart(card.dataset.part);
  });

  $('#filterMan').addEventListener('change', (e) => { app.filterMan = e.target.value; renderGrid(); });
  $('#filterRar').addEventListener('change', (e) => { app.filterRar = e.target.value; renderGrid(); });

  $('#composition').addEventListener('click', (e) => {
    const rm = e.target.closest('[data-remove]');
    if (rm) {
      e.stopPropagation();
      const chip = rm.closest('[data-slot]');
      C.normalizeState(app.weapon);
      removeSlot(chip.dataset.slot, Number(chip.dataset.idx || 0));
      return;
    }
    const add = e.target.closest('[data-add-slot]');
    if (add) {
      app.buildTab = add.dataset.addSlot;
      renderTypeTabs(); renderGrid();
      toast('Выберите деталь во вкладке «' + C.TYPE_LABELS[app.buildTab] + '».', 'info');
      return;
    }
    const stepBtn = e.target.closest('[data-step] [data-n]');
    if (stepBtn) { setCount(stepBtn.closest('[data-step]').dataset.step, stepBtn.dataset.n); return; }
    const modeBtn = e.target.closest('[data-feedmode] [data-mode]');
    if (modeBtn) { setFeedModeUI(modeBtn.dataset.mode); return; }
    const chip = e.target.closest('.chip[data-slot]');
    if (chip) {
      const slot = chip.dataset.slot, idx = Number(chip.dataset.idx || 0);
      C.normalizeState(app.weapon);
      if (slot === 'barrel') { app.weapon.activeBarrelSlot = idx; app.buildTab = 'barrel'; }
      else if (slot === 'feed') { app.weapon.activeFeedSlot = idx; app.buildTab = app.weapon.feedMode === 'drum' ? 'drum' : (app.weapon.feedMode === 'battery' ? 'battery' : 'magazine'); }
      else if (slot === 'grip') app.buildTab = 'grip';
      else if (slot === 'sight') app.buildTab = 'sight';
      else if (slot === 'accessory') app.buildTab = 'accessory';
      renderAllUI();
      toast('Активный слот: ' + (slot === 'barrel' ? 'ствол ' + (idx + 1) : slot === 'feed' ? 'питание ' + (idx + 1) : slot === 'grip' ? 'рукоять' : slot === 'sight' ? 'прицел' : 'обвес ' + (idx + 1)), 'info');
    }
  });

  // генератор
  $('#rarPicker').addEventListener('click', (e) => {
    const b = e.target.closest('[data-rarity]');
    if (!b) return;
    app.gen.rarity = Number(b.dataset.rarity); renderGenState();
  });
  $('#typePicker').addEventListener('click', (e) => {
    const b = e.target.closest('[data-type]');
    if (!b) return;
    app.gen.type = b.dataset.type; renderGenState();
  });
  $('#btnGenerate').addEventListener('click', doGenerate);
  $('#btnRandomSeed').addEventListener('click', () => { $('#genSeed').value = ''; $('#genSeed').focus(); toast('Сид будет выбран случайно при генерации.', 'info'); });
  $('#genSeed').addEventListener('keydown', (e) => { if (e.key === 'Enter') doGenerate(); });
  $('#recipeList').addEventListener('click', (e) => { const b = e.target.closest('[data-recipe]'); if (b) applyRecipe(b.dataset.recipe); });
  $('#historyList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-hist]');
    if (!b) return;
    const h = app.history[Number(b.dataset.hist)];
    if (!h) return;
    app.weapon = C.normalizeState(C.cloneState(h.state));
    app.gen.rarity = h.rarity; $('#genSeed').value = String(h.seed);
    showGenNote('Из истории: «' + h.name + '» (сид ' + h.seed + ').');
    applyWeapon({ full: true, frameCamera: true, animate: true });
  });

  // карточка
  $('#weaponCard').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'reload') playReload();
    if (b.dataset.act === 'export') exportGlb();
  });

  // вьюпорт
  $('#btnAutoRotate').addEventListener('click', () => {
    app.autoRotate = !app.autoRotate;
    controls.autoRotate = app.autoRotate;
    $('#btnAutoRotate').classList.toggle('active', app.autoRotate);
    toast(app.autoRotate ? 'Автовращение включено.' : 'Автовращение выключено.', 'info');
  });
  $('#btnReload').addEventListener('click', playReload);
  $('#btnReplay').addEventListener('click', () => { applyWeapon({ full: true, animate: true, frameCamera: false }); toast('Пересборка…', 'info'); });
  $('#btnCamReset').addEventListener('click', () => { frameCamera(); toast('Камера сброшена.', 'info'); });
  $('#btnTopExport').addEventListener('click', exportGlb);

  // схема
  $('#btnSchema').addEventListener('click', openSchema);
  $('#btnSchemaClose').addEventListener('click', closeSchema);
  $('#schemaModal').addEventListener('click', (e) => { if (e.target === $('#schemaModal')) closeSchema(); });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeSchema();
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === 'r' || e.key === 'R' || e.key === 'к' || e.key === 'К') { if (app.mode === 'build' || true) playReload(); }
  });
}

/* =========================================================================
   Старт
   ========================================================================= */
async function init() {
  renderGenPickers();
  bindUI();
  restoreState();
  syncModeUI();
  renderGenState();
  renderHistory();
  setLoader(3, 'Загрузка GLB-моделей…');
  await waitFrame();
  // renderer нужен для maxAnisotropy ещё до initThree — создадим его внутри initThree после загрузки моделей
  await loadModels();
  setLoader(70, 'Инициализация сцены, света и Bloom…');
  await waitFrame();
  initThree();
  setLoader(82, 'Подготовка текстур и материалов…');
  await waitFrame();
  initPreviewMaterials();
  setLoader(86, 'Рендер превью деталей…');
  await waitFrame();
  buildPreviews();
  setLoader(97, 'Сборка оружия…');
  await waitFrame();
  // повторно применить анизотропию текстур (renderer уже создан)
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  for (const tpl of Object.values(app.templates)) tpl.traverse((o) => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) if (m && m.map) m.map.anisotropy = maxAniso;
  });
  syncWeapon({ animate: false });
  renderAllUI();
  saveState();
  await waitFrame();
  frameCamera();
  await waitFrame();
  $('#loader').classList.add('done');
  window.__shotforgeReady = true;
  window.__sf = {
    app, C, THREE, renderer, scene, camera, controls, composer, bloomPass,
    applyWeapon, pickPart, doGenerate, applyRecipe, exportGlb, frameCamera, playReload, syncWeapon, toast
  };
}

function initPreviewMaterials() { /* зарезервировано под будущую настройку материалов превью */ }

init().catch((err) => {
  console.error(err);
  setLoader(100, 'Ошибка запуска: ' + (err && err.message ? err.message : err));
  const t = $('#loaderText'); if (t) t.style.color = '#ff6a5a';
});
