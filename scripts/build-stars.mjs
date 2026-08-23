// HYG Database (CC BY-SA 4.0, astronexus) から肉眼星だけを抜き出して public/stars.json を作る。
// 座標は J2000 赤道座標系の単位ベクトル = astronomy-engine の HelioVector と同じ系。
import { createReadStream, existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';

const SRC = process.argv[2] ?? '/tmp/hyg.csv.gz';
const MAG_LIMIT = 6.5; // 肉眼で見える限界
const OUT = new URL('../public/stars.json', import.meta.url);

if (!existsSync(SRC)) {
  console.error(`元データが無い: ${SRC}\n  curl -sL -o /tmp/hyg.csv.gz https://raw.githubusercontent.com/astronexus/HYG-Database/main/hyg/CURRENT/hygdata_v40.csv.gz`);
  process.exit(1);
}

// 引用符を考慮した最小限のCSV分割
function splitCsv(line) {
  const out = [];
  let cur = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else quoted = false; }
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

const rl = createInterface({ input: createReadStream(SRC).pipe(createGunzip()), crlfDelay: Infinity });

let cols = null;
const stars = [];
for await (const line of rl) {
  if (!line) continue;
  if (!cols) { cols = splitCsv(line).map((c) => c.replace(/^"|"$/g, '')); continue; }
  const f = splitCsv(line);
  const at = (name) => f[cols.indexOf(name)];

  if (at('id') === '0') continue; // Sol は惑星側で描くので除外
  const mag = Number(at('mag'));
  if (!Number.isFinite(mag) || mag > MAG_LIMIT) continue;

  const raRad = Number(at('rarad'));   // 赤経（ラジアン）
  const decRad = Number(at('decrad')); // 赤緯（ラジアン）
  if (!Number.isFinite(raRad) || !Number.isFinite(decRad)) continue;

  const cd = Math.cos(decRad);
  const r3 = (v) => Math.round(v * 1e5) / 1e5;
  const star = [
    r3(cd * Math.cos(raRad)),
    r3(cd * Math.sin(raRad)),
    r3(Math.sin(decRad)),
    Math.round(mag * 100) / 100,
    Number(at('ci')) || 0, // 色指数 B-V。星の色に使う
  ];
  const proper = at('proper');
  if (proper) star.push(proper);
  stars.push(star);
}

stars.sort((a, b) => a[3] - b[3]);
await writeFile(OUT, JSON.stringify({ magLimit: MAG_LIMIT, source: 'HYG Database v4 (astronexus) CC BY-SA 4.0', stars }));
console.log(`${stars.length} 星 → public/stars.json  (最も明るい: ${stars[0][5] ?? '無名'} mag ${stars[0][3]})`);
