/**
 * 판 화면: 고정 20틱/초 시뮬(stepSim)을 돌리고 (그리기는 보간), 덱 6장 · 기운 단지 · 천둥 북 · 카메라 · 미니맵 · 소리.
 *   solo — 혼자하기 (내 입력만 기록 → siege-finish), 1배/2배 · 멈춤
 *   ai   — AI 연습 (SiegeAi 1편, 서버 기록 없음), 1배/2배 · 멈춤
 *   pvp  — 1:1 락스텝 (net/lockstep.ts): 배속 · 멈춤 없음, 항복 · 이모티콘, 상대가 30초 조용하면 상대 항복
 *   replay — 다시 보기: 설정 + 입력 목록을 그대로 다시 돌린다 (입력 없음). 1배 · 2배 · 4배, 멈춤, 나가기
 * 혼자하기의 special = 오늘의 도전(daily) · 무한 방어(endless): 같은 화면, 시계 · 상대 성 표시만 다르다.
 * 성 필살기(천둥 북 · 얼음 종 · 보급 나팔)는 sim.skill[내 편] 을 보고 단추 그림 · 이름을 바꾼다. 금지된 카드(밴)는 '금지' 표시.
 */
import {
  END_TICKS, HERO, MATCH_TICKS, SKILLS, SiegeAi, createSim, drumReady, energyMax, energyOf, groupInputs, hashState, jarCost, resultOf, stepSim, summonBlock,
  type AiLevel, type Input, type InputKind, type MatchConfig, type Side, type SiegeResult, type Sim, type SimEvent, type SkillId,
} from '../rules.ts';
import { HASH_EVERY, Lockstep, type HashMsg, type LsMsg } from '../net/lockstep.ts';
import type { NetMsg } from '../net/channel.ts';
import type { SoundModule } from '../net/world.ts';
import { artUrl, faceUrl } from '../assets.ts';
import { clock } from '../progress.ts';
import { FieldView, drawMinimap } from './draw.ts';
import { $, confirmPop, toast } from './dom.ts';
import { Coach } from './coach.ts';

export interface PvpLink {
  send(msg: NetMsg): void;
  on(cb: (msg: NetMsg) => void): () => void;
  /** 상대가 방(presence)에 있는가 */
  peerHere(): boolean;
  /** 내 기기가 연결돼 있는가 (없으면 연결된 것으로 본다) */
  online?(): boolean;
}

export type BattleMode =
  | { kind: 'solo'; stage: string; region: number; boss: boolean; special?: 'daily' | 'endless'; /** 오늘의 도전: 그날 규칙 이름 (화면 표시만) */ label?: string }
  | { kind: 'ai'; level: AiLevel }
  | { kind: 'pvp'; me: Side; match: string; link: PvpLink; names: [string, string] }
  /** 다시 보기: me = 보는 편 (그 편이 왼쪽), yokai = 상대가 요괴 성 (혼자하기 판) */
  | { kind: 'replay'; me: Side; names: [string, string]; inputs: Input[]; yokai: boolean };

export interface BattleEnd {
  result: SiegeResult;
  /** 기록할 입력 (solo = 0편만, ai · pvp = 두 쪽) */
  inputs: Input[];
  /** 해시가 어긋나 무효 */
  void?: boolean;
  /** 판 도중 나감 (AI 연습 그만두기 · 다시 보기 나가기) */
  left?: boolean;
}

export interface BattleOpts {
  cfg: MatchConfig;
  mode: BattleMode;
  bg: string;
  snd: () => SoundModule | null;
  bgm: (scene: string) => void;
}

export const EMOTES = ['👋', '👍', '😆', '😮', '😭', '🔥'];
const TICK_MS = 50;
const PEER_TIMEOUT_MS = 30_000;

/** 기운 단지 · 천둥 북 · 카드 틀은 코드 그림 (SVG, ASSETS.md) */
export const JAR_SVG = `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M16 6h16v5l5 5c4 5 5 11 4 17-1 7-7 11-17 11S8 40 7 33c-1-6 0-12 4-17l5-5z" fill="#F7C1A8" stroke="#2A1A10" stroke-width="3" stroke-linejoin="round"/><path d="M14 6h20" stroke="#2A1A10" stroke-width="4" stroke-linecap="round"/><path d="M10 26c8 4 20 4 28 0" stroke="#F0A500" stroke-width="4" fill="none"/><circle cx="24" cy="33" r="5" fill="#FFE066" stroke="#2A1A10" stroke-width="2.5"/></svg>`;
export const DRUM_SVG = `<svg viewBox="0 0 48 48" aria-hidden="true"><ellipse cx="24" cy="14" rx="17" ry="7" fill="#FFF8E8" stroke="#2A1A10" stroke-width="3"/><path d="M7 14v18c0 4 8 8 17 8s17-4 17-8V14" fill="#E86A5A" stroke="#2A1A10" stroke-width="3" stroke-linejoin="round"/><path d="M12 20l6 14M24 22v15M36 20l-6 14" stroke="#FFD34D" stroke-width="3"/><path d="M30 3l-5 8h5l-4 8" stroke="#FFD34D" stroke-width="3" fill="none" stroke-linejoin="round"/></svg>`;

/** 얼음 종 · 보급 나팔 단추 그림 (코드 그림, ASSETS.md) */
export const BELL_SVG = `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 5c-9 0-14 7-14 16v9l-4 6h36l-4-6v-9c0-9-5-16-14-16z" fill="#CDEBFF" stroke="#2A1A10" stroke-width="3" stroke-linejoin="round"/><path d="M12 30h24" stroke="#4AA8FF" stroke-width="3"/><circle cx="24" cy="41" r="4" fill="#9FD6FF" stroke="#2A1A10" stroke-width="2.5"/><path d="M24 12v10M19.5 14.5l9 5M28.5 14.5l-9 5" stroke="#FFFFFF" stroke-width="2.5" stroke-linecap="round"/><path d="M21 4h6" stroke="#2A1A10" stroke-width="4" stroke-linecap="round"/></svg>`;
export const HORN_SVG = `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M5 20l22-5 12-9v36l-12-9-22-5z" fill="#FFD34D" stroke="#2A1A10" stroke-width="3" stroke-linejoin="round"/><path d="M27 15v18" stroke="#F0A500" stroke-width="3"/><rect x="3" y="19" width="6" height="10" rx="2" fill="#E86A5A" stroke="#2A1A10" stroke-width="2.5"/><path d="M12 29l3 11h6l-2-9" fill="#FFF8E8" stroke="#2A1A10" stroke-width="2.5" stroke-linejoin="round"/><path d="M43 17c2 4 2 10 0 14" stroke="#2A1A10" stroke-width="2.5" fill="none" stroke-linecap="round"/></svg>`;
const SKILL_SVG: Record<SkillId, string> = { drum: '', bell: BELL_SVG, horn: HORN_SVG };

export function runBattle(o: BattleOpts): Promise<BattleEnd> {
  return new Promise((resolve) => {
    const { cfg, mode } = o;
    const me: Side = mode.kind === 'pvp' || mode.kind === 'replay' ? mode.me : 0;
    const sim: Sim = createSim(cfg);
    /** 다시 보기: 틱 → 그 틱의 입력 */
    const rep = mode.kind === 'replay' ? groupInputs(mode.inputs) : null;
    const yokai = mode.kind === 'solo' || (mode.kind === 'replay' && mode.yokai);
    const endless = !!sim.endless;
    const skill: SkillId = sim.skill[me];
    const skillName = SKILLS[skill].name;
    const view = new FieldView($('field') as HTMLCanvasElement);
    view.mirror = me === 1;
    view.bg = o.bg;
    view.sides = { castle: ['zodiac', yokai ? 'yokai' : 'zodiac'] };
    const mini = $('minimap') as HTMLCanvasElement;
    const root = $('battle');
    root.classList.remove('hidden');
    document.body.classList.add('in-game');
    root.dataset.mode = mode.kind;
    const measure = () => {
      view.hudBottom = Math.max(0, innerHeight - $('cards').getBoundingClientRect().top + 4);
      view.resize();
    };
    measure();
    view.camX = -40;
    view.clampCam();

    const ai = mode.kind === 'ai' ? new SiegeAi(1, mode.level, cfg.seed) : null;
    const ls = mode.kind === 'pvp' ? new Lockstep(me, mode.match) : null;
    const log: Input[] = [];
    const queue: { kind: InputKind; arg?: number }[] = [];
    let speed = 1;
    let paused = false;
    let ended = false;
    let disposed = false;
    let acc = 0;
    let last = performance.now();
    let stallMs = 0;
    let stallWindow = 0;
    let stalledSince = 0;
    let lastSend = 0;
    let bossBgm = false;
    let lastHitSnd = 0;
    let muteEmo = false;
    let lastEmo = 0;
    let peerGone = false;
    /** 화면을 가린 때 · 내 연결이 끊긴 때 (ms, 아니면 0) */
    let hiddenSince = 0;
    let offlineSince = 0;
    /** 자리를 비우기 시작할 때 상대가 확정해 둔 틱 · 내 틱: 비운 사이 상대가 나아갔을 때만 내가 진 것으로 친다 */
    let hiddenH = 0;
    let offlineH = 0;
    let offlineTick = 0;
    const cleanups: (() => void)[] = [];
    // 처음 하는 사람 말풍선 (혼자하기 · AI 연습만)
    const coach = new Coach(mode.kind === 'solo' || mode.kind === 'ai');
    const startAt = performance.now();
    // 카메라: 손대지 않으면 내 맨 앞 영웅(또는 다가오는 요괴)을 따라간다 — 끌기 · 미니맵 · 키 뒤 6초는 손으로
    let manualCamUntil = 0;
    const holdCam = () => (manualCamUntil = performance.now() + 6000);

    // ---------- HUD ----------
    // 오늘의 도전의 '정해진 덱'은 판이 덱을 바꾼다 → 판의 덱을 보인다
    const deck = sim.decks[me];
    const banned = sim.bans[me];
    const cards = $('cards');
    cards.innerHTML = deck
      .map((id, i) => {
        const h = HERO[id];
        return `<button class="card${i === banned ? ' banned' : ''}" type="button" data-slot="${i}" aria-label="${h.name} 소환 (기운 ${h.cost})${i === banned ? ' — 이번 판 금지' : ''}">
          <img src="${faceUrl(id)}" alt="" draggable="false" /><b class="cost">${h.cost}</b><span class="nm">${h.name}</span><i class="key">${i + 1}</i><span class="sweep"></span><em class="why"></em></button>`;
      })
      .join('');
    const cardEls = [...cards.querySelectorAll<HTMLButtonElement>('.card')];
    // 단지(5단계) · 북 아이콘: 그림, 못 읽으면 예전 SVG
    const icoArt = (el: Element, name: string, svg: string) => {
      const url = artUrl(name);
      if (!url) return void (el.innerHTML = svg);
      const im = new Image();
      im.alt = '';
      im.draggable = false;
      im.onerror = () => (el.innerHTML = svg);
      im.src = url;
      el.replaceChildren(im);
    };
    const jarIco = $('jarBtn').querySelector('.ico')!;
    let jarShown = -1;
    const showJar = (lv: number) => {
      if (lv === jarShown) return;
      jarShown = lv;
      icoArt(jarIco, `jar-${Math.min(5, Math.max(1, lv))}`, JAR_SVG);
    };
    showJar(1);
    if (skill === 'drum') icoArt($('drumBtn').querySelector('.ico')!, 'drum', DRUM_SVG);
    else $('drumBtn').querySelector('.ico')!.innerHTML = SKILL_SVG[skill];
    $('drumBtn').querySelector('b')!.textContent = skillName;
    $('drumBtn').setAttribute('aria-label', `${skillName} (Space)`);
    $('drumBtn').dataset.skill = skill;
    const names: [string, string] = mode.kind === 'pvp' || mode.kind === 'replay' ? mode.names
      : ['내 성', mode.kind === 'solo' ? '요괴 성' : `AI ${({ easy: '쉬움', normal: '보통', hard: '어려움' } as const)[mode.level]}`];
    const leftName = names[me];
    const rightName = names[(1 - me) as Side];
    $('hpLName').textContent = leftName;
    $('hpRName').textContent = rightName;
    $('hpR').classList.toggle('yokai', yokai);
    $('repTag').classList.toggle('hidden', !rep);
    // 오늘의 도전: 그날 규칙을 시계 옆에 계속 보인다
    const dayLabel = mode.kind === 'solo' && mode.special === 'daily' ? mode.label ?? '' : '';
    $('modeTag').textContent = dayLabel;
    $('modeTag').classList.toggle('hidden', !dayLabel);
    $('repExit').classList.toggle('hidden', !rep);
    $('pauseBtn').textContent = '⏸';
    const showSpeed = mode.kind !== 'pvp';
    $('pauseBtn').classList.toggle('hidden', !showSpeed);
    $('speedBtn').classList.toggle('hidden', !showSpeed);
    $('surrBtn').classList.toggle('hidden', mode.kind !== 'pvp');
    $('emoBar').classList.toggle('hidden', mode.kind !== 'pvp');
    $('speedBtn').textContent = '1×';
    $('waitNote').classList.add('hidden');
    $('bossBar').classList.add('hidden');
    $('emoL').textContent = '';
    $('emoR').textContent = '';
    if (mode.kind === 'pvp') {
      $('emoBar').innerHTML =
        EMOTES.map((e, i) => `<button class="emo" type="button" data-emo="${i}">${e}</button>`).join('') +
        `<button class="emo mute" type="button" id="emoMute" aria-label="상대 이모티콘 끄기">🔔</button>`;
    }
    const cache: Record<string, string> = {};
    const setText = (id: string, v: string) => {
      if (cache[id] !== v) {
        cache[id] = v;
        $(id).textContent = v;
      }
    };
    const setCls = (el: Element, cls: string, on: boolean) => el.classList.toggle(cls, on);

    const sfx = (name: string, opts?: { volume?: number; rate?: number }) => {
      try {
        o.snd()?.play(name, opts);
      } catch { /* 소리 없어도 계속 */ }
    };

    function banner(text: string, cls = '', ms = 1400) {
      const b = $('banner');
      b.textContent = text;
      b.className = `banner on ${cls}`;
      clearTimeout((banner as unknown as { t?: number }).t);
      (banner as unknown as { t?: number }).t = window.setTimeout(() => b.classList.remove('on'), ms);
    }

    function hud() {
      const max = Math.floor(energyMax(sim, me) / 1000);
      const en = energyOf(sim, me);
      setText('energyN', String(en));
      setText('energyMax', `/${max}`);
      const jc = jarCost(sim, me);
      setText('jarLv', `단지 ${sim.jar[me] + 1}단계`);
      showJar(sim.jar[me] + 1);
      setText('jarCost', jc ? `기운 ${jc}` : '최대');
      const jb = $('jarBtn') as HTMLButtonElement;
      setCls(jb, 'off', !jc || en < jc || sim.over);
      setCls(jb, 'can', !!jc && en >= jc && !sim.over);
      for (let i = 0; i < cardEls.length; i++) {
        const el = cardEls[i];
        const why = summonBlock(sim, me, i);
        const cd = sim.cd[me][i] / Math.max(1, HERO[deck[i]].cd);
        el.style.setProperty('--cd', cd > 0 ? cd.toFixed(3) : '0');
        const w = why === 'ban' ? '금지' : why === 'energy' ? '기운' : why === 'cap' ? '가득' : '';
        if (el.dataset.why !== (why ?? '')) {
          el.dataset.why = why ?? '';
          el.classList.toggle('off', !!why);
          el.querySelector('.why')!.textContent = w;
        }
      }
      const dr = sim.drumMax[me] ? Math.min(1, sim.drum[me] / sim.drumMax[me]) : 0;
      const db = $('drumBtn');
      db.style.setProperty('--g', dr.toFixed(3));
      setCls(db, 'ready', drumReady(sim, me) && !sim.over);
      setText('drumPct', drumReady(sim, me) ? '준비!' : `${Math.floor(dr * 100)}%`);
      // 성
      const sl = me;
      const sr = (1 - me) as Side;
      const pct = (s: Side) => (sim.castleMax[s] ? Math.max(0, sim.castle[s]) / sim.castleMax[s] : 0);
      $('hpLFill').style.width = `${(pct(sl) * 100).toFixed(1)}%`;
      $('hpRFill').style.width = endless ? '100%' : `${(pct(sr) * 100).toFixed(1)}%`;
      setText('hpLNum', `${Math.max(0, sim.castle[sl])}`);
      setText('hpRNum', endless ? '∞' : `${Math.max(0, sim.castle[sr])}`);
      // 시간 (무한 방어: 버틴 시간이 올라간다)
      const t = endless ? `물결 ${sim.wave + 1} · ${clock(sim.tick)}` : sim.overtime ? `연장 ${clock(END_TICKS - sim.tick)}` : clock(MATCH_TICKS - sim.tick);
      setText('timer', t);
      setCls($('timer'), 'ot', sim.overtime);
      // 보스
      const bb = $('bossBar');
      if (sim.boss && sim.boss.out && !sim.boss.killed) {
        const u = sim.units.find((x) => x.id === sim.boss!.id);
        bb.classList.remove('hidden');
        if (u) ($('bossFill') as HTMLElement).style.width = `${((Math.max(0, u.hp) / u.maxHp) * 100).toFixed(1)}%`;
      } else bb.classList.add('hidden');
    }

    // ---------- 사건 → 소리 · 글 ----------
    function onEvents(evs: SimEvent[]) {
      const now = performance.now();
      view.onEvents(sim, evs, now);
      for (const e of evs) {
        switch (e.t) {
          case 'summon':
            if (e.side === me) {
              sfx('tankBuild', { volume: 0.6 });
              if (coach.wants('summon')) {
                coach.done('summon');
                setTimeout(() => {
                  if (!ended && !coach.busy && !endless) coach.show('goal', `영웅은 <b>알아서 걸어가</b> 싸워요<br>오른쪽 <b>${mode.kind === 'solo' ? '요괴 성' : '상대 성'} 체력</b>을 0으로 만들면 승리!`, $('hpR'), 5000);
                }, 700);
              }
            }
            break;
          case 'denied':
            if (e.side === me && !rep) {
              sfx('blockNope', { volume: 0.5 });
              const why = e.why === 'ban' ? '이번 판에 금지된 영웅이에요' : e.why === 'energy' ? '기운이 모자라요' : e.why === 'cooldown' ? '아직 준비 중이에요' : e.why === 'cap' ? '영웅이 가득 찼어요 (20)' : e.why === 'max' ? '단지가 이미 최대예요' : `${skillName}이 아직이에요`;
              toast(why, 900);
            }
            break;
          case 'hit':
            if (now - lastHitSnd > 120) {
              lastHitSnd = now;
              sfx(e.kind === 'beam' ? 'twelveMagic' : e.kind === 'arrow' || e.kind === 'shot' ? 'twelveBow' : 'survSlash', { volume: 0.35 });
            }
            break;
          case 'castle':
            if (!e.blocked && e.dmg > 0) sfx('tankBoom', { volume: e.side === me ? 0.7 : 0.45 });
            break;
          case 'jar':
            if (e.side === me) {
              coach.done('jar');
              sfx('survLevel');
              toast(`기운 단지 ${e.level + 1}단계!`, 900);
            }
            break;
          case 'drum':
            if (e.side === me) coach.done('drum');
            sfx('bubbleThunder');
            banner(e.side === me ? '⚡ 천둥 북!' : yokai ? '⚡ 요괴 성의 천둥 북!' : '⚡ 상대의 천둥 북!', 'small', 1000);
            break;
          case 'skill': {
            if (e.side === me) coach.done('drum');
            const sk = SKILLS[e.kind];
            sfx(e.kind === 'bell' ? 'twelveMagic' : 'survLevel');
            banner(e.side === me ? `${sk.icon} ${sk.name}!` : `${sk.icon} 상대의 ${sk.name}!`, 'small', 1000);
            break;
          }
          case 'wave':
            if (e.n > 1) {
              sfx('survBossWarn', { volume: 0.5 });
              banner(`물결 ${e.n} — 요괴가 더 세져요!`, 'small', 1300);
            }
            break;
          case 'overtime':
            sfx('survBossWarn');
            banner('연장전! 기운 ×2', 'small', 1600);
            o.bgm('boss');
            break;
          case 'boss':
            sfx('survBossWarn');
            banner('보스가 나왔어요!', 'small', 1600);
            if (!bossBgm) {
              bossBgm = true;
              o.bgm('boss');
            }
            break;
          case 'gate':
            sfx('survBossDown');
            banner('성문이 열렸어요!', 'small', 1600);
            break;
          default:
            break;
        }
      }
    }

    // ---------- 한 틱 ----------
    function step(inputs: Input[]) {
      view.beforeStep(sim);
      const evs = stepSim(sim, inputs);
      onEvents(evs);
      if (ls && sim.tick % HASH_EVERY === 0) mode.kind === 'pvp' && mode.link.send(ls.myHashAt(sim.tick, hashState(sim)) as unknown as NetMsg);
      if (sim.over) finish();
    }

    function tryStep(): boolean {
      if (sim.over) return false;
      if (ls) {
        ls.advance(sim.tick);
        if (!ls.ready(sim.tick)) return false;
        step(ls.inputsAt(sim.tick).slice());
        return true;
      }
      if (rep) {
        step((rep.get(sim.tick) ?? []).slice());
        return true;
      }
      const mk = (side: Side, kind: InputKind, arg?: number): Input => (arg == null ? [sim.tick, side, kind] : [sim.tick, side, kind, arg]);
      const ins: Input[] = queue.map((q) => mk(me, q.kind, q.arg));
      queue.length = 0;
      if (ai) for (const i of ai.think(sim)) ins.push(mk(1, i[2], i[3]));
      log.push(...ins);
      step(ins);
      return true;
    }

    function send(now: number) {
      if (!ls || mode.kind !== 'pvp') return;
      mode.link.send(ls.outgoing() as unknown as NetMsg);
      lastSend = now;
    }

    // ---------- 입력 ----------
    function act(kind: InputKind, arg?: number) {
      if (ended || sim.over || paused || rep) return;
      if (kind === 'summon' && arg != null) {
        const why = summonBlock(sim, me, arg);
        if (why === 'ban') {
          sfx('blockNope', { volume: 0.5 });
          toast('이번 판에 금지된 영웅이에요', 900);
          return;
        }
        if (why && why !== 'cooldown') {
          // 화면에서 바로 알려 준다 (판에는 안 넣는다 — 기록이 짧게)
          sfx('blockNope', { volume: 0.5 });
          toast(why === 'energy' ? '기운이 모자라요' : why === 'cap' ? '영웅이 가득 찼어요 (20)' : '', 800);
          return;
        }
        if (why === 'cooldown') {
          toast('아직 준비 중이에요', 700);
          return;
        }
        cardEls[arg]?.classList.add('tap');
        setTimeout(() => cardEls[arg]?.classList.remove('tap'), 140);
      }
      if (kind === 'jar') {
        const jc = jarCost(sim, me);
        if (!jc) return toast('단지가 이미 최대예요', 800);
        if (energyOf(sim, me) < jc) return toast(`기운 ${jc}이 필요해요`, 800);
      }
      if (kind === 'drum' && !drumReady(sim, me)) return toast(`${skillName}이 아직이에요`, 800);
      sfx('click', { volume: 0.4 });
      if (ls) {
        ls.push(kind, arg);
        // 내 입력은 바로 보낸다 (다음 틱을 기다리지 않게)
        ls.advance(sim.tick);
        send(performance.now());
      } else queue.push(arg == null ? { kind } : { kind, arg });
    }

    cards.onclick = (e) => {
      const b = (e.target as Element).closest<HTMLElement>('.card');
      if (b) act('summon', Number(b.dataset.slot));
    };
    $('jarBtn').onclick = () => act('jar');
    $('drumBtn').onclick = () => act('drum');
    $('speedBtn').onclick = () => {
      // 다시 보기는 4배까지 (기록되는 판은 2배까지 — 서버가 판 시간의 절반보다 빠른 판을 거절한다)
      speed = speed === 1 ? 2 : speed === 2 && rep ? 4 : 1;
      $('speedBtn').textContent = `${speed}×`;
    };
    const repPause = () => {
      if (ended) return;
      paused = !paused;
      last = performance.now();
      $('pauseBtn').textContent = paused ? '▶' : '⏸';
    };
    const repLeave = () => {
      if (ended) return;
      ended = true;
      cleanup();
      resolve({ result: resultOf(sim), inputs: [], left: true });
    };
    $('pauseBtn').onclick = () => (rep ? repPause() : void openPause());
    $('repExit').onclick = repLeave;
    $('surrBtn').onclick = async () => {
      if (ended || !ls) return;
      if (await confirmPop('항복할까요?', '이 판은 패배로 기록돼요.', '🏳️ 항복', '계속 싸우기')) act('quit');
    };
    $('emoBar').onclick = (e) => {
      const b = (e.target as Element).closest<HTMLElement>('.emo');
      if (!b || mode.kind !== 'pvp') return;
      if (b.id === 'emoMute') {
        muteEmo = !muteEmo;
        b.textContent = muteEmo ? '🔕' : '🔔';
        toast(muteEmo ? '상대 이모티콘을 껐어요' : '상대 이모티콘을 켰어요', 900);
        return;
      }
      const now = performance.now();
      if (now - lastEmo < 1500) return;
      lastEmo = now;
      const i = Number(b.dataset.emo);
      mode.link.send({ t: 'emo', m: mode.match, e: i });
      showEmo(0, i);
    };
    function showEmo(slot: 0 | 1, i: number) {
      const el = $(slot === 0 ? 'emoL' : 'emoR');
      el.textContent = EMOTES[i] ?? '';
      el.classList.remove('pop');
      void el.offsetWidth;
      el.classList.add('pop');
    }

    async function openPause() {
      // 이미 멈춤 창이 떠 있으면 다시 열지 않는다: ⏸ 를 누른 뒤 단추에 남은 포커스로 Space 를 치면 창이 한 번 더 열리면서
      // 앞 창이 '그만두기'로 닫혀 판이 항복으로 끝났다 (결과 화면 위에 멈춤 창이 남음)
      if (ended || paused || mode.kind === 'pvp' || mode.kind === 'replay') return;
      (document.activeElement as HTMLElement | null)?.blur?.();
      paused = true;
      // 바깥을 잘못 눌러 판을 그만두지 않게 잠근 창 (단추로만 닫힌다)
      const quit = await confirmPop('멈춤', mode.kind === 'solo' ? '그만두면 이 판은 패배로 기록돼요.' : 'AI 연습을 그만둘까요?', '▶ 계속하기', mode.kind === 'solo' ? '🏳️ 그만두기' : '🏠 나가기', () => {
        try {
          o.snd()?.openSoundSettings();
        } catch { /* 소리 설정 없음 */ }
      }, true);
      paused = false;
      last = performance.now();
      if (!quit) {
        if (mode.kind === 'solo') {
          queue.push({ kind: 'quit' });
        } else {
          ended = true;
          cleanup();
          resolve({ result: resultOf(sim), inputs: log.slice(), left: true });
        }
      }
    }

    // 카메라: 끌기 · A/D · 미니맵 누르기
    const cv = view.cv;
    let drag: { x: number; cam: number; id: number } | null = null;
    cv.onpointerdown = (e) => {
      drag = { x: e.clientX, cam: view.camX, id: e.pointerId };
      cv.setPointerCapture(e.pointerId);
    };
    cv.onpointermove = (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      // 살짝 누른 것(손 떨림)은 끌기가 아니다 — 자동 카메라를 멈추지 않는다
      if (Math.abs(e.clientX - drag.x) < 6 && performance.now() > manualCamUntil) return;
      holdCam();
      view.camX = drag.cam - (e.clientX - drag.x) / view.k;
      view.clampCam();
    };
    cv.onpointerup = cv.onpointercancel = () => (drag = null);
    const miniJump = (e: PointerEvent) => {
      holdCam();
      const r = mini.getBoundingClientRect();
      view.centerOn(((e.clientX - r.left) / r.width) * 2400);
    };
    mini.onpointerdown = (e) => {
      miniJump(e);
      mini.setPointerCapture(e.pointerId);
      mini.onpointermove = miniJump;
    };
    mini.onpointerup = mini.onpointercancel = () => (mini.onpointermove = null);
    const keys = new Set<string>();
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('.overlay:not(.hidden)')) return;
      const k = e.key.toLowerCase();
      if (e.type === 'keyup') {
        keys.delete(k);
        return;
      }
      keys.add(k);
      if (e.repeat) return;
      if (rep) {
        if (k === ' ') {
          e.preventDefault();
          (document.activeElement as HTMLElement | null)?.blur?.();
          repPause();
        } else if (k === 'escape') repLeave();
        return;
      }
      if (k >= '1' && k <= '6') act('summon', Number(k) - 1);
      else if (k === 'q') act('jar');
      else if (k === ' ') {
        e.preventDefault();
        // 방금 누른 HUD 단추(⏸ · 1× · 단지)에 포커스가 남아 있으면 Space 가 그 단추까지 누른다 → 포커스를 뗀다
        (document.activeElement as HTMLElement | null)?.blur?.();
        act('drum');
      } else if (k === 'escape') openPause();
    };
    addEventListener('keydown', onKey);
    addEventListener('keyup', onKey);
    const onResize = () => measure();
    addEventListener('resize', onResize);
    cleanups.push(() => {
      removeEventListener('keydown', onKey);
      removeEventListener('keyup', onKey);
      removeEventListener('resize', onResize);
    });

    // 1:1 메시지
    if (mode.kind === 'pvp' && ls) {
      cleanups.push(
        mode.link.on((m) => {
          if (m.t === 'ls') ls.receive(m as unknown as LsMsg);
          else if (m.t === 'h') ls.receiveHash(m as unknown as HashMsg);
          else if (m.t === 'emo' && m.m === mode.match) {
            if (!muteEmo) showEmo(1, Number(m.e));
          }
        }),
      );
    }

    // ---------- 끝 ----------
    function finish() {
      if (ended) return;
      ended = true;
      const r = resultOf(sim);
      const won = r.winner === me;
      const draw = r.winner === -1;
      setTimeout(() => {
        if (endless) banner(`${clock(r.ticks)} 버텼어요!`, 'win', 1600);
        else banner(draw ? '무승부' : won ? '승리!' : '패배…', won ? 'win' : draw ? '' : 'lose', 1600);
        sfx(won || endless ? 'win' : 'lose');
        if (won || endless) view.celebrate(performance.now());
      }, 200);
      const inputs = ls ? ls.log(sim.endTick) : mode.kind === 'solo' ? log.filter((i) => i[1] === 0) : log.slice();
      // 1:1: 상대가 마지막 틱까지 따라오도록 내 입력을 몇 초 더 보낸다
      if (ls && mode.kind === 'pvp') {
        let n = 0;
        const t = setInterval(() => {
          mode.link.send(ls.outgoing() as unknown as NetMsg);
          if (++n >= 25) clearInterval(t);
        }, 200);
      }
      setTimeout(() => {
        cleanup();
        resolve({ result: r, inputs });
      }, 1900);
    }

    /** 내가 자리를 비운 판: 내 항복으로 끝낸다 */
    function concede() {
      if (!ls || ended || sim.over || ls.quitting || peerGone) return;
      ls.concede();
      toast('자리를 비운 동안 대전이 끝났어요', 2500);
    }

    function voidMatch() {
      if (ended) return;
      ended = true;
      toast('두 기기의 계산이 어긋나 이 판은 무효가 됐어요', 3000);
      setTimeout(() => {
        cleanup();
        resolve({ result: resultOf(sim), inputs: [], void: true });
      }, 1200);
    }

    function cleanup() {
      if (disposed) return;
      disposed = true;
      coach.hide();
      $('repTag').classList.add('hidden');
      $('modeTag').classList.add('hidden');
      $('repExit').classList.add('hidden');
      $('repExit').onclick = null;
      cleanups.forEach((f) => f());
      cv.onpointerdown = cv.onpointermove = cv.onpointerup = cv.onpointercancel = null;
      mini.onpointerdown = mini.onpointermove = mini.onpointerup = null;
      cards.onclick = null;
      root.classList.add('hidden');
      document.body.classList.remove('in-game');
    }

    /**
     * 자동 카메라 (보기 좌표: 내 성이 늘 왼쪽). 내 맨 앞 영웅을 화면 오른쪽 2/3 쯤에 두고,
     * 그보다 내 성 가까이 들어온 요괴가 있으면 그쪽을 먼저 보인다. 영웅이 없으면 내 성 앞.
     * 요괴 우선은 켜는 기준(+12 %)과 끄는 기준(+20 %)을 달리 둬서 경계에서 흔들리지 않게 한다.
     */
    let foeFirst = false;
    function followCam(dt: number) {
      let lead = -1;
      let threat = Infinity;
      for (const u of sim.units) {
        if (u.hp <= 0 || (u.hidden && u.side !== me)) continue;
        const x = view.vx(u.x / 16);
        if (u.side === me) lead = Math.max(lead, x);
        else threat = Math.min(threat, x);
      }
      const W = view.viewW;
      let target = -40;
      if (lead >= 0) target = lead - W * 0.66;
      foeFirst = threat < Infinity && threat < target + W * (foeFirst ? 0.2 : 0.12);
      if (foeFirst) target = threat - W * 0.2;
      if (lead < 0 && threat < Infinity) target = Math.min(threat - W * 0.6, target);
      view.camX += (target - view.camX) * Math.min(1, dt / 450);
    }

    function coachTick(now: number) {
      if (ended || paused) return coach.hide();
      coach.tick(now);
      if (coach.busy) return;
      const since = now - startAt;
      if (since > 1500 && coach.wants('summon')) {
        let slot = cardEls.findIndex((_, i) => !summonBlock(sim, me, i));
        if (slot < 0) slot = 0;
        coach.show('summon', '<span class="fing">👇</span> <b>카드를 눌러</b> 영웅을 불러요<br>카드 숫자만큼 <b>기운</b>(왼쪽 아래)이 들어요', cardEls[slot]);
        return;
      }
      if (coach.wants('summon')) return;
      const jc = jarCost(sim, me);
      if (since > 15_000 && coach.wants('jar') && jc && energyOf(sim, me) >= jc) {
        coach.show('jar', '<span class="fing">👇</span> 기운이 남으면 <b>단지</b>를 키워요<br>기운이 더 빨리, 더 많이 차요', $('jarBtn'), 6000, now, $('jarBtn').parentElement);
        return;
      }
      if (coach.wants('drum') && drumReady(sim, me)) {
        coach.show('drum', `<span class="fing">👇</span> <b>${skillName}</b>이 찼어요!<br>${SKILLS[skill].desc}`, $('drumBtn'), 6000, now);
      }
    }

    // ---------- 돌리기 ----------
    let drawFailed = false;
    function frame(now: number) {
      if (disposed) return;
      let dt = Math.min(250, now - last);
      last = now;
      if (document.hidden) dt = 0;
      if (!paused && !ended) {
        acc += dt * speed;
        let steps = 0;
        let stalled = false;
        while (acc >= TICK_MS && steps < 8) {
          if (!tryStep()) {
            stalled = !sim.over;
            acc = Math.min(acc, TICK_MS);
            break;
          }
          acc -= TICK_MS;
          steps++;
          if (sim.over) break;
        }
        // 1:1: 늦게 들어온 쪽은 조금 빨리 따라간다
        if (ls && !sim.over && ls.theirH - sim.tick > ls.delay + 4) acc += TICK_MS * 0.5;
        if (ls && mode.kind === 'pvp') {
          if (stalled) {
            stallMs += dt;
            if (!stalledSince) stalledSince = now;
          } else stalledSince = 0;
          // 2초 동안 0.3초 넘게 기다렸으면 입력 지연을 한 틱 늘린다
          if (now - stallWindow > 2000) {
            if (stallMs > 300) ls.grow();
            stallMs = 0;
            stallWindow = now;
          }
          if (now - lastSend >= 100) send(now);
          // 내 연결이 끊긴 동안은 상대를 탓하지 않는다. PEER_TIMEOUT 넘게 끊겼다 돌아오면 내가 진다 (상대는 이미 나를 항복 처리했다)
          const online = mode.link.online?.() !== false && navigator.onLine !== false;
          if (!online) {
            if (!offlineSince) { offlineSince = Date.now(); offlineH = ls.theirH; offlineTick = sim.tick; }
            ls.progress();
          } else if (offlineSince) {
            const gone = Date.now() - offlineSince;
            offlineSince = 0;
            ls.progress();
            // 끊긴 사이 판이 그대로 돌았으면 (끊겼다는 표시만 틀렸다) 지지 않는다. 상대도 나아가지 못했으면 (둘 다 끊겼거나 상대가 먼저 사라졌다) 지지 않는다
            if (gone >= PEER_TIMEOUT_MS && sim.tick === offlineTick && ls.theirH > offlineH) concede();
          }
          // 상대를 기다리는 중이 아니면 (내 쪽이 늦거나 잘 돌고 있으면) 끊김 시간을 다시 센다
          if (!ls.waitingPeer(sim.tick)) ls.progress();
          const silent = Date.now() - ls.lastProgress;
          const wait = $('waitNote');
          if (stalledSince && now - stalledSince > 700) {
            wait.classList.remove('hidden');
            const left = Math.ceil((PEER_TIMEOUT_MS - silent) / 1000);
            wait.textContent = silent > 3000 ? `상대를 기다리는 중… ${Math.max(0, left)}초 뒤 내 승리` : '상대를 기다리는 중…';
          } else wait.classList.add('hidden');
          // 한 번만 (같은 프레임에 판이 끝났거나 이미 넣었으면 다시 넣지 않는다)
          if (silent > PEER_TIMEOUT_MS && !ls.quitting && !peerGone && !ended) {
            peerGone = true;
            ls.forfeitPeer();
            toast('상대의 연결이 끊겨 내 승리예요', 2500);
          }
          if (ls.desync >= 0 || ls.overflow) voidMatch();
        }
      }
      // 카메라 키
      const camKeyL = keys.has('a') || keys.has('arrowleft');
      const camKeyR = keys.has('d') || keys.has('arrowright');
      if (camKeyL || camKeyR) holdCam();
      if (camKeyL) view.camX -= dt * 1.1;
      if (camKeyR) view.camX += dt * 1.1;
      if (!drag && now > manualCamUntil && !paused) followCam(dt);
      view.clampCam();
      coachTick(now);
      const alpha = ended || paused ? 1 : Math.min(1, acc / TICK_MS);
      // 그리기에서 예외가 나도 판(프레임 고리)은 멈추지 않게 (기록은 한 번만)
      try {
        view.draw(sim, alpha, now);
        drawMinimap(mini, sim, view, me);
        hud();
      } catch (e) {
        if (!drawFailed) console.error(e);
        drawFailed = true;
      }
      requestAnimationFrame(frame);
    }
    hud();
    requestAnimationFrame((t) => {
      last = t;
      frame(t);
    });
    if (mode.kind === 'pvp') {
      banner('대전 시작!', '', 1200);
      // 다른 탭으로 갔다 와도 바로 이어서 보낸다
      const vis = () => {
        if (document.hidden) {
          hiddenSince = Date.now();
          hiddenH = ls ? ls.theirH : 0;
          return;
        }
        const gone = hiddenSince ? Date.now() - hiddenSince : 0;
        hiddenSince = 0;
        // 화면을 잠갔다 돌아온 첫 프레임에 '상대가 30초 조용했다'고 잘못 판정하지 않게 다시 센다
        if (ls) ls.progress();
        // 내가 PEER_TIMEOUT 넘게 자리를 비웠다: 상대는 이미 나를 항복 처리했다 → 상대를 끊긴 것으로 치지 않고 내가 진다
        // (전에는 돌아와서 30초 뒤 내 기기도 상대를 항복 처리해 두 기록이 어긋났다)
        // 다만 비운 사이 상대가 조금이라도 나아갔을 때만이다: 상대가 먼저 사라져 내가 기다리던 판에서 잠깐 다른 앱을 본 사람이 져서는 안 된다
        // (그때는 다시 센 끊김 시간이 지나면 전처럼 상대를 항복 처리한다)
        if (gone >= PEER_TIMEOUT_MS && ls && ls.theirH > hiddenH) concede();
        send(performance.now());
      };
      document.addEventListener('visibilitychange', vis);
      cleanups.push(() => document.removeEventListener('visibilitychange', vis));
    } else if (mode.kind === 'replay') banner('🎬 다시 보기', '', 1000);
    else if (mode.kind === 'solo') banner(mode.special === 'endless' ? '무한 방어 — 오래 버텨요!' : mode.special === 'daily' ? (mode.label ? `오늘의 도전 — ${mode.label}` : '오늘의 도전!') : mode.boss ? '보스 성 공략!' : '요괴 성 공략!', '', mode.special === 'daily' ? 1800 : 1200);
    else banner('AI 연습', '', 1000);
  });
}
