// 공용 그림 PNG 옆의 .webp 검사 (scripts/check-shared.sh 가 부른다). 저장소 맨 위에서 돈다.
// 실행 중인 코드는 아래 그림들을 .webp 로 받는다 (shared/games.js cardImage, shared/zodiac.js, 각 게임 assets).
// PNG 는 원본으로 남겨 둔다. 그래서:
//  1. 아래 묶음의 PNG 마다 같은 이름의 .webp 가 있어야 한다 (새 로비 카드 · 새 캐릭터를 넣었으면 python scripts/make-webp.py)
//  2. 둘의 크기(px)가 같아야 한다
//  3. PNG 를 고친 커밋이 webp 를 고친 커밋보다 나중이면 안 된다 (PNG 를 다시 그리고 webp 를 안 만든 것)
// 묶음은 scripts/make-webp.py 의 GLOBS 와 같게 둔다.
import fs from 'node:fs';
import path from 'node:path';
import cp from 'node:child_process';

const GLOBS = [
  ['shared/images', /^card-.*\.png$/],
  ['shared/images/zodiac/face', /\.png$/],
  ['shared/images/zodiac/full', /\.png$/],
  ['shared/images/hwatu', /\.png$/],
  ['shared/images/cards', /^back\.png$/],
];

/** PNG: IHDR 의 가로 · 세로 */
function pngSize(buf) {
  if (buf.toString('latin1', 1, 4) !== 'PNG') return null;
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}
/** WebP: VP8 (손실) · VP8L (무손실) · VP8X (투명 · 확장) 머리말의 가로 · 세로 */
function webpSize(buf) {
  if (buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WEBP') return null;
  const kind = buf.toString('latin1', 12, 16);
  if (kind === 'VP8X') return [1 + buf.readUIntLE(24, 3), 1 + buf.readUIntLE(27, 3)];
  if (kind === 'VP8L') {
    const b = buf.readUInt32LE(21);
    return [1 + (b & 0x3fff), 1 + ((b >> 14) & 0x3fff)];
  }
  if (kind === 'VP8 ') return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff];
  return null;
}

// 파일마다 마지막으로 고친 커밋 시각 (얕은 clone 이면 모두 같아서 3번은 그냥 통과)
const touched = new Map();
try {
  const log = cp.execFileSync('git', ['log', '--format=@%ct', '--name-only', '--', 'shared/images'], { encoding: 'utf8', maxBuffer: 64 << 20 });
  let t = 0;
  for (const line of log.split('\n')) {
    if (line.startsWith('@')) t = Number(line.slice(1));
    else if (line && !touched.has(line)) touched.set(line, t);
  }
} catch { /* git 이 없으면 3번은 건너뛴다 */ }

const bad = [];
let n = 0;
for (const [dir, re] of GLOBS) {
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir).filter((x) => re.test(x)).sort()) {
    const png = `${dir}/${f}`;
    const webp = png.replace(/\.png$/, '.webp');
    n++;
    if (!fs.existsSync(webp)) {
      bad.push(`${webp} 이 없어요 — python scripts/make-webp.py ${png}`);
      continue;
    }
    const a = pngSize(fs.readFileSync(png));
    const b = webpSize(fs.readFileSync(webp));
    if (!a || !b || a[0] !== b[0] || a[1] !== b[1]) bad.push(`${webp} 크기가 PNG 와 달라요 (${a?.join('×')} / ${b?.join('×')}) — python scripts/make-webp.py ${png}`);
    const tp = touched.get(png), tw = touched.get(webp);
    if (tp && tw && tp > tw) bad.push(`${png} 을 webp 보다 나중에 고쳤어요 — python scripts/make-webp.py ${png}`);
  }
}
if (bad.length) {
  console.error(bad.join('\n'));
  process.exit(1);
}
console.log(`공용 그림 webp ${n}장 확인`);
