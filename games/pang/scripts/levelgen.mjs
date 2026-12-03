// 스테이지 200개의 판 모양·장애물·목표를 만든다 (이동 수와 별 기준은 calibrate.mjs 가 자동 플레이로 채운다).
// 시즌1 = 1~100판 (얼음·상자·덩굴·구멍), 시즌2 = 101~200판 (새 장애물만: 열매·색 자물쇠·어둠 안개·빛 바닥·시한 정령·정령 문, 구멍 칸은 판 모양이라 씀).
// 시즌3(201판~)은 SEASONS 에 줄을, CHAPTERS 에 장을 더한 뒤 두 시즌의 장애물 이름을 mixStage(ctx, [...]) 에 섞어 넣으면 된다 (PLACE 에 아홉 가지가 다 있다).
// build(i, thin): thin 이 작을수록 장애물을 덜 깐다 (자동 플레이가 너무 오래 걸리는 판을 줄일 때)
import * as E from '../../../supabase/functions/_shared/pang/engine.ts';

const CHAPTERS = [
  { name: '정령의 숲', kinds: ['fire', 'water', 'leaf', 'wind', 'heart', 'light'] },
  { name: '얼음 호수', kinds: ['water', 'wind', 'light', 'leaf', 'heart', 'fire'] },
  { name: '바위 언덕', kinds: ['earth', 'fire', 'leaf', 'bolt', 'water', 'heart'] },
  { name: '구름 계곡', kinds: ['wind', 'light', 'water', 'bolt', 'heart', 'fire'] },
  { name: '얼음 동굴', kinds: ['water', 'dark', 'light', 'wind', 'earth', 'heart'] },
  { name: '덩굴 숲', kinds: ['leaf', 'earth', 'heart', 'water', 'fire', 'wind'] },
  { name: '번개 산', kinds: ['bolt', 'fire', 'earth', 'dark', 'wind', 'light'] },
  { name: '빛의 신전', kinds: ['light', 'heart', 'water', 'bolt', 'leaf', 'dark'] },
  { name: '어둠 숲', kinds: ['dark', 'earth', 'bolt', 'fire', 'heart', 'leaf'] },
  { name: '정령왕의 성', kinds: null },
  // 시즌2 (101~200판)
  { name: '열매 정원', kinds: ['leaf', 'fire', 'water', 'heart', 'earth', 'light'] },
  { name: '자물쇠 협곡', kinds: ['earth', 'bolt', 'fire', 'water', 'wind', 'heart'] },
  { name: '안개 늪', kinds: ['dark', 'water', 'leaf', 'light', 'wind', 'heart'] },
  { name: '빛의 화원', kinds: ['light', 'heart', 'leaf', 'water', 'fire', 'bolt'] },
  { name: '시계탑', kinds: ['bolt', 'fire', 'dark', 'light', 'earth', 'wind'] },
  { name: '정령 문', kinds: ['wind', 'water', 'light', 'dark', 'heart', 'bolt'] },
  { name: '수정 동굴', kinds: ['water', 'light', 'earth', 'dark', 'bolt', 'leaf'] },
  { name: '꿈의 바다', kinds: ['water', 'heart', 'wind', 'light', 'leaf', 'dark'] },
  { name: '하늘 섬', kinds: ['wind', 'light', 'bolt', 'fire', 'heart', 'earth'] },
  { name: '정령왕의 꿈', kinds: null }
];

/** 시즌: 판 번호 범위와 그 시즌에 나오는 장애물 (구멍은 판 모양이라 어느 시즌이든 쓴다) */
const SEASONS = [
  { n: 1, from: 1, to: 100, obstacles: ['ice', 'box', 'vine'] },
  { n: 2, from: 101, to: 200, obstacles: ['nut', 'lock', 'fog', 'paint', 'bomb', 'portal'] }
];
const LAST = SEASONS[SEASONS.length - 1].to;
const seasonOf = id => SEASONS.find(s => id >= s.from && id <= s.to);
/** 사람 몫 추가 이동 (자동 플레이 기준 이동 수에 더한다) */
function margin(ch) {
  if (ch >= 10) return ch <= 12 ? 2 : 1;
  return ch === 0 ? 3 : ch <= 4 ? 2 : 1;
}
/** 별 기준: 이긴 판 점수의 하위 10% = 별 2개, 40% = 별 3개 (2026-11-26 쉽게) */
const P2 = 0.1, P3 = 0.4;

function holeMask(type, R, C) {
  const h = (r, c) => {
    const cr = (R - 1) / 2, cc = (C - 1) / 2;
    switch (type) {
      case 'corners': return (r + c < 2) || (r + (C - 1 - c) < 2) || ((R - 1 - r) + c < 2) || ((R - 1 - r) + (C - 1 - c) < 2);
      case 'plus': return (r < 2 || r >= R - 2) && (c < 2 || c >= C - 2);
      case 'diamond': return Math.abs(r - cr) + Math.abs(c - cc) > (R + C) / 2 - 2;
      case 'notch': return r < 2 && Math.abs(c - cc) < 1.1;
      case 'pillars': return Math.abs(r - cr) < 1 && (c === 2 || c === C - 3);
      case 'hourglass': return Math.abs(r - cr) < 1.6 && (c === 0 || c === C - 1);
      case 'ring': return Math.abs(r - cr) < 1 && Math.abs(c - cc) < 1;
      case 'stairs': return (r < 2 && c < 2) || (r >= R - 2 && c >= C - 2);
      default: return false;
    }
  };
  return h;
}

function pattern(type, R, C, rnd, ok) {
  const S = new Set();
  const add = (r, c) => { if (ok(r, c)) S.add(r * 64 + c); };
  const sym = (r, c) => { add(r, c); add(r, C - 1 - c); };
  const cr = (R - 1) / 2, cc = (C - 1) / 2;
  const half = Math.ceil(C / 2);
  switch (type) {
    case 'bottom2': for (let r = R - 2; r < R; r++) for (let c = 0; c < C; c++) add(r, c); break;
    case 'bottom3': for (let r = R - 3; r < R; r++) for (let c = 0; c < C; c++) add(r, c); break;
    case 'top2': for (let r = 0; r < 2; r++) for (let c = 0; c < C; c++) add(r, c); break;
    case 'center': for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (Math.abs(r - cr) < 2 && Math.abs(c - cc) < 2) add(r, c); break;
    case 'center3': for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (Math.abs(r - cr) < 1.6 && Math.abs(c - cc) < 2.6) add(r, c); break;
    case 'frame': for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (r === 0 || c === 0 || r === R - 1 || c === C - 1) add(r, c); break;
    case 'xcross': for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (Math.abs((r - cr) - (c - cc)) < 0.6 || Math.abs((r - cr) + (c - cc)) < 0.6) add(r, c); break;
    case 'cols': for (let r = 0; r < R; r++) for (const c of [1, C - 2]) add(r, c); break;
    case 'midrow': for (let c = 0; c < C; c++) { add(Math.floor(cr), c); add(Math.ceil(cr), c); } break;
    case 'checker': for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if ((r + c) % 2 === 0 && r >= R - 4) add(r, c); break;
    case 'all': for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) add(r, c); break;
    case 'sparse': for (let r = 0; r < R; r++) for (let c = 0; c < half; c++) if (rnd() < 0.18) sym(r, c); break;
    case 'dense': for (let r = 0; r < R; r++) for (let c = 0; c < half; c++) if (rnd() < 0.38) sym(r, c); break;
    case 'corners4': for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if ((r < 2 || r >= R - 2) && (c < 2 || c >= C - 2)) add(r, c); break;
    case 'wall': for (let c = 0; c < C; c++) if (c !== Math.floor(cc) && c !== Math.ceil(cc)) add(Math.floor(cr) + 1, c); break;
    case 'twoRows': for (let c = 0; c < C; c++) { add(2, c); add(R - 3, c); } break;
  }
  return S;
}

function build(i, thin) {
  thin = thin || 1;
  if (seasonOf(i).n === 2) return buildS2(i, thin);
  const ch = Math.floor((i - 1) / 10), j = (i - 1) % 10, boss = j === 9;
  const rnd = E.rng(i * 7919 + 13);
  const size = (ch >= 3 && boss) || ch === 9 ? 9 : 8;
  const R = size, C = size;
  let kinds;
  if (ch === 9) {
    const all = E.KINDS.slice();
    for (let n = all.length - 1; n > 0; n--) { const m = Math.floor(rnd() * (n + 1)); [all[n], all[m]] = [all[m], all[n]]; }
    kinds = all.slice(0, 6);
  } else kinds = CHAPTERS[ch].kinds.slice();
  let kn = ch <= 2 ? 5 : ch === 3 ? (j % 2 ? 6 : 5) : (j === 0 ? 5 : 6);
  if (ch === 0 && j < 2) kn = 5;
  kinds = kinds.slice(0, kn);

  // holes
  const holeTypes = ['none', 'corners', 'plus', 'notch', 'pillars', 'hourglass', 'ring', 'diamond', 'stairs'];
  let hole = 'none';
  if (ch === 3) hole = ['corners', 'notch', 'plus', 'pillars', 'hourglass', 'ring', 'stairs', 'diamond', 'corners', 'plus'][j];
  else if (ch >= 4) hole = holeTypes[Math.floor(rnd() * holeTypes.length)];
  if (boss && ch >= 4) hole = ['plus', 'diamond', 'corners', 'ring', 'plus', 'stairs'][ch - 4];
  const isHole = holeMask(hole, R, C);
  const grid = [];
  for (let r = 0; r < R; r++) { const row = []; for (let c = 0; c < C; c++) row.push(isHole(r, c) ? 'x' : '.'); grid.push(row); }
  const free = (r, c) => grid[r][c] === '.';
  const put = (set, ch2, cond) => { for (const key of set) { const r = Math.floor(key / 64), c = key % 64; if (grid[r][c] === '.' && (!cond || cond(r, c))) grid[r][c] = ch2; } };

  const goals = [];
  const pick = arr => arr[Math.floor(rnd() * arr.length)];
  const collect = (n, count) => {
    const ks = kinds.slice();
    for (let q = 0; q < count; q++) { const k = ks.splice(Math.floor(rnd() * ks.length), 1)[0]; goals.push({ t: 'collect', k, n }); }
  };
  const base = Math.round(14 + ch * 2.2 + j * 0.7);
  let intro = null;
  if (i === 1) intro = '같은 정령 3개를 이어 터뜨려 보세요';
  if (i === 2) intro = '4개를 맞추면 강화 정령이 생겨요';
  if (i === 5) intro = '5개를 일자로 맞추면 정령왕 구슬! 아무 정령과 바꿔 보세요';

  if (ch === 0) {
    const plan = ['score', 'c1', 'score', 'c2', 'c1', 'score', 'c2', 'c1', 'c2', 'boss'][j];
    if (plan === 'score') goals.push({ t: 'score', n: 0 });
    if (plan === 'c1') collect(base + 4, 1);
    if (plan === 'c2') collect(base, 2);
    if (plan === 'boss') collect(base + 8, 3);
  } else if (ch === 1) {
    const pats = ['bottom2', 'center', 'frame', 'checker', 'midrow', 'cols', 'bottom3', 'xcross', 'sparse', 'all'];
    put(pattern(pats[j], R, C, rnd, free), '1');
    goals.push({ t: 'ice' });
    if (j === 3 || j === 7) collect(base, 1);
    if (j === 0) intro = '얼음 위 정령을 터뜨리면 얼음이 깨져요';
  } else if (ch === 2) {
    const pats = ['bottom2', 'corners4', 'midrow', 'cols', 'center', 'twoRows', 'frame', 'checker', 'sparse', 'bottom3'];
    put(pattern(pats[j], R, C, rnd, free), 'b');
    goals.push({ t: 'box' });
    if (j % 3 === 2) { put(pattern('sparse', R, C, rnd, free), '1'); goals.push({ t: 'ice' }); }
    if (j === 5 || j === 9) collect(base, 1);
    if (j === 0) intro = '상자 옆에서 정령을 터뜨리면 상자가 부서져요. 땅 강화 정령은 상자를 한꺼번에 때려요';
  } else if (ch === 3) {
    const plan = j % 3;
    if (plan === 0) { put(pattern(pick(['center', 'bottom2', 'midrow']), R, C, rnd, free), '1'); goals.push({ t: 'ice' }); }
    if (plan === 1) collect(base, 2);
    if (plan === 2) { put(pattern(pick(['cols', 'twoRows', 'corners4']), R, C, rnd, free), 'b'); goals.push({ t: 'box' }); }
    if (boss) { put(pattern('sparse', R, C, rnd, free), '1'); if (!goals.some(g => g.t === 'ice')) goals.push({ t: 'ice' }); collect(base, 1); }
    if (j === 0) intro = '구멍 칸은 정령이 건너뛰어 떨어져요';
  } else if (ch === 4) {
    put(pattern(pick(['bottom3', 'center3', 'frame', 'midrow', 'xcross', 'checker']), R, C, rnd, free), '2');
    put(pattern('sparse', R, C, rnd, free), '1');
    goals.push({ t: 'ice' });
    if (j % 2 === 1) collect(base, 1);
    if (j === 0) intro = '두 겹 얼음은 두 번 깨야 해요';
  } else if (ch === 5) {
    put(pattern(pick(['midrow', 'cols', 'twoRows', 'center', 'sparse', 'wall']), R, C, rnd, free), 'v');
    goals.push({ t: 'vine' });
    if (j % 3 === 1) { put(pattern('sparse', R, C, rnd, free), '1'); goals.push({ t: 'ice' }); }
    if (j % 3 === 2) collect(base, 1);
    if (j === 0) intro = '덩굴에 감긴 정령은 움직일 수 없어요. 매치에 넣으면 덩굴이 끊어져요';
  } else if (ch === 6) {
    put(pattern(pick(['twoRows', 'corners4', 'cols', 'wall', 'midrow']), R, C, rnd, free), 'B');
    put(pattern('sparse', R, C, rnd, free), 'b');
    goals.push({ t: 'box' });
    if (j % 2 === 0) { put(pattern(pick(['center', 'sparse']), R, C, rnd, free), 'v'); goals.push({ t: 'vine' }); }
    else collect(base, 1);
    if (j === 0) intro = '쇠 띠 상자는 두 번 때려야 부서져요';
  } else if (ch === 7) {
    put(pattern(pick(['bottom3', 'center3', 'xcross', 'frame']), R, C, rnd, free), '2');
    put(pattern(pick(['cols', 'twoRows', 'corners4', 'sparse']), R, C, rnd, free), 'b');
    goals.push({ t: 'ice' }, { t: 'box' });
    if (boss) collect(base, 1);
  } else if (ch === 8) {
    const a = pick(['ice', 'box', 'vine']);
    if (a !== 'ice') { put(pattern(pick(['bottom2', 'center', 'checker']), R, C, rnd, free), rnd() < 0.5 ? '2' : '1'); goals.push({ t: 'ice' }); }
    if (a !== 'box') { put(pattern(pick(['cols', 'twoRows', 'sparse', 'corners4']), R, C, rnd, free), rnd() < 0.4 ? 'B' : 'b'); goals.push({ t: 'box' }); }
    if (a !== 'vine') { put(pattern(pick(['midrow', 'sparse', 'wall']), R, C, rnd, free), 'v'); goals.push({ t: 'vine' }); }
    if (j % 2 === 1 || boss) collect(base, 1);
  } else {
    put(pattern(pick(['bottom3', 'center3', 'checker', 'xcross']), R, C, rnd, free), '2');
    put(pattern(pick(['cols', 'twoRows', 'corners4']), R, C, rnd, free), rnd() < 0.5 ? 'B' : 'b');
    put(pattern(pick(['midrow', 'sparse']), R, C, rnd, free), 'v');
    goals.push({ t: 'ice' }, { t: 'box' }, { t: 'vine' });
    if (boss) collect(base + 6, 2);
  }
  // thin obstacles so a stage never needs a marathon
  const caps = { ice: Math.round((ch === 7 ? 20 : 26) * thin), box: Math.round(22 * thin), vine: Math.round(12 * thin) };
  const weight = { '1': ['ice', 1], '2': ['ice', 2], 'V': ['vine', 1], 'b': ['box', 1], 'B': ['box', 2], 'v': ['vine', 1] };
  for (const kind of ['ice', 'box', 'vine']) {
    const cells = [];
    let total = 0;
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) { const w = weight[grid[r][c]]; if (w && w[0] === kind) { total += w[1]; if (c <= (C - 1) / 2) cells.push([r, c]); } }
    const hard = (r, c) => { let h = 0; for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const rr = r + dr, cc = c + dc; if (rr < 0 || cc < 0 || rr >= R || cc >= C || grid[rr][cc] === 'x') h++; } return h + rnd() * 0.9; };
    cells.forEach(p => { p.h = hard(p[0], p[1]); });
    cells.sort((a, b) => b.h - a.h);
    while (total > caps[kind] && cells.length) {
      const [r, c] = cells.shift();
      for (const cc of new Set([c, C - 1 - c])) { const w = weight[grid[r][cc]]; if (w && w[0] === kind) { total -= w[1]; grid[r][cc] = '.'; } }
    }
  }
  const map = grid.map(r => r.join(''));
  const flat = map.join('');
  const has = { ice: /[12V]/.test(flat), box: /[bB]/.test(flat), vine: /[vV]/.test(flat) };
  for (let q = goals.length - 1; q >= 0; q--) if (has[goals[q].t] === false) goals.splice(q, 1);
  if (!goals.length) collect(base, 1);
  return { id: i, chapter: ch, name: CHAPTERS[ch].name, boss, map, kinds, goals, intro };
}

// ---------- 시즌2 (101~200판) · 이후 시즌이 같이 쓰는 장애물 놓기 ----------
const LOCK_LETTER = { fire: 'F', water: 'W', wind: 'N', bolt: 'T', leaf: 'L', earth: 'E', light: 'G', dark: 'D', heart: 'H' };
const LOCK_SET = new Set(Object.values(LOCK_LETTER));
const S2_INTRO = {
  101: '열매를 맨 아래 줄까지 내려 보내면 모여요',
  111: '색 자물쇠는 옆에서 같은 색 정령을 터뜨려야 풀려요. 강화 정령 효과로도 풀려요',
  121: '어둠 안개는 안개 위 정령을 터뜨리면 걷혀요. 한 수 동안 하나도 못 걷으면 옆으로 번져요',
  131: '빛 바닥이 낀 매치는 그 칸들을 모두 빛 바닥으로 칠해요',
  141: '시한 정령의 숫자가 0이 되기 전에 터뜨려요. 0이 되면 실패!',
  151: '정령 문으로 떨어진 정령은 짝 문에서 나와요'
};
const NEW_OBS = ['nut', 'lock', 'fog', 'paint', 'bomb'];

/** 장애물 하나를 판에 놓는다. ctx = { grid, R, C, rnd, kinds, goals, level, thin, j, scale } */
const PLACE = {
  nut(ctx) {
    const { grid, C, rnd, j, thin, scale } = ctx;
    const n = Math.max(1, Math.round((1 + Math.floor(j / 4) + (j === 9 ? 1 : 0)) * scale * thin));
    // 판에 처음 놓는 열매는 위쪽 네 줄 어딘가 (줄마다 하나), 나머지는 위에서 새로 나온다
    const cols = []; for (let c = 0; c < C; c++) cols.push(c);
    const onMap = Math.min(n, 2);
    for (let q = 0; q < onMap && cols.length; q++) {
      const c = cols.splice(Math.floor(rnd() * cols.length), 1)[0], r = Math.floor(rnd() * 4);
      if (grid[r][c] === '.') grid[r][c] = 'n';
    }
    ctx.goals.push({ t: 'nut', n });
  },
  lock(ctx) {
    const { grid, R, C, rnd, kinds, thin, scale } = ctx;
    const colors = [kinds[Math.floor(rnd() * kinds.length)]];
    if (ctx.j >= 3) { let k2; do { k2 = kinds[Math.floor(rnd() * kinds.length)]; } while (k2 === colors[0]); colors.push(k2); }
    const pat = pattern(pick(rnd, ['twoRows', 'cols', 'corners4', 'center', 'midrow', 'sparse', 'wall']), R, C, rnd, (r, c) => grid[r][c] === '.' && r > 0);
    for (const key of pat) { const r = Math.floor(key / 64), c = key % 64; grid[r][c] = LOCK_LETTER[colors[Math.floor(rnd() * colors.length)]]; }
    trim(ctx, ch => LOCK_SET.has(ch), Math.round(14 * scale * thin));
    ctx.goals.push({ t: 'lock' });
  },
  fog(ctx) {
    const { grid, R, C, rnd, thin, scale } = ctx;
    const pat = pattern(pick(rnd, ['bottom2', 'center', 'corners4', 'sparse', 'twoRows', 'checker']), R, C, rnd, (r, c) => grid[r][c] === '.');
    for (const key of pat) grid[Math.floor(key / 64)][key % 64] = 'f';
    trim(ctx, ch => ch === 'f', Math.round(12 * scale * thin));
    ctx.goals.push({ t: 'fog' });
  },
  bomb(ctx) {
    const { grid, R, C, rnd, j, thin, scale, level } = ctx;
    const n = Math.max(2, Math.round((2 + Math.floor(j / 3) + (j === 9 ? 1 : 0)) * scale * thin));
    level.bombTimer = Math.max(8, 12 - Math.floor(j / 3)) + (thin < 1 ? 2 : 0) + (thin < 0.5 ? 2 : 0);
    level.bombCap = 2;
    // 가장자리·구멍 옆이 아닌 칸 (맞추기 어려운 자리에 두지 않는다)
    const open = (r, c) => grid[r] && grid[r][c] === '.';
    const free = []; for (let r = 1; r < Math.ceil(R / 2); r++) for (let c = 1; c < C - 1; c++) if (open(r, c) && open(r - 1, c) && open(r + 1, c) && open(r, c - 1) && open(r, c + 1)) free.push([r, c]);
    if (free.length) { const [r, c] = free[Math.floor(rnd() * free.length)]; grid[r][c] = 'm'; }
    ctx.goals.push({ t: 'bomb', n });
  },
  paint(ctx) {
    // 칠해야 할 칸 = 무늬 칸, 나머지 빈 칸은 처음부터 칠해 둔다 (다른 장애물 칸은 칠해야 할 칸)
    const { grid, R, C, rnd, thin, scale } = ctx;
    const pat = pattern(pick(rnd, ['bottom3', 'center3', 'frame', 'xcross', 'midrow', 'cols', 'twoRows', 'checker']), R, C, rnd, (r, c) => grid[r][c] !== 'x');
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (grid[r][c] === '.' && !pat.has(r * 64 + c)) grid[r][c] = 'p';
    const cells = [];
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (grid[r][c] === '.') cells.push([r, c]);
    const cap = Math.round(24 * scale * thin);
    while (cells.length > cap) { const [r, c] = cells.splice(Math.floor(rnd() * cells.length), 1)[0]; grid[r][c] = 'p'; }
    if (!grid.some(row => row.includes('p'))) {
      for (let r = Math.floor(R / 2); r < R; r++) { const c = Math.floor(C / 2); if (grid[r][c] === '.') { grid[r][c] = 'p'; break; } }
    }
    ctx.goals.push({ t: 'paint' });
  },
  portal(ctx) {
    const { C, rnd, j } = ctx;
    const cols = []; for (let c = 0; c < C; c++) cols.push(c);
    for (let n = cols.length - 1; n > 0; n--) { const m = Math.floor(rnd() * (n + 1)); [cols[n], cols[m]] = [cols[m], cols[n]]; }
    const pairs = j >= 5 ? 2 : 1;
    ctx.level.portals = [];
    for (let q = 0; q < pairs; q++) ctx.level.portals.push([cols[q * 2], cols[q * 2 + 1]]);
  },
  // 시즌1 장애물 (시즌3 섞기용)
  ice(ctx) {
    const { grid, R, C, rnd, thin, scale } = ctx;
    const pat = pattern(pick(rnd, ['bottom3', 'center3', 'checker', 'xcross']), R, C, rnd, (r, c) => grid[r][c] === '.');
    const two = rnd() < 0.5;
    for (const key of pat) grid[Math.floor(key / 64)][key % 64] = two ? '2' : '1';
    trim(ctx, ch => ch === '1' || ch === '2', Math.round(14 * scale * thin));
    ctx.goals.push({ t: 'ice' });
  },
  box(ctx) {
    const { grid, R, C, rnd, thin, scale } = ctx;
    const pat = pattern(pick(rnd, ['cols', 'twoRows', 'corners4', 'sparse']), R, C, rnd, (r, c) => grid[r][c] === '.' && r > 0);
    const two = rnd() < 0.4;
    for (const key of pat) grid[Math.floor(key / 64)][key % 64] = two ? 'B' : 'b';
    trim(ctx, ch => ch === 'b' || ch === 'B', Math.round(12 * scale * thin));
    ctx.goals.push({ t: 'box' });
  },
  vine(ctx) {
    const { grid, R, C, rnd, thin, scale } = ctx;
    const pat = pattern(pick(rnd, ['midrow', 'sparse', 'wall']), R, C, rnd, (r, c) => grid[r][c] === '.');
    for (const key of pat) grid[Math.floor(key / 64)][key % 64] = 'v';
    trim(ctx, ch => ch === 'v', Math.round(10 * scale * thin));
    ctx.goals.push({ t: 'vine' });
  }
};
function pick(rnd, arr) { return arr[Math.floor(rnd() * arr.length)]; }
/** test 에 맞는 칸이 cap 보다 많으면 깨기 어려운 칸(구석·구멍 옆)부터 빈 칸으로 */
function trim(ctx, test, cap) {
  const { grid, R, C, rnd } = ctx;
  const cells = [];
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (test(grid[r][c])) {
    let h = 0; for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const rr = r + dr, cc = c + dc; if (rr < 0 || cc < 0 || rr >= R || cc >= C || grid[rr][cc] === 'x') h++; }
    cells.push({ r, c, h: h + rnd() * 0.9 });
  }
  cells.sort((a, b) => b.h - a.h);
  while (cells.length > Math.max(1, cap)) { const { r, c } = cells.shift(); grid[r][c] = '.'; }
}

/** 장애물 여러 개를 한 판에 (시즌2 섞기 장 · 시즌3) — portal 은 판 글자가 아니라 level.portals */
function mixStage(ctx, list) {
  const order = ['lock', 'box', 'vine', 'ice', 'fog', 'nut', 'bomb', 'paint', 'portal'];
  const n = list.filter(o => o !== 'portal').length;
  const scale = n >= 3 ? 0.6 : n >= 2 ? 0.8 : 1;
  for (const o of order) if (list.includes(o)) PLACE[o]({ ...ctx, scale: ctx.scale * scale });
}

function buildS2(i, thin) {
  const ch = Math.floor((i - 1) / 10), j = (i - 1) % 10, boss = j === 9, s2 = ch - 10;
  const rnd = E.rng(i * 7919 + 13);
  const size = ch === 19 || (boss && s2 >= 5) ? 9 : 8;
  const R = size, C = size;
  let kinds;
  if (ch === 19) {
    const all = E.KINDS.slice();
    for (let n = all.length - 1; n > 0; n--) { const m = Math.floor(rnd() * (n + 1)); [all[n], all[m]] = [all[m], all[n]]; }
    kinds = all.slice(0, 6);
  } else kinds = CHAPTERS[ch].kinds.slice();
  const kn = s2 <= 1 ? 5 : s2 <= 3 ? (j % 2 ? 6 : 5) : (j === 0 ? 5 : 6);
  kinds = kinds.slice(0, kn);

  const holeTypes = ['corners', 'plus', 'notch', 'pillars', 'hourglass', 'ring', 'diamond', 'stairs'];
  let hole = 'none';
  if ((s2 >= 1 || j >= 5) && rnd() < 0.45) hole = pick(rnd, holeTypes);
  if (boss && s2 >= 3) hole = pick(rnd, ['plus', 'diamond', 'corners', 'ring']);
  const isHole = holeMask(hole, R, C);
  const grid = [];
  for (let r = 0; r < R; r++) { const row = []; for (let c = 0; c < C; c++) row.push(isHole(r, c) ? 'x' : '.'); grid.push(row); }

  const goals = [], level = {};
  const ctx = { grid, R, C, rnd, kinds, goals, level, thin, j, scale: 1 };
  const base = Math.round(16 + s2 * 1.6 + j * 0.7);
  const collect = (n, count) => {
    const ks = kinds.filter(k => !goals.some(g => g.t === 'collect' && g.k === k));
    for (let q = 0; q < count && ks.length; q++) { const k = ks.splice(Math.floor(rnd() * ks.length), 1)[0]; goals.push({ t: 'collect', k, n: Math.max(4, Math.round(n * thin)) }); }
  };
  const rot = arr => arr[j % arr.length];
  if (s2 === 0) { mixStage(ctx, ['nut']); if (j % 3 === 1 || boss) collect(base, 1); }
  else if (s2 === 1) { mixStage(ctx, j >= 6 && j % 3 === 2 ? ['lock', 'nut'] : ['lock']); if (j % 3 === 1) collect(base, 1); }
  else if (s2 === 2) { mixStage(ctx, rot([['fog'], ['fog'], ['fog', 'lock'], ['fog'], ['fog', 'nut']])); if (j % 3 === 1) collect(base, 1); }
  else if (s2 === 3) { mixStage(ctx, rot([['paint'], ['paint'], ['paint', 'fog'], ['paint'], ['paint', 'lock']])); }
  else if (s2 === 4) {
    const other = rot([null, 'collect', 'nut', 'lock', 'fog']);
    mixStage(ctx, other && other !== 'collect' ? ['bomb', other] : ['bomb']);
    if (other === 'collect' || boss) collect(base, 1);
  } else if (s2 === 5) {
    const other = rot(['nut', 'collect', 'lock', 'fog', 'paint', 'bomb']);
    mixStage(ctx, other === 'collect' ? ['portal'] : ['portal', other]);
    if (other === 'collect' || boss) collect(base, boss ? 2 : 1);
  } else if (s2 <= 8) {
    // 섞기: 2~3종 + 가끔 정령 문
    const pool = NEW_OBS.slice();
    const list = [];
    for (let q = 0; q < (j < 5 ? 2 : 3); q++) list.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
    if (rnd() < 0.4) list.push('portal');
    mixStage(ctx, list);
    if (boss) collect(base, 1);
  } else {
    // 마지막 장: 9×9, 5종 중 4종 + 정령 문 (보스는 6종 모두)
    const pool = NEW_OBS.slice();
    if (!boss) pool.splice(Math.floor(rnd() * pool.length), 1);
    mixStage(ctx, [...pool, 'portal']);
  }
  const map = grid.map(r => r.join(''));
  const flat = map.join('');
  const has = { lock: /[FWNTLEGDH]/.test(flat), fog: /f/.test(flat), paint: /[.nmf]/.test(flat), ice: /[12V]/.test(flat), box: /[bB]/.test(flat), vine: /[vV]/.test(flat) };
  for (let q = goals.length - 1; q >= 0; q--) if (has[goals[q].t] === false) goals.splice(q, 1);
  if (!goals.length) collect(base, 1);
  const L = { id: i, chapter: ch, name: CHAPTERS[ch].name, boss, map, kinds, goals };
  if (S2_INTRO[i]) L.intro = S2_INTRO[i];
  return Object.assign(L, level);
}

export { build, CHAPTERS, SEASONS, LAST, seasonOf, margin, P2, P3 };
