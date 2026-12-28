/**
 * 시아피구 화면들 (DOM): 처음 · 리그 · 팀 짜기(= 선수 정보) · 1:1 대전(방 목록 · 방) · 경기(play.ts) · 결과 · 설정.
 * 팀 3개는 이 기기에 저장한다 (localStorage 'siadodge:teams'). 설정은 'siadodge:opt'.
 */
import { CAT_NEED, CHARS, CHAR_IDS, LEAGUE, LEVELS, LEVEL_NAME, UNIFORMS, YOKAI, ZODIAC_IDS, playerDef, teamColors, uniformOf, unlockedByWins, type Level } from '../game/data.ts';
import { leagueSetup, practiceSetup, pvpSetup, streakSetup } from '../game/setup.ts';
import type { Match, MatchSetup } from '../game/sim.ts';
import { seriesWinner, setSeed } from '../game/series.ts';
import { mvpOf, leftOf } from '../game/sim.ts';
import { ApiError, friendly, type DodgeApi, type DodgeInfo, type FinishResult, type MatchStats, type StreakNext, type StreakResult } from '../net/api.ts';
import { QuickSearch, Room, RoomList, cleanRoomCode, newRoomCode, validRoomCode, type StartMsg } from '../net/pvp.ts';
import { enterLandscape, type SoundModule } from '../net/world.ts';
import { artUrl, fullUrl, yokaiUrl } from '../assets.ts';
import { MatchView, TOUCH_HINT, esc, type EndInfo, type PlayOpts } from './play.ts';

export interface AppCtx {
  api: DodgeApi;
  info: DodgeInfo;
  me: { id: string; name: string };
  local: boolean;
  loadSound(): Promise<SoundModule>;
  openRanking(): Promise<boolean>;
}

type TeamCtx = { kind: 'edit' } | { kind: 'league'; level: Level; stage: number } | { kind: 'practice' } | { kind: 'pvp' } | { kind: 'streak' };
interface Opts { cutin: 'full' | 'short' | 'off'; vibrate: boolean; run: boolean; size: 's' | 'm' | 'l'; lefty: boolean; practice: Level; level: Level; psets: 'one' | 'bo3' }

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const SCREENS = ['title', 'league', 'team', 'pvp'];
const DEFAULT_TEAMS = [['rat', 'ox', 'tiger', 'rabbit'], ['dragon', 'snake', 'tiger', 'ox'], ['rabbit', 'rat', 'snake', 'dragon']];

const picUrl = (id: string): string => {
  const d = playerDef(id);
  return d.art === 'zodiac' ? fullUrl(id) : (yokaiUrl(d.img!) ?? '');
};
const nameOf = (id: string) => playerDef(id).name;

export function startApp(ctx: AppCtx) {
  const { api } = ctx;
  let info = ctx.info;
  let sound: SoundModule | null = null;
  void ctx.loadSound().then((s) => { sound = s; s.playBgm('common', 'main'); }).catch(() => undefined);

  // ---------------------------------------------------------------- 저장

  const load = <T,>(k: string, d: T): T => { try { const v = JSON.parse(localStorage.getItem(k) ?? 'null'); return v ?? d; } catch { return d; } };
  const save = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 없음 */ } };
  // 저장된 값은 깨졌을 수 있다 — 모양이 다르면 기본값 (깨진 값으로 처음 화면이 죽으면 '연결하지 못했어요'만 계속 보인다)
  const savedTeams = load<unknown>('siadodge:teams', DEFAULT_TEAMS);
  const teams: string[][] = [0, 1, 2].map((i) => {
    const t = Array.isArray(savedTeams) ? savedTeams[i] : null;
    return Array.isArray(t) && t.length === 4 && t.every((c) => typeof c === 'string') ? t : [...DEFAULT_TEAMS[i]];
  });
  let preset = Math.min(2, Math.max(0, Number(load('siadodge:preset', 0)) || 0));
  const opt: Opts = { cutin: 'full', vibrate: true, run: true, size: 'm', lefty: false, practice: 'easy', level: 'easy', psets: 'one' };
  {
    const raw = load<Record<string, unknown>>('siadodge:opt', {});
    const pick = <K extends keyof Opts>(k: K, ok: readonly Opts[K][]) => {
      const v = raw && typeof raw === 'object' ? raw[k] : undefined;
      if (ok.includes(v as Opts[K])) opt[k] = v as Opts[K];
    };
    pick('cutin', ['full', 'short', 'off']);
    pick('vibrate', [true, false]);
    pick('run', [true, false]);
    pick('size', ['s', 'm', 'l']);
    pick('lefty', [true, false]);
    pick('practice', LEVELS);
    pick('level', LEVELS);
    pick('psets', ['one', 'bo3']);
  }
  const saveTeams = () => { save('siadodge:teams', teams); save('siadodge:preset', preset); };
  const saveOpt = () => { save('siadodge:opt', opt); applyOpt(); };
  function applyOpt() {
    document.body.classList.toggle('lefty', opt.lefty);
    document.body.classList.toggle('norun', !opt.run);
    document.body.classList.remove('bs-s', 'bs-l');
    if (opt.size !== 'm') document.body.classList.add(`bs-${opt.size}`);
  }
  applyOpt();

  const open = (id: string) => info.unlocked.includes(id);
  /** 쓸 수 없는 선수가 끼어 있으면 열린 선수로 바꾼다 */
  function fixTeam(t: string[]): string[] {
    const pool = info.unlocked.filter((c) => c !== 'cat' || info.ownedCat);
    const out: string[] = [];
    for (const c of t) if (open(c) && !out.includes(c)) out.push(c);
    for (const c of pool) if (out.length < 4 && !out.includes(c)) out.push(c);
    return out.slice(0, 4);
  }
  const myTeam = () => (teams[preset] = fixTeam(teams[preset]));

  // ---------------------------------------------------------------- 공통

  function show(id: string) {
    for (const s of SCREENS) $(s).classList.toggle('hidden', s !== id);
  }
  let toastT: ReturnType<typeof setTimeout> | null = null;
  function toast(msg: string) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('on');
    if (toastT) clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove('on'), 2400);
  }
  /** 지금 떠 있는 팝업 번호 — 늦게 온 서버 답이 다른 팝업을 덮어쓰지 않게 */
  let popNo = 0;
  /** 방금 띄운 팝업이 새로 뜬 것인가 (떠 있던 팝업을 다시 그린 것이 아니라) — 축하 연출은 새로 뜰 때만 */
  let popFresh = false;
  function pop(html: string): number {
    popFresh = $('overlay').classList.contains('hidden');
    $('pop').innerHTML = html;
    $('overlay').classList.remove('hidden');
    return ++popNo;
  }
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** 결과 창 연출: 숫자가 0에서 올라가고, 이겼으면 색종이 (cheer). 움직임 줄이기 설정이면 뺀다 */
  function resultFx(cheer: boolean) {
    if (calm()) return;
    const box = $('pop').querySelector<HTMLElement>('.res');
    if (!box) return;
    box.classList.add('fresh');
    box.querySelectorAll<HTMLElement>('.restab td').forEach((el) => {
      const end = Number(el.textContent);
      if (!Number.isInteger(end) || end <= 0 || el.textContent!.trim() !== String(end)) return;
      const t0 = performance.now() + 250;
      el.textContent = '0';
      const step = (t: number) => {
        if (!el.isConnected) return;
        const k = Math.min(1, Math.max(0, (t - t0) / 600));
        el.textContent = String(Math.round(end * k));
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    if (!cheer) return;
    const ov = $('overlay');
    ov.querySelector('.cheer')?.remove();
    const cf = document.createElement('div');
    cf.className = 'cheer';
    const cols = ['var(--primary)', 'var(--pink)', 'var(--team-a)', 'var(--win)', 'var(--white)'];
    for (let i = 0; i < 40; i++) {
      const el = document.createElement('i');
      el.style.cssText = `left:${(Math.random() * 100).toFixed(1)}%;background:${cols[i % cols.length]};animation-delay:${(0.15 + Math.random() * 0.9).toFixed(2)}s;animation-duration:${(1.6 + Math.random() * 1.2).toFixed(2)}s`;
      cf.append(el);
    }
    ov.append(cf);
    setTimeout(() => cf.remove(), 4200);
  }
  // 메뉴 · 창의 단추 소리 (경기 중 단추는 play.ts 가 따로 낸다)
  document.addEventListener('click', (e) => {
    if (view || !(e.target instanceof Element)) return;
    const b = e.target.closest('button');
    if (b && !b.hasAttribute('disabled')) sound?.play('click', { volume: 0.6 });
  }, true);
  const closePop = () => { popNo++; $('overlay').classList.add('hidden'); $('overlay').querySelector('.cheer')?.remove(); };
  const popOpen = (no: number) => no === popNo && !$('overlay').classList.contains('hidden');
  /** 메뉴 배경음 (결과 음악은 한 번만 나오고 끝나므로, 메뉴로 돌아갈 때 다시 튼다) */
  const menuBgm = () => sound?.playBgm('common', 'main');
  const faceHtml = (id: string | null, pos = '', cls = '') => (id
    ? `<span class="face ${cls}"><img src="${picUrl(id)}" alt="${esc(nameOf(id))}" />${pos ? `<span class="pos">${pos}</span>` : ''}</span>`
    : `<span class="face empty ${cls}">?</span>`);
  const teamFaces = (t: string[]) => t.map((c, i) => faceHtml(c, i === 3 ? '외야' : `내야${i + 1}`, i === 3 ? 'outf' : '')).join('');

  // ---------------------------------------------------------------- 처음

  function paintTitle() {
    $('tCoins').textContent = `🪙 ${info.siaCoins}`;
    $('titleTeam').innerHTML = `<div class="faces">${teamFaces(myTeam())}</div><small>팀 ${preset + 1} · 눌러서 팀 짜기</small>`;
    const lv = info.league[opt.level];
    const champ = LEVELS.filter((l) => info.league[l].champs > 0).map((l) => LEVEL_NAME[l]);
    $('titleNote').textContent = `리그 ${LEVEL_NAME[opt.level]} ${lv.cleared}/8${champ.length ? ` · 우승: ${champ.join(' · ')}` : ''} · 대전 ${info.rating}점 (${info.pvpWins}승 ${info.pvpLosses}패)${info.streakBest ? ` · 연승전 최고 ${info.streakBest}연승` : ''}`;
    $('uniBtn').style.setProperty('--uni', uniformOf(info.uniform).color);
  }
  /** 혼자 하는 판의 팀 색: 내 유니폼 vs 빨강 */
  const myColors = (): [string, string] => teamColors(info.uniform, null, 0);
  /** 대전의 팀 색: 저마다 자기 유니폼, 같은 색이면 상대를 빨강으로 */
  const pvpColors = (host: unknown, guest: unknown, side: 0 | 1): [string, string] => teamColors(side === 0 ? host : guest, side === 0 ? guest : host, side);

  /** 유니폼 고르기: 열린 색은 눌러서 바꾸고, 잠긴 색은 여는 방법을 보인다 */
  function openUniforms() {
    const paint = () => {
      pop(`<h2>👕 유니폼</h2><p class="hint">선수 테두리 색만 바뀌어요 · 상대와 색이 같으면 상대는 빨강</p>
        <div class="unigrid">${UNIFORMS.map((u) => {
          const ok = info.uniforms.includes(u.id);
          return `<button class="uni ${u.id === info.uniform ? 'sel' : ''} ${ok ? '' : 'locked'}" type="button" data-u="${u.id}" style="--uni:${u.color}"><i></i><b>${u.name}</b><small>${ok ? (u.id === info.uniform ? '입는 중' : '고르기') : `🔒 ${u.need}`}</small></button>`;
        }).join('')}</div>
        <div class="popbtns"><button class="btn primary" id="uClose" type="button">닫기</button></div>`);
      $('uClose').onclick = () => { closePop(); paintTitle(); };
      for (const b of $('pop').querySelectorAll<HTMLElement>('.uni')) {
        b.onclick = async () => {
          const u = uniformOf(b.dataset.u);
          if (!info.uniforms.includes(u.id)) { toast(`${u.need}하면 열려요`); return; }
          if (u.id === info.uniform) return;
          try {
            const r = await api.setUniform(u.id);
            info = { ...info, uniform: r.uniform, uniforms: r.uniforms };
            room?.update({ uniform: info.uniform });
            paint();
          } catch (e) { toast(e instanceof ApiError ? friendly(e) : '바꾸지 못했어요'); }
        };
      }
    };
    paint();
  }
  async function refresh() {
    try { info = await api.state(); } catch { /* 그대로 */ }
    paintTitle();
  }
  $('leagueBtn').onclick = () => { paintLeague(); show('league'); };
  $('practiceBtn').onclick = () => openTeam({ kind: 'practice' });
  $('charBtn').onclick = () => openTeam({ kind: 'edit' });
  $('titleTeam').onclick = () => openTeam({ kind: 'edit' });
  $('pvpBtn').onclick = () => void openPvp();
  $('streakBtn').onclick = () => openTeam({ kind: 'streak' });
  $('uniBtn').onclick = () => openUniforms();
  $('rankBtn').onclick = async () => {
    const ok = await ctx.openRanking();
    if (!ok) toast(ctx.local ? '테스트 모드에서는 랭킹이 없어요' : '랭킹을 열지 못했어요');
  };
  $('tSet').onclick = () => openSettings();

  function openSettings() {
    const seg = (key: keyof Opts, items: [string, string][]) => `<div class="seg" data-k="${key}">${items.map(([v, l]) => `<button type="button" data-v="${v}" class="${String(opt[key]) === v ? 'sel' : ''}">${l}</button>`).join('')}</div>`;
    pop(`<h2>설정</h2>
      <div class="optrow"><span>필살슛 컷인</span>${seg('cutin', [['full', '보통'], ['short', '짧게'], ['off', '끄기']])}</div>
      <div class="optrow"><span>버튼 크기</span>${seg('size', [['s', '작게'], ['m', '보통'], ['l', '크게']])}</div>
      <div class="optrow"><span>달리기 버튼</span>${seg('run', [['true', '보이기'], ['false', '숨기기']])}</div>
      <div class="optrow"><span>왼손잡이 배치</span>${seg('lefty', [['true', '켬'], ['false', '끔']])}</div>
      <div class="optrow"><span>진동</span>${seg('vibrate', [['true', '켬'], ['false', '끔']])}</div>
      <div class="popbtns"><button class="btn" id="oSound">🎵 소리</button><button class="btn" id="oCoach">📖 조작 안내</button><button class="btn primary" id="oClose">닫기</button></div>
      <p class="hint">${matchMedia('(pointer: coarse)').matches ? TOUCH_HINT : 'PC: 방향키 · J 던지기/받기 · K 패스 · L 받기 · Space 점프 · Shift 달리기 · Esc 멈춤'}</p>`);
    for (const s of $('pop').querySelectorAll<HTMLElement>('.seg')) {
      s.onclick = (e) => {
        const b = (e.target as HTMLElement).closest('button');
        if (!b) return;
        const k = s.dataset.k as keyof Opts;
        const v = b.dataset.v!;
        (opt as unknown as Record<string, unknown>)[k] = v === 'true' ? true : v === 'false' ? false : v;
        saveOpt();
        s.querySelectorAll('button').forEach((x) => x.classList.toggle('sel', x === b));
      };
    }
    $('oSound').onclick = () => sound?.openSoundSettings();
    // 처음 하는 사람 안내(줍기 · 던지기 · 받기)를 다음 혼자 하는 경기에서 다시 보여 준다
    $('oCoach').onclick = () => { save('siadodge:coach', false); closePop(); toast('다음 경기에서 조작 안내가 다시 나와요'); };
    $('oClose').onclick = closePop;
  }

  // ---------------------------------------------------------------- 리그

  function paintLeague() {
    $('lgLevels').innerHTML = LEVELS.map((l) => `<button type="button" data-l="${l}" class="${l === opt.level ? 'sel' : ''}">${LEVEL_NAME[l]}${info.league[l].champs ? ' 👑' : ''}</button>`).join('');
    const lv = info.league[opt.level];
    $('lgTeams').innerHTML = LEAGUE.map((t, i) => {
      const n = i + 1;
      const won = n <= lv.cleared;
      const next = n === lv.cleared + 1;
      const locked = !info.isAdmin && n > lv.cleared + 1;
      const cap = YOKAI[t.members[0]];
      return `<button class="lgt ${next ? 'next' : ''} ${locked ? 'locked' : ''}" type="button" data-n="${n}" ${locked ? 'disabled' : ''}>
        <span class="no">${n}</span>${won ? '<span class="won">이김</span>' : ''}
        <img src="${yokaiUrl(cap.img!) ?? ''}" alt="" /><b>${t.emoji} ${esc(t.name)}</b><small>${locked ? '🔒 앞 팀 먼저' : esc(t.desc)}</small></button>`;
    }).join('');
    $('lgNote').textContent = `${LEVEL_NAME[opt.level]} ${lv.cleared}/8${lv.champs ? ` · 우승 ${lv.champs}번` : ''} · 리그 ${info.leagueWins}승${info.leagueWins < 6 ? ' (다음 승리에 새 선수)' : ''}${lv.cleared >= 8 ? ' · 1번 팀부터 새 도전' : ''}${opt.level === 'easy' ? ' · 랭킹은 보통부터' : ''}`;
  }
  $('lgLevels').onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!b) return;
    opt.level = b.dataset.l as Level;
    saveOpt();
    paintLeague();
  };
  $('lgTeams').onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('.lgt');
    if (!b || b.classList.contains('locked')) return;
    openTeam({ kind: 'league', level: opt.level, stage: Number(b.dataset.n) });
  };
  $('lgBack').onclick = () => { paintTitle(); show('title'); };

  // ---------------------------------------------------------------- 팀 짜기 · 선수

  let tctx: TeamCtx = { kind: 'edit' };
  let slotSel = 0;
  let viewId = 'rat';
  function openTeam(c: TeamCtx) {
    tctx = c;
    slotSel = 0;
    viewId = myTeam()[0];
    paintTeam();
    show('team');
  }
  function paintTeam() {
    const t = myTeam();
    const titles: Record<TeamCtx['kind'], string> = { edit: '선수 · 팀 짜기', league: '리그 팀 짜기', practice: '연습 팀 짜기', pvp: '대전 팀 짜기', streak: '연승전 팀 짜기' };
    $('tmTitle').textContent = titles[tctx.kind];
    $('tmPresets').innerHTML = [0, 1, 2].map((i) => `<button type="button" data-p="${i}" class="${i === preset ? 'sel' : ''}">팀 ${i + 1}</button>`).join('');
    $('tmSlots').innerHTML = t.map((c, i) => `<button class="slot ${i === slotSel ? 'sel' : ''}" type="button" data-s="${i}">${faceHtml(c, i === 3 ? '외야' : `내야${i + 1}`, i === 3 ? 'outf' : '')}</button>`).join('');
    $('tmGrid').innerHTML = CHAR_IDS.map((id) => {
      const ok = open(id);
      return `<button class="ch ${t.includes(id) ? 'in' : ''} ${id === viewId ? 'view' : ''} ${ok ? '' : 'locked'}" type="button" data-c="${id}"><img src="${fullUrl(id)}" alt="" /><span>${CHARS[id].name}</span>${ok ? '' : '<i class="lock">🔒</i>'}</button>`;
    }).join('');
    paintInfo();
    const lv = $('tmLevel');
    lv.classList.toggle('hidden', tctx.kind !== 'practice');
    lv.innerHTML = LEVELS.map((l) => `<button type="button" data-l="${l}" class="${l === opt.practice ? 'sel' : ''}">${LEVEL_NAME[l]}</button>`).join('');
    const ps = $('tmSets');
    ps.classList.toggle('hidden', tctx.kind !== 'practice');
    ps.innerHTML = ([['one', '단판'], ['bo3', '3판 2선승']] as const).map(([v, l]) => `<button type="button" data-v="${v}" class="${v === opt.psets ? 'sel' : ''}">${l}</button>`).join('');
    const go = $('teamGo');
    go.textContent = tctx.kind === 'edit' ? '이 팀으로 ✔' : tctx.kind === 'pvp' ? '이 팀으로 ✔' : '경기 시작 ▶';
    $('tmVs').textContent = tctx.kind === 'league' ? `VS ${LEAGUE[tctx.stage - 1].emoji} ${LEAGUE[tctx.stage - 1].name} · ${LEVEL_NAME[tctx.level]} · 3판 2선승` : tctx.kind === 'practice' ? '기록 없는 연습' : tctx.kind === 'streak' ? `🔥 탈락하면 다음 경기를 쉬어요 · 이기면 한 명 복귀${info.streakBest ? ` · 최고 ${info.streakBest}연승` : ''}` : '자리를 누르고 선수를 고르세요';
  }
  function paintInfo() {
    const d = CHARS[viewId as keyof typeof CHARS];
    const s = d.stats;
    const bar = (l: string, v: number) => `<div class="stat"><span>${l}</span><i><b style="width:${v * 20}%"></b></i></div>`;
    let lock = '';
    if (!open(viewId)) {
      if (viewId === 'cat') lock = `${info.leagueWins < CAT_NEED ? `<p class="hint">🔒 리그 ${CAT_NEED}승 뒤 열려요 (지금 ${info.leagueWins}승)</p>` : ''}<button class="btn primary" id="buyCat" type="button">🐱 해피코인 80개로 열기</button>`;
      else {
        const need = ['horse', 'sheep', 'monkey', 'rooster', 'dog', 'pig'].indexOf(viewId) + 1;
        lock = `<p class="hint">🔒 리그 ${need}승에 열려요 (지금 ${info.leagueWins}승)</p>`;
      }
    }
    // 잠긴 선수의 여는 방법 · 열기 버튼은 이름 바로 아래 (낮은 가로 화면에서 스크롤 칸 아래로 숨지 않게)
    $('tmInfo').innerHTML = `<h3>${d.emoji} ${d.name} <small>필살 걸음 ${d.step}걸음</small></h3>${lock}
      ${bar('힘', s.pow)}${bar('빠르기', s.spd)}${bar('받기', s.cat)}${bar('버티기', s.tuf)}
      <p class="hint stathint">힘 = 공 빠르기 · 버티기 = 센 공 받기</p>
      <div class="shot"><b>🏃 ${d.stepShot.name}</b><br/><em>${d.step}걸음째에 던지기 —</em> ${d.stepShot.desc}</div>
      <div class="shot"><b>🦘 ${d.jumpShot.name}</b><br/><em>달리다 점프, 가장 높을 때 던지기 —</em> ${d.jumpShot.desc}</div>`;
    const bc = document.getElementById('buyCat');
    if (bc) bc.onclick = async () => {
      bc.setAttribute('disabled', '');
      try {
        const r = await api.buyCat();
        if (r.ok) { toast('🐱 고양이가 팀에 들어올 수 있어요!'); await refresh(); paintTeam(); }
        else toast(r.reason === 'coin' ? '해피코인이 모자라요' : r.reason === 'condition' ? `리그 ${CAT_NEED}승이 필요해요` : r.reason === 'owned' ? '이미 열었어요' : '열지 못했어요');
      } catch { toast('열지 못했어요'); }
      bc.removeAttribute('disabled');
    };
  }
  $('tmPresets').onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!b) return;
    preset = Number(b.dataset.p);
    saveTeams();
    paintTeam();
  };
  $('tmSlots').onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('.slot');
    if (!b) return;
    slotSel = Number(b.dataset.s);
    viewId = myTeam()[slotSel];
    paintTeam();
  };
  $('tmGrid').onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('.ch');
    if (!b) return;
    const id = b.dataset.c!;
    viewId = id;
    if (open(id)) {
      const t = myTeam();
      const at = t.indexOf(id);
      if (at >= 0 && at !== slotSel) { t[at] = t[slotSel]; t[slotSel] = id; } else t[slotSel] = id;
      slotSel = (slotSel + 1) % 4;
      saveTeams();
    }
    paintTeam();
  };
  $('tmLevel').onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!b) return;
    opt.practice = b.dataset.l as Level;
    saveOpt();
    paintTeam();
  };
  $('tmSets').onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!b) return;
    opt.psets = b.dataset.v === 'bo3' ? 'bo3' : 'one';
    saveOpt();
    paintTeam();
  };
  $('tmBack').onclick = () => {
    if (tctx.kind === 'league') { paintLeague(); show('league'); }
    else if (tctx.kind === 'pvp') { show('pvp'); paintRoom(); }
    else { paintTitle(); show('title'); }
  };
  /** 경기를 여는 중 (서버 답 기다림) — 두 번 눌러 두 판이 시작되지 않게 */
  let starting = false;
  $('teamGo').onclick = async () => {
    const c = tctx;
    if (c.kind === 'edit') { paintTitle(); show('title'); return; }
    if (c.kind === 'pvp') { room?.update({ team: myTeam() }); show('pvp'); paintRoom(); return; }
    if (starting || view) return;
    enterLandscape();
    if (c.kind === 'practice') { startPractice(); return; }
    starting = true;
    const goBtn = $('teamGo');
    const goText = goBtn.textContent;
    goBtn.setAttribute('disabled', '');
    // 서버 답을 기다리는 동안 (느린 통신에서는 몇 초) 단추에 기다림을 적는다
    goBtn.textContent = '경기 여는 중…';
    try { if (c.kind === 'streak') await startStreak(); else await startLeague(c.level, c.stage); } finally { starting = false; goBtn.removeAttribute('disabled'); if (goBtn.textContent === '경기 여는 중…') goBtn.textContent = goText; }
  };

  // ---------------------------------------------------------------- 경기 (리그 · 연습)

  let view: MatchView | null = null;
  /** 한 경기(여러 세트)의 기록: 숫자는 세트를 모두 더하고, 남은 선수는 마지막 세트. sets = [팀 0, 팀 1] 이 딴 세트 수 */
  const statsOf = (ms: Match[], side: 0 | 1, sets?: [number, number] | null): MatchStats => {
    const last = ms[ms.length - 1];
    const sum = (f: (q: Match['p'][number]) => number) => ms.reduce((s, m) => s + m.p.filter((q) => q.team === side).reduce((a, q) => a + f(q), 0), 0);
    const st: MatchStats = {
      sec: Math.min(1800, Math.round(ms.reduce((s, m) => s + m.tick, 0) / 60)),
      hits: Math.min(200, sum((q) => q.stats.hits)),
      catches: Math.min(200, sum((q) => q.stats.catches)),
      specials: Math.min(100, sum((q) => q.stats.specials)),
      left: leftOf(last, side),
      oppLeft: leftOf(last, (1 - side) as 0 | 1),
    };
    if (sets) { st.sets = sets[side]; st.oppSets = sets[1 - side]; }
    return st;
  };

  async function startLeague(level: Level, stage: number) {
    const team = myTeam();
    let run: { run: string; seed: number };
    try {
      run = await api.leagueStart(level, stage, team, true);
    } catch (e) {
      toast(e instanceof ApiError ? friendly(e) : '서버와 통신하지 못했어요');
      return;
    }
    playSeries({
      need: 2, team,
      setup: (k, t) => leagueSetup(level, stage, { seed: setSeed(run.seed, k), myTeam: t, cutin: opt.cutin }),
      arena: stage === 8, boss: stage === 8, colors: myColors(),
      quitText: '그만두면 이번 경기(3판 2선승)는 진 것으로 쳐요.',
      onEnd: async (e) => {
        if (e.how === 'quit') {
          paintLeague();
          show('league');
          await api.forfeit(run.run);
          return;
        }
        const won = e.winner === 0;
        // 결과창은 바로, 기록 결과(해피코인 · 새 선수 · 다음 팀)는 서버 답이 오면 채운다
        const no = resultPop(e, { kind: 'league', level, stage, res: 'wait' });
        const res = await api.leagueFinish(run.run, won, statsOf(e.ms, 0, e.sets));
        if (res?.recorded) info = { ...info, siaCoins: res.siaCoins, leagueWins: res.leagueWins };
        if (res?.recorded && res.uniforms) noteUniforms(res.uniforms);
        // 새로 열린 선수는 바로 넣어 둔다 ([다음 팀] 을 진행을 다시 받기 전에 눌러도 팀 화면에 보이게)
        const nu = res?.recorded ? res.newUnlock : null;
        if (nu && (CHAR_IDS as readonly string[]).includes(nu) && !info.unlocked.includes(nu as (typeof info.unlocked)[number])) info = { ...info, unlocked: [...info.unlocked, nu as (typeof info.unlocked)[number]] };
        // 결과 창은 받은 답(res)만으로 채운다. 전체 진행(dodge_state)은 뒤에서 받는다 — 기다리면 창이 왕복 두 번만큼 늦는다
        if (popOpen(no)) resultPop(e, { kind: 'league', level, stage, res });
        // 진행을 받은 뒤 리그 화면이 떠 있으면 다시 그린다 (결과 창을 바로 닫으면 옛 진행으로 그려져 있다)
        void refresh().then(() => { if (!$('league').classList.contains('hidden')) paintLeague(); });
      },
    });
  }

  /** 새로 열린 유니폼을 알린다 (서버가 돌려준 열린 색 목록) */
  function noteUniforms(list: string[]) {
    const fresh = list.filter((u) => !info.uniforms.includes(u) && UNIFORMS.some((x) => x.id === u));
    info = { ...info, uniforms: list };
    if (fresh.length) setTimeout(() => toast(`👕 새 유니폼: ${fresh.map((u) => uniformOf(u).name).join(' · ')}`), 600);
  }

  /**
   * 연승전: 요괴 팀과 단판을 질 때까지. 상대와 단계는 서버가 정한다 (1~2번째 쉬움 · 3~5번째 보통 · 6번째부터 어려움).
   * 탈락한 선수는 다음 경기에 빠진 채 시작하고, 이길 때마다 가장 오래 빠져 있던 한 명이 돌아온다.
   */
  async function startStreak() {
    const team = [...myTeam()];
    let st: { next: StreakNext; out: string[]; wins: number };
    try {
      const s = await api.streakStart(team);
      st = { next: s.next, out: s.out, wins: s.wins };
    } catch (e) {
      toast(e instanceof ApiError ? friendly(e) : '서버와 통신하지 못했어요');
      return;
    }
    const runOne = () => {
      const { next, out } = st;
      const foe = LEAGUE[next.stage - 1];
      playSeries({
        need: 1, team, colors: myColors(), arena: next.stage === 8, boss: next.stage === 8,
        tag: `🔥 ${next.n}번째 경기${st.wins ? ` · ${st.wins}연승` : ''}`,
        setup: (_k, t) => streakSetup(next.level, next.stage, { seed: next.seed, myTeam: t, out, cutin: opt.cutin }),
        quitText: '그만두면 연승전이 여기서 끝나요.',
        onEnd: async (e) => {
          if (e.how === 'quit') {
            await api.forfeit(next.run);
            await refresh();
            show('title');
            return;
          }
          const won = e.winner === 0;
          // 이 경기가 끝났을 때 탈락해 있던 내 선수: 빠진 채 시작한 선수 → 이번에 맞은 선수 (외야로 나간 첫 탈락 → 그 뒤 탈락한 순)
          const mine = e.m.p.filter((q) => q.team === 0);
          const hit = [
            ...mine.filter((q) => q.slot === 3 && q.i % 4 !== 3),
            ...mine.filter((q) => q.slot < 3 && q.st === 'out' && !out.includes(q.id)).sort((a, b) => b.outT - a.outT),
          ].map((q) => q.id);
          const outNow = [...out, ...hit.filter((c) => !out.includes(c))];
          const no = streakPop(e, { foe: foe.name, n: next.n, res: 'wait' });
          const res = await api.streakFinish(next.run, won, statsOf(e.ms, 0), outNow);
          if (res) {
            info = { ...info, siaCoins: res.siaCoins, streakBest: Math.max(info.streakBest, res.best), streakRank: res.streakRank ?? info.streakRank };
            noteUniforms(res.uniforms);
            if (res.next && !res.ended) st = { next: res.next, out: res.out, wins: res.wins };
          }
          if (popOpen(no)) streakPop(e, { foe: foe.name, n: next.n, res, go: res?.next && !res.ended ? runOne : undefined, stop: res?.next && !res.ended ? res.next.run : undefined });
          if (!res || res.ended) void refresh();
        },
      });
    };
    runOne();
  }
  /** 연승전 한 경기의 결과창 */
  function streakPop(e: SeriesEnd, c: { foe: string; n: number; res: StreakResult | null | 'wait'; go?: () => void; stop?: string }): number {
    const won = e.winner === 0;
    const r = c.res;
    const notes: string[] = [];
    let head = won ? `🔥 ${c.n}번째 경기 승리!` : e.winner === -1 ? '무승부 — 연승전 끝' : '😢 연승전 끝';
    if (r === 'wait') notes.push('<span>기록하는 중…</span>');
    else if (!r) notes.push('<span>기록을 보내지 못해 연승전이 여기서 끝났어요</span>');
    else {
      if (!r.recorded) notes.push(`<span>기록하지 않았어요 (${esc(REASON[r.reason ?? ''] ?? r.reason ?? '')}) — 연승전 끝</span>`);
      else if (r.won) head = `🔥 ${r.wins}연승!`;
      if (r.gotCoin) notes.push('<span class="tag">🪙 해피코인 +1</span>');
      if (r.newBest) notes.push(`<span class="tag">🏅 최고 기록 ${r.best}연승!</span>`);
      else notes.push(`<span>이번 ${r.wins}연승 · 최고 ${r.best}연승</span>`);
      if (r.streakRank) notes.push(`<span>연승전 랭킹 ${r.streakRank}위</span>`);
      if (r.next && !r.ended) {
        const f = LEAGUE[r.next.stage - 1];
        notes.push(`<span>다음 상대: ${f.emoji} ${esc(f.name)} (${LEVEL_NAME[r.next.level]})</span>`);
        notes.push(`<span>${r.out.length ? `빠진 채 시작: ${r.out.map((x) => esc(nameOf(x))).join(' · ')}` : '모두 뛸 수 있어요'}</span>`);
      }
    }
    const m = e.m;
    const mvp = mvpOf(m, 0);
    const mvpUrl = artUrl('mvp');
    const mvpMark = mvpUrl ? `<img class="mvpic" src="${mvpUrl}" alt="MVP"> ` : '⭐ ';
    const rows = m.p.filter((q) => q.team === 0).map((q) => `<tr class="${q === mvp ? 'mvp' : ''}"><td>${q === mvp ? mvpMark : ''}${playerDef(q.id).emoji} ${esc(nameOf(q.id))}${q.slot === 3 && q.i % 4 === 3 ? ' (외야)' : ''}</td><td>${q.stats.hits}</td><td>${q.stats.catches}</td><td>${q.stats.specials}</td><td>${q.slot < 3 && q.st === 'out' ? (q.outT > 5000 ? '쉬는 중' : '탈락') : q.slot === 3 ? (q.i % 4 !== 3 ? '탈락' : '-') : '살아남음'}</td></tr>`).join('');
    const cont = !!c.go;
    const no = pop(`<div class="res"><h2 class="${won ? 'win' : 'lose'}">${head}</h2>
      <p class="hint" data-nobrand>VS ${esc(c.foe)}</p>
      <table class="restab"><tr><th>선수</th><th>맞힘</th><th>받기</th><th>필살</th><th>상태</th></tr>${rows}</table>
      <div class="notes">${notes.join('')}</div>
      <div class="popbtns">${cont ? '<button class="btn primary" id="sNext" type="button">다음 경기 ▶</button><button class="btn" id="sStop" type="button">여기서 끝내기</button>' : `<button class="btn primary" id="sAgain" type="button"${r === 'wait' ? ' disabled' : ''}>다시 도전</button><button class="btn" id="sHome" type="button"${r === 'wait' ? ' disabled' : ''}>처음으로</button>`}</div></div>`);
    if (popFresh) resultFx(won);
    const on = (id: string, fn: () => void) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
    on('sNext', () => { if (view) return; enterLandscape(); closePop(); c.go?.(); });
    on('sStop', () => { closePop(); menuBgm(); if (c.stop) void api.forfeit(c.stop).then(() => refresh()); paintTitle(); show('title'); });
    on('sAgain', () => { closePop(); menuBgm(); openTeam({ kind: 'streak' }); });
    on('sHome', () => { closePop(); menuBgm(); paintTitle(); show('title'); });
    return no;
  }

  function startPractice() {
    const team = myTeam();
    const pool = [...ZODIAC_IDS].sort(() => Math.random() - 0.5).slice(0, 4);
    const seed = (Math.random() * 2 ** 31) >>> 0;
    playSeries({
      need: opt.psets === 'bo3' ? 2 : 1, team,
      setup: (k, t) => practiceSetup(opt.practice, pool, { seed: setSeed(seed, k), myTeam: t, cutin: opt.cutin }),
      colors: myColors(),
      quitText: '연습은 기록하지 않아요.',
      onEnd: (e) => {
        if (e.how === 'quit') { openTeam({ kind: 'practice' }); return; }
        resultPop(e, { kind: 'practice' });
      },
    });
  }

  function play(p: { setup: MatchSetup; arena?: boolean; boss?: boolean; quitText: string; set?: PlayOpts['set']; tag?: string; colors?: [string, string]; onEnd(e: EndInfo): void }) {
    view?.destroy();
    closePop();
    view = new MatchView({
      mode: 'solo', setup: p.setup, mySide: 0, arena: p.arena, boss: p.boss, sound, vibrate: opt.vibrate, quitText: p.quitText, set: p.set, tag: p.tag, colors: p.colors,
      // 처음 하는 사람 안내: 줍기 · 던지기 · 받기를 두 번씩 해 보면 이 기기에서는 다시 나오지 않는다
      coach: !load('siadodge:coach', false), onCoached: () => save('siadodge:coach', true),
      onEnd: (e) => {
        view = null;
        p.onEnd(e);
      },
    });
    if (ctx.local) (window as unknown as { __dodge: unknown }).__dodge = view;
  }

  /** 경기 하나 = 세트 need 개를 먼저 따기 (need 2 = 3판 2선승, 1 = 단판). 끝나면 결과 음악을 틀고 onEnd */
  type SeriesEnd = EndInfo & { ms: Match[]; sets: [number, number] | null };
  interface SeriesOpts {
    need: 1 | 2;
    team: string[];
    setup(k: number, team: string[]): MatchSetup;
    arena?: boolean;
    boss?: boolean;
    quitText: string;
    colors?: [string, string];
    /** 시계 아래 한 줄 (연승전: 몇 번째 경기) */
    tag?: string;
    onEnd(e: SeriesEnd): void;
  }
  function playSeries(p: SeriesOpts) {
    const score: [number, number] = [0, 0];
    const ms: Match[] = [];
    let lineup = [...p.team];
    let k = 0;
    const finish = (winner: 0 | 1 | -1, how: EndInfo['how'], m: Match) => {
      if (how === 'quit') menuBgm(); // 그만두기는 결과 음악 없이
      else sound?.playBgm('common', winner === 0 ? 'win' : 'lose');
      p.onEnd({ winner, how, m, ms, sets: p.need > 1 ? score : null });
    };
    const runSet = () => play({
      setup: p.setup(k, lineup), arena: p.arena, boss: p.boss, quitText: p.quitText, colors: p.colors, tag: p.tag,
      set: p.need > 1 ? { k, score: [score[0], score[1]], need: p.need } : undefined,
      onEnd: (e) => {
        ms.push(e.m);
        if (e.how !== 'normal') { finish(e.winner, e.how, e.m); return; }
        if (e.winner !== -1) score[e.winner]++;
        k++;
        const w = seriesWinner(score, k, p.need);
        if (w !== null) { finish(w, 'normal', e.m); return; }
        betweenSets({ k, score, last: e.winner, side: 0, team: lineup, names: e.m.names, onTeam: (t) => { lineup = t; }, onGo: runSet });
      },
    });
    runSet();
  }

  /**
   * 세트 사이 화면: 세트 점수 + 자리 바꾸기 (두 선수를 차례로 누르면 자리를 바꾼다 — 마지막 칸이 외야).
   * 혼자 하는 판은 [다음 세트] 를 누르면 시작, 대전은 seconds 초를 세고 부른 쪽이 시작한다 (버튼 없음).
   */
  interface Between { k: number; score: [number, number]; last: 0 | 1 | -1; side: 0 | 1; team: string[]; names: [string, string]; onTeam(t: string[]): void; onGo?(): void; seconds?: number }
  function betweenSets(b: Between): { stop(): void } {
    const team = [...b.team];
    let pick = -1;
    let left = b.seconds ?? 0;
    const me = b.side;
    const won = b.last === me;
    const waitText = () => `${b.k + 1}세트가 곧 시작돼요… ${left}`;
    const paint = () => {
      pop(`<div class="res"><h2 class="${won ? 'win' : b.last === -1 ? '' : 'lose'}">${b.k}세트 ${won ? '승리!' : b.last === -1 ? '무승부' : '패배'}</h2>
        <div class="setscore"><span data-nobrand>${esc(b.names[me])}</span><b>${b.score[me]} : ${b.score[1 - me]}</b><span data-nobrand>${esc(b.names[1 - me])}</span></div>
        <p class="hint">먼저 2세트를 따면 승리 · 두 선수를 차례로 누르면 자리 바꾸기</p>
        <div class="slots" id="imSlots">${team.map((c, i) => `<button class="slot ${i === pick ? 'sel' : ''}" type="button" data-s="${i}">${faceHtml(c, i === 3 ? '외야' : `내야${i + 1}`, i === 3 ? 'outf' : '')}</button>`).join('')}</div>
        <div class="popbtns">${b.onGo ? `<button class="btn primary" id="imGo" type="button">${b.k + 1}세트 시작 ▶</button>` : `<span class="hint" id="imWait">${waitText()}</span>`}</div></div>`);
      $('imSlots').onclick = (e) => {
        const el = (e.target as HTMLElement).closest<HTMLElement>('.slot');
        if (!el) return;
        const i = Number(el.dataset.s);
        if (pick < 0) pick = i;
        else {
          if (pick !== i) { [team[pick], team[i]] = [team[i], team[pick]]; b.onTeam([...team]); }
          pick = -1;
        }
        paint();
      };
      const go = document.getElementById('imGo');
      if (go) go.onclick = () => { enterLandscape(); closePop(); b.onGo?.(); };
    };
    paint();
    const timer = b.seconds ? setInterval(() => {
      left = Math.max(0, left - 1);
      const w = document.getElementById('imWait');
      if (w) w.textContent = waitText();
    }, 1000) : null;
    return { stop: () => { if (timer) clearInterval(timer); } };
  }

  const REASON: Record<string, string> = { rejected: '서버가 받지 않은 경기', 'bad stats': '기록이 이상해요', 'too old': '너무 오래된 경기', 'too fast': '너무 빨리 끝남', done: '이미 기록한 경기' };
  /** res 'wait' = 아직 서버 답을 기다리는 중 */
  type ResCtx = { kind: 'league'; level: Level; stage: number; res: FinishResult | null | 'wait' } | { kind: 'practice' } | { kind: 'pvp'; note: string };
  function resultPop(e: SeriesEnd, rc: ResCtx, side: 0 | 1 = 0): number {
    const m = e.m;
    const won = e.winner === side;
    const draw = e.winner === -1;
    // 세트제: 선수 기록은 세트를 모두 더해 보인다 (같은 선수 = 같은 id, 자리는 세트마다 바뀔 수 있다)
    if (e.ms.length > 1) {
      for (const q of m.p) {
        const tot = { hits: 0, catches: 0, specials: 0, outs: 0, thrown: 0 };
        for (const x of e.ms) for (const o of x.p) if (o.team === q.team && o.id === q.id) { tot.hits += o.stats.hits; tot.catches += o.stats.catches; tot.specials += o.stats.specials; tot.outs += o.stats.outs; tot.thrown += o.stats.thrown; }
        q.stats = tot;
      }
      e = { ...e, ms: [m] }; // 다시 그릴 때 또 더하지 않게
    }
    const mvp = mvpOf(m, side);
    // 결과 그림 (src/art): MVP 별 · 이겼을 때 트로피. 그림이 없으면 예전 이모지
    const mvpUrl = artUrl('mvp');
    const mvpMark = mvpUrl ? `<img class="mvpic" src="${mvpUrl}" alt="MVP"> ` : '⭐ ';
    const troUrl = artUrl('trophy');
    const tro = (emoji: string) => (troUrl ? `<img class="troic" src="${troUrl}" alt=""> ` : `${emoji} `);
    const rows = m.p.filter((q) => q.team === side).map((q) => `<tr class="${q === mvp ? 'mvp' : ''}"><td>${q === mvp ? mvpMark : ''}${playerDef(q.id).emoji} ${esc(nameOf(q.id))}${q.i % 4 === 3 ? (q.slot === 3 ? ' (외야)' : ' (외야→내야)') : q.slot === 3 ? ' (탈락→외야)' : ''}</td><td>${q.stats.hits}</td><td>${q.stats.catches}</td><td>${q.stats.specials}</td><td>${q.slot === 3 ? (q.i % 4 === 3 ? '-' : '탈락') : q.st === 'out' ? '탈락' : q.revived ? '되살아남' : '살아남음'}</td></tr>`).join('');
    const why = e.how === 'lost' ? '오래 자리를 비워서 진 것으로 처리됐어요' : e.how === 'oppQuit' ? '상대가 항복했어요' : e.how === 'left' ? '상대가 돌아오지 않았어요' : m.over?.why === 'time' ? '시간 끝! 남은 선수가 많은 쪽 승리' : m.over?.why === 'overtime' ? '연장전 한 방!' : m.over?.why === 'draw' ? '연장에서도 못 갈랐어요' : m.over?.why === 'ko' ? (won ? '상대 내야를 모두 맞혔어요!' : '우리 내야가 모두 탈락했어요') : '';
    const setLine = e.sets ? `세트 ${e.sets[side]} : ${e.sets[1 - side]}` : '';
    const notes: string[] = [];
    // 진 까닭을 모르면 다시 하지 않는다 — 리그 · 연습에서 지면 한 줄 요령 (받기를 한 번도 못 했으면 받기부터)
    const caught = m.p.some((q) => q.team === side && q.stats.catches > 0);
    const tip = rc.kind !== 'pvp' && !won && !draw && e.how === 'normal'
      ? caught ? '요령: 달리다 필살 걸음째에 던지면 필살슛! (걸음 수는 선수 정보에)' : '요령: 공이 닿기 직전에 [받기] — 받으면 우리 공!'
      : '';
    let next = '';
    let champ = false;
    if (rc.kind === 'league') {
      const r = rc.res;
      if (r === 'wait') notes.push('<span>기록하는 중…</span>');
      else if (!r) notes.push(`<span>기록을 못 보냈어요 · 다음에 다시 보낼게요${won && rc.stage < 8 ? ' (보내지면 다음 팀이 열려요)' : ''}</span>`);
      else if (!r.recorded) notes.push(`<span>기록하지 않았어요 (${esc(REASON[r.reason ?? ''] ?? r.reason ?? '')})</span>`);
      else {
        if (r.gotCoin) notes.push('<span class="tag">🪙 해피코인 +1</span>');
        if (r.newUnlock) notes.push(`<span class="tag">🎉 새 선수: ${esc(nameOf(r.newUnlock))}</span>`);
        if (r.champion) notes.push(`<span class="tag">👑 ${LEVEL_NAME[rc.level]} 우승!</span>`);
        if (r.leagueRank) notes.push(`<span>리그 랭킹 ${r.leagueRank}위</span>`);
      }
      // 다음 팀 · 우승은 서버가 기록한 승리일 때만
      if (r && r !== 'wait' && r.recorded && won && rc.stage < 8) next = `<button class="btn primary" id="rNext">다음 팀 ▶</button>`;
      champ = !!(r && r !== 'wait' && r.champion);
    } else if (rc.kind === 'pvp') notes.push(`<span>${esc(rc.note)}</span>`);
    else notes.push('<span>연습은 기록하지 않아요</span>');
    // 이긴 리그 판은 기록 답을 기다리는 동안 다시하기를 잠근다 (방금 이긴 팀과 바로 다시 붙지 않게) — 답이 오면 다시 그려져 풀린다
    const hold = rc.kind === 'league' && rc.res === 'wait' && won;
    const no = pop(`<div class="res"><h2 class="${won ? 'win' : draw ? '' : 'lose'}">${champ ? `${tro('👑')}리그 우승!` : won ? `${tro('🎉')}이겼어요!` : draw ? '무승부' : '😢 졌어요'}</h2>
      <p class="hint">${esc([setLine, e.sets && e.how === 'normal' ? '' : why].filter(Boolean).join(' · ') || why)}</p>${tip ? `<p class="hint tip">${esc(tip)}</p>` : ''}
      <table class="restab"><tr><th>선수</th><th>맞힘</th><th>받기</th><th>필살</th><th>상태</th></tr>${rows}</table>
      <div class="notes">${notes.join('')}</div>
      <div class="popbtns">${next}<button class="btn ${next || hold ? '' : 'primary'}" id="rAgain"${hold ? ' disabled' : ''}>${rc.kind === 'pvp' ? '방으로' : '다시 하기'}</button>${rc.kind !== 'pvp' && !next ? '<button class="btn" id="rTeam">팀 바꾸기</button>' : ''}<button class="btn" id="rHome">처음으로</button></div></div>`);
    // 새로 뜬 결과 창(또는 방금 우승이 확인된 창)만 축하한다 — 기록 답이 와서 다시 그릴 때는 조용히
    if (popFresh || champ) resultFx(won || champ);
    const nx = document.getElementById('rNext');
    if (nx && rc.kind === 'league') nx.onclick = () => { closePop(); menuBgm(); openTeam({ kind: 'league', level: rc.level, stage: rc.stage + 1 }); };
    // 다시하기 = 같은 팀으로 바로 한 판 더 (한 번 누르기). 팀을 바꾸려면 [팀 바꾸기]
    $('rAgain').onclick = async () => {
      if (rc.kind === 'pvp') { closePop(); menuBgm(); show('pvp'); paintRoom(); return; }
      if (starting || view || hold) return;
      enterLandscape();
      closePop();
      if (rc.kind === 'practice') { startPractice(); return; }
      starting = true;
      try { await startLeague(rc.level, rc.stage); } finally { starting = false; }
      if (!view) { menuBgm(); openTeam({ kind: 'league', level: rc.level, stage: rc.stage }); } // 시작하지 못했으면 (서버 오류) 팀 화면으로
    };
    const tm = document.getElementById('rTeam');
    if (tm && rc.kind !== 'pvp') tm.onclick = () => {
      closePop();
      menuBgm();
      if (rc.kind === 'league') openTeam({ kind: 'league', level: rc.level, stage: rc.stage });
      else openTeam({ kind: 'practice' });
    };
    $('rHome').onclick = () => {
      closePop();
      if (rc.kind === 'pvp') void leaveRoom();
      menuBgm();
      paintTitle();
      show('title');
    };
    return no;
  }

  // ---------------------------------------------------------------- 1:1 대전

  let list: RoomList | null = null;
  let room: Room | null = null;
  async function openPvp(code?: string) {
    show('pvp');
    $('pvRating').textContent = `⚔️ ${info.rating}점 · ${info.pvpWins}승 ${info.pvpLosses}패${info.pvpRank ? ` · ${info.pvpRank}위` : ''}`;
    $('pvList').classList.remove('hidden');
    $('pvRoom').classList.add('hidden');
    if (!list) {
      list = new RoomList(ctx.local, ctx.me);
      list.onChange(paintRooms);
      void list.join();
    }
    paintRooms();
    if (code) await joinRoom(code, '');
  }
  function paintRooms() {
    if (!list) return;
    const el = $('pvRooms');
    if (list.status === 'connecting') { el.innerHTML = '<p class="empty">방 목록을 불러오는 중…</p>'; return; }
    if (list.status === 'error') { el.innerHTML = '<p class="empty">연결하지 못했어요. 다시 들어와 주세요</p>'; return; }
    if (!list.rooms.length) { el.innerHTML = '<p class="empty">아직 방이 없어요. 방을 만들어 친구를 불러 보세요!</p>'; return; }
    el.innerHTML = list.rooms.map((r) => `<button class="room ${r.open ? '' : 'busy'}" type="button" data-code="${r.code}" ${r.open ? '' : 'disabled'} data-nobrand><b>${esc(r.title)}</b><small>${esc(r.host)} · ${r.busy ? '경기 중' : `${r.count}/2`}</small></button>`).join('');
  }
  $('pvRooms').onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('.room');
    if (b && !b.hasAttribute('disabled')) void joinRoom(b.dataset.code!, '');
  };
  /** 빠른 대전: 점수가 비슷한 사람과 짝이 되면 그 방으로 들어가 바로 준비. 60초 동안 못 찾으면 연습을 권한다 */
  let quick: QuickSearch | null = null;
  let quickT: ReturnType<typeof setInterval> | null = null;
  async function stopQuick() {
    if (quickT) clearInterval(quickT);
    quickT = null;
    const q = quick;
    quick = null;
    await q?.stop();
  }
  function startQuick() {
    if (quick || view) return;
    enterLandscape();
    const t0 = Date.now();
    let count = 1;
    let asked = false;
    const paint = () => {
      const sec = Math.floor((Date.now() - t0) / 1000);
      const late = sec >= 60;
      if (late && !asked) asked = true;
      const no = pop(`<h2>⚡ 빠른 대전</h2>
        <p class="hint" id="qState">${late ? '지금은 대전할 사람이 없나 봐요. 계속 기다리거나 연습을 해 볼까요?' : `점수가 비슷한 상대를 찾는 중… ${sec}초`}</p>
        <p class="hint">찾는 사람 ${count}명 · 내 점수 ${info.rating}점 · 3판 2선승${sec >= 30 && !late ? ' · 점수 범위를 넓혔어요' : ''}</p>
        <div class="popbtns">${late ? '<button class="btn primary" id="qPractice" type="button">🎯 연습하기</button>' : ''}<button class="btn" id="qCancel" type="button">${late ? '계속 기다리기' : '그만 찾기'}</button>${late ? '<button class="btn" id="qStop" type="button">그만 찾기</button>' : ''}</div>`);
      void no;
      const on = (id: string, fn: () => void) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
      on('qCancel', () => { if (late) { asked = true; waitMore = true; paint(); } else { closePop(); void stopQuick(); } });
      on('qStop', () => { closePop(); void stopQuick(); });
      on('qPractice', () => { closePop(); void stopQuick().then(async () => { await list?.leave(); list = null; openTeam({ kind: 'practice' }); }); });
    };
    let waitMore = false;
    const q = new QuickSearch(ctx.local, { id: ctx.me.id, name: ctx.me.name, rating: info.rating }, (_opp, code) => {
      if (quick !== q) return;
      void stopQuick();
      closePop();
      toast('상대를 찾았어요!');
      void joinRoom(code, '').then(() => { if (room?.code === code) room.update({ ready: true, team: myTeam(), uniform: info.uniform }); });
    }, (n) => { count = Math.max(1, n); });
    quick = q;
    paint();
    // 1초마다 다시 그린다 (60초 뒤 [계속 기다리기] 를 누른 뒤에는 글만 그대로)
    quickT = setInterval(() => {
      if (quick !== q) return;
      if (waitMore) { const el = document.getElementById('qState'); if (el) el.textContent = `상대를 기다리는 중… ${Math.floor((Date.now() - t0) / 1000)}초 (찾는 사람 ${count}명)`; return; }
      if (Date.now() - t0 >= 60_000 && asked) return; // 권하는 창은 한 번만 그린다
      paint();
    }, 1000);
    q.start().catch(() => { if (quick === q) { closePop(); void stopQuick(); toast('연결하지 못했어요'); } });
  }
  $('pvQuick').onclick = () => startQuick();
  $('pvCreate').onclick = () => void joinRoom(newRoomCode(), ($('pvTitle') as HTMLInputElement).value);
  $('pvJoin').onclick = () => {
    const c = cleanRoomCode(($('pvCode') as HTMLInputElement).value);
    if (!validRoomCode(c)) { toast('방 코드를 확인해 주세요'); return; }
    void joinRoom(c, '');
  };
  $('pvBack').onclick = async () => {
    await stopQuick();
    await leaveRoom();
    await list?.leave();
    list = null;
    paintTitle();
    show('title');
  };

  let offs: (() => void)[] = [];
  async function joinRoom(code: string, title: string) {
    await leaveRoom();
    const r = new Room(ctx.local, code, ctx.me, myTeam(), info.uniform);
    r.title = title.trim().slice(0, 16);
    room = r;
    $('pvList').classList.add('hidden');
    $('pvRoom').classList.remove('hidden');
    $('rmNote').textContent = '방에 들어가는 중…';
    $('rmCards').innerHTML = '';
    try {
      await r.join();
    } catch {
      toast('방에 들어가지 못했어요');
      await leaveRoom();
      return;
    }
    if (room !== r) return;
    history.replaceState(null, '', `?room=${code}${ctx.local ? '&local=1' : ''}`);
    offs.push(r.onChange(() => { paintRoom(); syncList(); }));
    offs.push(r.onStart((s) => startPvp(r, s)));
    paintRoom();
    syncList();
  }
  function syncList() {
    if (!room) { list?.setRoom(null); return; }
    const host = room.players[0];
    list?.setRoom({ code: room.code, title: room.isHost ? room.title : '', at: host?.id === ctx.me.id ? room.meta.at : (host?.at ?? room.meta.at), busy: room.meta.busy });
  }
  async function leaveRoom() {
    offs.forEach((f) => f());
    offs = [];
    const r = room;
    room = null;
    list?.setRoom(null);
    if (location.search.includes('room=')) history.replaceState(null, '', ctx.local ? '?local=1' : location.pathname);
    $('pvList').classList.remove('hidden');
    $('pvRoom').classList.add('hidden');
    await r?.leave();
  }
  function paintRoom() {
    const r = room;
    if (!r) return;
    if (r.full) {
      $('rmCards').innerHTML = '';
      $('rmNote').textContent = '방이 가득 찼어요. 다른 방을 골라 주세요';
      return;
    }
    const ps = r.players;
    const card = (p: (typeof ps)[number] | undefined, i: number) => (p
      ? `<div class="panel pcard"><h3 data-nobrand><i class="unidot" style="--uni:${uniformOf(p.uniform).color}"></i>${i === 0 ? '👑 ' : ''}${esc(p.name)}${p.id === ctx.me.id ? ' (나)' : ''}</h3><div class="faces">${(p.team ?? []).map((c, k) => faceHtml(c, k === 3 ? '외' : '', k === 3 ? 'outf' : '')).join('')}</div><span class="state ${p.ready ? 'ok' : ''}">${p.busy ? '경기 중' : p.ready ? '준비 완료' : '준비 중…'}</span></div>`
      : '<div class="panel pcard empty">상대를 기다리는 중…<br/>🔗 초대 링크를 보내 보세요</div>');
    $('rmCards').innerHTML = `${card(ps[0], 0)}<span class="vsmark">VS</span>${card(ps[1], 1)}`;
    $('rmReady').textContent = reporting ? '결과 보내는 중…' : r.meta.ready ? '준비 취소' : '준비';
    $('rmReady').toggleAttribute('disabled', reporting);
    $('rmNote').textContent = r.otherVersion
      ? '두 기기의 게임 판이 달라요. 둘 다 새로고침한 뒤 다시 들어와 주세요'
      : `방 코드 ${r.code} · 둘 다 [준비]를 누르면 시작해요`;
  }
  /** 대전 결과를 서버에 보내는 중 — 그동안 [준비]를 못 누른다 (새 경기 위에 지난 결과창이 뜨지 않게) */
  let reporting = false;
  $('rmReady').onclick = () => {
    if (!room || reporting || view) return;
    enterLandscape();
    room.update({ ready: !room.meta.ready, team: myTeam(), uniform: info.uniform });
  };
  $('rmTeam').onclick = () => openTeam({ kind: 'pvp' });
  $('rmLeave').onclick = () => void leaveRoom();
  $('rmLink').onclick = async () => {
    if (!room) return;
    const url = new URL(location.href);
    url.search = `?room=${room.code}`;
    try { await navigator.clipboard.writeText(url.href); toast('초대 링크를 복사했어요'); } catch { toast(`복사하지 못했어요 · 방 코드 ${room.code} 를 알려 주세요`); }
  };

  /** 세트 사이 쉬는 시간 (대전, 초) · 손님이 다음 세트 알림을 기다리는 한도 (초) */
  const SET_BREAK = 10;
  const SET_GIVEUP = 45;
  function startPvp(r: Room, s: StartMsg) {
    if (room !== r || view) return;
    const side: 0 | 1 = s.host.id === ctx.me.id ? 0 : 1;
    r.update({ busy: true, ready: false });
    let closed = false; // 게임이 닫혀 있으면 서버가 이 경기를 기록하지 않는다
    if (!ctx.local) void api.pvpBegin(r.code, s.n, s.host.id, s.guest.id).then((b) => { closed = b === 'closed'; });
    syncList();
    closePop();
    // 3판 2선승: 세트마다 씨앗은 첫 씨앗에서 셈하고, 자리(팀 순서)는 세트 사이에 저마다 바꿀 수 있다
    const need = 2;
    const score: [number, number] = [0, 0];
    const ms: Match[] = [];
    const teams: [string[], string[]] = [[...s.host.team], [...s.guest.team]];
    const colors = pvpColors(s.host.uniform, s.guest.uniform, side);
    let k = 0;
    let over = false;
    /** 상대가 보낸 팀 순서: 처음 팀과 같은 선수들일 때만 받는다 */
    const sameTeam = (t: unknown, base: string[]): t is string[] => Array.isArray(t) && t.length === 4 && base.every((c) => t.includes(c)) && new Set(t).size === 4;
    const runSet = () => {
      if (room !== r || over) return;
      closePop();
      const setup = pvpSetup(setSeed(s.seed, k), { team: teams[0], name: s.host.name }, { team: teams[1], name: s.guest.name }, opt.cutin);
      view = new MatchView({
        mode: side === 0 ? 'host' : 'guest', setup, mySide: side, sound, vibrate: opt.vibrate, quitText: '',
        hideCut: side === 1 && opt.cutin === 'off', colors,
        set: { k, score: [score[0], score[1]], need },
        net: { send: (msg) => r.send(msg), onMsg: (cb) => r.onMsg(cb) },
        onEnd: (e) => {
          view = null;
          ms.push(e.m);
          if (e.how !== 'normal') { void finish(e.winner, e.how, e.m); return; }
          if (e.winner !== -1) score[e.winner]++;
          k++;
          const w = seriesWinner(score, k, need);
          if (w !== null) { void finish(w, 'normal', e.m); return; }
          between(e.m);
        },
      });
      if (ctx.local) (window as unknown as { __dodge: unknown }).__dodge = view;
    };
    /** 세트 사이: 10초 쉬며 자리 바꾸기 → 방장이 다음 세트를 알리고 둘 다 시작 */
    const between = (last: Match) => {
      show('pvp');
      let done = false;
      const go = () => {
        if (done) return;
        done = true;
        ui.stop();
        off();
        clearTimeout(t1);
        runSet();
      };
      const ui = betweenSets({
        k, score, last: last.over?.winner ?? -1, side, team: teams[side], names: last.names, seconds: SET_BREAK,
        onTeam: (t) => { teams[side] = t; r.send({ t: 'lineup', n: s.n, k, team: t }); },
      });
      const off = r.onMsg((msg) => {
        if (done || msg.n !== s.n) return;
        if (msg.t === 'lineup' && msg.k === k && sameTeam(msg.team, teams[1 - side])) teams[1 - side] = [...msg.team];
        else if (msg.t === 'quit') { done = true; ui.stop(); off(); clearTimeout(t1); void finish(side, 'oppQuit', last); }
        else if (msg.t === 'next' && side === 1 && msg.k === k) {
          if (sameTeam(msg.a, teams[0])) teams[0] = [...msg.a];
          if (sameTeam(msg.b, teams[1])) teams[1] = [...msg.b];
          go();
        }
      });
      const t1 = setTimeout(() => {
        if (done) return;
        if (side === 0) {
          // 방장: 다음 세트 알림을 세 번 보내고 시작 (하나를 놓쳐도 시작 — 손님이 없으면 경기 화면의 30초 규칙으로 끝난다)
          const msg = { t: 'next', n: s.n, k, a: teams[0], b: teams[1] };
          for (const ms2 of [0, 300, 900]) setTimeout(() => r.send(msg), ms2);
          go();
        } else {
          // 손님: 방장이 끝내 다음 세트를 알리지 않으면 남은 사람의 승리
          done = true; ui.stop(); off();
          void finish(side, 'left', last);
        }
      }, (side === 0 ? SET_BREAK : SET_GIVEUP) * 1000);
    };
    const finish = async (win: 0 | 1 | -1, how: EndInfo['how'], m: Match) => {
      if (over) return;
      over = true;
      const e: SeriesEnd = { winner: win, how, m, ms, sets: [score[0], score[1]] };
      const won = e.winner === side;
      sound?.playBgm('common', won ? 'win' : 'lose');
      r.update({ busy: false, ready: false });
      syncList();
      const meId = ctx.me.id;
      const otherId = side === 0 ? s.guest.id : s.host.id;
      const winner = e.winner === -1 ? null : e.winner === 0 ? s.host.id : s.guest.id;
      const stats = statsOf(ms, side, e.sets);
      show('pvp');
      // 결과창은 바로, 서버 답은 오면 노트만 채운다
      if (ctx.local) { paintRoom(); resultPop(e, { kind: 'pvp', note: '테스트 모드라 기록하지 않아요' }, side); return; }
      if (!winner) { paintRoom(); resultPop(e, { kind: 'pvp', note: '무승부는 기록하지 않아요' }, side); return; }
      // 오래 자리를 비워 진 경기는 보고하지 않는다 — 상대 기기가 'left' 로 보고한다
      if (e.how === 'lost') { paintRoom(); resultPop(e, { kind: 'pvp', note: '결과는 상대 기기의 보고로 기록돼요' }, side); return; }
      reporting = true;
      paintRoom();
      const no = resultPop(e, { kind: 'pvp', note: '결과를 보내는 중…' }, side);
      let note = '';
      try {
        const reason = e.how === 'quit' ? 'forfeit' : e.how === 'left' ? 'left' : 'normal';
        const w = e.how === 'quit' ? otherId : e.how === 'left' || e.how === 'oppQuit' ? meId : winner;
        // 답이 아예 안 오면 [준비] 가 계속 잠기므로 20초까지만 기다린다 (보고는 뒤에서 계속 간다)
        const res = await Promise.race([api.pvpReport({ room: r.code, match: s.n, host: s.host.id, guest: s.guest.id, winner: w, reason, score: stats as unknown as Record<string, number>, team: side === 0 ? s.host.team : s.guest.team }), new Promise<null>((ok) => setTimeout(() => ok(null), 20_000))]);
        if (!res) note = '결과를 보내지 못했어요';
        else if (res.status === 'done') note = `대전 점수 ${res.rating}점 (${res.delta >= 0 ? '+' : ''}${res.delta}) · ${res.wins}승 ${res.losses}패`;
        else if (res.status === 'void') note = '두 기기의 결과가 달라서 기록하지 않았어요';
        else if (closed) note = '게임이 닫혀 있어 기록하지 않아요';
        else {
          note = '상대 결과를 기다리는 중 — 2분쯤 뒤 반영돼요';
          // 상대가 보고 없이 나간 경기는 첫 보고 120초 뒤에 정리된다 — 그때 한 번 정리를 부르고 점수를 다시 읽는다
          setTimeout(() => void api.pvpSettle().then(() => refresh()), 125_000);
        }
      } catch { note = '결과를 보내지 못했어요'; }
      reporting = false;
      paintRoom();
      void refresh();
      if (popOpen(no)) $('pop').querySelector('.notes')!.innerHTML = `<span>${esc(note)}</span>`;
    };
    runSet();
  }

  // ---------------------------------------------------------------- 시작

  paintTitle();
  show('title');
  const q = new URLSearchParams(location.search);
  const code = cleanRoomCode(q.get('room'));
  if (validRoomCode(code)) void openPvp(code);
  window.addEventListener('pagehide', () => { void quick?.stop(); void room?.leave(); void list?.leave(); });
  void unlockedByWins;
}
