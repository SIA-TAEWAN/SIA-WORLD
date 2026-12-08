/**
 * 경기 화면 하나: 캔버스 + 위 HUD(양 팀 내야 선수 — 살아 있음 / 탈락 · 남은 시간) + 아래 조작 버튼.
 *  - 'solo' : 이 기기가 시뮬레이션을 돌린다 (리그 · 연습). Esc / ⏸ 로 멈춤.
 *  - 'host' : 대전 방장 — 시뮬레이션을 돌리고 상대 조작을 받아 넣고, 상태를 20Hz 로 보낸다.
 *  - 'guest': 대전 손님 — 받은 상태를 그리고 내 조작만 보낸다 (화면은 좌우를 뒤집어 내 팀이 왼쪽).
 * 연결이 3초 넘게 끊기면 멈추고 30초 기다린다. 그래도 안 오면 남은 사람의 승리.
 */
import { CHARS, TICK_HZ, playerDef } from '../game/data.ts';
import { NO_PAD, createMatch, step, type Match, type MatchSetup, type Pad, type SimEvent } from '../game/sim.ts';
import { Input } from './input.ts';
import { Scene, preloadTeams } from './scene.ts';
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
}

const $ = (id: string) => document.getElementById(id)!;
const TICK_MS = 1000 / TICK_HZ;
const LINK_WAIT = 3000;
const LINK_GIVEUP = 30000;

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
  private actHolding: boolean | null = null;
  private lastPadSent = '';
  private lastHeard = performance.now();
  private waitingSince = 0;
  private pendingEv: SimEvent[] = [];
  private snapSeq = 0;
  private lastSnap = -1;

  constructor(private o: PlayOpts) {
    this.m = createMatch(o.setup);
    const canvas = $('stage') as HTMLCanvasElement;
    this.scene = new Scene(canvas);
    this.scene.myTeam = o.mySide;
    this.scene.mirror = o.mySide === 1;
    this.scene.arena = !!o.arena;
    this.input = new Input($('play'));
    this.input.vibrate = o.vibrate;
    document.body.classList.add('in-game');
    $('play').classList.remove('hidden');
    $('pauseBtn').textContent = o.mode === 'solo' ? '⏸' : '🏳️';
    $('pauseBtn').setAttribute('aria-label', o.mode === 'solo' ? '멈춤' : '항복');
    $('emotes').classList.toggle('hidden', o.mode === 'solo');
    this.buildHud();
    const onResize = () => this.scene.resize();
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
    const vis = () => { if ((document.hidden || upright()) && o.mode === 'solo' && !this.paused) this.pause(true); };
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('resize', vis);
    window.addEventListener('orientationchange', vis);
    this.offs.push(() => {
      document.removeEventListener('visibilitychange', vis);
      window.removeEventListener('resize', vis);
      window.removeEventListener('orientationchange', vis);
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
      el.innerHTML = `<div class="tname" data-nobrand>${esc(this.m.names[t])}</div>` + `<div class="pls">${list.map((q) => `<span class="pl" data-i="${q.i}">${playerDef(q.id).art === 'zodiac' ? CHARS[q.id as keyof typeof CHARS]?.emoji ?? '' : '👹'}</span>`).join('')}</div>`;
    };
    const me = this.o.mySide;
    side(me, $('hudL'));
    side((1 - me) as 0 | 1, $('hudR'));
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
    const sec = m.overtime ? Math.max(0, 90 - Math.floor(m.otTime / 60)) : Math.ceil(m.time / 60);
    $('hTime').textContent = m.overtime ? '연장' : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    $('hTime').classList.toggle('hot', !m.overtime && sec <= 10);
    let msg = '';
    if (m.kick > 0) msg = m.kick > 40 ? '준비!' : '시작!';
    else if (this.waitingSince) msg = `상대 연결을 기다려요… ${Math.max(0, Math.ceil((LINK_GIVEUP - (performance.now() - this.waitingSince)) / 1000))}`;
    const b = $('banner');
    b.textContent = msg;
    b.classList.toggle('on', !!msg);
    // 공을 가졌을 때 / 아닐 때 버튼 강조
    const my = m.p[m.ctrl[this.o.mySide]];
    const holding = m.ball.mode === 'held' && m.ball.owner === my?.i;
    $('controls').classList.toggle('holding', holding);
    // 던지기/받기 한 버튼: 공을 들었으면 던지기, 아니면 받기 (실제로 고르는 건 시뮬레이션 — sim.ts Pad.act)
    if (holding !== this.actHolding) {
      this.actHolding = holding;
      const act = document.getElementById('cAct');
      if (act) act.textContent = holding ? '던지기' : '받기';
    }
  }

  // ---------------------------------------------------------------- 돌리기

  private loop(t: number) {
    if (this.ended) return;
    this.raf = requestAnimationFrame((n) => this.loop(n));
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
    this.scene.draw(this.m, this.frame);
    this.paintHud();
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
    } else if (performance.now() - this.waitingSince > LINK_GIVEUP) this.end(this.o.mySide, 'left');
    return true;
  }

  private tick() {
    const mine = this.input.take(this.scene.mirror);
    let ev: SimEvent[];
    if (this.o.mode === 'solo') {
      ev = step(this.m, this.o.mySide === 0 ? [mine, null] : [null, mine]);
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
    this.o.net?.send({ t: 'snap', s: snap });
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
      this.o.net?.send({ t: 'pad', p: packed });
    }
    if (this.linkDown()) return;
    if (this.m.over && this.m.overT > 120 && !this.ended) this.end(this.m.over.winner, 'normal');
  }

  private onNet(msg: { t: string; [k: string]: unknown }) {
    this.lastHeard = performance.now();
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
        case 'throw': s.play(e.shot === 'normal' ? 'volleyHit' : 'tankFire'); break;
        case 'special': s.play('cutin'); break;
        case 'hit': s.play(e.special ? 'tankBoom' : 'survHurt'); if (this.o.vibrate && this.m.p[e.p].team === this.o.mySide && 'vibrate' in navigator) try { navigator.vibrate(40); } catch { /* 없음 */ } break;
        case 'catch': s.play(e.special ? 'twelveRare' : 'blockPlace'); break;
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
    this.input.clear();
    const ov = $('pauseOv');
    ov.classList.toggle('hidden', !on);
    if (on) {
      ov.innerHTML = `<div class="panel pop"><h2>멈춤</h2><div class="popbtns"><button class="btn primary" id="pResume">▶ 계속</button><button class="btn" id="pSound">⚙️ 소리</button><button class="btn" id="pQuit">그만두기</button></div><p class="hint">${esc(this.o.quitText)}</p></div>`;
      $('pResume').onclick = () => this.pause(false);
      $('pSound').onclick = () => this.o.sound?.openSoundSettings();
      $('pQuit').onclick = () => this.end(-1, 'quit');
    }
    this.last = performance.now();
  }

  private askQuit() {
    const ov = $('pauseOv');
    ov.classList.remove('hidden');
    ov.innerHTML = `<div class="panel pop"><h2>항복할까요?</h2><p class="hint">항복하면 이번 경기는 패배로 기록돼요.</p><div class="popbtns"><button class="btn" id="qNo">계속하기</button><button class="btn primary" id="qYes">🏳️ 항복</button></div></div>`;
    $('qNo').onclick = () => ov.classList.add('hidden');
    $('qYes').onclick = () => {
      ov.classList.add('hidden');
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
    $('pauseOv').classList.add('hidden');
    $('play').classList.add('hidden');
    document.body.classList.remove('in-game');
  }
}

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
