// 答える側。黄道面を上から見た太陽系マップに、自分がいると思う場所へピンを刺す。
// GeoGuessr の右下の世界地図にあたる。
//
// マップにはその日付の惑星の位置が出ている。空に見えた惑星の並びと突き合わせれば
// 自分の位置が決まる ―― 手がかりを地図と照らし合わせる作業そのものがこのゲーム。
import type { MapBody } from './sky';

/** マップに収める範囲（AU）。出題は 5.2 AU までなので少し外まで描く */
export const MAP_MAX_AU = 5.6;
/** 1ラウンドの満点 */
const MAX_SCORE = 5000;

export type Pin = { x: number; y: number };

/**
 * 距離からスコア。GeoGuessr と同じ形（盤面の広さで割った指数減衰）。
 * 0.1 AU で 4,573 点、1 AU で 2,047 点、3 AU で 340 点。
 */
export function scoreFor(distanceAu: number): number {
  return Math.round(MAX_SCORE * Math.exp((-10 * distanceAu) / (2 * MAP_MAX_AU)));
}

export class OrbitMap {
  readonly root = document.createElement('div');
  private readonly canvas = document.createElement('canvas');
  private readonly ctx: CanvasRenderingContext2D;
  private readonly button = document.createElement('button');
  private readonly status = document.createElement('div');

  /** 表示上の一辺（px）。当たり判定もこの座標系で計算する */
  private size = 420;

  private pin: Pin | null = null;
  private truth: Pin | null = null;
  private bodies: MapBody[] = [];

  /** 「ここだと思う」／「次のラウンド」が押されたとき */
  onSubmit: (pin: Pin) => void = () => {};
  onNext: () => void = () => {};

  constructor() {
    this.root.id = 'map';
    this.root.className = 'panel';

    const title = document.createElement('div');
    title.className = 'map-title';
    title.textContent = '黄道面（上から見た太陽系）';

    this.button.type = 'button';
    this.button.textContent = 'ここだと思う';
    this.button.disabled = true;
    this.button.addEventListener('click', () => {
      if (this.truth) this.onNext();
      else if (this.pin) this.onSubmit(this.pin);
    });

    this.status.className = 'map-status';

    this.root.append(title, this.canvas, this.status, this.button);
    this.ctx = this.canvas.getContext('2d')!;
    this.resize();

    this.canvas.addEventListener('click', (e) => {
      if (this.truth) return; // 答え合わせ後は動かせない
      const r = this.canvas.getBoundingClientRect();
      this.pin = this.toAu(e.clientX - r.left, e.clientY - r.top);
      this.button.disabled = false;
      this.draw();
    });
  }

  private resize() {
    const dpr = Math.min(devicePixelRatio, 2);
    this.canvas.width = this.size * dpr;
    this.canvas.height = this.size * dpr;
    this.canvas.style.width = `${this.size}px`;
    this.canvas.style.height = `${this.size}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /** AU の1単位が何 px か */
  private get scale() {
    return (this.size / 2 - 16) / MAP_MAX_AU;
  }
  /** 黄道面の座標 → キャンバスの座標。y は上下反転（画面は下が正） */
  private toPx(x: number, y: number) {
    return { px: this.size / 2 + x * this.scale, py: this.size / 2 - y * this.scale };
  }
  private toAu(px: number, py: number): Pin {
    return { x: (px - this.size / 2) / this.scale, y: (this.size / 2 - py) / this.scale };
  }

  /** ラウンド開始。ピンも答えも消える */
  reset() {
    this.pin = null;
    this.truth = null;
    this.button.textContent = 'ここだと思う';
    this.button.disabled = true;
    this.status.textContent = '';
    this.draw();
  }

  /** 答え合わせ。正解を出して、ピンとの距離とスコアを返す */
  reveal(truth: Pin): { distanceAu: number; score: number } {
    this.truth = truth;
    const p = this.pin!;
    const distanceAu = Math.hypot(truth.x - p.x, truth.y - p.y);
    const score = scoreFor(distanceAu);
    this.button.textContent = '次のラウンド';
    this.button.disabled = false;
    this.draw();
    return { distanceAu, score };
  }

  setStatus(text: string) {
    this.status.textContent = text;
  }

  /** 5ラウンド終わり。もう押すものが無いのでボタンを閉じる */
  finish() {
    this.button.textContent = '終了';
    this.button.disabled = true;
  }

  /** その日付の惑星の位置を受け取って描き直す */
  update(bodies: MapBody[]) {
    this.bodies = bodies;
    this.draw();
  }

  private draw() {
    const { ctx } = this;
    const s = this.size;
    ctx.clearRect(0, 0, s, s);

    // 軌道円
    ctx.lineWidth = 1;
    for (const b of this.bodies) {
      if (b.r > MAP_MAX_AU) continue;
      ctx.strokeStyle = 'rgba(255,255,255,.13)';
      ctx.beginPath();
      ctx.arc(s / 2, s / 2, b.r * this.scale, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 太陽
    const sun = this.toPx(0, 0);
    ctx.fillStyle = '#ffd88a';
    ctx.beginPath();
    ctx.arc(sun.px, sun.py, 4, 0, Math.PI * 2);
    ctx.fill();

    // 惑星（その日付の位置）
    ctx.font = '10px -apple-system, "Hiragino Sans", sans-serif';
    ctx.textAlign = 'center';
    for (const b of this.bodies) {
      if (b.r > MAP_MAX_AU) continue;
      const { px, py } = this.toPx(b.x, b.y);
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.arc(px, py, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(232,234,240,.8)';
      // 内惑星系は密集するのでラベルを外向きに逃がす
      const l = Math.hypot(b.x, b.y) || 1;
      ctx.fillText(b.name, px + (b.x / l) * 14, py - (b.y / l) * 14 + 3.5);
    }

    // ピンと正解
    if (this.pin) this.marker(this.pin, '#7aa2f7', 'cross');
    if (this.truth) {
      this.marker(this.truth, '#ffffff', 'dot');
      const a = this.toPx(this.pin!.x, this.pin!.y);
      const b = this.toPx(this.truth.x, this.truth.y);
      ctx.strokeStyle = 'rgba(255,255,255,.5)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(a.px, a.py);
      ctx.lineTo(b.px, b.py);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  private marker(p: Pin, color: string, shape: 'cross' | 'dot') {
    const { ctx } = this;
    const { px, py } = this.toPx(p.x, p.y);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.6;
    if (shape === 'cross') {
      ctx.beginPath();
      ctx.moveTo(px - 6, py); ctx.lineTo(px + 6, py);
      ctx.moveTo(px, py - 6); ctx.lineTo(px, py + 6);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(px, py, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
