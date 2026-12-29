/**
 * 전투 화면: 옆에서 본 전장 (팀 0 = 왼쪽 = 나). 1초 60틱 고정으로 stepBattle, 틱마다 내 입력을 LogWriter 에 적는다.
 * 조종: 병종 버튼(보병 · 기병 · 포병) + 고른 병종의 버튼(보병 전진 · 뒤로 · 줄 ▲▼ · 모여/흩어져 · 일제 사격 / 기병 돌진 · 줄 ▲▼ /
 *   포병 각도 ▲▼ · 🎯 포탄 줄 ▲▼ · 발사) + 후퇴. 대형 · 포탄 줄은 화면이 들고 있다가 틱마다 입력 칸(FORM · TLANE)으로 늘 보낸다.
 * 키보드: 1 2 3 병종 · → / D / Space 전진 · 돌진 · 발사 · ← / A 뒤로 · ↑ ↓ 줄 옮기기(보병 · 기병) · 포 각도(포병) · Z X 포탄 줄 ▲▼ ·
 *   C 모여 · V 흩어져 · G 일제 사격 · R 후퇴 · T 자동 켜기/끄기 · Esc 멈춤
 * 🤖 자동 (ui/pilot.ts): 처음엔 꺼져 있다 (직접 조종) — 혼자 하기의 이 기기 첫 전투만 켜고 시작한다 (firstHint). 켜면 자동 AI(부관)가 내 진영 입력을 낸다 (버튼은 흐리게, 고른 병종 · 대형 · 포탄 줄 표시는 AI 를 따라간다).
 *   자동 중에는 AUTO 비트가 함께 기록되어 내 병사의 사격 · 장전이 90% 빠르기 (battle.ts BTL.autoSpeedPct).
 *   [🤖 자동] 을 누르거나 병종 · 이동 버튼 · 키를 누르면 꺼지고 내가 조종한다. 기록에는 실제로 쓴 입력이 들어간다.
 * 처음 전투(이 기기 localStorage siawar:battleHint)에는 하는 법 안내 #bHint 를 띄운다.
 * 지면 배너 둘째 줄에 까닭 한 줄 (loseTip: 병력 차이 · 적 요새 · 공격 시간 끝 · 자동 권하기).
 *
 * 1:1 대전 (net): 팀 = 진영. 방장 기기('host')는 틱마다 내 입력(Pilot) + 상대 입력(net.other: 받은 입력, 상대가 자동이면 방장이 돌리는 상대 자동 AI)으로
 * 계산하고 net.onStep 으로 알린다. 손님('guest')은 받은 틱 입력(net.pull)으로 같은 시뮬을 돌려 그리고, 내 입력 · 자동 여부는 net.sendIn 으로 보낸다.
 * 역할은 판 중에 바뀔 수 있다 (숨긴 탭).
 * 내 진영이 팀 1 이면 화면을 좌우로 뒤집어 그린다 (내 군대가 늘 왼쪽). 멈춤 없음 (⏸ = 소리 설정).
 */
import {
  ART, BACK, BTL, CAV, DOWN, FORM, FP, GO, INF, LogWriter, RETREAT, SIDE_ZODIAC, ST, TPS, UP, VOLLEY, aliveCount, cos1024, createBattle, formBits,
  groundAt, shellFall, sin1024, stepBattle, tlaneBits,
  type Battle, type BattleAi, type BattleConfig, type BattleResult, type Side, type Terrain,
} from '../rules.ts';
import { Pilot } from './pilot.ts';
import { unpackTick } from '../net/duelSync.ts';
import { H, INK, Pad, TEAM, TEAM_DARK, Ticker, W, backdropReady, beginFrame, drawBackdrop, sideExtra, drawBand, drawFlag, drawMusket, drawSide, fitCanvas, roundRect, sideScale, type View } from './draw.ts';
import { ART as PIC, HORSE, SF, SIDE_FEET, bgGround, img, pattern, pfxUrl, propUrl, sideHand, tinted, type PropArt } from '../assets.ts';
import { PixelFx } from '../../../../shared/pixelfx.js';

export interface BattleHooks {
  sfx(name: string, o?: { volume?: number; rate?: number }): void;
  vibe(p: number | number[]): void;
  /** 후퇴할지 묻기 (멈춘 채로) */
  askRetreat(): Promise<boolean>;
  /** Esc · 탭 가림 → 멈춤 창 (닫으면 resume) */
  onPause(): void;
  onEnd(r: BattleResult, log: string): void;
  /**
   * 연습 (기록되지 않는 판): 첫 전투 안내는 보여 주되 '봤음'으로 적지 않고 자동(부관)으로 시작하지도 않는다
   * — 첫 혼자 하기 전투의 안내 · 자동 시작이 연습 때문에 사라지지 않게
   */
  practice?: boolean;
}

/** 1:1 대전 연결 */
export interface BattleNet {
  myTeam: 0 | 1;
  /** [팀 0 장군, 팀 1 장군] */
  generals: [string, string];
  role(): 'host' | 'guest';
  /** 방장: 상대 팀 이번 틱 입력 */
  other(b: Battle): number;
  /** 방장: 한 틱 계산함 (팀0, 팀1 입력) */
  onStep(b0: number, b1: number): void;
  /** 손님: 다음 틱 입력 packTick(팀0, 팀1), 아직 없으면 null */
  pull(): number | null;
  /** 손님: 받아 두고 아직 안 돌린 틱 수 */
  backlog(): number;
  /** 손님: 내 입력 · 자동 켜짐 (틱마다 — 자동이면 방장이 내 자리의 자동 AI 를 돌린다) */
  sendIn(bits: number, auto: boolean): void;
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
/** 연습 전투에서 이 탭이 이미 보여 준 첫 전투 안내 (기기에는 적지 않으니 탭마다 한 번) */
let practiceHintShown = false;
export const TERRAIN_NAME: Record<Terrain, string> = { field: '들판', forest: '숲', mountain: '산', river: '강' };
export const TERRAIN_TIP: Record<Terrain, string> = {
  field: '탁 트인 들판 — 기병 돌진이 잘 통해요',
  forest: '숲 — 총알이 잘 안 맞고 기병이 느려요',
  mountain: '산 — 가운데 언덕을 오를 땐 느려요. 포탄이 언덕에 막혀요',
  river: '강 — 다리를 포탄으로 무너뜨리면 건널 수 없어요',
};
const GROUND = 360;
const laneY = (lane: number) => GROUND + 12 + lane * 16;
const RIVER_X0 = BTL.bridge.x0;
const RIVER_X1 = BTL.bridge.x1;
/**
 * 강 그림(w-river 1920×960 을 높이 540 = 0.5625 배): 그림의 나무다리(그림 x 640~1402, 기둥 머리 y 572, 기둥 끝 y 700)가 코드 다리 뒤에 숨도록
 * 맨땅 띠 윗선을 RIVER_BG_GROUND 에 두고 RIVER_BG_SHIFT 만큼 왼쪽으로 민다 → 그림 다리 = 화면 x 265~694, y 364~436.
 * 코드 다리는 그보다 조금 넓게(BRIDGE_L~R), 물은 그림 다리 아래 물이 띠에 닿는 곳(그림 y 740 → 화면 458, x 699~1347 → 298~663)부터.
 */
const RIVER_BG_GROUND = 468;
const RIVER_BG_SHIFT = 35;
const BRIDGE_L = 258;
const BRIDGE_R = 702;
const WATER_Y = 456;
const WATER_L = 300;
const WATER_R = 662;
/** 산 전투의 땅 윗선 (화면 y) — 화면 밖 x 는 평지 */
const hillTop = (x: number): number => GROUND + 4 - groundAt('mountain', Math.max(0, Math.min(W, x)) * FP) / FP;
/** 기병 그리기 크기 배율 (보병 대비) · 줄마다 더 내리는 px · 줄별 앞뒤 엇갈림 px (뒷줄 = 0 이 가장 앞) — 모두 그리기만 */
const CAV_SIZE = 1.24;
const CAV_LANE_GAP = 6;
const CAV_STAGGER = [24, 8, -8, -24];
/** 달리기 run1 → run2 → run3 → run2 (run4 는 낮게 웅크린 자세라 넣으면 너무 튄다) */
const RUN = [SF.run1, SF.run2, SF.run3, SF.run2];
/** 쓰러진 기병 그리기 시간 (초): 기수는 뒤로 튕겨 떨어지고, 빈 말은 제 진영 쪽으로 달아난다 (열차 습격의 맞아 떨어지는 적처럼) */
const CAV_FALL = 2.4;

/** 움직임 줄이기 설정: 흔들림 · 번쩍임 · 색종이를 뺀다 */
const CALM = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const CHEER_COLS = ['#FFD34D', '#FF8FA3', '#4AA8FF', '#4CB86A', '#FFFFFF'];
interface Fx { k: 'tracer' | 'boom' | 'slash' | 'flash' | 'smoke' | 'block'; x: number; y: number; x2?: number; y2?: number; r?: number; t: number; life: number; team: number; /** 향하는 쪽 (1 오른쪽 · −1 왼쪽) */ d?: number }

export class BattlePlay {
  readonly b: Battle;
  /** 팀 0 입력 기록 (혼자 하기 = 내 기록) */
  readonly log = new LogWriter();
  /** 팀 1 입력 기록 (1:1 대전) */
  readonly log1 = new LogWriter();
  private ai: BattleAi | null;
  /** 🤖 자동 (내 진영 입력) */
  readonly pilot: Pilot;
  private net: BattleNet | null;
  /** 내 팀 (혼자 하기 = 0) */
  private my: 0 | 1;
  private hooks: BattleHooks;
  private cv = $<HTMLCanvasElement>('btlCv');
  private ctx = this.cv.getContext('2d')!;
  private view: View = { s: 1, ox: 0, oy: 0, dpr: 1, cw: W, ch: H };
  private ticker: Ticker;
  private pad = new Pad();
  private sel: 0 | 1 | 2 = INF;
  /** 내가 정한 보병 대형 · 포탄 줄 (틱마다 입력 칸으로 보낸다, 자동 중에는 AI 를 따라간다) */
  private form: number = FORM.normal;
  private tlane: number = BTL.art.lane;
  private fx: Fx[] = [];
  /** pixelfx (주인 2026-12-08: "전부 다 넣어줘"): 칼에 맞음 · 포탄 터짐 위 불꽃 (SpriteCook 그림 위에 겹친다) */
  private pfx = new PixelFx(pfxUrl);
  private dead = new Map<number, number>();
  /** 병사별 마지막으로 쏘거나 휘두른 때 (그리기 시간) — 쿨다운이 다시 늘어난 것을 보고 안다 */
  private fired = new Map<number, number>();
  private lastCd = new Map<number, number>();
  private time = 0;
  private wantRetreat = false;
  private ended = false;
  private endWait = 0;
  /** 화면 흔들림 (px) · 번쩍임 (0~1) · 쓰러짐 소리를 마지막으로 낸 때 — 모두 그리기만 */
  private shake = 0;
  private flashA = 0;
  private dieSfxAt = -9;
  /** 이겼을 때: 끝난 뒤 흐른 시간 (초, -1 = 아님) · 떨어지는 색종이 */
  private winT = -1;
  private cheer: { x: number; y: number; vx: number; vy: number; c: string; r: number }[] = [];
  private ready = 1.2;
  private asking = false;
  paused = false;
  private off: (() => void)[] = [];
  /** 진영 (색 · 띠): [팀 0, 팀 1] */
  private sides: [Side, Side];
  private bg: 'field' | 'mountain' | 'forest' | 'river';
  private lastHud = '';
  private waitT = 0;

  constructor(cfg: BattleConfig, ai: BattleAi | null, humanSide: Side, general: string, hooks: BattleHooks, net: BattleNet | null = null) {
    this.b = createBattle(cfg);
    this.ai = ai;
    this.net = net;
    this.my = net?.myTeam ?? 0;
    this.pilot = new Pilot(this.my, cfg.seed);
    this.hooks = hooks;
    this.sides = net ? [0, 1] : [humanSide, (1 - humanSide) as Side];
    this.generals = net ? net.generals : [general, ''];
    this.bg = cfg.terrain;
    this.cfg = cfg;
    $('battle').classList.remove('ended');
    this.general = general;
    this.ticker = new Ticker(() => this.tick(), dt => this.frame(dt));
    this.bind();
    this.resize();
    this.setSel(INF);
    this.setForm(this.b.form[this.my]);
    this.setTlane(this.b.tgt[this.my]);
    this.setAuto(false, false);
    $('bTerrain').textContent = `${TERRAIN_NAME[cfg.terrain]} 전투`;
    // 요새 · 수도를 지키는 쪽: 맞아도 23% 를 흙벽이 막는다 (힘 약 130%)
    const fort = $('bFort');
    fort.classList.toggle('hidden', !cfg.fort);
    fort.textContent = !cfg.fort ? '' : cfg.defender === this.my ? '🏰 요새 방어 +30%' : '🏰 적 요새 방어 +30%';
    this.hud();
    // 첫 전투 안내가 떠 있으면 닫을 때까지 전투를 멈춰 두고, 닫으면 '전투 준비!' (안내와 배너가 겹치지 않게)
    let waiting = 0;
    let begun = false;
    this.firstHint(() => {
      begun = true;
      cancelAnimationFrame(waiting);
      this.banner('전투 준비!');
      hooks.sfx('survBossWarn');
      this.ticker.start();
    });
    // 안내가 떠 있는 동안에도 전장을 그린다 (그림이 늦게 와도 보이게) — 안 그리면 안내 뒤가 까맣다
    if (!begun) {
      const show = () => { this.draw(); waiting = requestAnimationFrame(show); };
      waiting = requestAnimationFrame(show);
      this.off.push(() => cancelAnimationFrame(waiting));
    }
  }
  private general: string;
  private generals: [string, string];
  private cfg: BattleConfig;
  /** 이 전투에서 🤖 자동을 한 번이라도 켰나 (진 까닭에 '자동을 켜 보세요'를 붙일지) */
  private autoUsed = false;

  resize = (): void => {
    this.view = fitCanvas(this.cv);
    this.lifted = false;
  };

  /**
   * 가로 휴대폰처럼 낮은 화면에서는 960×540 이 높이에 꽉 차서 아래 줄(3번 줄) 병사가 오른쪽 아래 버튼(줄 ▲▼ · 모여 …) 밑에 깔린다.
   * 맨 아래 줄 발밑(기병 줄 간격 포함)이 버튼 윗선보다 위에 오도록 세계를 위로 올린다 (위쪽 하늘은 HUD 밑).
   * 버튼 아래로 드러난 곳은 땅 · 물을 이어 그린다. 그리기만 — 계산 · 입력은 그대로. 화면이 보일 때 한 번 잰다.
   */
  private lift(): void {
    if (this.lifted) return;
    if ($('battle').classList.contains('hidden')) return;
    this.lifted = true;
    let top = Infinity;
    for (const el of document.querySelectorAll<HTMLElement>('#battle .units button, #bActs button')) {
      const r = el.getBoundingClientRect();
      if (r.height > 0) top = Math.min(top, r.top);
    }
    if (!Number.isFinite(top)) return;
    const v = this.view;
    const need = v.oy + (laneY(3) + 3 * CAV_LANE_GAP + 4) * v.s - (top - 4);
    if (need > 0) v.oy -= Math.min(need, 60);
  }
  private lifted = false;
  /** 캔버스 아래 끝의 세계 y (위로 올렸으면 H 보다 크다) */
  private Y1 = H;

  private banner(t: string, cls = ''): void {
    const el = $('bBanner');
    el.textContent = t;
    el.className = `banner on ${cls}`;
  }

  // ---------------------------------------------------------------- 입력

  private setSel(t: 0 | 1 | 2): void {
    this.sel = t;
    for (const [id, k] of [['bInf', INF], ['bCav', CAV], ['bArt', ART]] as const) $(id).classList.toggle('sel', k === t);
    $('bActs').dataset.sel = String(t);
    $('bGo').textContent = t === INF ? '전진 ▶' : t === CAV ? '돌진!' : '발사!';
    $('bUp').setAttribute('aria-label', t === ART ? '포 각도 올리기' : '한 줄 위로');
    $('bDown').setAttribute('aria-label', t === ART ? '포 각도 내리기' : '한 줄 아래로');
    this.lastHud = '';
  }

  /** 보병 대형 (FORM): 같은 것을 다시 누르면 기본 */
  private setForm(f: number): void {
    this.form = f;
    $('bClose').classList.toggle('sel', f === FORM.closed);
    $('bOpen').classList.toggle('sel', f === FORM.open);
  }
  private setTlane(l: number): void {
    this.tlane = Math.max(0, Math.min(3, l));
    $('bTL').textContent = `🎯${this.tlane + 1}줄`;
  }

  /** 처음 전투면 안내를 띄우고 닫을 때(누르거나 15초) go, 아니면 바로 go */
  private firstHint(go: () => void): void {
    const el = $('bHint');
    let seen = true;
    try { seen = localStorage.getItem('siawar:battleHint') === '1'; } catch { /* 저장 못 함 = 안 보임 */ }
    // 1:1 은 방장 기기가 시간을 재므로 기다리지 않는다 (안내만 보여 준다)
    const practice = !!this.hooks.practice;
    if (practice && practiceHintShown) seen = true;
    $('bHintAuto').classList.toggle('hidden', seen || !!this.net || practice);
    if (seen || this.net) {
      if (seen) el.classList.add('hidden');
      else this.showHint(el, () => {});
      go();
      return;
    }
    // 혼자 하기의 이 기기 첫 전투는 🤖 자동(부관)으로 시작한다: 처음 온 사람이 버튼 13개를 모르고 혼자 싸우면
    // 첫 전투를 거의 진다 (서툰 사람 봇: 보통 AI 상대 첫 전투 27% → 부관 57%). 버튼을 누르면 바로 직접 조종(takeOver).
    // 연습은 직접 조종을 익히는 판이라 자동으로 시작하지 않는다 (안내만 보고 닫으면 시작)
    if (practice) practiceHintShown = true;
    else this.setAuto(true, false);
    this.showHint(el, go);
  }

  private showHint(el: HTMLElement, done: () => void): void {
    // 1:1 에서 본 안내는 '봤음'으로 치지 않는다: 첫 혼자 하기 전투가 자동(부관)으로 시작하도록
    if (!this.net && !this.hooks.practice) {
      try { localStorage.setItem('siawar:battleHint', '1'); } catch { /* 그대로 */ }
    }
    el.classList.remove('hidden');
    let shut = false;
    const stage = $('battle');
    /** 안내를 치운다 (한 번만): 타이머 · 누름 듣기를 함께 거둔다 */
    const hide = (): boolean => {
      if (shut) return false;
      shut = true;
      window.clearTimeout(timer);
      stage.removeEventListener('pointerdown', close, true);
      el.classList.add('hidden');
      return true;
    };
    const close = () => { if (hide()) done(); };
    // 안내를 누르거나 전투 화면 어디를 눌러도 닫힌다 (누른 버튼은 그대로 들어간다)
    stage.addEventListener('pointerdown', close, { once: true, capture: true });
    const timer = window.setTimeout(close, 15000);
    // 안내가 떠 있는 채로 전투가 치워지면 (연습 그만하기 · 포기) 안내만 거두고 done 은 부르지 않는다
    // — 남은 타이머 · 누름이 끝난 전투의 '전투 준비!' 와 그리기를 뒤늦게 시작하지 않게
    this.off.push(() => { hide(); });
  }

  /** 내가 누른 버튼 입력 (후퇴 빼고) */
  private bits(): number {
    const p = this.pad;
    let v: number = this.sel | formBits(this.form) | tlaneBits(this.tlane);
    if (p.on('go')) v |= GO;
    if (this.sel === INF && p.on('back')) v |= BACK;
    // 포병 = 각도 (누르는 동안), 보병 · 기병 = 한 줄 옮기기 (누른 순간)
    if (p.on('up')) v |= UP;
    if (p.on('down')) v |= DOWN;
    if (p.on('volley')) v |= VOLLEY;
    return v;
  }
  /** 이번 틱 내 진영 입력: 자동이면 자동 AI, 아니면 버튼 (+ 후퇴) */
  private myBits(): number {
    return this.pilot.bits(this.b, this.bits(), this.wantRetreat);
  }

  /** 🤖 자동 켜기 · 끄기 */
  setAuto(on: boolean, sound = true): void {
    const was = this.pilot.auto;
    this.pilot.auto = on;
    if (on) this.autoUsed = true;
    const btn = $('bAuto');
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', String(on));
    const lab = btn.querySelector('b');
    if (lab) lab.textContent = on ? '켜짐' : '꺼짐';
    $('battle').classList.toggle('auto', on);
    if (on) this.pad.clear();
    if (sound && was !== on) {
      this.hooks.sfx('click');
      if (this.ready <= 0 && !this.ended) {
        this.banner(on ? '🤖 자동으로 싸워요' : '✋ 직접 조종해요', 'small');
        clearTimeout(this.autoBannerT);
        this.autoBannerT = window.setTimeout(() => { if (!this.ended) this.clearBanner(); }, 1100);
      }
    }
  }
  private autoBannerT = 0;
  /** 자동 중에 조종 버튼 · 키를 누르면 바로 직접 조종 (누른 것도 그대로 들어간다) */
  private takeOver(): void {
    if (this.pilot.auto && !this.ended) this.setAuto(false);
  }

  private bind(): void {
    const on = <K extends keyof WindowEventMap | 'visibilitychange'>(t: Window | Document, ev: K, fn: (e: K extends keyof WindowEventMap ? WindowEventMap[K] : Event) => void) => {
      t.addEventListener(ev, fn as EventListener);
      this.off.push(() => t.removeEventListener(ev, fn as EventListener));
    };
    const autoBtn = (e: Event) => { e.preventDefault(); this.setAuto(!this.pilot.auto); };
    $('bAuto').addEventListener('click', autoBtn);
    this.off.push(() => $('bAuto').removeEventListener('click', autoBtn));
    const take = () => this.takeOver();
    for (const id of ['bGo', 'bBack', 'bUp', 'bDown', 'bVolley']) {
      $(id).addEventListener('pointerdown', take);
      this.off.push(() => $(id).removeEventListener('pointerdown', take));
    }
    this.pad.bind($('bGo'), 'go');
    this.pad.bind($('bBack'), 'back');
    this.pad.bind($('bUp'), 'up');
    this.pad.bind($('bDown'), 'down');
    this.pad.bind($('bVolley'), 'volley');
    const tap = (id: string, fn: () => void) => {
      const h = (e: Event) => { e.preventDefault(); this.takeOver(); fn(); this.hooks.sfx('click'); };
      $(id).addEventListener('pointerdown', h);
      this.off.push(() => $(id).removeEventListener('pointerdown', h));
    };
    tap('bClose', () => this.setForm(this.form === FORM.closed ? FORM.normal : FORM.closed));
    tap('bOpen', () => this.setForm(this.form === FORM.open ? FORM.normal : FORM.open));
    tap('bTlUp', () => this.setTlane(this.tlane - 1));
    tap('bTlDown', () => this.setTlane(this.tlane + 1));
    for (const [id, k] of [['bInf', INF], ['bCav', CAV], ['bArt', ART]] as const) {
      const fn = (e: Event) => { e.preventDefault(); this.takeOver(); this.setSel(k); this.hooks.sfx('click'); };
      $(id).addEventListener('pointerdown', fn);
      this.off.push(() => $(id).removeEventListener('pointerdown', fn));
    }
    const ret = () => void this.retreat();
    $('bRetreat').addEventListener('click', ret);
    this.off.push(() => $('bRetreat').removeEventListener('click', ret));
    const pause = () => this.pause();
    $('bPause').addEventListener('click', pause);
    this.off.push(() => $('bPause').removeEventListener('click', pause));
    const key = (e: KeyboardEvent, down: boolean) => {
      const k = e.key;
      const map: Record<string, string> = {
        ArrowRight: 'go', d: 'go', D: 'go', ' ': 'go', ArrowLeft: 'back', a: 'back', A: 'back', ArrowUp: 'up', w: 'up', W: 'up', ArrowDown: 'down', s: 'down', S: 'down',
      };
      if (map[k]) {
        e.preventDefault();
        if (down && !e.repeat) this.takeOver();
        if (down) this.pad.keys.add(map[k]);
        else this.pad.keys.delete(map[k]);
        return;
      }
      if (!down || e.repeat) return;
      if (k === '1' || k === 'q' || k === 'Q') { this.takeOver(); this.setSel(INF); }
      else if (k === '2' || k === 'e' || k === 'E') { this.takeOver(); this.setSel(CAV); }
      else if (k === '3' || k === 'f' || k === 'F') { this.takeOver(); this.setSel(ART); }
      else if (k === 'z' || k === 'Z') { this.takeOver(); this.setTlane(this.tlane - 1); }
      else if (k === 'x' || k === 'X') { this.takeOver(); this.setTlane(this.tlane + 1); }
      else if (k === 'c' || k === 'C') { this.takeOver(); this.setForm(this.form === FORM.closed ? FORM.normal : FORM.closed); }
      else if (k === 'v' || k === 'V') { this.takeOver(); this.setForm(this.form === FORM.open ? FORM.normal : FORM.open); }
      else if (k === 'g' || k === 'G') { this.takeOver(); this.pad.tap('volley'); }
      else if (k === 't' || k === 'T') this.setAuto(!this.pilot.auto);
      else if (k === 'r' || k === 'R') void this.retreat();
      else if (k === 'Escape' || k === 'p' || k === 'P') this.pause();
    };
    on(window, 'keydown', e => key(e, true));
    on(window, 'keyup', e => key(e, false));
    on(window, 'blur', () => this.pad.clear());
    on(window, 'resize', this.resize);
    on(document, 'visibilitychange', () => { this.pad.clear(); if (document.hidden && !this.net) this.pause(); });
  }

  pause(): void {
    if (this.ended || this.paused || this.asking) return;
    // 1:1 대전은 멈추지 않는다 (소리 설정만)
    if (this.net) { this.hooks.onPause(); return; }
    this.paused = true;
    this.ticker.running = false;
    this.pad.clear();
    this.hooks.onPause();
  }
  resume(): void {
    if (this.ended) return;
    this.paused = false;
    if (this.ready <= 0) this.ticker.running = true;
  }

  private async retreat(): Promise<void> {
    if (this.ended || this.asking || this.wantRetreat) return;
    this.asking = true;
    if (!this.net) this.ticker.running = false;
    this.pad.clear();
    const ok = await this.hooks.askRetreat();
    this.asking = false;
    if (ok) this.wantRetreat = true;
    // 준비 시간(ready) 중에 물었다가 그 뒤에 대답해도 다시 돈다 (frame 은 asking 중이면 켜지 않음, 1:1 포함)
    if (this.ready <= 0 && !this.paused && !this.ended) this.ticker.running = true;
  }

  dispose(): void {
    this.ticker.stop();
    this.pad.dispose();
    this.off.forEach(f => f());
    this.off = [];
  }

  // ---------------------------------------------------------------- 틱

  private tick(): void {
    const b = this.b;
    if (b.result) return;
    const net = this.net;
    if (!net) {
      const mine = this.myBits();
      const theirs = this.ai ? this.ai.next(b) : 0;
      stepBattle(b, mine, theirs);
      this.noteFire();
      this.log.push(mine);
      this.followAi(mine);
      this.pad.consumed();
      this.events();
      if (b.result) this.finish();
      return;
    }
    if (net.role() === 'guest') {
      const retreat = this.wantRetreat ? RETREAT : 0;
      net.sendIn(this.pilot.auto ? retreat : this.bits() | retreat, this.pilot.auto);
      this.pad.consumed();
      // 아주 많이 밀렸으면(다시 들어와 처음부터 받음) 효과 없이 바로 따라가고, 조금 밀리면 빨리 따라잡는다
      let back = net.backlog();
      for (; back > 180 && !b.result; back--) {
        const v = net.pull();
        if (v === null) break;
        this.step(...unpackTick(v), true);
      }
      const n = back > 30 ? 4 : back > 8 ? 2 : 1;
      for (let i = 0; i < n && !b.result; i++) {
        const v = net.pull();
        if (v === null) break;
        this.step(...unpackTick(v));
      }
      return;
    }
    const mine = this.myBits();
    const theirs = net.other(b);
    const [b0, b1] = this.my === 0 ? [mine, theirs] : [theirs, mine];
    this.pad.consumed();
    this.step(b0, b1);
    net.onStep(b0, b1);
  }

  private step(b0: number, b1: number, quiet = false): void {
    const b = this.b;
    stepBattle(b, b0, b1);
    this.noteFire();
    this.log.push(b0);
    this.log1.push(b1);
    this.followAi(this.my === 0 ? b0 : b1);
    if (!quiet) this.events();
    if (b.result) this.finish();
  }

  /** 자동 중: 고른 병종 · 대형 · 포탄 줄 표시가 AI 를 따라간다 (끄면 그 자리에서 이어서 조종) */
  private followAi(mine: number): void {
    if (!this.pilot.auto) return;
    const t = mine & 3;
    if (t <= ART && t !== this.sel) this.setSel(t as 0 | 1 | 2);
    if (this.b.form[this.my] !== this.form) this.setForm(this.b.form[this.my]);
    if (this.b.tgt[this.my] !== this.tlane) this.setTlane(this.b.tgt[this.my]);
  }

  /** 그리기 전용: 쿨다운이 늘어난 병사 = 방금 쐈다 · 휘둘렀다 */
  private noteFire(): void {
    for (const s of this.b.soldiers) {
      const was = this.lastCd.get(s.id) ?? s.cd;
      if (s.cd > was + 1) this.fired.set(s.id, this.time);
      this.lastCd.set(s.id, s.cd);
    }
  }

  /** 손님: 이미 받아 둔 틱을 모두 돌린다 (방장이 되기 전에 · 끝 결정이 왔을 때 · 처음부터 다시 돌릴 때). 효과 · 소리 없이 */
  drain(): void {
    if (!this.net) return;
    for (let v = this.net.pull(); v !== null && !this.b.result; v = this.net.pull()) this.step(...unpackTick(v), true);
  }
  /** 손님: 받은 틱이 달라졌다 → 처음부터 다시 (받아 둔 곳까지 바로 따라간다) */
  restart(): void {
    (this as { b: Battle }).b = createBattle(this.b.cfg);
    this.log.reset();
    this.log1.reset();
    this.ended = false;
    this.endWait = 0;
    this.shake = 0;
    this.flashA = 0;
    this.winT = -1;
    this.cheer = [];
    this.fx = [];
    this.dead.clear();
    this.fired.clear();
    this.lastCd.clear();
    if (this.ready <= 0) this.ticker.running = true;
    this.drain();
  }
  get ticks(): number {
    return this.b.t;
  }
  get done(): boolean {
    return this.ended;
  }

  private events(): void {
    const b = this.b;
    // 그 자리 땅 높이 (px) — 산 지형에서 병사가 서 있는 높이에 효과를 맞춘다 (soldier() 와 같은 식)
    const gy = (x: number) => groundAt(b.cfg.terrain, Math.round(x * FP)) / FP;
    for (const e of b.ev) {
      const side = 'team' in e ? this.sides[e.team] : 0;
      switch (e.k) {
        case 'shot': {
          const y = laneY(e.lane) - 24 - gy(e.x);
          this.fx.push({ k: 'tracer', x: e.x, x2: e.tx, y, y2: laneY(e.tl) - 24 - gy(e.tx), t: 0, life: 0.12, team: side });
          this.fx.push({ k: 'flash', x: e.x + (e.team === 0 ? 10 : -10), y, t: 0, life: 0.1, team: side, d: e.team === 0 ? 1 : -1 });
          this.hooks.sfx('survShot', { volume: 0.35 });
          break;
        }
        case 'slash': {
          // 기병을 그린 자리와 같게: 줄마다 엇갈림(CAV_STAGGER) · 줄 사이 더 벌림 · 그린 자리 땅 높이 (soldier() 와 같은 식)
          const sx = e.x + (CAV_STAGGER[e.lane] ?? 0) * (e.team === 1 ? -1 : 1);
          const feet = laneY(e.lane) - gy(sx) + e.lane * CAV_LANE_GAP;
          this.fx.push({ k: 'slash', x: sx, y: feet, t: 0, life: 0.25, team: e.team, d: e.team === 0 ? 1 : -1 });
          // 칼이 닿는 자리(앞 reach 16 · 맞은 병사 몸)에 불꽃 한가운데
          if (e.hit && this.pfx.list.length < 30) this.pfx.play('hit', sx + (e.team === 0 ? 16 : -16), feet - 26, { scale: 0.55, flip: e.team !== 0, center: true });
          this.hooks.sfx('survSlash', { volume: 0.5 });
          break;
        }
        case 'fire':
          this.fx.push({ k: 'smoke', x: e.x + (e.team === 0 ? 18 : -18), y: GROUND - 6, t: 0, life: 0.6, team: side });
          this.hooks.sfx('tankFire', { volume: 0.6 });
          break;
        case 'boom':
          this.fx.push({ k: 'boom', x: e.x, y: laneY(e.lane) + 2 - groundAt(b.cfg.terrain, e.x * FP) / FP, r: e.r, t: 0, life: 0.5, team: side });
          if (this.pfx.list.length < 30) this.pfx.play('boom', e.x, laneY(e.lane) + 6 - groundAt(b.cfg.terrain, e.x * FP) / FP, { scale: Math.max(0.35, e.r / 90) });
          this.hooks.sfx('tankBoom', { volume: 0.6 });
          // 포탄이 터지면 화면이 흔들린다 (큰 폭발일수록 세게)
          if (!CALM) this.shake = Math.max(this.shake, Math.min(10, 3 + e.r / 12));
          break;
        case 'die': {
          this.dead.set(e.id, this.time);
          if (e.team === this.my) this.hooks.vibe(15);
          // 쓰러진 자리에 먼지 + 짧은 소리 (한꺼번에 여럿이면 소리는 한 번)
          const s = b.soldiers.find(o => o.id === e.id);
          if (s && this.fx.length < 70) {
            const x = Math.trunc(s.x / FP);
            this.fx.push({ k: 'smoke', x, y: laneY(this.drawLane(s)) - gy(x) - 4, t: 0, life: 0.45, team: side });
          }
          if (this.time - this.dieSfxAt > 0.09) {
            this.dieSfxAt = this.time;
            this.hooks.sfx('survHurt', { volume: 0.3, rate: e.type === CAV ? 0.8 : 1.1 });
          }
          break;
        }
        case 'charge':
          this.hooks.sfx('raceGo', { volume: 0.6 });
          break;
        case 'volley':
          if (e.team === this.my) this.hooks.vibe(20);
          break;
        case 'block': {
          // 막은 병사(사건에는 x 만 있다)의 줄 · 땅 높이에 — 못 찾으면 맨 앞줄
          const s = b.soldiers.find(o => o.alive && o.team === e.team && Math.trunc(o.x / FP) === e.x);
          const lane = s ? this.drawLane(s) : 0;
          this.fx.push({ k: 'block', x: e.x, y: laneY(lane) - gy(e.x) - 22, t: 0, life: 0.3, team: side });
          break;
        }
        case 'bridge':
          if (e.hp === 0) {
            this.hooks.sfx('tankBigBoom');
            this.banner('다리가 무너졌어요!', 'small');
            setTimeout(() => !this.ended && this.clearBanner(), 1400);
            // 다리가 무너지는 순간: 크게 흔들리고 번쩍, 다리 가운데에 폭발 · 먼지가 이어진다
            const mid = (RIVER_X0 + RIVER_X1) / 2;
            for (let i = 0; i < 5; i++) {
              const x = mid + (i - 2) * 22;
              this.fx.push({ k: 'boom', x, y: GROUND - 4, r: 26 + (i % 2) * 10, t: -i * 0.07, life: 0.5, team: 0 }, { k: 'smoke', x, y: GROUND - 8, t: -0.15 - i * 0.07, life: 0.7, team: 0 });
            }
            if (!CALM) { this.shake = 18; this.flashA = 0.55; }
          } else if (!CALM) this.shake = Math.max(this.shake, 7);
          break;
      }
    }
  }

  private clearBanner(): void {
    $('bBanner').className = 'banner';
  }

  private finish(): void {
    const r = this.b.result!;
    this.ended = true;
    this.ticker.running = false;
    $('battle').classList.add('ended');
    const won = r.winner === this.my;
    const why = r.why === 'retreat' ? (won ? '적이 물러났어요' : '물러났어요') : r.why === 'time' ? '시간이 다 됐어요' : won ? '적을 모두 물리쳤어요' : '모두 쓰러졌어요';
    const tip = won ? '' : this.loseTip(r);
    this.banner(`${won ? '승리!' : '패배…'} ${why}`, won ? 'win' : 'lose');
    if (tip) {
      const t = document.createElement('span');
      t.className = 'why';
      t.textContent = tip;
      $('bBanner').append(t);
    }
    this.hooks.sfx(won ? 'win' : 'lose');
    if (won && !CALM) {
      // 승리: 번쩍 + 빛살 + 색종이 (끝난 화면이 닫힐 때까지)
      this.winT = 0;
      this.flashA = 0.5;
      this.shake = Math.max(this.shake, 6);
      this.cheer = Array.from({ length: 60 }, (_, i) => ({ x: Math.random() * W, y: -20 - Math.random() * H * 0.6, vx: (Math.random() - 0.5) * 70, vy: 200 + Math.random() * 220, c: CHEER_COLS[i % CHEER_COLS.length], r: Math.random() * 6.28 }));
    }
    // 까닭을 읽을 시간 (1:1 은 두 기기가 맞춰 닫히도록 그대로)
    this.endWait = tip && !this.net ? 3.4 : 1.8;
  }

  /** 진 까닭 한 줄 (그리기만): 공격 시간 끝 · 병력 차이 · 적 요새 · 자동을 안 써 봤으면 자동 권하기 */
  private loseTip(r: BattleResult): string {
    if (r.why === 'retreat') return '';
    const me = this.my;
    const foe = (1 - me) as 0 | 1;
    const iAttack = this.cfg.defender === foe;
    if (r.why === 'time') return iAttack ? '공격하는 쪽은 2분 30초 안에 이겨야 해요 — 보병을 ▶ 전진시켜 다가가요' : '';
    const n = (f: { inf: number; cav: number; art: number }) => f.inf + f.cav + f.art;
    const a = n(this.cfg.forces[me]);
    const e = n(this.cfg.forces[foe]);
    if (e > a) return `적이 더 많았어요 (나 ${a} : 적 ${e}) — 부대를 합치거나 🎖️ 모병으로 키워서!`;
    if (this.cfg.fort && iAttack) return '요새를 지키는 적은 30% 더 강해요 — 병력을 더 모아서!';
    if (!this.autoUsed && !this.net) return '어려우면 [🤖 자동]을 켜 보세요';
    return '';
  }

  // ---------------------------------------------------------------- 그리기

  private frame(dt: number): void {
    this.time += dt;
    if (this.ready > 0 && !this.paused) {
      this.ready -= dt;
      if (this.ready <= 0) {
        this.banner('공격!');
        setTimeout(() => !this.ended && this.clearBanner(), 700);
        this.hooks.sfx('raceGo');
        if (!this.asking) this.ticker.running = true;
      }
    }
    if (this.ended && this.endWait > 0) {
      this.endWait -= dt;
      if (this.endWait <= 0) {
        this.dispose();
        this.hooks.onEnd(this.b.result!, this.log.toString());
        return;
      }
    }
    // 1:1 대전 손님: 방장 기기의 틱을 기다리는 중
    if (this.net && !this.ended && this.ready <= 0 && this.net.role() === 'guest' && this.net.backlog() === 0) {
      this.waitT += dt;
      if (this.waitT > 1.5 && this.waitT - dt <= 1.5) this.banner('상대 기기를 기다리는 중…', 'small');
    } else if (this.waitT > 0) {
      if (this.waitT > 1.5) this.clearBanner();
      this.waitT = 0;
    }
    for (const f of this.fx) f.t += dt;
    if (this.shake > 0) this.shake = this.shake < 0.4 ? 0 : this.shake * Math.pow(0.86, dt * 60);
    if (this.flashA > 0) this.flashA = this.flashA < 0.02 ? 0 : this.flashA * Math.pow(0.84, dt * 60);
    if (this.winT >= 0) this.winT += dt;
    this.pfx.update(this.paused ? 0 : dt);
    this.fx = this.fx.filter(f => f.t < f.life);
    this.draw();
    this.hud();
  }

  private hud(): void {
    const b = this.b;
    const m = aliveCount(b, this.my);
    const e = aliveCount(b, (1 - this.my) as 0 | 1);
    const left = Math.max(0, Math.ceil((BTL.maxTicks - b.t) / TPS));
    const key = `${m.inf},${m.cav},${m.art},${e.inf},${e.cav},${e.art},${left},${b.angle[this.my]},${this.sel},${b.off[this.my]},${b.auto[this.my]}`;
    if (key === this.lastHud) return;
    this.lastHud = key;
    $('bMe').innerHTML = `<i>🔫${m.inf}</i><i>🐎${m.cav}</i><i>💣${m.art}</i>`;
    $('bFoe').innerHTML = `<i>🔫${e.inf}</i><i>🐎${e.cav}</i><i>💣${e.art}</i>`;
    $('bTime').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    $('bInfN').textContent = String(m.inf);
    $('bCavN').textContent = String(m.cav);
    $('bArtN').textContent = String(m.art);
    $('bAng').textContent = this.sel === ART ? `${b.angle[this.my]}°` : '줄';
  }

  draw(): void {
    const ctx = this.ctx;
    const b = this.b;
    const terr = b.cfg.terrain;
    this.lift();
    beginFrame(ctx, this.view, '#2A1A10');
    const ex = sideExtra(this.view);
    const X0 = -ex;
    const X1 = W + ex;
    const Y1 = (this.Y1 = Math.max(H, (this.view.ch - this.view.oy) / this.view.s));
    ctx.save();
    ctx.beginPath();
    ctx.rect(X0, 0, X1 - X0, Y1);
    ctx.clip();
    if (this.shake > 0 && !this.paused) ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
    // 내가 팀 1 이면 좌우를 뒤집어 그린다 (내 군대가 왼쪽)
    if (this.my === 1) {
      ctx.translate(W, 0);
      ctx.scale(-1, 1);
    }
    // 지역 배경: 그림 아래 맨땅 띠가 땅 줄(GROUND - 4)에서 시작한다
    if (terr === 'river') drawBackdrop(ctx, 'river', RIVER_BG_GROUND, H, RIVER_BG_SHIFT, X0, X1, undefined, Y1);
    else drawBackdrop(ctx, this.bg, GROUND - 4, H, 0, X0, X1, undefined, Y1);
    const pic = backdropReady(this.bg);
    if (!pic) {
      // 그림이 없을 때: 코드 땅
      const gcol = terr === 'forest' ? ['#5FA772', '#4C8F5E'] : terr === 'mountain' ? ['#8FC56A', '#7AAE58'] : ['#8FD06A', '#76B957'];
      const gg = ctx.createLinearGradient(0, GROUND - 10, 0, Y1);
      gg.addColorStop(0, gcol[0]);
      gg.addColorStop(1, gcol[1]);
      ctx.fillStyle = gg;
      ctx.fillRect(X0, GROUND - 4, X1 - X0, Y1 - GROUND + 4);
    }
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    const soil = terr === 'mountain' && pic ? pattern(ctx, 'soil') : null;
    const turf = soil ? img(propUrl('grass-edge')) : null;
    if (terr === 'mountain') {
      // 가운데 언덕 (계산과 같은 높이) — SpriteCook 흙 무늬 (화면 아래까지), 없으면 그림 맨땅 띠 색
      const below = soil ? Y1 : GROUND + 70;
      ctx.fillStyle = soil ?? (pic ? bgGround('mountain') : '#A7C76A');
      ctx.beginPath();
      ctx.moveTo(X0, below);
      ctx.lineTo(X0, GROUND + 4);
      for (let x = 0; x <= W; x += 8) ctx.lineTo(x, hillTop(x));
      ctx.lineTo(X1, GROUND + 4);
      ctx.lineTo(X1, below);
      ctx.closePath();
      ctx.fill();
      if (soil) {
        // 아래로 갈수록 살짝 어둡게 (병사 발밑이 떠 보이지 않게)
        const sh = ctx.createLinearGradient(0, GROUND - 90, 0, Y1);
        sh.addColorStop(0, 'rgba(90,60,30,0)');
        sh.addColorStop(1, 'rgba(90,60,30,.22)');
        ctx.fillStyle = sh;
        ctx.fill();
      }
      ctx.beginPath();
      ctx.moveTo(X0, GROUND + 4);
      for (let x = 0; x <= W; x += 8) ctx.lineTo(x, hillTop(x));
      ctx.lineTo(X1, GROUND + 4);
      if (turf) this.turf(turf, X0, X1);
      else if (pic) {
        // 언덕 등성이 풀
        ctx.save();
        ctx.strokeStyle = '#8DBA5A';
        ctx.lineWidth = 9;
        ctx.lineJoin = 'round';
        ctx.translate(0, 3);
        ctx.stroke();
        ctx.restore();
      }
      if (!turf) ctx.stroke();
      const rocks = turf ? img(propUrl('boulders')) : null;
      if (rocks) {
        // 언덕 양쪽 기슭의 바위 (병사 뒤)
        for (const [x, w, flip] of [[BTL.hill.cx - BTL.hill.half - 46, 54, false], [BTL.hill.cx + BTL.hill.half + 58, 44, true]] as const) {
          const hh = (w * rocks.naturalHeight) / rocks.naturalWidth;
          ctx.save();
          ctx.translate(x, hillTop(x) + 6);
          if (flip) ctx.scale(-1, 1);
          ctx.drawImage(rocks, -w / 2, -hh, w, hh);
          ctx.restore();
        }
      } else if (pic) {
        // 언덕 돌 무늬
        ctx.fillStyle = 'rgba(120,104,84,.35)';
        for (let i = 0; i < 14; i++) {
          const x = BTL.hill.cx - BTL.hill.half + 30 + i * 31;
          const top = GROUND + 4 - groundAt('mountain', x * FP) / FP;
          const y = top + 10 + ((i * 37) % Math.max(8, GROUND + 4 - top));
          ctx.beginPath();
          ctx.ellipse(x, Math.min(y, GROUND), 6, 3, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (!pic) {
      ctx.beginPath();
      ctx.moveTo(X0, GROUND - 4);
      ctx.lineTo(X1, GROUND - 4);
      ctx.stroke();
    }
    if (terr === 'forest' && !pic) this.trees(false);
    if (terr === 'river') this.river(pic);
    // 풀 무늬 (SpriteCook 풀 포기, 없으면 코드 줄)
    const tufts = pic ? (['tuft1', 'tuft2', 'tuft3'] as PropArt[]).map(k => img(propUrl(k))) : [];
    const tuftArt = tufts.length > 0 && tufts.every(Boolean);
    ctx.strokeStyle = 'rgba(42,26,16,.18)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 40; i++) {
      const x = (i * 97) % W;
      const y = GROUND + 20 + ((i * 53) % 110);
      if (terr === 'river' && x > (pic ? BRIDGE_L : RIVER_X0) - 26 && x < (pic ? BRIDGE_R : RIVER_X1) + 26) continue;
      if (terr === 'mountain' && pic) continue;
      if (tuftArt) {
        // 세 포기에 하나만 (꽃 달린 풀이라 촘촘하면 어지럽다)
        if (i % 3) continue;
        const t = tufts[(i / 3) % 3]!;
        const th = 15 + ((i * 7) % 5);
        const tw = (th * t.naturalWidth) / t.naturalHeight;
        ctx.drawImage(t, x - tw / 2, y - th + 3, tw, th);
        continue;
      }
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 3, y - 6);
      ctx.moveTo(x + 6, y);
      ctx.lineTo(x + 8, y - 5);
      ctx.stroke();
    }
    // 진영 깃발 (양쪽 끝)
    drawFlag(ctx, this.sides[0], 22, GROUND + 6, 26, Math.sin(this.time * 3));
    drawFlag(ctx, this.sides[1], W - 22, GROUND + 6, 26, Math.sin(this.time * 3 + 1), true);
    if (b.cfg.fort) this.earthwork(b.cfg.defender);
    this.aim();
    // 병사 (뒤 줄부터)
    this.laneMarks();
    const list = b.soldiers.filter(s => s.alive || this.time - (this.dead.get(s.id) ?? -9) < (s.type === CAV ? CAV_FALL : 1.2)).sort((a, c) => this.drawLane(a) - this.drawLane(c) || a.x - c.x);
    for (const s of list) this.soldier(s);
    // 포탄
    const ball = img(propUrl('ball'));
    for (const sh of b.shells) {
      const x = sh.x / FP;
      // 쏜 포의 줄 → 떨어질 줄로 날아간 만큼 깊이를 옮긴다 (터짐 · 빨간 그림자와 같은 높이에 떨어지게, 그리기만)
      const fall = shellFall(b, sh);
      const p = fall && fall.x !== sh.x0 ? Math.max(0, Math.min(1, (sh.x - sh.x0) / (fall.x - sh.x0))) : 1;
      const y = this.flightBase(sh.team, sh.x0, sh.lane, p) - sh.y / FP;
      if (ball) {
        ctx.drawImage(ball, x - 7, y - 7, 14, 14);
        continue;
      }
      ctx.fillStyle = '#3A3A44';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,.5)';
      ctx.beginPath();
      ctx.arc(x - 2, y - 2, 2, 0, Math.PI * 2);
      ctx.fill();
    }
    if (terr === 'forest' && !pic) this.trees(true);
    this.effects();
    this.pfx.draw(this.ctx);
    if (this.flashA > 0) {
      ctx.fillStyle = `rgba(255,248,220,${this.flashA.toFixed(3)})`;
      ctx.fillRect(X0 - 20, -20, X1 - X0 + 40, Y1 + 40);
    }
    if (this.winT >= 0) {
      // 빛살: 글자 뒤에서 천천히 도는 금빛 부채꼴
      const cx = W / 2;
      const cy = H * 0.38;
      const a = Math.min(1, this.winT / 0.4) * 0.16;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(this.winT * 0.5);
      ctx.fillStyle = `rgba(255,224,102,${a.toFixed(3)})`;
      for (let i = 0; i < 12; i++) {
        ctx.rotate(Math.PI / 6);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(W, -70);
        ctx.lineTo(W, 70);
        ctx.fill();
      }
      ctx.restore();
      for (const p of this.cheer) {
        const t = this.winT;
        const y = p.y + p.vy * t;
        if (y > Y1 + 20) continue;
        ctx.save();
        ctx.translate(p.x + p.vx * t + Math.sin(t * 5 + p.r) * 12, y);
        ctx.rotate(p.r + t * 6);
        ctx.fillStyle = p.c;
        ctx.fillRect(-5, -7, 10, 14);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  /** 언덕 등성이 풀 띠 (SpriteCook grass-edge): 비탈을 따라 조각조각 기울여 잇는다 */
  private turf(im: HTMLImageElement, X0: number, X1: number): void {
    const ctx = this.ctx;
    const G = PIC.grass;
    const k = 0.36;
    const seg = 46;
    let sx = 0;
    for (let x = Math.floor(X0 / seg) * seg; x < X1; x += seg) {
      const ya = hillTop(x);
      const yb = hillTop(x + seg);
      const len = Math.hypot(seg, yb - ya);
      const sw = len / k;
      if (sx + sw > G.w) sx = 0;
      ctx.save();
      ctx.translate(x, ya);
      ctx.rotate(Math.atan2(yb - ya, seg));
      ctx.drawImage(im, sx, 0, sw, G.h, -1, -13, len + 2, G.h * k);
      ctx.restore();
      sx += sw;
    }
  }

  private trees(front: boolean): void {
    const ctx = this.ctx;
    const xs = front ? [60, 300, 640, 900] : [140, 400, 520, 760, 860];
    for (const [i, x] of xs.entries()) {
      const y = front ? H + 30 : GROUND + 4;
      const h = front ? 70 : 90 + (i % 2) * 20;
      ctx.fillStyle = '#8A5A33';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      ctx.fillRect(x - 5, y - h * 0.35, 10, h * 0.35);
      ctx.strokeRect(x - 5, y - h * 0.35, 10, h * 0.35);
      ctx.fillStyle = front ? 'rgba(46,120,70,.85)' : '#3F9A5C';
      for (let k = 0; k < 3; k++) {
        const ty = y - h * 0.3 - k * h * 0.22;
        const tw = h * (0.42 - k * 0.09);
        ctx.beginPath();
        ctx.moveTo(x - tw, ty);
        ctx.lineTo(x, ty - h * 0.36);
        ctx.lineTo(x + tw, ty);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }
  }

  /**
   * 강: 그림(w-river)을 RIVER_BG 만큼 내리고 옆으로 밀어 그림의 나무다리가 코드 다리(BRIDGE_L~R, 줄 4개를 덮는 판) 바로 뒤에 숨게 한다
   * → 다리는 하나만 보인다. 그림 다리 아래 물이 맨땅 띠에 닿는 곳(WATER_Y, WATER_L~R)부터 화면 아래까지 코드 물이 잇는다.
   * 계산에서 못 건너는 곳은 가운데 RIVER_X0~X1 뿐이라, 무너지면 다리 가운데만 빠지고 (그 자리는 물로 덮어 뒤의 그림 다리를 가린다) 양쪽 끝은 남는다.
   * 그림이 없으면 예전처럼 좁은 강 + 판.
   */
  private river(pic: boolean): void {
    const ctx = this.ctx;
    const b = this.b;
    const wy = pic ? WATER_Y : GROUND - 4;
    const L = pic ? WATER_L : RIVER_X0 - 6;
    const R = pic ? WATER_R : RIVER_X1 + 6;
    // 물: SpriteCook 물 무늬가 천천히 흐른다 (없으면 코드 색 + 코드 물결)
    const wpat = pic ? pattern(ctx, 'water') : null;
    wpat?.setTransform(new DOMMatrix().translate((this.time * 14) % 192, 0));
    const water = (x0: number, y0: number, x1: number, y1: number, spread: number) => {
      const g = ctx.createLinearGradient(0, y0, 0, y1);
      g.addColorStop(0, wpat ? 'rgba(143,211,242,.55)' : '#8FD3F2');
      g.addColorStop(1, wpat ? 'rgba(95,182,230,0)' : '#5FB6E6');
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y0);
      ctx.lineTo(x1 + spread, y1);
      ctx.lineTo(x0 - spread, y1);
      ctx.closePath();
      if (wpat) {
        ctx.fillStyle = wpat;
        ctx.fill();
      }
      // 위쪽은 배경 그림의 옅은 물빛과 이어지게
      ctx.fillStyle = g;
      ctx.fill();
    };
    const Y1 = this.Y1;
    water(L, wy, R, Y1, 20);
    ctx.strokeStyle = pic ? 'rgba(42,26,16,.55)' : INK;
    ctx.lineWidth = pic ? 2 : 3;
    ctx.beginPath();
    ctx.moveTo(L, wy);
    ctx.lineTo(L - 20, Y1);
    ctx.moveTo(R, wy);
    ctx.lineTo(R + 20, Y1);
    ctx.stroke();
    // 물결 (그림 물결처럼 흰 줄)
    const ripples = (x0: number, x1: number, y0: number, y1: number, n: number) => {
      ctx.strokeStyle = 'rgba(255,255,255,.75)';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      for (let i = 0; i < n; i++) {
        const y = y0 + ((i + 0.5) * (y1 - y0)) / n;
        const o = (this.time * 20 + i * 37) % Math.max(10, x1 - x0 - 40);
        ctx.beginPath();
        ctx.moveTo(x0 + 6 + o, y);
        ctx.quadraticCurveTo(x0 + 16 + o, y - 3, x0 + 26 + o, y);
        ctx.stroke();
      }
      ctx.lineCap = 'butt';
    };
    if (!wpat) ripples(L, R, wy + 6, Y1 - 4, pic ? 4 : 8);
    // 다리 판: 줄 4개(GROUND+12 ~ +60)를 덮는다. 색은 그림 다리 나무 (윗면 #CCA472 · 옆 #876646)
    const y0 = GROUND + 2;
    const y1 = GROUND + 66;
    const plank = (x0: number, x1: number, capL: boolean, capR: boolean) => {
      // 받침 기둥 (물속까지)
      ctx.fillStyle = '#7A5636';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      for (let x = x0 + 14; x < x1 - 10; x += 52) {
        ctx.fillRect(x, y1, 11, 24);
        ctx.strokeRect(x, y1, 11, 24);
      }
      // 판: 가로질러 놓인 널빤지 (위에서 비스듬히 본 모양)
      ctx.fillStyle = '#CCA472';
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      ctx.strokeStyle = 'rgba(90,58,30,.45)';
      ctx.lineWidth = 1.5;
      for (let x = x0 + 16; x < x1 - 2; x += 16) {
        ctx.beginPath();
        ctx.moveTo(x, y0 + 2);
        ctx.lineTo(x, y1 - 10);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(255,240,200,.3)';
      ctx.fillRect(x0, y0, x1 - x0, 5);
      // 앞 들보 (옆면)
      ctx.fillStyle = '#876646';
      ctx.fillRect(x0, y1 - 10, x1 - x0, 12);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      ctx.strokeRect(x0, y0, x1 - x0, y1 - y0 + 2);
      ctx.beginPath();
      ctx.moveTo(x0, y1 - 10);
      ctx.lineTo(x1, y1 - 10);
      ctx.stroke();
      // 다리 끝 굵은 기둥 (그림 다리처럼 판 위로 머리가 솟는다)
      const post = (x: number) => {
        ctx.fillStyle = '#93693F';
        ctx.fillRect(x - 7, y0 - 12, 14, y1 - y0 + 34);
        ctx.strokeRect(x - 7, y0 - 12, 14, y1 - y0 + 34);
        ctx.fillStyle = 'rgba(255,240,200,.3)';
        ctx.fillRect(x - 5, y0 - 10, 4, y1 - y0 + 30);
      };
      if (capL) post(x0 + 10);
      if (capR) post(x1 - 10);
    };
    const BL = pic ? BRIDGE_L : L - 10;
    const BR = pic ? BRIDGE_R : R + 10;
    // SpriteCook 다리 (그림 지도일 때만 — 폭이 BRIDGE_L~R 에 맞춰져 있다): 판 윗선(그림 y deck)이 y0 에 온다
    const whole = pic ? img(propUrl('bridge')) : null;
    const broken = pic ? img(propUrl('bridge-broken')) : null;
    const bridgeArt = (im: HTMLImageElement) => {
      const k = (BR - BL) / PIC.bridge.w;
      ctx.drawImage(im, BL, y0 - PIC.bridge.deck * k, BR - BL, PIC.bridge.h * k);
    };
    if (b.bridge > 0) {
      if (whole) bridgeArt(whole);
      else plank(BL, BR, true, true);
      if (b.bridge < BTL.bridge.hp) {
        // 힘이 줄면 가운데에 금이 간다
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        for (let k = 0; k < BTL.bridge.hp - b.bridge; k++) {
          const cx = RIVER_X0 + 25 + k * 30;
          ctx.beginPath();
          ctx.moveTo(cx, y0);
          ctx.lineTo(cx + 6, y0 + 20);
          ctx.lineTo(cx - 4, y0 + 40);
          ctx.lineTo(cx + 3, y1);
          ctx.stroke();
        }
      }
    } else {
      // 가운데가 무너짐: 빈 곳은 물 (뒤에 숨은 그림 다리를 가린다), 양쪽 끝만 남고 조각이 떠 있다
      if (pic) {
        water(RIVER_X0 - 2, y0 + 4, RIVER_X1 + 2, wy + 2, 0);
        // 위쪽은 그림 물과 섞이게 옅게
        const fade = ctx.createLinearGradient(0, y0 - 18, 0, y0 + 4);
        fade.addColorStop(0, 'rgba(143,211,242,0)');
        fade.addColorStop(1, 'rgba(143,211,242,1)');
        ctx.fillStyle = fade;
        ctx.fillRect(RIVER_X0 - 2, y0 - 18, RIVER_X1 - RIVER_X0 + 4, 22);
        if (!wpat) ripples(RIVER_X0, RIVER_X1, y0 - 8, wy, 5);
      }
      const bits = (['plank1', 'plank2', 'plank3'] as PropArt[]).map(k => img(propUrl(k)));
      if (broken && bits.every(Boolean)) {
        // 가운데가 빠진 다리 그림 + 물에 뜬 널빤지
        bridgeArt(broken);
        for (const [i, [dx, dy, r]] of ([[18, 30, 0.35], [72, 50, -0.3], [46, 12, 0.1]] as const).entries()) {
          const pl = bits[i]!;
          const pw = 34;
          ctx.save();
          ctx.translate(RIVER_X0 + dx, GROUND + dy + Math.sin(this.time * 2 + dx) * 2);
          ctx.rotate(r + Math.sin(this.time * 1.3 + dx) * 0.06);
          ctx.drawImage(pl, -pw / 2, (-pw * pl.naturalHeight) / pl.naturalWidth / 2, pw, (pw * pl.naturalHeight) / pl.naturalWidth);
          ctx.restore();
        }
        return;
      }
      plank(BL, RIVER_X0, true, false);
      plank(RIVER_X1, BR, false, true);
      // 부러진 끝 (들쭉날쭉)
      ctx.fillStyle = '#CCA472';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      for (const [x, d] of [[RIVER_X0, 1], [RIVER_X1, -1]] as const) {
        ctx.beginPath();
        ctx.moveTo(x, y0);
        ctx.lineTo(x + d * 9, y0 + 12);
        ctx.lineTo(x + d * 3, y0 + 26);
        ctx.lineTo(x + d * 11, y0 + 40);
        ctx.lineTo(x, y1 + 2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = '#93693F';
      for (const [dx, dy, r] of [[16, 30, 0.5], [70, 50, -0.4], [44, 14, 0.2]] as const) {
        ctx.save();
        ctx.translate(RIVER_X0 + dx, GROUND + dy + Math.sin(this.time * 2 + dx) * 2);
        ctx.rotate(r);
        ctx.fillRect(-14, -4, 28, 8);
        ctx.strokeRect(-14, -4, 28, 8);
        ctx.restore();
      }
    }
  }

  /** 포 조준선: 내 포병이 고른 각도로 쏘면 날아갈 길 (실제 포탄과 같은 정수 계산) */
  private aim(): void {
    const b = this.b;
    if (this.sel !== ART) return;
    if (this.pilot.auto) return;
    const gun = b.soldiers.find(s => s.alive && s.team === this.my && s.type === ART);
    if (!gun) return;
    const ctx = this.ctx;
    const { v, g, muzzle } = BTL.art;
    const ang = b.angle[this.my];
    let x = gun.x;
    let y = muzzle * FP;
    const vx = Math.trunc((v * cos1024(ang)) / 1024) * (this.my === 0 ? 1 : -1);
    let vy = Math.trunc((v * sin1024(ang)) / 1024);
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1;
    // 먼저 길을 모은 뒤, 포의 줄 → 고른 포탄 줄로 깊이를 옮기며 점을 찍는다 (끝의 × 와 같은 높이)
    const pts: [number, number][] = [];
    for (let i = 0; i < 400; i++) {
      x += vx;
      y += vy;
      vy -= g;
      if (x > W * FP || x < 0 || y <= groundAt(b.cfg.terrain, x)) break;
      if (i % 4 === 0) pts.push([x, y]);
    }
    for (const [px, py] of pts) {
      const p = x !== gun.x ? Math.max(0, Math.min(1, (px - gun.x) / (x - gun.x))) : 1;
      ctx.beginPath();
      ctx.arc(px / FP, this.flightBase(this.my, gun.x, this.tlane, p) - py / FP, 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    const lx = Math.max(10, Math.min(W - 10, x / FP));
    const ly = laneY(this.tlane) - groundAt(b.cfg.terrain, x) / FP - 2;
    ctx.strokeStyle = '#FF4D6D';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(lx - 8, ly - 8);
    ctx.lineTo(lx + 8, ly + 8);
    ctx.moveTo(lx + 8, ly - 8);
    ctx.lineTo(lx - 8, ly + 8);
    ctx.stroke();
  }

  /** 날아가는 포탄의 바닥 높이 (px): x0 에서 쏜 포의 줄 → 떨어질 줄 lane, p = 날아간 비율 0~1 (높이 y 는 여기서 뺀다) */
  private flightBase(team: number, x0: number, lane: number, p: number): number {
    let from = lane;
    let best = Infinity;
    for (const s of this.b.soldiers) {
      if (s.team !== team || s.type !== ART) continue;
      const d = Math.abs(s.x - x0);
      if (d < best) { best = d; from = s.lane; }
    }
    return laneY(from) + (laneY(lane) - laneY(from)) * p - 2;
  }

  /** 그릴 줄 (옮기는 중이면 사이 값) */
  private drawLane(s: Battle['soldiers'][number]): number {
    if (s.lane === s.to || s.type === ART) return s.lane;
    const k = s.type as 0 | 1;
    const len = this.b.lmLen[s.team][k];
    const left = this.b.lm[s.team][k];
    if (!len || !left) return s.to;
    const p = 1 - left / len;
    return s.lane + (s.to - s.lane) * p;
  }

  /** 줄 표시: 내 포탄이 떨어질 줄(포병을 고르면 진하게) · 날아오는 적 포탄이 떨어질 곳(빨간 그림자) */
  private laneMarks(): void {
    const b = this.b;
    const ctx = this.ctx;
    // 날아오는 적 포탄: 떨어질 자리 · 줄에 빨간 그림자 (피하라고)
    for (const sh of b.shells) {
      if (sh.team === this.my) continue;
      const f = shellFall(b, sh);
      if (!f) continue;
      const x = f.x / FP;
      const k = Math.max(0.25, Math.min(1, 1 - f.ticks / 120));
      for (const [dl, a] of [[0, 0.45], [-1, 0.18], [1, 0.18]] as const) {
        const l = sh.lane + dl;
        if (l < 0 || l > 3) continue;
        const y = laneY(l) - groundAt(b.cfg.terrain, f.x) / FP;
        ctx.fillStyle = `rgba(220,40,60,${a * k})`;
        ctx.beginPath();
        ctx.ellipse(x, y, f.r, 6, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // 내 포탄 줄 (포가 있을 때): 내 쪽 끝에 🎯 줄 표시, 포병을 고르면 조준 x 표시도 그 줄에
    if (this.pilot.auto || !b.soldiers.some(s => s.alive && s.team === this.my && s.type === ART)) return;
    const y = laneY(this.tlane);
    ctx.save();
    ctx.globalAlpha = this.sel === ART ? 0.9 : 0.45;
    ctx.strokeStyle = '#FFD34D';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
    ctx.restore();
  }

  /** 방금 쐈나 · 휘둘렀나 (초) */
  private since(id: number): number {
    const t = this.fired.get(id);
    return t === undefined ? 99 : this.time - t;
  }

  private soldier(s: Battle['soldiers'][number]): void {
    const ctx = this.ctx;
    const b = this.b;
    const side = this.sides[s.team];
    const flip = s.team === 1;
    const cav = s.type === CAV;
    // 기병은 그리기만 엇갈리게: 줄 사이를 조금 더 벌리고 뒷줄일수록 적 쪽으로 앞서게 해서 네 줄이 겹쳐도 말 머리가 하나씩 보인다 (계산 위치는 그대로)
    // 줄을 옮기는 중이면 떠난 줄 → 가는 줄 사이 (그리기만)
    const lane = this.drawLane(s);
    const li = Math.round(lane);
    let x = s.x / FP + (cav ? (CAV_STAGGER[li] ?? 0) * (flip ? -1 : 1) : 0);
    // 무너진 다리: 엇갈려 그린 말이 끊어진 끝을 넘어 물 위에 서지 않게
    if (cav && b.bridge === 0) {
      if (s.x <= RIVER_X0 * FP) x = Math.min(x, RIVER_X0);
      else if (s.x >= RIVER_X1 * FP) x = Math.max(x, RIVER_X1);
    }
    // 땅 높이는 그린 자리 기준 (언덕에서 엇갈린 말이 뜨거나 묻히지 않게)
    const y = laneY(lane) - groundAt(b.cfg.terrain, Math.round(cav ? x * FP : s.x)) / FP + (cav ? lane * CAV_LANE_GAP : 0);
    const scale = 0.86 + lane * 0.06;
    const h = 46 * scale * (cav ? CAV_SIZE : 1);
    const gen = this.net ? this.generals[s.team] : s.team === 0 ? this.general : '';
    const zodiac = gen && s.type === INF && s.id % 6 === 0 ? gen : SIDE_ZODIAC[side][s.id % 6];
    const deadT = this.dead.get(s.id);
    if (cav && deadT !== undefined) {
      this.cavFall(s, x, y, h, flip, side, zodiac, this.time - deadT);
      return;
    }
    // 그림자
    ctx.fillStyle = 'rgba(42,26,16,.25)';
    ctx.beginPath();
    ctx.ellipse(x, y, h * (cav ? 0.5 : 0.3), cav ? 5 : 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    if (deadT !== undefined) {
      const k = Math.min(1, (this.time - deadT) / 0.35);
      ctx.globalAlpha = 1 - Math.max(0, (this.time - deadT - 0.6) / 0.6);
      ctx.translate(x, y);
      ctx.rotate((flip ? 1 : -1) * k * 1.2);
      ctx.translate(-x, -y);
    }
    const moving = s.st === ST.walk || s.st === ST.back || s.st === ST.charge || s.st === ST.ret;
    // 달리기 run1 → run2 → run3 → run2 (run4 는 낮게 웅크린 자세라 넣으면 너무 튄다)
    const runF = RUN[Math.floor(this.time * (s.st === ST.charge ? 12 : 8) + s.id) % 4];
    const face = s.st === ST.ret ? !flip : s.st === ST.back ? !flip : flip;
    const hurt = deadT !== undefined;
    if (cav) {
      this.horse(x, y, h, face, moving, s.st === ST.charge, s.id, side, zodiac, hurt);
    } else if (s.type === ART) {
      const gx = x + (flip ? 16 : -16);
      const shot = this.since(s.id) < 0.4;
      drawSide(ctx, zodiac, gx, y, h, hurt ? SF.hurt : shot ? SF.attack : SF.idle, flip);
      drawBand(ctx, side, gx, y, h, flip);
      this.cannon(x, y, h, flip, b.angle[s.team], s.cd, side);
    } else {
      const shot = !moving && this.since(s.id) < 0.35;
      const f = hurt ? SF.hurt : moving ? runF : shot ? SF.attack : SF.idle;
      if (!hurt && !shot) drawMusket(ctx, zodiac, x, y, h, face, false);
      drawSide(ctx, zodiac, x, y, h, f, face);
      drawBand(ctx, side, x, y, h, face);
      if (!hurt && shot) drawMusket(ctx, zodiac, x, y, h, face, true);
    }
    ctx.restore();
    // 내가 고른 병종 표시
    if (s.alive && s.team === this.my && s.type === this.sel) {
      ctx.fillStyle = '#FFD34D';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.5;
      const ty = y - h * (cav ? 1.3 : 1.05) - 4 + Math.sin(this.time * 6) * 2;
      ctx.beginPath();
      ctx.moveTo(x - 5, ty - 7);
      ctx.lineTo(x + 5, ty - 7);
      ctx.lineTo(x, ty);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  /**
   * 기병: SpriteCook 말(안장 가운데 = 칸 (128,150), 땅 = 칸 y 236)에 십이지 기수를 앉힌다. 기수는 안장 아래를 잘라 앉은 것처럼 보이게.
   * 돌진하면 기수가 팔을 뻗고(공격 칸) 칼(코드)을 앞으로. 안장에 진영 색 깔개. 말 그림이 없으면 코드 말.
   */
  /**
   * 쓰러진 기병 (그리기만, 병사 id 로 정해짐): 기수는 맞은 쪽 반대(뒤)로 튕겨 올랐다가 빙글 돌며 땅에 떨어져 다친 모습으로 흐려지고,
   * 기수 없는 말은 돌아서 제 진영 끝 쪽으로 달려 나가며 사라진다.
   */
  private cavFall(s: Battle['soldiers'][number], x: number, y: number, h: number, flip: boolean, side: number, zodiac: string, k: number): void {
    const ctx = this.ctx;
    const back = flip ? 1 : -1; // 제 진영 쪽 (팀 0 = 왼쪽)
    const v = 230 + (s.id % 5) * 18;
    // 빈 말: 0.15초 멈칫한 뒤 돌아서 달아난다, 화면 끝을 지나면 안 그림
    const hx = x + back * Math.max(0, k - 0.15) * v;
    if (hx > -80 && hx < W + 80) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, (CAV_FALL - k) / 0.5));
      ctx.fillStyle = 'rgba(42,26,16,.25)';
      ctx.beginPath();
      ctx.ellipse(hx, y, h * 0.5, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      this.horse(hx, y, h, k < 0.15 ? flip : !flip, k >= 0.15, true, s.id, side, zodiac, false, false);
      ctx.restore();
    }
    // 기수: 안장 높이에서 뒤 · 위로 튕겨 포물선, 돌며 떨어져 땅에 닿으면 멈추고 흐려진다
    const rh = h * 0.74;
    const seat = y - h * 0.5;
    const up = 260 + (s.id % 3) * 30;
    const t = k;
    let ry = seat - up * t + 900 * t * t;
    const land = (up + Math.sqrt(up * up + 3600 * (y - seat))) / 1800; // 땅에 닿는 때
    const tt = Math.min(t, land);
    const rx = x + back * (90 + (s.id % 4) * 12) * tt;
    if (t >= land) ry = y;
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - Math.max(0, t - land - 0.8) / 0.7);
    ctx.translate(rx, ry);
    // 한 바퀴 반 돌아 옆으로 누운 채 떨어진다
    ctx.rotate(back * -(tt / land) * Math.PI * 1.5);
    ctx.translate(-rx, -ry);
    drawSide(ctx, zodiac, rx, ry, rh, SF.hurt, flip);
    drawBand(ctx, side, rx, ry, rh, flip);
    ctx.restore();
  }

  private horse(x: number, y: number, h: number, flip: boolean, moving: boolean, charge: boolean, id: number, side: number, zodiac: string, hurt: boolean, rider = true): void {
    const ctx = this.ctx;
    const im = img(propUrl('horse'));
    const kh = h * 0.0046;
    const run = moving ? 1 + (Math.floor(this.time * (charge ? 14 : 9) + id) % 4) : 0;
    const saddleUp = im ? (HORSE.ground - HORSE.saddle[1]) * kh : h * 0.5;
    if (im) {
      ctx.save();
      ctx.translate(x, y);
      if (flip) ctx.scale(-1, 1);
      ctx.drawImage(im, run * HORSE.w, 0, HORSE.w, HORSE.h, -HORSE.saddle[0] * kh, -HORSE.ground * kh, HORSE.w * kh, HORSE.h * kh);
      // 진영 색 안장 깔개 (안장 아래): SpriteCook 흰 깔개를 진영 색으로, 없으면 코드 네모
      const cloth = tinted('saddle', TEAM[side]);
      if (cloth) ctx.drawImage(cloth, -35 * kh, -saddleUp + 3 * kh, 64 * kh, (64 * kh * 136) / 187);
      else {
        ctx.fillStyle = TEAM[side];
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.2;
        roundRect(ctx, -34 * kh, -saddleUp + 6 * kh, 62 * kh, 34 * kh, 8 * kh);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    } else this.codeHorse(x, y, h, flip, moving ? this.time * (charge ? 16 : 9) + id : 0, side);
    if (!rider) return;
    // 기수: 발이 안장보다 아래, 안장 아래는 잘라 낸다
    const slash = this.since(id) < 0.3;
    const rh = h * 0.74;
    const seat = y - saddleUp;
    const riderFeet = seat + rh * 0.34;
    const out = charge || slash;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x - h * 2, seat - h * 3, h * 4, h * 3 + 2);
    ctx.clip();
    drawSide(ctx, zodiac, x - (flip ? -2 : 2), riderFeet, rh, hurt ? SF.hurt : out ? SF.attack : SF.idle, flip);
    drawBand(ctx, side, x - (flip ? -2 : 2), riderFeet, rh, flip);
    ctx.restore();
    if (!hurt && out) this.sabre(zodiac, x - (flip ? -2 : 2), riderFeet, rh, flip, slash);
  }

  /** 기병 칼 (SpriteCook sabre, 없으면 코드 그림): 돌진 · 휘두를 때만 뻗은 손에 (서 있을 때는 칼집에) */
  private sabre(id: string, x: number, y: number, h: number, flip: boolean, swing: boolean): void {
    const ctx = this.ctx;
    const k = sideScale(h);
    ctx.save();
    ctx.translate(x, y);
    if (flip) ctx.scale(-1, 1);
    const [hx, hy] = sideHand(id);
    ctx.translate((hx - 96) * k, (hy - SIDE_FEET) * k);
    ctx.rotate(swing ? 0.5 : -0.7);
    const len = h * 0.62;
    const blade = img(propUrl('sabre'));
    if (blade) {
      // SpriteCook 칼: 자루(grip)를 손에, 칼끝이 앞으로
      const S = PIC.sabre;
      const sc = (len * 1.25) / S.w;
      ctx.drawImage(blade, -S.grip[0] * sc, -S.grip[1] * sc, S.w * sc, S.h * sc);
      ctx.restore();
      return;
    }
    ctx.lineCap = 'round';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.6;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(len, 0);
    ctx.stroke();
    ctx.strokeStyle = '#E8EEF5';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(3, 0);
    ctx.lineTo(len - 1, 0);
    ctx.stroke();
    ctx.strokeStyle = '#FFD34D';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(3, -3.5);
    ctx.lineTo(3, 3.5);
    ctx.stroke();
    ctx.lineCap = 'butt';
    ctx.restore();
  }

  private codeHorse(x: number, y: number, h: number, flip: boolean, phase: number, side: number): void {
    const ctx = this.ctx;
    const d = flip ? -1 : 1;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    // 다리
    ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      const lx = x + d * (-h * 0.32 + i * h * 0.2);
      const sw = Math.sin(phase + i * 1.6) * h * 0.1;
      ctx.beginPath();
      ctx.moveTo(lx, y - h * 0.32);
      ctx.lineTo(lx + sw, y);
      ctx.stroke();
    }
    // 몸
    ctx.fillStyle = '#B97A45';
    ctx.beginPath();
    ctx.ellipse(x, y - h * 0.4, h * 0.45, h * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // 안장 (진영 색)
    ctx.fillStyle = TEAM[side];
    ctx.fillRect(x - h * 0.15, y - h * 0.56, h * 0.3, h * 0.1);
    ctx.strokeRect(x - h * 0.15, y - h * 0.56, h * 0.3, h * 0.1);
    // 목 · 꼬리
    ctx.strokeStyle = '#8A5A33';
    ctx.lineWidth = h * 0.12;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x + d * h * 0.32, y - h * 0.44);
    ctx.lineTo(x + d * h * 0.46, y - h * 0.62);
    ctx.stroke();
    ctx.lineWidth = h * 0.06;
    ctx.beginPath();
    ctx.moveTo(x - d * h * 0.42, y - h * 0.44);
    ctx.quadraticCurveTo(x - d * h * 0.6, y - h * 0.4, x - d * h * 0.56, y - h * 0.22);
    ctx.stroke();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    // 머리
    ctx.fillStyle = '#B97A45';
    ctx.beginPath();
    ctx.ellipse(x + d * h * 0.5, y - h * 0.6, h * 0.14, h * 0.09, d * -0.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(x + d * h * 0.53, y - h * 0.63, 1.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineCap = 'butt';
  }

  /**
   * 대포: SpriteCook 부품(포신 184×90, 돌림 축 (61,45) · 바퀴 134×136)을 각도대로 돌려 그린다.
   * 쏜 직후 포신이 뒤로 밀렸다 돌아온다(코드 반동). 포신에 진영 색 띠. 그림이 없으면 코드 대포.
   */
  private cannon(x: number, y: number, h: number, flip: boolean, angle: number, cd: number, side: number): void {
    const ctx = this.ctx;
    const d = flip ? -1 : 1;
    const barrel = img(propUrl('cannon-barrel'));
    const wheel = img(propUrl('cannon-wheel'));
    const since = BTL.art.reload - cd;
    const recoil = cd > 0 && since < 20 ? (1 - since / 20) * 7 : 0;
    if (barrel && wheel) {
      const D = h * 0.46;
      const wy = y - D / 2;
      const bs = (D * 0.9) / 90;
      ctx.save();
      ctx.translate(x, wy - D * 0.1);
      ctx.scale(d, 1);
      ctx.rotate((-angle * Math.PI) / 180);
      ctx.translate(-recoil, 0);
      ctx.drawImage(barrel, -61 * bs, -45 * bs, 184 * bs, 90 * bs);
      // 진영 색 띠
      ctx.fillStyle = TEAM[side];
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.2;
      ctx.fillRect(70 * bs, -33 * bs, 14 * bs, 66 * bs);
      ctx.strokeRect(70 * bs, -33 * bs, 14 * bs, 66 * bs);
      ctx.restore();
      ctx.save();
      ctx.translate(x - d * recoil * 0.4, wy);
      ctx.rotate(-d * recoil * 0.08);
      ctx.drawImage(wheel, -D / 2, -D / 2, D, D);
      ctx.restore();
    } else {
      const len = h * 0.75;
      ctx.save();
      ctx.translate(x, y - h * 0.28);
      ctx.scale(d, 1);
      ctx.rotate((-angle * Math.PI) / 180);
      ctx.translate(-recoil, 0);
      ctx.fillStyle = '#4A4A56';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      ctx.fillRect(-4, -h * 0.1, len, h * 0.2);
      ctx.strokeRect(-4, -h * 0.1, len, h * 0.2);
      ctx.fillStyle = TEAM_DARK[side];
      ctx.fillRect(len - 10, -h * 0.12, 6, h * 0.24);
      ctx.restore();
      ctx.fillStyle = '#8A5A33';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(x, y - h * 0.2, h * 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y - h * 0.2, h * 0.05, 0, Math.PI * 2);
      ctx.fillStyle = INK;
      ctx.fill();
    }
    // 장전 막대
    if (cd > 0) {
      const k = 1 - cd / BTL.art.reload;
      ctx.fillStyle = 'rgba(255,255,255,.8)';
      ctx.fillRect(x - 14, y + 6, 28, 5);
      ctx.fillStyle = '#FFD34D';
      ctx.fillRect(x - 14, y + 6, 28 * k, 5);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1;
      ctx.strokeRect(x - 14, y + 6, 28, 5);
    }
  }

  /** 요새 · 수도를 지키는 쪽 흙벽 (그림만 — 계산은 battle.ts fortBlock): 지키는 팀 진 앞에 낮은 흙더미 + 나무 말뚝 */
  private earthwork(team: 0 | 1): void {
    const ctx = this.ctx;
    // 강에서는 다리 끝 기둥과 겹치지 않게 조금 물린다 (그리기만)
    const back = this.b.cfg.terrain === 'river' ? 34 : 0;
    const x0 = team === 0 ? 150 - back : W - 290 + back;
    const x1 = x0 + 140;
    const y = GROUND + 30;
    const mound = img(propUrl('mound'));
    const stakes = img(propUrl('stakes'));
    if (mound && stakes) {
      // SpriteCook 흙벽 + 말뚝 (말뚝은 적 쪽 끝에, 적 쪽으로 기울게)
      const mw = 132;
      const mh = (mw * mound.naturalHeight) / mound.naturalWidth;
      ctx.drawImage(mound, (x0 + x1) / 2 - mw / 2, y + 6 - mh, mw, mh);
      const sw = 54;
      const sh = (sw * stakes.naturalHeight) / stakes.naturalWidth;
      ctx.save();
      ctx.translate(team === 0 ? x1 + 4 : x0 - 4, y + 8);
      if (team === 1) ctx.scale(-1, 1);
      ctx.drawImage(stakes, -sw / 2, -sh, sw, sh);
      ctx.restore();
      return;
    }
    ctx.save();
    ctx.lineJoin = 'round';
    // 흙더미
    ctx.fillStyle = '#9C7650';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.quadraticCurveTo(x0 + 18, y - 20, x0 + 40, y - 22);
    ctx.lineTo(x1 - 40, y - 22);
    ctx.quadraticCurveTo(x1 - 18, y - 20, x1, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // 모래주머니 줄
    ctx.fillStyle = '#D9C49A';
    for (let x = x0 + 30; x < x1 - 30; x += 16) {
      ctx.beginPath();
      ctx.ellipse(x + 8, y - 24, 8, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    // 나무 말뚝 (적 쪽으로 기울게)
    const lean = team === 0 ? 7 : -7;
    ctx.strokeStyle = '#6B4A2E';
    ctx.lineWidth = 4;
    for (let i = 0; i < 6; i++) {
      const x = team === 0 ? x1 - 8 - i * 9 : x0 + 8 + i * 9;
      ctx.beginPath();
      ctx.moveTo(x, y - 6);
      ctx.lineTo(x + lean, y - 30);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** 그림 한 장을 (x, y) 가운데에 폭 w 로 (d = −1 이면 좌우 뒤집기, rot = 돌리기) */
  private sprite(im: HTMLImageElement, x: number, y: number, w: number, alpha: number, d = 1, rot = 0): void {
    const ctx = this.ctx;
    const hh = (w * im.naturalHeight) / im.naturalWidth;
    ctx.save();
    ctx.globalAlpha *= Math.max(0, Math.min(1, alpha));
    ctx.translate(x, y);
    if (d < 0) ctx.scale(-1, 1);
    if (rot) ctx.rotate(rot);
    ctx.drawImage(im, -w / 2, -hh / 2, w, hh);
    ctx.restore();
  }

  /** 효과: SpriteCook 그림(총알 줄 · 총구 불꽃 · 포탄 터짐 4칸 · 흙먼지 · 방패 빛 · 칼 빛), 못 읽은 것은 예전 코드 그림 */
  private effects(): void {
    const ctx = this.ctx;
    const puff = img(propUrl('puff'));
    const tracer = img(propUrl('tracer'));
    const flash = img(propUrl('flash'));
    const boom = img(propUrl('boom'));
    const dust = img(propUrl('dust'));
    const shield = img(propUrl('shield'));
    const slash = img(propUrl('slash'));
    for (const f of this.fx) {
      if (f.t < 0) continue; // 아직 시작 전 (늦게 터지는 효과)
      const k = f.t / f.life;
      if (f.k === 'tracer' && tracer) {
        const dir = f.x2! > f.x ? 1 : -1;
        const q = Math.min(1, k * 2);
        const a = f.x + (f.x2! - f.x) * q;
        this.sprite(tracer, a + dir * 4, f.y + ((f.y2 ?? f.y) - f.y) * q, 26, 1.3 - k, dir);
      } else if (f.k === 'tracer') {
        ctx.strokeStyle = `rgba(255,240,150,${1 - k})`;
        ctx.lineWidth = 2;
        const q = Math.min(1, k * 2);
        const a = f.x + (f.x2! - f.x) * q;
        const ty = f.y + ((f.y2 ?? f.y) - f.y) * q;
        ctx.beginPath();
        ctx.moveTo(a, ty);
        ctx.lineTo(a + (f.x2! > f.x ? 14 : -14), ty);
        ctx.stroke();
      } else if (f.k === 'flash' && flash) {
        const dir = f.d ?? 1;
        this.sprite(flash, f.x + dir * 6, f.y, 16 + k * 8, 1.4 - k, dir);
      } else if (f.k === 'flash') {
        ctx.fillStyle = `rgba(255,210,77,${1 - k})`;
        ctx.beginPath();
        ctx.arc(f.x, f.y, 6 * (1 - k) + 2, 0, Math.PI * 2);
        ctx.fill();
      } else if (f.k === 'smoke' && puff) {
        // 포구 연기 (SpriteCook puff): 커지며 떠올라 사라진다
        const sz = 24 + k * 22;
        ctx.save();
        ctx.globalAlpha *= 1 - k;
        ctx.drawImage(puff, f.x - sz / 2, f.y - sz * 0.6 - k * 16, sz, (sz * 136) / 162);
        ctx.restore();
      } else if (f.k === 'smoke') {
        ctx.fillStyle = `rgba(240,240,240,${0.8 * (1 - k)})`;
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.arc(f.x + i * 6 - 6, f.y - k * 20 - i * 4, 8 + k * 10, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (f.k === 'boom' && boom) {
        // 터짐 4칸: 번쩍 → 불꽃 → 불꽃 + 연기 → 연기 고리 (마지막 칸에서 흐려진다)
        const B = PIC.boom;
        const i = Math.min(B.n - 1, Math.floor(k * B.n));
        const w = (f.r ?? 20) * (2.1 + k * 0.9);
        const hh = (w * B.h) / B.cell;
        ctx.save();
        ctx.globalAlpha *= i === B.n - 1 ? Math.max(0, (1 - k) * B.n) : 1;
        ctx.drawImage(boom, i * B.cell, 0, B.cell, B.h, f.x - w / 2, f.y - 10 - hh / 2 - k * 6, w, hh);
        ctx.restore();
      } else if (f.k === 'boom') {
        const r = (f.r ?? 20) * (0.4 + k);
        ctx.fillStyle = `rgba(255,170,60,${0.9 * (1 - k)})`;
        ctx.beginPath();
        ctx.arc(f.x, f.y - 10, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(255,240,160,${1 - k})`;
        ctx.beginPath();
        ctx.arc(f.x, f.y - 10, r * 0.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(90,70,60,${0.6 * (1 - k)})`;
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI - Math.PI;
          ctx.beginPath();
          ctx.arc(f.x + Math.cos(a) * r * 1.1, f.y - 10 + Math.sin(a) * r * 1.1 - k * 10, 4, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (f.k === 'block' && dust && shield) {
        // 흙벽이 막았다: 흙먼지 + 방패 빛
        this.sprite(dust, f.x, f.y + 10 - k * 6, 22 + k * 12, 1 - k * 0.8);
        this.sprite(shield, f.x, f.y - 2, 16 + k * 8, 1.2 - k);
      } else if (f.k === 'block') {
        // 흙벽이 막았다: 흙먼지 튀기 + 작은 방패 빛
        ctx.fillStyle = `rgba(150,110,70,${0.8 * (1 - k)})`;
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.arc(f.x + (i - 1) * 6, f.y + 12 - k * 10 - i * 2, 4 + k * 4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.strokeStyle = `rgba(255,255,255,${1 - k})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(f.x, f.y, 7 + k * 5, -2.4, -0.7);
        ctx.stroke();
      } else if (f.k === 'slash' && slash) {
        const dir = f.d ?? 1;
        this.sprite(slash, f.x + dir * (4 + k * 8), f.y - 28, 34 + k * 8, 1.3 - k, dir, -0.5 + k * 0.9);
      } else if (f.k === 'slash') {
        ctx.strokeStyle = `rgba(255,255,255,${1 - k})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(f.x, f.y - 30, 16, -1.2 + k, 0.4 + k);
        ctx.stroke();
      }
    }
  }
}
