/**
 * 경기 화면 하나: 캔버스 + 위 HUD(양 팀 내야 선수 — 살아 있음 / 탈락 · 남은 시간) + 아래 조작 버튼.
 *  - 'solo' : 이 기기가 시뮬레이션을 돌린다 (리그 · 연습). Esc / ⏸ 로 멈춤.
 *  - 'host' : 대전 방장 — 시뮬레이션을 돌리고 상대 조작을 받아 넣고, 상태를 20Hz 로 보낸다.
 *  - 'guest': 대전 손님 — 받은 상태를 그리고 내 조작만 보낸다 (화면은 좌우를 뒤집어 내 팀이 왼쪽).
 * 연결이 3초 넘게 끊기면 멈추고 30초 기다린다. 그래도 안 오면 남은 사람의 승리.
 */
import { CHARS, TICK_HZ, playerDef } from '../game/data.ts';
import { IDLE_FETCH, NO_PAD, areaOf, createMatch, leftOf, step, type Match, type MatchSetup, type Pad, type SimEvent } from '../game/sim.ts';
import { Input } from './input.ts';
import { Scene, preloadTeams } from './scene.ts';
import { yokaiUrl } from '../assets.ts';
import { applySnap, makeSnap, packPad, unpackPad, type Snap } from '../net/sync.ts';
import type { SoundModule } from '../net/world.ts';

export interface NetLink {
  send(msg: { t: string; [k: string]: unknown }): void;
  onMsg(cb: (msg: { t: string; [k: string]: unknown }) => void): () => void;
}

export interface EndInfo {
  winner: 0 | 1 | -1;
  /** 'normal' 경기 끝 · 'quit' 내가 그만둠 · 'oppQuit' 상대 항복 · 'left' 상대가 30초 안 돌아옴 · 'lost' 내가 끊김 */
  how: 'normal' | 'quit' | 'oppQuit' | 'left' | 'lost';
  m: Match;
}

export interface PlayOpts {
  mode: 'solo' | 'host' | 'guest';
  setup: MatchSetup;
  mySide: 0 | 1;
  net?: NetLink;
  arena?: boolean;
  boss?: boolean;
  sound: SoundModule | null;
  /** 진동 · 버튼 크기 등 설정 */
  vibrate: boolean;
  onEnd(e: EndInfo): void;
  /** 멈춤에서 '그만두기' 눌렀을 때 확인 문구 */
  quitText: string;
  /** 필살 컷인을 그리지 않는다 (대전 손님이 컷인을 껐을 때 — 멈추는 시간은 방장 설정 그대로) */
  hideCut?: boolean;
  /** 처음 하는 사람 안내 (혼자 하는 판): 줍기 · 던지기 · 받기를 각각 COACH_TIMES 번 해 보면 끝나고 onCoached 를 부른다 */
  coach?: boolean;
  onCoached?(): void;
  /** 세트제 (3판 2선승): 지금 몇 번째 세트(0부터) · 팀 0 / 팀 1 이 딴 세트 수 · 이기는 데 필요한 세트 수. 없으면 단판 */
  set?: { k: number; score: [number, number]; need: number };
  /** 시계 아래 한 줄 (세트 점수가 없을 때 — 연승전: 몇 번째 경기) */
  tag?: string;
  /** 유니폼 색: [팀 0, 팀 1] (없으면 내 팀 파랑 · 상대 빨강) */
  colors?: [string, string];
}

/** 안내 하나를 끝내려면 해 봐야 하는 횟수 */
const COACH_TIMES = 2;
/** 처음 하는 사람 안내 (그 상황일 때만 화면 위쪽에 한 줄) */
const COACH = {
  kick: '▼ 표시가 내 선수예요 · 조이스틱으로 움직여요',
  walk: '공까지 걸어가면 주워요 (조이스틱)',
  throw: '큰 [던지기] 버튼 → 가까운 상대에게 던져요',
  catch: '공이 와요! 닿기 직전에 큰 [받기] 버튼',
  /** 저스트 캐치 뒤 (안내를 다 뗀 사람에게도, 반격슛이 남아 있는 동안) */
  just: '저스트 캐치! 지금 [던지기] → 반격슛',
} as const;

const $ = (id: string) => document.getElementById(id)!;
const TICK_MS = 1000 / TICK_HZ;
const LINK_WAIT = 3000;
const LINK_GIVEUP = 30000;
/** 방장이 상태를 보내는 간격 (3틱) — 손님 화면은 직전 두 상태 사이를 이 시간 동안 이어 그린다 */
const SNAP_MS = 3 * TICK_MS;
/** 한 상태 사이에 이보다 많이 움직였으면(교체 · 공 넘어감 등) 이어 그리지 않고 바로 옮긴다 */
const LERP_MAX = 150;
/** 경기 중 뒤로 가기를 막으려고 넣는 기록 표시 */
const HIST = 'siadodgeMatch';
/** 휴대폰 조작 한 줄 안내 (멈춤 창 · 설정) */
export const TOUCH_HINT = '조이스틱 두 번 튕기기 = 달리기 · 큰 버튼 = 던지기 / 받기 / 숙이기';

export class MatchView {
  readonly m: Match;
  private scene: Scene;
  private input: Input;
  private raf = 0;
  private acc = 0;
  private last = 0;
  private frame = 0;
  private paused = false;
  private ended = false;
  private offs: (() => void)[] = [];
  private remotePad: Pad = { ...NO_PAD };
  /** 대전 손님 버튼 누른 횟수: 던지기 · 패스 · 받기 · 점프 · 달리기 · 던지기/받기(act) */
  private remoteCounts = [0, 0, 0, 0, 0, 0];
  private myCounts = [0, 0, 0, 0, 0, 0];
  private actLabel = '';
  private lastPadSent = '';
  private lastHeard = performance.now();
  private waitingSince = 0;
  private pendingEv: SimEvent[] = [];
  private snapSeq = 0;
  private lastSnap = -1;
  /** 손님 화면 이어 그리기: 마지막 상태를 받은 때와 그 직전 선수 · 공 자리 */
  private ip: { at: number; p: number[][]; b: number[]; key: string } | null = null;
  /** 화면이 숨겨진 때 (대전: 30초 넘게 비웠다 돌아오면 내가 진 것) */
  private hiddenAt = 0;
  /** 처음 하는 사람 안내: 해 본 횟수 (줍기 · 던지기 · 받기). null = 안내 없음 */
  private coached: { walk: number; throw: number; catch: number } | null = null;
  private coachText = '';

  constructor(private o: PlayOpts) {
    this.m = createMatch(o.setup);
    const canvas = $('stage') as HTMLCanvasElement;
    this.scene = new Scene(canvas);
    this.scene.myTeam = o.mySide;
    this.scene.mirror = o.mySide === 1;
    this.scene.arena = !!o.arena;
    this.scene.hideCut = !!o.hideCut;
    if (o.colors) this.scene.colors = o.colors;
    this.paintSets();
    this.input = new Input($('play'));
    this.input.vibrate = o.vibrate;
    if (o.coach && o.mode === 'solo') this.coached = { walk: 0, throw: 0, catch: 0 };
    this.paintCoach('');
    document.body.classList.add('in-game');
    $('play').classList.remove('hidden');
    $('pauseBtn').textContent = o.mode === 'solo' ? '⏸' : '🏳️';
    $('pauseBtn').setAttribute('aria-label', o.mode === 'solo' ? '멈춤' : '항복');
    $('emotes').classList.toggle('hidden', o.mode === 'solo');
    this.buildHud();
    const onResize = () => { this.scene.resize(); this.kick(); };
    window.addEventListener('resize', onResize);
    this.offs.push(() => window.removeEventListener('resize', onResize));
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.code === 'KeyP') this.pauseToggle();
    };
    window.addEventListener('keydown', onKey);
    this.offs.push(() => window.removeEventListener('keydown', onKey));
    const pb = () => this.pauseToggle();
    $('pauseBtn').addEventListener('click', pb);
    this.offs.push(() => $('pauseBtn').removeEventListener('click', pb));
    for (const el of document.querySelectorAll<HTMLElement>('#emotes [data-emo]')) {
      const fn = () => {
        const i = Number(el.dataset.emo);
        o.net?.send({ t: 'emo', i });
        this.showEmote(o.mySide, i);
      };
      el.addEventListener('click', fn);
      this.offs.push(() => el.removeEventListener('click', fn));
    }
    if (o.net) this.offs.push(o.net.onMsg((msg) => this.onNet(msg)));
    // 화면을 세로로 돌리거나 탭을 숨기면 혼자 하는 판은 멈춘다
    // (세로 = shared/orientation.js 가 '가로로 돌려주세요' 카드로 덮는 때: 터치 기기 + 세로 화면)
    const upright = () => window.matchMedia('(pointer: coarse)').matches && window.innerHeight > window.innerWidth;
    const vis = () => {
      if (document.hidden) { if (!this.hiddenAt) this.hiddenAt = performance.now(); } else this.backFromHidden();
      if ((document.hidden || upright()) && o.mode === 'solo' && !this.paused) this.pause(true);
      if (!document.hidden) this.kick(); // 멈춘 채 쉬던 화면: 돌아오면 한 장 다시 그린다
    };
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('resize', vis);
    window.addEventListener('orientationchange', vis);
    this.offs.push(() => {
      document.removeEventListener('visibilitychange', vis);
      window.removeEventListener('resize', vis);
      window.removeEventListener('orientationchange', vis);
    });
    // 경기 중 뒤로 가기(아이폰 왼쪽 끝 쓸기 · 안드로이드 뒤로) = 멈춤 창. 경기가 끝나면 넣은 기록을 빼서 평소처럼 뒤로 간다
    history.pushState({ [HIST]: true }, '');
    const onPop = () => {
      if (this.ended) return;
      history.pushState({ [HIST]: true }, '');
      if (o.mode === 'solo') { if (!this.paused) this.pause(true); } else if (!this.m.over) this.askQuit();
    };
    window.addEventListener('popstate', onPop);
    this.offs.push(() => {
      window.removeEventListener('popstate', onPop);
      if ((history.state as Record<string, unknown> | null)?.[HIST]) history.back();
    });
    this.scene.resize();
    void preloadTeams(this.m.p.map((q) => q.id));
    o.sound?.playBgm('dodge', o.boss ? 'boss' : 'main');
    this.last = performance.now();
    this.raf = requestAnimationFrame((t) => this.loop(t));
  }

  // ---------------------------------------------------------------- HUD

  private buildHud() {
    const side = (t: 0 | 1, el: HTMLElement) => {
      // 원래 내야 3명 + 외야에서 들어온 선수 (탈락 · 외야로 나간 선수는 ✖)
      const list = this.m.p.filter((q) => q.team === t && (q.i % 4 !== 3 || q.slot < 3));
      // 십이지 = 이모지, 요괴 = 작은 그림 (모두 👹 이면 누가 탈락했는지 모른다)
      const icon = (id: string) => {
        const d = playerDef(id);
        if (d.art === 'zodiac') return CHARS[id as keyof typeof CHARS]?.emoji ?? '';
        const url = d.img ? yokaiUrl(d.img) : null;
        return url ? `<img src="${url}" alt="${esc(d.name)}" />` : '👹';
      };
      el.innerHTML = `<div class="tname" data-nobrand>${esc(this.m.names[t])}</div>` + `<div class="pls">${list.map((q) => `<span class="pl" data-i="${q.i}">${icon(q.id)}</span>`).join('')}</div>`;
    };
    const me = this.o.mySide;
    side(me, $('hudL'));
    side((1 - me) as 0 | 1, $('hudR'));
  }

  /** 세트 점수 (시계 아래): 내 팀이 왼쪽 */
  private paintSets() {
    const el = $('hSets');
    const s = this.o.set;
    el.classList.toggle('hidden', !s && !this.o.tag);
    if (!s) { if (this.o.tag) setText(el, this.o.tag); return; }
    const me = this.o.mySide;
    const pips = (n: number) => '●'.repeat(Math.min(n, s.need)) + '○'.repeat(Math.max(0, s.need - n));
    setText(el, `${pips(s.score[me])} ${s.k + 1}세트 ${pips(s.score[1 - me])}`);
    el.setAttribute('aria-label', `${s.k + 1}세트 · 세트 점수 ${s.score[me]} 대 ${s.score[1 - me]}`);
  }

  private hudSub = '';
  private paintHud() {
    // 외야 → 내야 교체가 생기면 (손님이 'sub' 사건을 놓쳐도) 아이콘을 다시 만든다
    const sub = this.m.sub.join();
    if (sub !== this.hudSub) { this.hudSub = sub; this.buildHud(); }
    for (const el of document.querySelectorAll<HTMLElement>('#hud .pl')) {
      const q = this.m.p[Number(el.dataset.i)];
      el.classList.toggle('out', q.st === 'out' || q.slot === 3);
    }
    const m = this.m;
    // 연장은 남은 90초를 같이 보인다 (0이 되면 무승부)
    const sec = m.overtime ? Math.max(0, Math.ceil((90 * 60 - m.otTime) / 60)) : Math.ceil(m.time / 60);
    const clock = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    setText($('hTime'), m.overtime ? `연장 ${clock}` : clock);
    $('hTime').classList.toggle('hot', sec <= 10);
    let msg = '';
    if (m.kick > 0) msg = m.kick > 40 ? (this.o.set ? `${this.o.set.k + 1}세트 준비!` : '준비!') : '시작!';
    else if (this.waitingSince) msg = `상대 연결을 기다려요… ${Math.max(0, Math.ceil((LINK_GIVEUP - (performance.now() - this.waitingSince)) / 1000))}`;
    const b = $('banner');
    setText(b, msg);
    b.classList.toggle('on', !!msg);
    // 공을 가졌을 때 / 아닐 때 버튼 강조
    const my = m.p[m.ctrl[this.o.mySide]];
    const holding = m.ball.mode === 'held' && m.ball.owner === my?.i;
    $('controls').classList.toggle('holding', holding);
    // 던지기/받기 한 버튼: 공을 들었으면 던지기, 상대 공이 날아오면 받기, 아니면 숙이기 (실제로 고르는 건 시뮬레이션 — sim.ts Pad.act)
    const f = m.ball.fly;
    const incoming = m.ball.mode === 'fly' && !!f && f.team !== this.o.mySide && m.ball.live;
    const label = holding ? '던지기' : incoming ? '받기' : '숙이기';
    if (label !== this.actLabel) {
      this.actLabel = label;
      const act = document.getElementById('cAct');
      if (act) { act.textContent = label; act.dataset.act = holding ? 'throw' : incoming ? 'catch' : 'duck'; }
    }
    if (my && my.just > 0 && holding && !my.counter && m.human[this.o.mySide]) this.paintCoach(COACH.just);
    else if (!this.coached) this.paintCoach('');
    else {
      const c = this.coached;
      // 공이 우리 내야에 떨어져 있다 (내가 주울 공)
      const area = areaOf(m.ball.x, m.ball.y);
      const loose = m.ball.mode === 'loose' && area.team === this.o.mySide && !area.out;
      let tip = '';
      if (m.kick > 0) tip = COACH.kick;
      else if (holding && c.throw < COACH_TIMES) tip = COACH.throw;
      else if (incoming && f && f.target === my?.i && c.catch < COACH_TIMES) tip = COACH.catch;
      else if (loose && c.walk < COACH_TIMES) tip = COACH.walk;
      this.paintCoach(tip);
    }
  }

  /** 처음 하는 사람 안내 한 줄 + 그때 누를 버튼 반짝 */
  private paintCoach(tip: string) {
    if (tip === this.coachText) return;
    this.coachText = tip;
    const el = $('coach');
    if (tip) setText(el, tip);
    el.classList.toggle('on', !!tip);
    document.getElementById('cAct')?.classList.toggle('hintme', tip === COACH.throw || tip === COACH.catch || tip === COACH.just);
    document.getElementById('cStick')?.classList.toggle('hintme', tip === COACH.walk || tip === COACH.kick);
  }

  /** 안내: 내가 실제로 한 것을 센다 (step 전 상태 + 누른 버튼, step 이 낸 사건) */
  private countCoach(before: { holding: boolean; incoming: boolean }, mine: Pad, ev: SimEvent[]) {
    const c = this.coached;
    if (!c) return;
    if (before.holding && (mine.act || mine.throw)) c.throw++;
    if (before.incoming && (mine.act || mine.catch)) c.catch++;
    const me = this.m.ctrl[this.o.mySide];
    if (ev.some((e) => e.k === 'pickup' && e.p === me) && this.m.idle[this.o.mySide] < IDLE_FETCH) c.walk++;
    if (c.walk >= COACH_TIMES && c.throw >= COACH_TIMES && c.catch >= COACH_TIMES) {
      this.coached = null;
      this.paintCoach('');
      this.o.onCoached?.();
    }
  }

  // ---------------------------------------------------------------- 돌리기

  private loop(t: number) {
    if (this.ended) return;
    // 혼자 하는 판을 멈췄으면 이번 한 장만 그리고 쉰다 (계속 · 화면 크기 변화 · 탭으로 돌아올 때 kick() 이 다시 돌린다). 대전은 멈춤이 없다
    this.raf = this.paused && this.o.mode === 'solo' ? 0 : requestAnimationFrame((n) => this.loop(n));
    if (this.hiddenAt && !document.hidden && this.backFromHidden()) return;
    let dt = t - this.last;
    this.last = t;
    if (dt > 250) dt = 250;
    this.frame++;
    if (this.o.mode === 'guest') this.guestFrame();
    else if (!this.paused) {
      if (this.o.mode === 'host' && this.linkDown()) {
        this.acc = 0;
      } else {
        this.acc += dt;
        let n = 0;
        while (this.acc >= TICK_MS && n < 8) {
          this.acc -= TICK_MS;
          n++;
          this.tick();
          if (this.ended) return;
        }
      }
    }
    this.drawScene();
    this.paintHud();
  }

  /** 쉬고 있던 그리기를 다시 돌린다 (멈춘 동안은 한 장 더 그리고 다시 쉰다) */
  private kick() {
    if (this.ended || this.raf) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame((n) => this.loop(n));
  }

  /** 화면이 다시 보일 때: 대전에서 30초 넘게 비웠으면 내가 진 것 (상대는 'left' 로 이긴다). 끝냈으면 true */
  private backFromHidden(): boolean {
    if (!this.hiddenAt) return false;
    const away = performance.now() - this.hiddenAt;
    this.hiddenAt = 0;
    this.lastHeard = performance.now(); // 돌아온 순간 바로 '끊김'으로 치지 않게
    if (this.o.mode === 'solo' || this.ended || away <= LINK_GIVEUP) return false;
    if (this.m.over) this.end(this.m.over.winner, 'normal');
    else this.end((1 - this.o.mySide) as 0 | 1, 'lost');
    return true;
  }

  /** 그리기. 손님은 선수 · 공을 직전 두 상태 사이에서 이어 그린다 (그린 뒤 원래 값으로 되돌린다 — 상태는 그대로) */
  private drawScene() {
    const ip = this.o.mode === 'guest' ? this.ip : null;
    const a = ip ? (performance.now() - ip.at) / SNAP_MS : 1;
    if (!ip || a >= 1) { this.scene.draw(this.m, this.paused); return; }
    const saved: [{ x: number; y: number; z: number }, number, number, number][] = [];
    const lerp = (o: { x: number; y: number; z: number }, from: number[] | undefined) => {
      if (!from || Math.abs(o.x - from[0]) + Math.abs(o.y - from[1]) + Math.abs(o.z - from[2]) > LERP_MAX) return;
      saved.push([o, o.x, o.y, o.z]);
      o.x = from[0] + (o.x - from[0]) * a;
      o.y = from[1] + (o.y - from[1]) * a;
      o.z = from[2] + (o.z - from[2]) * a;
    };
    this.m.p.forEach((q, i) => lerp(q, ip.p[i]));
    const b = this.m.ball;
    if (ip.key === `${b.mode}:${b.owner}`) lerp(b, ip.b);
    try {
      this.scene.draw(this.m, this.paused);
    } finally {
      for (const [o, x, y, z] of saved) { o.x = x; o.y = y; o.z = z; }
    }
  }

  /** 연결이 끊겼나 (대전). 30초 넘으면 남은 사람의 승리 */
  private linkDown(): boolean {
    if (this.o.mode === 'solo') return false;
    const gap = performance.now() - this.lastHeard;
    if (gap < LINK_WAIT) {
      this.waitingSince = 0;
      return false;
    }
    if (!this.waitingSince) this.waitingSince = performance.now();
    // 휘슬이 이미 울렸으면 결과는 정해졌다 — 기다리지 않고 끝낸다
    if (this.m.over) {
      if (!this.ended) this.end(this.m.over.winner, 'normal');
    } else if (performance.now() - this.waitingSince > LINK_GIVEUP) {
      // 손님이 끝 상태를 놓쳤어도 연장이 다 끝났고 양쪽 남은 선수가 같으면 무승부 (방장은 무승부를 보고하지 않는다)
      const m = this.m;
      if (this.o.mode === 'guest' && m.overtime && m.otTime >= 90 * 60 - 30 && leftOf(m, 0) === leftOf(m, 1)) this.end(-1, 'normal');
      else this.end(this.o.mySide, 'left');
    }
    return true;
  }

  private tick() {
    const mine = this.input.take(this.scene.mirror);
    let ev: SimEvent[];
    if (this.o.mode === 'solo') {
      const m = this.m;
      const my = m.p[m.ctrl[this.o.mySide]];
      const f = m.ball.fly;
      const before = {
        holding: m.ball.mode === 'held' && m.ball.owner === my?.i,
        incoming: m.ball.mode === 'fly' && !!f && m.ball.live && f.team !== this.o.mySide && f.target === my?.i,
      };
      ev = step(m, this.o.mySide === 0 ? [mine, null] : [null, mine]);
      this.countCoach(before, mine, ev);
    } else {
      // 방장 = 팀 0, 상대 = 팀 1
      const remote = this.remotePad;
      ev = step(this.m, [mine, remote]);
      this.remotePad = { ...remote, throw: false, pass: false, catch: false, jump: false, run: false, act: false };
      this.pendingEv.push(...ev);
      if (this.m.tick % 3 === 0 || ev.some((e) => e.k === 'special' || e.k === 'end')) this.sendSnap();
    }
    this.react(ev);
    if (this.m.over && this.m.overT > 120) this.end(this.m.over.winner, 'normal');
  }

  private sendSnap() {
    const snap = makeSnap(this.m, this.pendingEv, ++this.snapSeq);
    this.pendingEv = [];
    this.o.net?.send({ t: 'snap', s: snap, k: this.o.set?.k ?? 0 });
  }

  private guestFrame() {
    // 내 조작: 바뀌었거나 0.1초마다 (누른 횟수는 쌓아서 보낸다 — 메시지를 놓쳐도 한 번은 들어간다)
    const p = this.input.take(true);
    if (p.throw) this.myCounts[0]++;
    if (p.pass) this.myCounts[1]++;
    if (p.catch) this.myCounts[2]++;
    if (p.jump) this.myCounts[3]++;
    if (p.run) this.myCounts[4]++;
    if (p.act) this.myCounts[5]++;
    const packed = packPad(p.dx, p.dy, this.myCounts);
    if (packed !== this.lastPadSent || this.frame % 6 === 0) {
      this.lastPadSent = packed;
      this.o.net?.send({ t: 'pad', p: packed, k: this.o.set?.k ?? 0 });
    }
    if (this.linkDown()) return;
    if (this.m.over && this.m.overT > 120 && !this.ended) this.end(this.m.over.winner, 'normal');
  }

  private onNet(msg: { t: string; [k: string]: unknown }) {
    this.lastHeard = performance.now();
    // 지난 세트의 늦은 조작 · 상태는 버린다 (세트마다 상태 번호가 1부터 다시 시작한다)
    if ((msg.t === 'pad' || msg.t === 'snap') && typeof msg.k === 'number' && msg.k !== (this.o.set?.k ?? 0)) return;
    if (msg.t === 'pad' && this.o.mode === 'host') {
      const u = unpackPad(String(msg.p ?? ''));
      if (!u) return;
      const press = u.counts.map((c, i) => c > this.remoteCounts[i]);
      this.remoteCounts = u.counts.map((c, i) => Math.max(c, this.remoteCounts[i]));
      const r = this.remotePad;
      this.remotePad = {
        dx: u.dx, dy: u.dy,
        throw: r.throw || press[0], pass: r.pass || press[1], catch: r.catch || press[2], jump: r.jump || press[3], run: r.run || press[4], act: r.act || !!press[5],
      };
    } else if (msg.t === 'snap' && this.o.mode === 'guest') {
      const s = msg.s as Snap;
      if (!s || s.q <= this.lastSnap) return;
      this.lastSnap = s.q;
      const b = this.m.ball;
      this.ip = { at: performance.now(), p: this.m.p.map((q) => [q.x, q.y, q.z]), b: [b.x, b.y, b.z], key: `${b.mode}:${b.owner}` }; // 공 상태 · 가진 사람이 바뀌면 공은 이어 그리지 않는다
      const ev = applySnap(this.m, s);
      this.scene.onEvents(ev, this.m);
      this.react(ev, true);
    } else if (msg.t === 'quit') {
      if (!this.m.over) this.end(this.o.mySide, 'oppQuit');
    } else if (msg.t === 'emo') {
      this.showEmote((1 - this.o.mySide) as 0 | 1, Number(msg.i));
    } else if (msg.t === 'ping') {
      /* 살아 있음 */
    }
  }

  private emoTimer: ReturnType<typeof setTimeout> | null = null;
  private showEmote(side: 0 | 1, i: number) {
    const list = ['👍', '😆', '😮', '😭', '🔥', '🙏'];
    const e = list[i];
    if (!e) return;
    const el = $('emoBubble');
    el.textContent = e;
    el.className = `emobubble on ${side === this.o.mySide ? 'l' : 'r'}`;
    if (this.emoTimer) clearTimeout(this.emoTimer);
    this.emoTimer = setTimeout(() => el.classList.remove('on'), 1600);
  }

  /** 소리 · 화면 효과 */
  private react(ev: SimEvent[], fromNet = false) {
    if (!fromNet) this.scene.onEvents(ev, this.m);
    const s = this.o.sound;
    if (!s) return;
    for (const e of ev) {
      switch (e.k) {
        case 'throw': s.play(e.shot === 'normal' ? 'volleyHit' : 'tankFire'); if (e.just) s.play('boost', { volume: 0.7 }); break;
        case 'special': s.play('cutin'); break;
        case 'hit': s.play(e.special ? 'tankBoom' : 'survHurt'); if (this.o.vibrate && this.m.p[e.p].team === this.o.mySide && 'vibrate' in navigator) try { navigator.vibrate(40); } catch { /* 없음 */ } break;
        case 'catch':
          s.play(e.special ? 'twelveRare' : 'blockPlace');
          if (e.just) {
            s.play('blockPerfect', { delay: 0.05 });
            if (this.o.vibrate && this.m.p[e.p].team === this.o.mySide && 'vibrate' in navigator) try { navigator.vibrate([20, 30, 20]); } catch { /* 없음 */ }
          }
          break;
        case 'glow': s.play('coin'); break;
        case 'out': s.play('survBossDown'); break;
        case 'whistle': s.play(e.why === 'start' ? 'raceGo' : e.why === 'end' ? 'goal' : 'raceFoul'); break;
        case 'jump': s.play('jump'); break;
        case 'bounce': s.play('land', { volume: 0.5 }); break;
        case 'pickup': s.play('click'); break;
        case 'overtime': s.play('walkWarn'); s.playBgm('dodge', 'boss'); break;
        case 'quake': s.play('tankBigBoom'); break;
        case 'revive': s.play('survLevel'); break;
        case 'sub': s.play('raceGo'); break;
        default: break;
      }
    }
  }

  // ---------------------------------------------------------------- 멈춤 · 끝

  private pauseToggle() {
    if (this.ended || this.m.over) return;
    if (this.o.mode !== 'solo') {
      this.askQuit();
      return;
    }
    this.pause(!this.paused);
  }

  pause(on: boolean) {
    if (this.o.mode !== 'solo' || this.ended) return;
    this.paused = on;
    if (on) this.input.release();
    else this.input.clear();
    const ov = $('pauseOv');
    ov.classList.toggle('hidden', !on);
    if (on) {
      ov.innerHTML = `<div class="panel pop"><h2>멈춤</h2><div class="popbtns"><button class="btn primary" id="pResume">▶ 계속</button><button class="btn" id="pSound">🎵 소리</button><button class="btn" id="pQuit">그만두기</button></div><p class="hint">${esc(this.o.quitText)}</p>${window.matchMedia('(pointer: coarse)').matches ? `<p class="hint">${TOUCH_HINT}</p>` : ''}</div>`;
      $('pResume').onclick = () => this.pause(false);
      $('pSound').onclick = () => this.o.sound?.openSoundSettings();
      $('pQuit').onclick = () => this.end(-1, 'quit');
    }
    this.last = performance.now();
    this.kick();
  }

  private askQuit() {
    const ov = $('pauseOv');
    ov.classList.remove('hidden');
    ov.innerHTML = `<div class="panel pop"><h2>항복할까요?</h2><p class="hint">이번 경기는 패배로 기록돼요</p><div class="popbtns"><button class="btn primary" id="qNo">▶ 계속</button><button class="btn" id="qYes">🏳️ 항복</button></div></div>`;
    $('qNo').onclick = () => ov.classList.add('hidden');
    $('qYes').onclick = () => {
      ov.classList.add('hidden');
      if (this.ended || this.m.over) return; // 창을 띄운 사이 휘슬이 울렸으면 정해진 결과대로
      this.o.net?.send({ t: 'quit' });
      this.end((1 - this.o.mySide) as 0 | 1, 'quit');
    };
  }

  private end(winner: 0 | 1 | -1, how: EndInfo['how']) {
    if (this.ended) return;
    this.ended = true;
    if (this.o.mode === 'host' && how === 'normal') this.sendSnap();
    cancelAnimationFrame(this.raf);
    this.destroy();
    this.o.onEnd({ winner, how, m: this.m });
  }

  destroy() {
    this.ended = true;
    cancelAnimationFrame(this.raf);
    this.offs.forEach((f) => f());
    this.offs = [];
    this.input.destroy();
    this.paintCoach('');
    $('pauseOv').classList.add('hidden');
    $('play').classList.add('hidden');
    document.body.classList.remove('in-game');
  }
}

/** 글자가 바뀔 때만 쓴다 (매 프레임 쓰면 brand.js 의 MutationObserver 가 초당 60번 깨어난다) */
function setText(el: HTMLElement, v: string) {
  if (el.textContent !== v) el.textContent = v;
}

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
