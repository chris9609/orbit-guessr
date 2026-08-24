// 「太陽系のある一点・ある日付から空を見たら何がどこにどう見えるか」を計算する。
// 座標系は astronomy-engine の HelioVector に合わせて J2000 赤道直交座標（太陽中心・単位 AU）。
// HYG の星カタログも同じ系に変換済みなので、惑星と星を同じ空間で扱える。
import { Body, HelioVector, type AstroTime } from 'astronomy-engine';

export const AU_KM = 149_597_870.7;
/** 黄道傾斜角。J2000 赤道座標と黄道座標を行き来するのに使う */
export const OBLIQUITY = (23.4392911 * Math.PI) / 180;

export type Vec3 = { x: number; y: number; z: number };

export type SkyObject = {
  name: string;
  /** 観測者から見た方向（単位ベクトル） */
  dir: Vec3;
  /** 観測者からの距離（AU） */
  distAu: number;
  /** 観測者から見た見かけの等級。小さいほど明るい */
  mag: number;
  /** 観測者から見た視直径（ラジアン） */
  angularSize: number;
  /** 表示色 */
  color: string;
  kind: 'sun' | 'planet';
};

/**
 * 惑星の絶対等級 H（太陽から1AU・観測者から1AU・位相角0のときの等級）と半径。
 * 出典は NASA Planetary Fact Sheet の V(1,0) 値。土星は環を無視した本体のみ。
 */
const PLANETS = [
  { body: Body.Mercury, name: '水星',  h: -0.36, radiusKm:  2439.7, color: '#a9a29b' },
  { body: Body.Venus,   name: '金星',  h: -4.29, radiusKm:  6051.8, color: '#f5e6c8' },
  { body: Body.Earth,   name: '地球',  h: -3.86, radiusKm:  6371.0, color: '#8fb8de' },
  { body: Body.Mars,    name: '火星',  h: -1.52, radiusKm:  3389.5, color: '#e07a5f' },
  { body: Body.Jupiter, name: '木星',  h: -9.40, radiusKm: 69911.0, color: '#e0c9a6' },
  { body: Body.Saturn,  name: '土星',  h: -8.88, radiusKm: 58232.0, color: '#e8d5a3' },
  { body: Body.Uranus,  name: '天王星', h: -7.19, radiusKm: 25362.0, color: '#a6dbe0' },
  { body: Body.Neptune, name: '海王星', h: -6.87, radiusKm: 24622.0, color: '#7a97e0' },
] as const;

const SUN_RADIUS_KM = 695_700;
/** 1AU から見た太陽の等級 */
const SUN_MAG_AT_1AU = -26.74;

const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const len = (a: Vec3) => Math.hypot(a.x, a.y, a.z);
const norm = (a: Vec3): Vec3 => { const l = len(a) || 1; return { x: a.x / l, y: a.y / l, z: a.z / l }; };
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;

/** 半径 radiusKm の球を distAu から見たときの視直径（ラジアン） */
function angularSize(radiusKm: number, distAu: number): number {
  const rAu = radiusKm / AU_KM;
  return distAu <= rAu ? Math.PI : 2 * Math.asin(Math.min(1, rAu / distAu));
}

/**
 * 惑星の見かけの等級。太陽からの距離 r と観測者からの距離 d で暗くなり、
 * さらに「観測者から欠けて見える分」だけ暗くなる（＝位相角による減光）。
 */
function planetMagnitude(h: number, rAu: number, dAu: number, phaseAngle: number): number {
  const lit = (1 + Math.cos(phaseAngle)) / 2; // 見えている面のうち照らされている割合
  const phasePenalty = -2.5 * Math.log10(Math.max(lit, 1e-4));
  return h + 5 * Math.log10(Math.max(rAu, 1e-6) * Math.max(dAu, 1e-6)) + phasePenalty;
}

/** 観測者の位置と日時から、空に見える太陽と惑星を返す */
export function computeSky(observer: Vec3, time: Date | AstroTime): SkyObject[] {
  const out: SkyObject[] = [];

  // 太陽（観測者から見た方向は「太陽中心 - 観測者」なので観測者ベクトルの逆）
  const sunDist = len(observer);
  if (sunDist > 1e-9) {
    out.push({
      name: '太陽',
      dir: norm({ x: -observer.x, y: -observer.y, z: -observer.z }),
      distAu: sunDist,
      mag: SUN_MAG_AT_1AU + 5 * Math.log10(sunDist),
      angularSize: angularSize(SUN_RADIUS_KM, sunDist),
      color: '#fff6e0',
      kind: 'sun',
    });
  }

  for (const p of PLANETS) {
    const helio = HelioVector(p.body, time);
    const rel = sub(helio, observer);
    const d = len(rel);
    if (d < 1e-9) continue;
    const r = len(helio);

    // 位相角＝天体から見た「太陽の方向」と「観測者の方向」のなす角
    const toSun = norm({ x: -helio.x, y: -helio.y, z: -helio.z });
    const toObs = norm(sub(observer, helio));
    const phaseAngle = Math.acos(Math.max(-1, Math.min(1, dot(toSun, toObs))));

    out.push({
      name: p.name,
      dir: norm(rel),
      distAu: d,
      mag: planetMagnitude(p.h, r, d, phaseAngle),
      angularSize: angularSize(p.radiusKm, d),
      color: p.color,
      kind: 'planet',
    });
  }

  return out;
}

/** 黄道座標 → J2000赤道座標。出題（黄道面の上に落とす）で使う */
export function eclipticToEquatorial(x: number, y: number, z: number): Vec3 {
  return {
    x,
    y: y * Math.cos(OBLIQUITY) - z * Math.sin(OBLIQUITY),
    z: y * Math.sin(OBLIQUITY) + z * Math.cos(OBLIQUITY),
  };
}

/** J2000赤道座標 → 黄道座標。上から見たマップを描くのに使う */
export function equatorialToEcliptic(x: number, y: number, z: number): Vec3 {
  return {
    x,
    y: y * Math.cos(OBLIQUITY) + z * Math.sin(OBLIQUITY),
    z: -y * Math.sin(OBLIQUITY) + z * Math.cos(OBLIQUITY),
  };
}

/** 上から見たマップに置く1天体分 */
export type MapBody = {
  name: string;
  color: string;
  /** 黄道面上の位置（AU） */
  x: number;
  y: number;
  /** 太陽からの距離（AU）＝軌道円の半径として描く */
  r: number;
};

/** その日付の惑星の位置を、黄道面を上から見た平面座標で返す */
export function planetMapPositions(time: Date | AstroTime): MapBody[] {
  return PLANETS.map((p) => {
    const h = HelioVector(p.body, time);
    const e = equatorialToEcliptic(h.x, h.y, h.z);
    return { name: p.name, color: p.color, x: e.x, y: e.y, r: Math.hypot(e.x, e.y) };
  });
}

/** 太陽からの距離（AU）。答え合わせと、太陽の明るさから逆算する遊びの両方で使う */
export const heliocentricDistance = (observer: Vec3) => len(observer);
