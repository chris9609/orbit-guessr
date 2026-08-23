// Orbit Guessr v1 ---------------------------------------------------------
// 太陽系のどこか一点に放り出されて、その場から動かずに空を見回すだけの状態。
// 実スケールなので惑星はほとんど点にしか見えない。見分けるには時間を動かす
// ―― 動くのが惑星、動かないのが恒星。それが「惑う星」の名前の由来そのもの。
import * as THREE from 'three';
import './style.css';
import { computeSky, type Vec3 } from './sky';
import { BodyView, buildStarField, glowTexture, SKY_RADIUS, type StarRow } from './render';

const OBLIQUITY = (23.4392911 * Math.PI) / 180; // 黄道傾斜角

/** 黄道座標 → J2000赤道座標（星カタログと惑星に合わせる） */
function eclipticToEquatorial(x: number, y: number, z: number): Vec3 {
  return {
    x,
    y: y * Math.cos(OBLIQUITY) - z * Math.sin(OBLIQUITY),
    z: y * Math.sin(OBLIQUITY) + z * Math.cos(OBLIQUITY),
  };
}

/** 出題：黄道面の近くのどこかに観測者を落とす。太陽から 0.4〜32 AU */
function randomObserver(): Vec3 {
  const r = 0.4 + Math.pow(Math.random(), 1.6) * 31.6; // 内側寄りに出やすくする
  const theta = Math.random() * Math.PI * 2;
  const height = (Math.random() - 0.5) * 0.8; // 黄道面からのズレ
  return eclipticToEquatorial(r * Math.cos(theta), r * Math.sin(theta), height);
}

function randomDate(): Date {
  const start = Date.UTC(1990, 0, 1);
  const end = Date.UTC(2060, 0, 1);
  return new Date(start + Math.random() * (end - start));
}

// --- シーン ---------------------------------------------------------------
const canvas = document.querySelector<HTMLCanvasElement>('#sky')!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, SKY_RADIUS * 4);
// カメラは原点から動かない。天体はすべて天球（半径 SKY_RADIUS）の上に置く。
// 「移動」を作るときは observer を書き換えるだけで済むようにしてある。

const tex = glowTexture();
const bodyViews = new Map<string, BodyView>();
const labels = new Map<string, HTMLDivElement>();
const hud = document.querySelector<HTMLDivElement>('#hud')!;

const stars: { stars: StarRow[] } = await fetch(`${import.meta.env.BASE_URL}stars.json`).then((r) => r.json());
scene.add(buildStarField(stars.stars, tex));

// --- 状態 -----------------------------------------------------------------
let observer = randomObserver();
let baseDate = randomDate();
let dayOffset = 0; // スライダーでずらす日数
const currentDate = () => new Date(baseDate.getTime() + dayOffset * 86_400_000);

// --- 見回す（ドラッグ）------------------------------------------------------
/** 方向ベクトルを見るための yaw / pitch を求める（カメラの初期視線は -Z） */
function lookAt(dir: Vec3): { yaw: number; pitch: number } {
  return { yaw: Math.atan2(-dir.x, -dir.z), pitch: Math.asin(Math.max(-1, Math.min(1, dir.y))) };
}
/** ラウンド開始時は太陽を正面に置く。太陽の明るさが距離の一番の手がかりなので、
 *  真っ暗な方向から始めても探す作業にしかならない */
function faceSun() {
  const d = Math.hypot(observer.x, observer.y, observer.z) || 1;
  return lookAt({ x: -observer.x / d, y: -observer.y / d, z: -observer.z / d });
}
let { yaw, pitch } = faceSun();
let dragging = false;
let last = { x: 0, y: 0 };

canvas.addEventListener('pointerdown', (e) => {
  dragging = true;
  last = { x: e.clientX, y: e.clientY };
  canvas.classList.add('dragging');
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const speed = (camera.fov / 60) * 0.0028; // ズーム中はゆっくり動く
  yaw -= (e.clientX - last.x) * speed;
  pitch -= (e.clientY - last.y) * speed;
  pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, pitch));
  last = { x: e.clientX, y: e.clientY };
});
const endDrag = () => { dragging = false; canvas.classList.remove('dragging'); };
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

// ホイールでズーム＝望遠鏡代わり。暗い点を分離するのに要る
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  camera.fov = Math.max(4, Math.min(90, camera.fov * (1 + Math.sign(e.deltaY) * 0.12)));
  camera.updateProjectionMatrix();
}, { passive: false });

// --- HUD ------------------------------------------------------------------
const clock = document.createElement('div');
clock.className = 'panel';
clock.id = 'clock';
clock.innerHTML = `
  <div class="date"></div>
  <div class="hint">時間を動かすと、惑星だけが動く</div>
  <input type="range" min="-365" max="365" value="0" step="1" />`;
hud.appendChild(clock);

const info = document.createElement('div');
info.className = 'panel';
info.id = 'info';
hud.appendChild(info);

const legend = document.createElement('div');
legend.id = 'legend';
legend.className = 'panel';
legend.innerHTML = `星: HYG Database (astronexus) CC BY-SA 4.0<br>暦: astronomy-engine`;
hud.appendChild(legend);

const slider = clock.querySelector('input')!;
slider.addEventListener('input', () => { dayOffset = Number(slider.value); });

/** 天体名は答えそのものなので既定では出さない。L で開発用に出せる */
let showLabels = false;

addEventListener('keydown', (e) => {
  if (e.key === 'l' || e.key === 'L') showLabels = !showLabels;
  if (e.key === 'r' || e.key === 'R') {
    observer = randomObserver();
    baseDate = randomDate();
    dayOffset = 0;
    slider.value = '0';
    ({ yaw, pitch } = faceSun());
  }
});

const dateFmt = new Intl.DateTimeFormat('ja-JP', {
  year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC',
});

// --- ループ ---------------------------------------------------------------
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

const projected = new THREE.Vector3();

function frame() {
  const date = currentDate();
  const sky = computeSky(observer, date);
  const fovRad = (camera.fov * Math.PI) / 180;

  camera.rotation.set(0, 0, 0);
  camera.rotateY(yaw);
  camera.rotateX(pitch);
  camera.updateMatrixWorld();

  let visibleCount = 0;
  for (const obj of sky) {
    let view = bodyViews.get(obj.name);
    if (!view) {
      view = new BodyView(tex);
      bodyViews.set(obj.name, view);
      scene.add(view.group);

      const el = document.createElement('div');
      el.className = `label${obj.kind === 'sun' ? ' sun' : ''}`;
      el.textContent = obj.name;
      labels.set(obj.name, el);
      hud.appendChild(el);
    }
    const shown = view.update(obj, fovRad, innerHeight);
    if (shown) visibleCount++;

    // ラベルは画面に射影して重ねる
    const el = labels.get(obj.name)!;
    projected.copy(view.group.position).project(camera);
    const onScreen = showLabels && shown && projected.z < 1 &&
      Math.abs(projected.x) < 1 && Math.abs(projected.y) < 1;
    el.style.display = onScreen ? 'block' : 'none';
    if (onScreen) {
      el.style.left = `${((projected.x + 1) / 2) * innerWidth}px`;
      el.style.top = `${((-projected.y + 1) / 2) * innerHeight}px`;
    }
  }

  clock.querySelector('.date')!.textContent = dateFmt.format(date);

  const sun = sky.find((o) => o.kind === 'sun');
  // 太陽の等級は距離そのもの（d = 10^((-26.74 - m) / -5)）。
  // 隠さず「光度計の読み」として出す。手がかりを読み取る行為そのものがこのゲームなので、
  // GeoGuessr で道路標識を読むのと同じ立場にあたる。
  info.innerHTML = `
    <div class="row"><span>光度計（太陽）</span><b>${sun ? sun.mag.toFixed(1) : '—'} 等</b></div>
    <div class="row"><span>見えている天体</span><b>${visibleCount}</b></div>
    <div class="row"><span>視野</span><b>${camera.fov.toFixed(0)}°</b></div>
    <div style="margin-top:8px;color:#6f778c">
      ドラッグで見回す・ホイールでズーム・<kbd>R</kbd> で別の地点へ
    </div>`;

  if (import.meta.env.DEV) {
    (globalThis as Record<string, unknown>).__orbit = { observer, date, sky, camera, scene, bodyViews };
  }

  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
frame();
