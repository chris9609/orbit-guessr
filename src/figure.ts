// 空に浮かぶ人物。
//
// 天体は半径 SKY_RADIUS の天球上に「方向」として置いてあるだけなので、
// カメラのすぐ手前（数ユニット）は誰も使っていない。そこに人を置く。
// スケールの話ではなく、居場所の話（＝この空を誰かが見ている、という絵）。
//
// 光源は本物の太陽の方向から当てる。太陽までの距離で明るさが変わるので、
// 遠い出題ほど人物も暗く沈む。手がかりは増えない（太陽の位置も明るさも
// もともと画面に出ている）が、絵としては距離が効く。
import * as THREE from 'three';
import type { Vec3 } from './sky';

/** カメラからの距離。近すぎると顔だけになり、遠いと点になる */
const DISTANCE = 8.0;
/** 全長（ユニット）。DISTANCE=8 だと視野 60° のうち 12° ほどを占める */
const HEIGHT = 1.7;

const suit = (color: number, rough: number, metal = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });

/** 宇宙服の人物。プリミティブだけで組む（外部アセットを持たないため） */
function buildBody(): THREE.Group {
  const g = new THREE.Group();

  const white = suit(0xd8dce6, 0.78);
  const dark = suit(0x2a2f3d, 0.6);
  const gold = suit(0x8c6b32, 0.25, 0.9);
  const accent = suit(0xd06a4a, 0.7);

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 0.46, 6, 20), white);
  torso.position.y = 0.28;

  const hips = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.12, 4, 16), white);
  hips.position.y = -0.08;

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.1, 16), dark);
  neck.position.y = 0.63;

  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.245, 28, 22), white);
  helmet.position.y = 0.8;

  // 面頬（バイザー）。前方 +Z を向く球のキャップ
  const visor = new THREE.Mesh(
    new THREE.SphereGeometry(0.248, 28, 22, -1.0, 2.0, 0.55, 1.15),
    gold,
  );
  visor.position.y = 0.8;
  visor.rotation.y = Math.PI / 2; // キャップの向きを +Z へ

  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.5, 0.22), white);
  pack.position.set(0, 0.3, -0.32);

  // 手足は関節グループで組む。回転させても手先・足先が離れない
  const jointed = (
    at: [number, number, number],
    rot: [number, number, number],
    radius: number,
    length: number,
    tip: THREE.Mesh,
  ) => {
    const j = new THREE.Group();
    j.position.set(...at);
    j.rotation.set(...rot);
    const bone = new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 5, 14), white);
    bone.position.y = -(length / 2 + radius) * 0.72;
    tip.position.y = -(length / 2 + radius) * 1.45;
    j.add(bone, tip);
    return j;
  };

  const glove = () => new THREE.Mesh(new THREE.SphereGeometry(0.105, 16, 12), accent);
  const boot = () => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.13, 0.28), dark);
    b.position.z = 0.06;
    return b;
  };

  // Z 回転は +で内側・−で外側（骨は -Y 向きなので符号が反転する）
  const armL = jointed([-0.3, 0.48, 0.02], [0.16, 0, -0.98], 0.085, 0.36, glove());
  const armR = jointed([0.31, 0.5, -0.02], [-0.3, 0, 1.18], 0.085, 0.36, glove());
  const legL = jointed([-0.15, -0.16, 0.02], [-0.34, 0, -0.18], 0.105, 0.42, boot());
  const legR = jointed([0.16, -0.16, -0.02], [0.26, 0, 0.12], 0.105, 0.42, boot());

  g.add(torso, hips, neck, helmet, visor, pack, armL, armR, legL, legR);
  g.scale.setScalar(HEIGHT / 1.7);
  return g;
}

/** 命綱。暗がりへ消えていく線が一本あるだけで「置かれている」感じが出る */
function buildTether(): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.18, -0.34),
    new THREE.Vector3(-0.9, -0.5, -1.5),
    new THREE.Vector3(-1.4, -1.8, -3.4),
    new THREE.Vector3(-0.6, -3.6, -6.5),
  ]);
  return new THREE.Mesh(
    new THREE.TubeGeometry(curve, 40, 0.018, 6, false),
    suit(0xb9bfcc, 0.85),
  );
}

export class Figure {
  readonly group = new THREE.Group();
  /** 太陽から当てる平行光。位置＝太陽の方向（three.js は position → target へ照らす） */
  readonly sunLight = new THREE.DirectionalLight(0xfff2dc, 1);
  /** 宇宙に環境光は無く、影側は本来まっ黒。ただし目は暗部にも順応するので、
   *  形が読める最低限だけ持ち上げる（星の等級を線形に潰しているのと同じ理屈） */
  readonly fill = new THREE.AmbientLight(0x4a5a80, 0.3);

  private readonly body = buildBody();
  /** 姿勢（置き直しのたびに決め直す） */
  private readonly spin = new THREE.Group();
  /** 漂いの回転。姿勢と分けておかないと、足し込むうちに姿勢そのものが崩れる */
  private readonly tumble = new THREE.Group();
  private readonly base = new THREE.Vector3();

  constructor() {
    this.tumble.add(this.body, buildTether());
    this.spin.add(this.tumble);
    this.group.add(this.spin);
    this.sunLight.target.position.set(0, 0, 0);
  }

  /** 光源のターゲット。scene に足す必要がある */
  get lightTarget() {
    return this.sunLight.target;
  }

  set visible(v: boolean) {
    this.group.visible = v;
    this.sunLight.visible = v;
  }
  get visible() {
    return this.group.visible;
  }

  /**
   * 出題地点が変わったときの置き直し。
   * ラウンド開始時のカメラは太陽を向いているので、そこから少し右下へずらして
   * 太陽と重ならない位置に置く。
   */
  place(observer: Vec3) {
    const f = new THREE.Vector3(-observer.x, -observer.y, -observer.z).normalize(); // 太陽の方向
    if (f.lengthSq() < 0.5) f.set(0, 0, -1);
    const worldUp = Math.abs(f.y) > 0.95 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
    const right = new THREE.Vector3().crossVectors(f, worldUp).normalize();
    const up = new THREE.Vector3().crossVectors(right, f).normalize();

    // 右寄り・わずかに下。HUD（左下の情報・右下の出典）と重ならない範囲に収める
    const dir = f.clone()
      .addScaledVector(right, 0.52)
      .addScaledVector(up, -0.10)
      .normalize();
    this.base.copy(dir).multiplyScalar(DISTANCE);
    this.group.position.copy(this.base);

    // 姿勢は基底ベクトルから直接組む。
    // lookAt はワールドの +Y を上と決めてしまうので、カメラの上（up）と食い違って傾く。
    // ここでは「顔＝カメラの方（-dir）」「頭＝画面の上（up）」を明示的に指定する。
    const front = dir.clone().negate();
    const yAxis = up.clone().addScaledVector(front, -up.dot(front)).normalize();
    const xAxis = new THREE.Vector3().crossVectors(yAxis, front).normalize();
    this.spin.quaternion.setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(xAxis, yAxis, front),
    );
    // 無重力なので直立はさせず、少しだけ流す
    this.spin.rotateY(0.38);
    this.spin.rotateX(-0.10);
    this.spin.rotateZ(0.20);
  }

  /**
   * @param sunDir   観測者から見た太陽の方向（単位ベクトル）
   * @param sunDist  太陽までの距離（AU）
   * @param t        経過秒。無重力の漂いに使う
   */
  update(sunDir: Vec3 | undefined, sunDist: number, t: number) {
    if (sunDir) {
      this.sunLight.position.set(sunDir.x, sunDir.y, sunDir.z).multiplyScalar(50);
    }
    // 照度は 1/d² で落ちるが、目は対数で感じ取る（30AU でも室内照明ほどの明るさはある）。
    // render.ts が等級を線形に潰しているのと同じ考え方で、ここも圧縮して当てる。
    const d = Math.max(sunDist, 0.05);
    this.sunLight.intensity = 3.0 / Math.sqrt(d);
    // 影側の持ち上げも太陽の明るさに連動させる。そうしないと遠い出題でも
    // 環境光だけで同じ明るさに見えてしまい、距離が絵に出ない
    this.fill.intensity = 0.10 + 0.16 * this.sunLight.intensity;

    // ごくゆっくり漂う。体の軸まわりに、1周 20 分ほど
    this.tumble.rotation.y += 0.00009;
    this.group.position.copy(this.base);
    this.group.position.y += Math.sin(t * 0.22) * 0.05;
  }
}
