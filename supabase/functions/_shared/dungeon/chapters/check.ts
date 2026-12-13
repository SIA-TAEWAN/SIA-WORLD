/**
 * 장 데이터 검사 (PRD 「장 데이터 검사」 — `npm run chapters`, vitest 에서도). 손으로 쓰는 장 데이터의 실수를 잡는다:
 *  - 한 화면 요괴 10마리 한도 (둘이 하기 +30% 뒤에도) · 보스 + 부른 것
 *  - 구간 길이 · 무리 위치 · 소품 위치가 구간 안인지, 줄 번호 0~4
 *  - 모르는 요괴 · 물건 글자, 팁 글이 있는지
 *  - 석상 기믹이 풀리는 배치인지 (석상을 칸 단위로 미는 너비 우선 찾기)
 *  - 승강 구간 · 절벽 턱 · 계단 모양
 *  - 장마다 경험치 합이 레벨 목표 곡선 (LV_AT_CHAPTER) 에 맞는지 (목표 레벨에서 시작해 다 받으면 다음 목표 레벨)
 * 오류(errors)는 고쳐야 하고, 알림(notes)은 읽어 보면 되는 것.
 */
import { ACCESSORIES, BOSSES, ENEMIES, LIMITS, LV_AT_CHAPTER, XP_AT, levelOf, ringItemOf, type EnemyKind } from '../config.ts';
import { waveGroups } from '../stage.ts';
import type { ChapterDef, PuzzleDef, SpawnDef } from './types.ts';

const DROP_CODES = ['gold', 'bigGold', 'pouch', 'gem', 'bigGem', 'food', 'bigFood', 'cursed', 'weapon1', 'weapon2', 'armor1', 'armor2', 'feather'];
/** 엔진이 스스로 띄우는 팁 id (장 tips 에 글이 없으면 안 보임 — 알림) */
export const ENGINE_TIPS = ['ring', 'spell', 'trap', 'bull', 'rider', 'fuel', 'loft', 'statue', 'lift', 'ledge', 'boss', 'pick', 'break', 'mega'];

export function knownItem(code: string): boolean {
  if (DROP_CODES.includes(code) || ringItemOf(code)) return true;
  return code.startsWith('acc:') && code.slice(4) in ACCESSORIES;
}

export interface ChapterReport { id: string; errors: string[]; notes: string[]; xp: number; xpWant: number }

/** 혼자 하기 기준 경험치 합 (무리 + 깨어나는 석상 + 보스 + 클리어) */
export function chapterXp(ch: ChapterDef): number {
  let xp = ch.clearXp;
  for (let k: EnemyKind | undefined = ch.boss.e, n = 0; k && n < 4; k = BOSSES[k]?.next, n++) xp += ENEMIES[k]?.xp ?? 0;
  for (const sec of ch.sections) {
    for (const w of sec.waves) for (const g of waveGroups(w, false)) xp += (ENEMIES[g.e]?.xp ?? 0) * g.n;
    xp += (sec.puzzle?.wake?.length ?? 0) * ENEMIES.statueFoe.xp;
  }
  return xp;
}

export function checkChapter(ch: ChapterDef): ChapterReport {
  const errors: string[] = [];
  const notes: string[] = [];
  const err = (m: string) => errors.push(m);
  const tipOk = (id: string | undefined, where: string) => { if (id && !(id in ch.tips) && id !== 'mega' && id !== 'special') err(`${where}: 팁 '${id}' 글이 tips 에 없음`); };
  if (!ch.sections.length) err('구간이 없음');
  if (ch.no < 1 || ch.no > 8) err(`no ${ch.no} 는 1~8`);
  if (!ch.intro.length) err('들어가기 대사가 없음');
  for (const k of ['foeHpPct', 'foeDmgPct', 'bossGravityPct'] as const) { const v = ch[k]; if (v !== undefined && (v < 30 || v > 400)) err(`${k} ${v} 는 30~400`); }
  const boss = BOSSES[ch.boss.e];
  if (!boss) err(`보스 '${ch.boss.e}' 가 BOSSES 에 없음`);
  else {
    for (let b = boss as typeof boss | undefined; b; b = b.next ? BOSSES[b.next] : undefined) {
      for (const ph of b.phases) {
        if (ph.summon && ph.summon.n + 1 > LIMITS.enemies) err('보스 부르기가 한도를 넘음');
        for (const mv of ph.moves) if (mv !== 'charge' && mv !== 'slam' && mv !== 'throw' && mv !== 'stomp' && !b[mv]) err(`보스 '${b.kind}' 기술 '${mv}' 숫자가 없음`);
      }
      if (b.next && !BOSSES[b.next]) err(`보스 '${b.kind}' 다음 보스 '${b.next}' 가 BOSSES 에 없음`);
      if (!b.next) break;
    }
  }
  const seenFoes = new Set<string>();
  const checkSpawns = (list: readonly SpawnDef[], where: string) => {
    for (const g of list) {
      if (!(g.e in ENEMIES) || BOSSES[g.e as EnemyKind]) err(`${where}: 모르는 요괴 '${g.e}'`);
      seenFoes.add(g.e);
      if (g.n < 1) err(`${where}: n 이 1 아래`);
      for (const l of g.lanes ?? []) if (l < 0 || l > 4) err(`${where}: 줄 ${l} 은 0~4`);
    }
  };
  ch.sections.forEach((sec, si) => {
    const at = `구간 ${si + 1} (${sec.id})`;
    const lift = sec.kind === 'lift';
    if (lift && sec.length !== 960) err(`${at}: 승강 구간 길이는 960`);
    if (!lift && sec.length < 960) err(`${at}: 구간 길이 ${sec.length} 는 화면 폭 960 이상`);
    if (sec.depth !== undefined && (sec.depth < 60 || sec.depth > 156)) err(`${at}: depth ${sec.depth} 는 60~156`);
    if (lift && sec.exit) err(`${at}: 승강 구간에는 계단 출구를 두지 않음`);
    if (sec.ledge && !lift) err(`${at}: 절벽 턱은 승강 구간에만`);
    if (sec.ledge && (sec.ledge.afterWave < 0 || sec.ledge.afterWave >= sec.waves.length)) err(`${at}: 절벽 턱 afterWave 가 무리 번호 밖`);
    for (const it of sec.ledge?.room ?? []) if (!knownItem(it)) err(`${at}: 숨은 방 물건 '${it}' 모름`);
    if (si === ch.sections.length - 1 && sec.exit && sec.exit !== 'stairsUp') err(`${at}: 마지막 구간의 계단은 stairsUp (보스방으로 가는 큰 계단) 만`);
    if (sec.gravityPct !== undefined && (sec.gravityPct < 30 || sec.gravityPct > 100)) err(`${at}: gravityPct ${sec.gravityPct} 는 30~100`);
    if (sec.scroll !== undefined && (lift || sec.scroll < 1 || sec.scroll > 40)) err(`${at}: scroll 은 걷는 구간에서 1~40`);
    let lastAt = -1;
    sec.waves.forEach((w, wi) => {
      const wat = `${at} 무리 ${wi + 1}`;
      if (!lift || wi === 0) {
        if (w.at < 0 || w.at > sec.length - 100) err(`${wat}: at ${w.at} 가 구간 밖 (0 ~ 길이-100)`);
        if (!lift && w.at <= lastAt) err(`${wat}: at 이 앞 무리보다 앞`);
        lastAt = w.at;
      }
      checkSpawns(w.spawn, wat);
      if (w.solo) checkSpawns(w.solo, `${wat} solo`);
      if (w.duo) checkSpawns(w.duo, `${wat} duo`);
      for (const two of [false, true]) {
        const n = waveGroups(w, two).reduce((a, g) => a + g.n, 0);
        if (n > LIMITS.enemies) err(`${wat}: ${two ? '둘이' : '혼자'} ${n}마리 > ${LIMITS.enemies}`);
      }
      tipOk(w.tip, wat);
      tipOk(w.after, wat);
    });
    tipOk(sec.exitTip, at);
    sec.props.forEach((pd, pi) => {
      const pat = `${at} 소품 ${pi + 1} (${pd.t})`;
      if (pd.x < 0 || pd.x > sec.length) err(`${pat}: x ${pd.x} 가 구간 밖`);
      if (pd.y < 0 || pd.y > 4) err(`${pat}: 줄 ${pd.y} 는 0~4`);
      for (const it of pd.items ?? []) if (!knownItem(it)) err(`${pat}: 물건 '${it}' 모름`);
      if (pd.trap && pd.t !== 'chest') err(`${pat}: 덫은 상자만`);
      if (pd.sealed && (pd.t !== 'chest' || pd.trap)) err(`${pat}: 봉인은 덫 없는 상자만`);
      if (pd.sealed && !sec.puzzle?.unlock.some((i) => sec.props[i] === pd)) err(`${pat}: 봉인된 상자를 여는 석상 기믹(unlock)이 없음`);
      if (pd.fuel && pd.t !== 'hay') notes.push(`${pat}: 건초가 아닌데 fuel`);
    });
    for (const b of sec.bulls ?? []) {
      if (b.wave < 0 || b.wave >= sec.waves.length) err(`${at}: 황소 wave ${b.wave} 가 무리 번호 밖`);
      if (b.lane < 0 || b.lane > 4) err(`${at}: 황소 줄 ${b.lane}`);
    }
    if (sec.puzzle) {
      const pz = sec.puzzle;
      const pzErr = checkPuzzle(pz, sec.props.map((p) => (p.sealed ? 'sealed' : p.t)));
      for (const e of pzErr) err(`${at} 석상: ${e}`);
      if (pz.x < 0 || pz.x + pz.cols * 56 > sec.length) err(`${at} 석상: 칸이 구간 밖`);
    }
  });
  // 팁: 요괴 첫 등장 · 엔진 팁 · 특수 버튼
  // 변종 섞기 (규칙 19): 모르는 요괴 · 보스는 오류, 비율 0~100, 섞여 나오는 요괴도 첫 등장 팁이 필요 (오류 — 처음 보는 동작이라)
  for (const m of ch.mix ?? []) {
    for (const k of [m.from, m.to]) if (!(k in ENEMIES) || BOSSES[k]) err(`mix: 모르는 요괴 '${k}'`);
    if (!(m.pct >= 0 && m.pct <= 100)) err(`mix: ${m.from} → ${m.to} 비율 ${m.pct}`);
    if (seenFoes.has(m.from) && !(`foe:${m.to}` in ch.tips)) err(`mix: 섞여 나오는 '${m.to}' 첫 등장 팁 'foe:${m.to}' 글 없음`);
  }
  for (const k of seenFoes) if (k !== 'goblin' && !(`foe:${k}` in ch.tips)) notes.push(`요괴 '${k}' 첫 등장 팁 'foe:${k}' 글 없음`);
  // 경험치 곡선: 장 번호 n 은 LV_AT_CHAPTER[n-1] 에서 시작해 LV_AT_CHAPTER[n] (8장은 18~19) 쯤에서 끝나야
  const lv0 = LV_AT_CHAPTER[ch.no - 1] ?? 1;
  const lv1 = ch.no < 8 ? LV_AT_CHAPTER[ch.no] : 19;
  const xpWant = XP_AT[lv1 - 1] - XP_AT[lv0 - 1];
  const xp = chapterXp(ch);
  // 목표 레벨에서 시작해 이 장 경험치를 다 받으면 끝 레벨이 목표와 같아야 (한 칸 차이는 알림)
  const lvEnd = levelOf(XP_AT[lv0 - 1] + xp);
  if (Math.abs(lvEnd - lv1) >= 2) err(`경험치 합 ${xp}: Lv${lv0} 에서 시작하면 Lv${lvEnd} 로 끝남 (목표 Lv${lv1})`);
  else if (lvEnd !== lv1) notes.push(`경험치 합 ${xp}: Lv${lv0} → Lv${lvEnd} (목표 Lv${lv1})`);
  return { id: ch.id, errors, notes, xp, xpWant };
}

/** 석상 기믹이 풀리는지: 석상 칸을 한 칸씩 미는 너비 우선 찾기 (사람은 퍼즐 칸 밖 어디든 갈 수 있다고 봄 — 가로로 밀려면 반대쪽 칸이 비어야, 세로는 왼쪽이나 오른쪽 칸이 비어야) */
export function checkPuzzle(pz: PuzzleDef, propKinds: readonly string[]): string[] {
  const out: string[] = [];
  for (const i of pz.unlock) if (propKinds[i] !== 'gate' && propKinds[i] !== 'sealed') out.push(`unlock ${i} 가 gate · 봉인된 상자가 아님`);
  const variants: [string, readonly (readonly [number, number])[], readonly (readonly [number, number])[]][] = [
    ['혼자', pz.solo?.statues ?? pz.statues, pz.solo?.plates ?? pz.plates],
    ['둘이', pz.duo?.statues ?? pz.statues, pz.duo?.plates ?? pz.plates],
  ];
  const inGrid = (c: number, r: number) => c >= 0 && c < pz.cols && r >= 0 && r <= 4;
  for (const [name, statues, plates] of variants) {
    for (const [c, r] of [...statues, ...plates, ...(pz.wake ?? []), ...(pz.bell ? [pz.bell] : [])]) if (!inGrid(c, r)) out.push(`${name}: 칸 [${c},${r}] 가 판 밖`);
    if (statues.length < plates.length) { out.push(`${name}: 석상 ${statues.length} < 발판 ${plates.length}`); continue; }
    if (!solvable(pz.cols, statues, plates)) out.push(`${name}: 풀 수 없는 배치`);
  }
  return out;
}

function solvable(cols: number, statues: readonly (readonly [number, number])[], plates: readonly (readonly [number, number])[]): boolean {
  const key = (st: number[]) => st.slice().sort((a, b) => a - b).join(',');
  const enc = (c: number, r: number) => r * cols + c;
  const start = statues.map(([c, r]) => enc(c, r));
  const goal = plates.map(([c, r]) => enc(c, r));
  const done = (st: number[]) => goal.every((g) => st.includes(g));
  const seen = new Set<string>([key(start)]);
  let frontier = [start];
  const free = (st: number[], c: number, r: number) => !(c >= 0 && c < cols && r >= 0 && r <= 4) || !st.includes(enc(c, r));
  // 사람이 설 칸: 판 밖(가로) 이거나 빈 칸 · 세로 판 밖은 못 섬
  const stand = (st: number[], c: number, r: number) => r >= 0 && r <= 4 && free(st, c, r);
  while (frontier.length && seen.size < 200_000) {
    const next: number[][] = [];
    for (const st of frontier) {
      if (done(st)) return true;
      for (let i = 0; i < st.length; i++) {
        const c = st[i] % cols, r = Math.floor(st[i] / cols);
        const moves: [number, number, boolean][] = [
          [1, 0, stand(st, c - 1, r)], [-1, 0, stand(st, c + 1, r)],
          [0, 1, stand(st, c - 1, r) || stand(st, c + 1, r)], [0, -1, stand(st, c - 1, r) || stand(st, c + 1, r)],
        ];
        for (const [dc, dr, ok] of moves) {
          const nc = c + dc, nr = r + dr;
          if (!ok || nc < 0 || nc >= cols || nr < 0 || nr > 4 || !free(st, nc, nr)) continue;
          const ns = st.slice();
          ns[i] = enc(nc, nr);
          const k = key(ns);
          if (seen.has(k)) continue;
          seen.add(k);
          next.push(ns);
        }
      }
    }
    frontier = next;
  }
  return false;
}
