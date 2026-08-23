// 空を描く側。等級（明るさ）をそのまま見た目の大きさ・輝きに変換するのが中心。
// 実スケールなので、遠い惑星は星と見分けのつかない点になる。それが正しい状態。
import * as THREE from 'three';
import type { SkyObject, Vec3 } from './sky';

/** 天球の半径。すべての天体は「無限遠の方向」として、この球面上に置く */
const SKY_RADIUS = 1000;
/** 肉眼の限界等級。これより暗いものは描かない */
const MAG_LIMIT = 6.5;

/** 色指数 B-V から表面温度（K）へ。Ballesteros の近似 */
function bvToKelvin(bv: number): number {
  const b = Math.max(-0.4, Math.min(2.0, bv));
  return 4600 * (1 / (0.92 * b + 1.7) + 1 / (0.92 * b + 0.62));
}

/** 黒体の色。Tanner Helland の近似を 0..1 のRGBで */
function kelvinToRgb(k: number): [number, number, number] {
  const t = Math.max(1000, Math.min(40000, k)) / 100;
  const ch = (v: number) => Math.max(0, Math.min(1, v / 255));
  let r: number, g: number, b: number;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }
  return [ch(r), ch(g), ch(b)];
}

/**
 * 等級 → 見た目の強さ（0..1）。
 * 実際の光の量は 10^(-0.4m) で桁が飛ぶので、そのままでは太陽以外が消える。
 * 目が対数で感じ取るのに合わせて、等級を線形に潰して使う。
 */
function magToBrightness(mag: number, brightest = -1.5): number {
  const t = (MAG_LIMIT - mag) / (MAG_LIMIT - brightest);
  return Math.max(0, Math.min(1, t));
}

/** 中心が白く外へ滲むテクスチャ。点光源の「にじみ」を作る */
function glowTexture(): THREE.Texture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.24)');
  g.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export type StarRow = [number, number, number, number, number, string?];

/** HYG の星を一枚の Points にまとめる。8,900個あっても描画は1回で済む */
export function buildStarField(stars: StarRow[], tex: THREE.Texture): THREE.Points {
  const pos = new Float32Array(stars.length * 3);
  const col = new Float32Array(stars.length * 3);
  const siz = new Float32Array(stars.length);

  stars.forEach(([x, y, z, mag, ci], i) => {
    pos[i * 3] = x * SKY_RADIUS;
    pos[i * 3 + 1] = y * SKY_RADIUS;
    pos[i * 3 + 2] = z * SKY_RADIUS;

    const b = magToBrightness(mag);
    const [r, g, bl] = kelvinToRgb(bvToKelvin(ci));
    // 明るい星ほど白く飽和して見えるので、輝度を色に乗せる
    const gain = 0.42 + 0.58 * b;
    col[i * 3] = r * gain;
    col[i * 3 + 1] = g * gain;
    col[i * 3 + 2] = bl * gain;
    siz[i] = 2.6 + 11 * b * b;
  });

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('size', new THREE.BufferAttribute(siz, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, pixelRatio: { value: Math.min(devicePixelRatio, 2) } },
    vertexShader: `
      attribute float size;
      varying vec3 vColor;
      uniform float pixelRatio;
      void main() {
        vColor = color;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = size * pixelRatio;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform sampler2D map;
      varying vec3 vColor;
      void main() {
        vec4 t = texture2D(map, gl_PointCoord);
        gl_FragColor = vec4(vColor, 1.0) * t;
      }`,
    vertexColors: true,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  return new THREE.Points(geo, mat);
}

/**
 * 天体1つ分の見た目。
 * 遠い天体は「点」なので、星と同じくピクセル単位の大きさで描く（ズームしても点のまま）。
 * 視直径が画面の分解能を超えたときだけ、本物の円盤に切り替わる。
 * ＝ 望遠鏡で覗くと惑星だけが丸く見えはじめる、という実際の挙動になる。
 */
export class BodyView {
  readonly group = new THREE.Group();
  private readonly glow: THREE.Sprite;
  private readonly disc: THREE.Mesh;

  constructor(tex: THREE.Texture) {
    this.glow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.disc = new THREE.Mesh(
      new THREE.SphereGeometry(1, 32, 24),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
    );
    this.disc.visible = false;
    this.group.add(this.glow, this.disc);
  }

  /**
   * @param fovRad     縦画角（ラジアン）
   * @param screenPx   画面の高さ（px）
   */
  update(obj: SkyObject, fovRad: number, screenPx: number): boolean {
    const visible = obj.mag <= MAG_LIMIT;
    this.group.visible = visible;
    if (!visible) return false;

    this.group.position.set(obj.dir.x * SKY_RADIUS, obj.dir.y * SKY_RADIUS, obj.dir.z * SKY_RADIUS);
    const color = new THREE.Color(obj.color);

    /** 画面上の px を、天球面に置いたときのワールド単位へ換算する */
    const pxToWorld = (px: number) => (px * 2 * SKY_RADIUS * Math.tan(fovRad / 2)) / screenPx;

    // 1px あたりの角度。これより視直径が小さいものは、どうやっても点にしかならない
    const anglePerPixel = fovRad / screenPx;
    const showDisc = obj.angularSize > anglePerPixel * 2.5;

    this.disc.visible = showDisc;
    if (showDisc) {
      const discRadius = Math.tan(Math.min(obj.angularSize / 2, fovRad * 0.45)) * SKY_RADIUS;
      this.disc.scale.setScalar(discRadius);
      (this.disc.material as THREE.MeshBasicMaterial).color = color;
    }

    // 太陽は他の天体と明るさの桁が違うので、滲みの基準を別に取る
    const isSun = obj.kind === 'sun';
    const b = magToBrightness(obj.mag, isSun ? -27 : -1.5);

    // 惑星は星と同じ式で描く。実スケールでは両者が見分けられないのが正しく、
    // 見分ける手段は「時間を進めると動くかどうか」の方。
    const glowPx = isSun ? 12 + 46 * b * b : 2.6 + 11 * b * b;

    const glowMat = this.glow.material as THREE.SpriteMaterial;
    const gain = isSun ? 1 : 0.42 + 0.58 * b;
    glowMat.color = color.clone().multiplyScalar(gain);
    glowMat.opacity = 1;

    // 円盤が見えるほど近ければ、滲みは円盤より一回り大きい程度に留める
    const discPx = (obj.angularSize / fovRad) * screenPx;
    this.glow.scale.setScalar(pxToWorld(showDisc ? Math.max(glowPx, discPx * 2.2) : glowPx));

    return true;
  }
}

export { SKY_RADIUS, MAG_LIMIT, glowTexture, magToBrightness };
