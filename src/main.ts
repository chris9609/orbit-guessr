// Orbit Guessr v1 ---------------------------------------------------------
// 太陽系のどこか一点に放り出されて、その場から動かずに空を見回すだけの状態。
// 実スケールなので惑星はほとんど点にしか見えない。見分けるには時間を動かす
// ―― 動くのが惑星、動かないのが恒星。それが「惑う星」の名前の由来そのもの。
import * as THREE from 'three';
import './style.css';
import { computeSky, eclipticToEquatorial, equatorialToEcliptic, planetMapPositions, type Vec3 } from './sky';
import { BodyView, buildStarField, glowTexture, SKY_RADIUS, type StarRow } from './render';
import { Figure } from './figure';
import { OrbitMap, MAP_MAX_AU } from './map';

/**
 * 出題：黄道面の上に観測者を落とす。太陽から 0.35〜5.2 AU（水星の内側〜小惑星帯）。
 *
 * 黄道面から浮かせない理由がふたつある。
 *  - 答える手段が「上から見た平面マップ」なので、高さは指せない＝当てようがない
 *  - 内惑星系で 0.4 AU も浮くと黄道から 20〜30° ずれ、惑星が全部下の帯に固まって読めない
 *
 * 外側を切ったのは難易度ではなく成立の問題。25 AU では木星と土星がかろうじて点で見える
 * だけで、火星も海王星も肉眼限界を超える（README の v1 実測）。点2個は推理にならない。
 */
function randomObserver(): Vec3 {
  const r = 0.35 + Math.pow(Math.random(), 1.5) * 4.85;
  const theta = Math.random() * Math.PI * 2;
  return eclipticToEquatorial(r * Math.cos(theta), r * Math.sin(theta), 0);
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

// 手前に浮かぶ人物。天体が天球（半径1000）にいるので、数ユニット手前は空いている
const figure = new Figure();
scene.add(figure.group, figure.sunLight, figure.lightTarget, figure.fill);

// --- 状態 -----------------------------------------------------------------
const ROUNDS = 5;
let round = 1;
let totalScore = 0;
/** guess: 答える前 / reveal: 答え合わせ中 / end: 5ラウンド終わり */
let phase: 'guess' | 'reveal' | 'end' = 'guess';

let observer = randomObserver();
let baseDate = randomDate();
let dayOffset = 0;   // スライダーでずらす日数（プレイヤーが前後に振る分）
let elapsedDays = 0; // 放り出されてから経った日数（勝手に進む分）
/** 時間の進む速さ。惑星が「少しずつ回っていく」のが分かる程度に留める */
const DAYS_PER_SEC = 3;
const currentDate = () =>
  new Date(baseDate.getTime() + (elapsedDays + dayOffset) * 86_400_000);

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
figure.place(observer);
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
  <div class="hint">動いているのが惑星・止まっているのが恒星</div>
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

// --- 答える側 -------------------------------------------------------------
const map = new OrbitMap();
hud.appendChild(map.root);

/** 観測者の「本当の位置」を黄道面の平面座標で。答え合わせに使う */
function truthPin() {
  const e = equatorialToEcliptic(observer.x, observer.y, observer.z);
  return { x: e.x, y: e.y };
}

/** 次のラウンドへ。出題を作り直してカメラを太陽に向ける */
function newRound() {
  observer = randomObserver();
  baseDate = randomDate();
  elapsedDays = 0;
  dayOffset = 0;
  slider.value = '0';
  ({ yaw, pitch } = faceSun());
  figure.place(observer);
  phase = 'guess';
  map.reset();
  map.setStatus(`ラウンド ${round} / ${ROUNDS}　合計 ${totalScore.toLocaleString()} 点`);
}

map.onSubmit = () => {
  const { distanceAu, score } = map.reveal(truthPin());
  totalScore += score;
  phase = 'reveal';
  map.setStatus(`ずれ ${distanceAu.toFixed(2)} AU　→　${score.toLocaleString()} 点`);
};

map.onNext = () => {
  if (round >= ROUNDS) {
    phase = 'end';
    map.setStatus(`終了　合計 ${totalScore.toLocaleString()} / ${(ROUNDS * 5000).toLocaleString()} 点　R で最初から`);
    map.finish();
    return;
  }
  round += 1;
  newRound();
};

const slider = clock.querySelector('input')!;
slider.addEventListener('input', () => { dayOffset = Number(slider.value); });

/** 天体名は答えそのものなので既定では出さない。L で開発用に出せる */
let showLabels = false;
/** 観測者は「自分＝カメラ」で姿は見えない。人物は実験として残してあるが既定はオフ（P で出る） */
figure.visible = false;

addEventListener('keydown', (e) => {
  if (e.key === 'l' || e.key === 'L') showLabels = !showLabels;
  if (e.key === 'p' || e.key === 'P') figure.visible = !figure.visible;
  if (e.key === 'r' || e.key === 'R') {
    round = 1;
    totalScore = 0;
    newRound();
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
let lastTick = performance.now();

function frame() {
  const now = performance.now();
  // 実時間の経過ぶんだけ暦を進める。フレームレートに依らせない。
  // タブが裏に回ると requestAnimationFrame が止まるので、戻ってきたときに
  // 何ヶ月も飛ばないよう1フレームぶんの上限を切る
  // 答え合わせ中は止める。動いたまま正解を見せても読み取れない
  if (phase === 'guess') elapsedDays += Math.min((now - lastTick) / 1000, 0.1) * DAYS_PER_SEC;
  lastTick = now;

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
    const onScreen = (showLabels || phase !== 'guess') && shown && projected.z < 1 &&
      Math.abs(projected.x) < 1 && Math.abs(projected.y) < 1;
    el.style.display = onScreen ? 'block' : 'none';
    if (onScreen) {
      el.style.left = `${((projected.x + 1) / 2) * innerWidth}px`;
      el.style.top = `${((-projected.y + 1) / 2) * innerHeight}px`;
    }
  }

  clock.querySelector('.date')!.textContent = dateFmt.format(date);
  map.update(planetMapPositions(date));

  const sun = sky.find((o) => o.kind === 'sun');
  // 人物は本物の太陽の方向から照らす。遠い出題ほど暗く沈む
  figure.update(sun?.dir, sun?.distAu ?? 1, performance.now() / 1000);
  // 太陽の等級は距離そのもの（d = 10^((-26.74 - m) / -5)）。
  // 隠さず「光度計の読み」として出す。手がかりを読み取る行為そのものがこのゲームなので、
  // GeoGuessr で道路標識を読むのと同じ立場にあたる。
  info.innerHTML = `
    <div class="row"><span>光度計（太陽）</span><b>${sun ? sun.mag.toFixed(1) : '—'} 等</b></div>
    <div class="row"><span>見えている天体</span><b>${visibleCount}</b></div>
    <div class="row"><span>視野</span><b>${camera.fov.toFixed(0)}°</b></div>
    <div style="margin-top:8px;color:#6f778c">
      ドラッグで見回す・ホイールでズーム・<kbd>R</kbd> で最初から
    </div>`;

  if (import.meta.env.DEV) {
    (globalThis as Record<string, unknown>).__orbit = { observer, date, sky, camera, scene, bodyViews, figure };
  }

  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
newRound();
frame();
