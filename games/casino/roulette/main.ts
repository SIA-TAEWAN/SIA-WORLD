/**
 * 십이지신 룰렛 화면: 위 휠(12칸, 계절 색 + 십이지신) · 최근 20개 결과 · 아래 베팅판.
 * 칩 놓기는 브라우저에서만 하고 '확정'할 때 한 번 보낸다 (안 보냈으면 마감 직전에 자동으로).
 * 모든 화면이 같은 칸에 멈추도록, 회전은 서버 결과로 정해진 각도까지 같은 시간(6초) 동안 돈다.
 */
import { ROULETTE_MANUAL } from '../../lib/manuals.ts';
import { rlDouble, rlFollow, rlFromPreset, rlPresetsLoad, rlPush, rlToPreset, rlUndo, rouletteNotes, rouletteStats, share, type RlPreset } from '../../lib/extras.ts';
import { bootGame, esc, sfx, sfxMany, type GameUI, type TableCtx } from '../../lib/shell.ts';
import { clamp, drawTable, label, tc, theme, viewSize } from '../../lib/cards.ts';
import { BET_MS, MULT, SEASONS, WHEEL, hits, inThisSpin, seasonCells, type BetKind, type RBet, type RoulettePublic } from '../../../supabase/functions/_shared/roulette.ts';
import { world, worldRoot } from '../../lib/world.ts';
import { FX, celebrate, ring, type FxLevel } from '../../lib/fx.ts';
import type PhaserNS from 'phaser';

type Ctx = TableCtx<RoulettePublic, Record<string, never>>;

const NAME: Record<string, string> = {
  rat: '쥐', ox: '소', tiger: '호랑이', rabbit: '토끼', dragon: '용', snake: '뱀', horse: '말', sheep: '양', monkey: '원숭이', rooster: '닭', dog: '개', pig: '돼지',
};
const SEASON_KEY = ['spring', 'summer', 'autumn', 'winter'] as const;
/** 칸 → 계절 번호 */
const seasonOf = (cell: number) => [0, 1, 2, 3].find((t) => seasonCells(t).includes(cell))!;
const faceUrl = (id: string) => new URL(`shared/images/zodiac/face/${id}.webp`, worldRoot()).href;
const SPIN_ANIM = 6000;
/** 버튼용 짧은 이름 ('AI 어흥이' → '어흥이') */
const short = (n: string) => n.replace(/^AI /, '');

// ── 브라우저에서만 놓는 칩 (확정 전) ──
let unit = 1;
let local: RBet[] = [];
let localKey = '';
/** 지난 라운드에 확정한 베팅 ('지난 라운드와 같게') */
let lastBets: RBet[] = [];
/** 되돌리기 기록: 놓은 칩을 바꾸기 직전의 배치들 (스핀이 바뀌면 비운다) */
let undoLog: RBet[][] = [];
/** 놓은 칩을 통째로 바꾼다 (되돌릴 수 있게 지금 배치를 적어 두고) */
function setLocal(next: RBet[]) {
  undoLog = rlPush(undoLog, local);
  local = next;
}

// ── 자주 쓰는 배치 (이 기기에 기억: 금액은 기본 단위의 몇 배인지로) ──
const PRESET_KEY = 'sia-rl-presets';
let presets: (RlPreset | null)[] | null = null;
/** '저장'을 누른 뒤 칸을 고르는 중 */
let saving = false;
function myPresets(): (RlPreset | null)[] {
  if (!presets) {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(PRESET_KEY);
    } catch {
      /* 저장소를 못 쓰는 환경: 이번에 연 화면 동안만 기억한다 */
    }
    presets = rlPresetsLoad(raw);
  }
  return presets;
}
function savePreset(i: number, p: RlPreset) {
  const next = myPresets().slice();
  next[i] = p;
  presets = next;
  try {
    localStorage.setItem(PRESET_KEY, JSON.stringify(next));
  } catch {
    /* 저장하지 못해도 이번 화면에서는 쓴다 */
  }
}
let autoTimer: ReturnType<typeof setTimeout> | null = null;
let sentFor = '';
/** 스핀별 회전 시작 시각 (다시 그려도 이어서 돈다) */
const spinStart = new Map<string, number>();
let countdown: ReturnType<typeof setTimeout> | null = null;
/** 지금 화면의 방 (바뀌면 위 상태를 모두 비운다) */
let roomId = '';
/** 서버 시각 − 내 시각 (베팅이 새로 열리는 순간을 보고 맞춘다) */
let skew = 0;
let skewSeen = false;
let lastPhase = '';
let lastBase = 0;
let lastTick = '';
/** 흐름 통계판을 펼쳤는가 (조작부를 다시 그려도 그대로) */
let statsOpen = false;

/**
 * 방에 들어오면 서버 시각을 직접 물어 시계 차이를 맞춘다 (race_now, 왕복이 가장 짧았던 답).
 * 베팅 도중에 처음 들어오면 syncClock 은 '서버가 앞선 만큼'만 잠정으로 알 수 있어서, 시계가 늦은 기기는
 * 첫 스핀의 남은 시간을 길게 보고 자동 확정을 마감 뒤에 보내 첫 스핀이 어긋났다. 못 물으면 예전처럼 syncClock 에 맡긴다
 */
async function measureSkew(id: string, redraw: () => void) {
  try {
    const { supabase } = await world.supabase();
    let best = Infinity;
    let got: number | null = null;
    for (let i = 0; i < 3; i++) {
      const t0 = Date.now();
      const { data, error } = await supabase.rpc('race_now');
      const t1 = Date.now();
      if (error || typeof data !== 'number' || !Number.isFinite(data)) break;
      if (t1 - t0 < best) {
        best = t1 - t0;
        got = data - (t0 + t1) / 2;
      }
    }
    if (got === null || id !== roomId || Math.abs(got) > 24 * 3600_000) return;
    skew = got;
    skewSeen = true;
    redraw();
  } catch {
    /* 못 물으면 syncClock 이 베팅이 열리는 순간을 보고 맞춘다 */
  }
}

function enterRoom(id: string, base: number, redraw?: () => void) {
  if (id === roomId && base === lastBase) return;
  roomId = id;
  lastBase = base;
  local = [];
  undoLog = [];
  saving = false;
  localKey = '';
  lastBets = [];
  sentFor = '';
  skew = 0;
  skewSeen = false;
  lastPhase = '';
  closeResult();
  resultFor = '';
  if (autoTimer) clearTimeout(autoTimer);
  autoTimer = null;
  if (countdown) clearTimeout(countdown);
  countdown = null;
  spinStart.clear();
  if (redraw) void measureSkew(id, redraw);
}
const serverNow = () => Date.now() + skew;
/** 베팅이 막 열린 순간(앞에 본 것이 회전·결과)이면 서버 시계와의 차이를 잰다 (처음 그리기·중간에 들어왔을 때는 앞선 만큼만 잠정으로) */
function syncClock(p: RoulettePublic) {
  const key = `${p.phase}:${p.spin}`;
  if (key === lastPhase) return;
  if (p.phase === 'bet' && p.endsAt && (lastPhase.startsWith('spin:') || lastPhase.startsWith('done:'))) {
    const est = p.endsAt - BET_MS - Date.now();
    // 터무니없는 값은 버린다 (네트워크 지연이 매우 큰 경우 등)
    // 늦게 본 경우(백그라운드·재연결) 값이 작게 나오므로, 지금까지 잰 것 중 가장 큰 값을 쓴다
    if (Math.abs(est) < 5 * 60_000) {
      skew = skewSeen ? Math.max(skew, est) : est;
      skewSeen = true;
    }
  } else if (p.phase === 'bet' && p.endsAt && !skewSeen) {
    // 베팅 도중에 처음 봤다: 열린 뒤 지난 시간만큼 작게 나오지만, 양수면 서버 시계가 그만큼은 앞서 있다 → 잠정 값으로
    // (다음에 베팅이 열리는 순간을 보면 그 값으로 바꾼다 — skewSeen 은 그대로 false)
    const est = p.endsAt - BET_MS - Date.now();
    if (est > 0 && est < 5 * 60_000) skew = Math.max(skew, est);
  }
  lastPhase = key;
}

/**
 * 그 베팅 주인의 얼굴: 이번 스핀 참가자(p.players 의 uid)가 지금 그 자리에 앉은 사람과 같을 때만 그 아바타.
 * 확정하고 나간 자리에 다른 사람이 앉았으면 앞사람 베팅에 새 사람 얼굴을 붙이지 않는다 (null).
 * uid 가 없는 예전 상태는 자리 번호로만 본다
 */
function betAvatar(t: Ctx, p: RoulettePublic, seat: number): string | null {
  const row = t.seats.find((x) => x.seat_no === seat);
  if (!row?.user_id) return null;
  const uid = p.players.find((x) => x.seat === seat)?.uid;
  if (uid && uid !== row.user_id) return null;
  return t.seatAvatar(seat);
}
/** 베팅한 사람 이름: 이번 스핀 참가자 목록(p.players)에 적힌 이름 (확정하고 나가도 '자리 N' 이 되지 않게) */
const betName = (t: Ctx, p: RoulettePublic, seat: number) => p.players.find((x) => x.seat === seat)?.name ?? t.seatName(seat);
const keyOf = (b: { kind: BetKind; target: number }) => `${b.kind}:${b.target}`;
const sumOf = (bs: RBet[]) => bs.reduce((a, b) => a + b.amount, 0);
/**
 * 이번 스핀에서 내 자리 (참가하지 않았으면 null). 자리 번호만이 아니라 그 자리를 맡은 사람이 나인지까지 본다:
 * 스핀 도중 앞사람이 나간 자리에 앉으면 그 스핀의 베팅·결과·확인은 앞사람 것이다
 */
const spinSeat = (t: Ctx, p: RoulettePublic | null) => (inThisSpin(p, t.mySeat, t.me.userId) ? t.mySeat : null);
/** 이번 스핀에 걸 수 있는 최대 (한 번 한도와 내 잔액 중 작은 쪽) */
const capOf = (t: Ctx, p: RoulettePublic) => {
  const money = t.money();
  return money === null ? p.maxTotal : Math.max(0, Math.min(p.maxTotal, money));
};
const overMsg = (t: Ctx, p: RoulettePublic) => (capOf(t, p) < p.maxTotal ? `가진 칩(${t.fmt(capOf(t, p))})까지만 걸 수 있어요` : `한 번에 ${t.fmt(p.maxTotal)}칩까지 걸 수 있어요`);
/**
 * 당첨 이펙트 세기 (네 게임 공통 단계): 띠 적중(×12)이 들어간 큰 당첨 = 잭팟, 순이익이 건 금액의 2배 이상 = 큰 승리, 그 밖의 이득 = 승리.
 * 이득이 없으면 null (본전 · 꽝은 이펙트 없이 짧게)
 */
function winFx(bets: RBet[], result: number, net: number): FxLevel | null {
  if (net <= 0) return null;
  const bet = sumOf(bets);
  if (bets.some((b) => b.kind === 'zodiac' && hits(b, result))) return 'jackpot';
  return net >= bet * 2 ? 'big' : 'win';
}
/** 결과 한 줄: 받은 돈이 아니라 순이익(받은 돈 − 건 금액)으로 */
function outcome(t: Ctx, bet: number, win: number) {
  const net = win - bet;
  if (bet === 0) return { net, good: false, short: '', long: '이번 판은 걸지 않았어요' };
  const detail = `건 금액 ${t.fmt(bet)}${win > 0 ? ` · 받은 돈 ${t.fmt(win)}` : ''}`;
  if (net > 0) return { net, good: true, short: `+${t.fmt(net)}칩!`, long: `<b class="win">+${t.fmt(net)}칩 땄어요!</b> (${detail})` };
  if (net === 0) return { net, good: false, short: '본전', long: `본전이에요 (${detail})` };
  if (win > 0) return { net, good: false, short: `일부 당첨 · −${t.fmt(-net)}칩`, long: `−${t.fmt(-net)}칩 (${detail})` };
  return { net, good: false, short: `꽝 · −${t.fmt(bet)}칩`, long: `꽝… (${detail})` };
}

function addBet(kind: BetKind, target: number, amount: number, max: number) {
  if (sumOf(local) + amount > max) return false;
  undoLog = rlPush(undoLog, local);
  const cur = local.find((b) => b.kind === kind && b.target === target);
  if (cur) cur.amount += amount;
  else local.push({ kind, target, amount });
  return true;
}

/** 멈춤 연출을 이미 한 판 (방:판:스핀) — 회전 트윈 끝과 다시 그리기가 겹쳐도 소리·이펙트는 한 번만 */
let celebratedFor = '';
/** 휠이 멈춘 순간: 멈춤 소리 · 휠 가운데 강조 고리 (모두에게) · 내가 땄으면 세기에 맞는 별 · 색종이와 동전 소리 */
function celebrateStop(t: Ctx, p: RoulettePublic, result: number, cx: number, cy: number, r: number, key: string) {
  if (celebratedFor === key) return;
  celebratedFor = key;
  sfx('spinStop');
  const ms = spinSeat(t, p);
  const mine = ms !== null ? (p.wins[String(ms)] ?? 0) : 0;
  const myBets = ms !== null ? (p.bets[String(ms)] ?? []) : [];
  const bet = sumOf(myBets);
  const stageEl = document.getElementById('stage');
  if (stageEl) {
    const sr = stageEl.getBoundingClientRect();
    const at = { x: sr.left + cx, y: sr.top + cy };
    ring(at.x, at.y, r * 1.4);
    const net = outcome(t, bet, mine).net;
    const lvl = winFx(myBets, result, net);
    if (lvl) setTimeout(() => celebrate(at.x, at.y, lvl, stageEl), 250);
  }
  // 결과 창과 같은 기준: 받은 돈이 건 돈보다 많을 때만 동전 소리
  if (mine > 0 && outcome(t, bet, mine).net > 0) sfxMany('coin', 3, 120, { delay: 250 });
}

/** 휠 그리기 (rot: 라디안, 0이면 0번 칸(쥐)이 위) */
function drawWheel(scene: PhaserNS.Scene, cx: number, cy: number, r: number, highlight: number | null) {
  const T = theme();
  const c = scene.add.container(cx, cy);
  const g = scene.add.graphics();
  // 바깥 테두리 (두께)
  g.fillStyle(T.COLOR.outline, 1).fillCircle(0, 4, r + 8);
  g.fillStyle(T.COLOR.panel, 1).fillCircle(0, 0, r + 8);
  g.lineStyle(T.SHAPE.line, T.COLOR.outline, 1).strokeCircle(0, 0, r + 8);
  const seg = (Math.PI * 2) / 12;
  for (let i = 0; i < 12; i++) {
    // i번 칸의 가운데가 위(−90°)에서 시계 방향으로 i×30°
    const a0 = -Math.PI / 2 + i * seg - seg / 2;
    const col = T.ROULETTE[SEASON_KEY[seasonOf(i)]];
    g.fillStyle(highlight === i ? T.COLOR.primary : col, 1).slice(0, 0, r, a0, a0 + seg, false).fillPath();
    g.lineStyle(T.SHAPE.lineThin, T.COLOR.outline, 1).slice(0, 0, r, a0, a0 + seg, false).strokePath();
  }
  c.add(g);
  for (let i = 0; i < 12; i++) {
    const a = -Math.PI / 2 + i * seg;
    const key = `avc-${WHEEL[i]}`;
    const fx = Math.cos(a) * r * 0.7;
    const fy = Math.sin(a) * r * 0.7;
    if (scene.textures.exists(key)) {
      const img = scene.add.image(fx, fy, key);
      img.setScale((r * 0.38) / img.width).setRotation(a + Math.PI / 2);
      c.add(img);
    }
    // 음양 점 (양 = 흰 점, 음 = 진한 점)
    const dot = scene.add.circle(Math.cos(a) * r * 0.36, Math.sin(a) * r * 0.36, Math.max(2.5, r * 0.035), i % 2 === 0 ? T.COLOR.white : T.COLOR.outline);
    dot.setStrokeStyle(1.5, T.COLOR.outline);
    c.add(dot);
  }
  // 가운데
  const hub = scene.add.graphics();
  hub.fillStyle(T.COLOR.primary, 1).fillCircle(0, 0, r * 0.2);
  hub.lineStyle(T.SHAPE.line, T.COLOR.outline, 1).strokeCircle(0, 0, r * 0.2);
  c.add(hub);
  return c;
}

const ui: GameUI<RoulettePublic, Record<string, never>> = {
  game: 'roulette',
  title: '십이지신 룰렛',
  manual: ROULETTE_MANUAL,
  icon: '🎡',
  back: '#g=cards',
  backLabel: '카드·카지노',
  noAi: true,
  stableControls: false,
  pageClass(t: Ctx) {
    const p = t.pub;
    if (!p || t.mySeat === null) return '';
    const betting = p.phase === 'bet' && spinSeat(t, p) !== null && !p.confirmed.includes(t.mySeat);
    return betting ? 'rl-betting' : 'rl-watch';
  },
  // 당첨금은 휠이 멈춘 뒤에 보이게
  liveWallet: (pub: RoulettePublic | null) => (pub?.phase === 'spin' ? SPIN_ANIM + 600 : 400),
  felt: () => theme().COLOR.skyMid,

  draw(t: Ctx) {
    const { scene } = t;
    const { W, H } = viewSize(scene);
    const p = t.pub;
    drawTable(scene, 'roulette');
    const T = theme();
    enterRoom(t.room.id, t.room.base_unit, t.redraw);
    if (p) syncClock(p);
    // 결과가 처음 보인 순간부터 회전 (다시 그려도 이어서)
    const spinKey = p ? `${p.spin}:${t.room.round_no}` : '';
    if (p?.phase === 'spin' && p.landed !== null && !spinStart.has(spinKey)) spinStart.set(spinKey, performance.now());
    const isStopped = () => !p || p.phase !== 'spin' || wheelStopped(spinKey);
    // 최근 결과 (최대 20, 최신이 오른쪽)
    const hist = p?.history ?? [];
    // 점 크기는 오른쪽 여백(20)·왼쪽 '최근' 라벨 자리(22 + 글자 폭 + 틈)·점 사이 간격(2)을 뺀 폭으로 잰다
    const HIST_MAX = 20;
    const GAP = 2;
    const LABEL_W = 22 + 36 + 6;
    const avail = Math.max(0, W - 20 - LABEL_W);
    const hs = clamp(Math.min(30, (avail - GAP * (HIST_MAX - 1)) / HIST_MAX), 12, 30);
    // 가장 작은 점으로도 다 못 넣으면 오래된 쪽을 덜어 낸다 (최신이 오른쪽)
    const fit = Math.max(1, Math.floor((avail + GAP) / (hs + GAP)));
    const shownHist = (!isStopped() ? hist.slice(0, -1) : hist).slice(-fit);
    shownHist.forEach((cell, i) => {
      const x = W - 20 - (shownHist.length - 1 - i) * (hs + 2) - hs / 2;
      const key = `avc-${WHEEL[cell]}`;
      const y = 20 + hs / 2;
      scene.add.circle(x, y, hs / 2 + 1.5, T.ROULETTE[SEASON_KEY[seasonOf(cell)]]).setStrokeStyle(1.5, T.COLOR.outline);
      if (scene.textures.exists(key)) scene.add.image(x, y, key).setScale((hs * 0.9) / 128);
    });
    if (hist.length) label(scene, 22, 20 + hs / 2, '최근', clamp(hs * 0.5, 11, 15)).setOrigin(0, 0.5);

    // 휠
    const top = 28 + hs;
    // 휠 아래 두 줄(남은 시간·결과) 자리를 남긴다
    const r = Math.max(56, Math.min(W * 0.42, (H - top - 96) / 2));
    const cx = W / 2;
    // 휠이 폭에 막혀 작아졌으면(세로 화면) 남는 높이의 가운데로 (위에 붙고 아래가 비지 않게)
    const spare = Math.max(0, H - top - 96 - 2 * r);
    const cy = top + 14 + r + spare / 2;
    const result = p?.landed ?? null;
    const lastCell = hist.length ? hist[hist.length - 1] : 0;
    const stopped = isStopped();
    const wheel = drawWheel(scene, cx, cy, r, p?.phase === 'spin' && stopped ? result : null);
    const seg = (Math.PI * 2) / 12;
    // 칸 c가 위(바늘)에 오는 회전값
    const restAngle = (cell: number) => -cell * seg;
    if (p?.phase === 'spin' && result !== null) {
      const k = `${p.spin}:${t.room.round_no}`;
      if (!spinStart.has(k)) spinStart.set(k, performance.now());
      const t0 = spinStart.get(k)!;
      const prevCell = hist.length >= 2 ? hist[hist.length - 2] : 0;
      const from = restAngle(prevCell);
      // 같은 방향(시계)으로 5바퀴 이상 돌아 결과 칸에 멈춘다
      let to = restAngle(result) + Math.PI * 2 * 5;
      while (to - from < Math.PI * 2 * 5) to += Math.PI * 2;
      const prog = Math.min(1, (performance.now() - t0) / SPIN_ANIM);
      const ease = (x: number) => 1 - Math.pow(1 - x, 4);
      wheel.setRotation(from + (to - from) * ease(prog));
      if (prog < 1) {
        let lastSeg = Math.floor((from + (to - from) * ease(prog)) / seg);
        scene.tweens.addCounter({
          from: prog,
          to: 1,
          duration: SPIN_ANIM * (1 - prog),
          onUpdate: (tw) => {
            const rot = from + (to - from) * ease(tw.getValue() ?? 1);
            wheel.setRotation(rot);
            const segNow = Math.floor(rot / seg);
            if (segNow !== lastSeg) {
              lastSeg = segNow;
              sfx('spinTick');
            }
          },
          onComplete: () => {
            celebrateStop(t, p, result, cx, cy, r, `${t.room.id}:${k}`);
            t.redraw();
          },
        });
      } else if (performance.now() - t0 - SPIN_ANIM < 1500) {
        // 멈추는 순간 다시 그려져 회전 트윈이 끝까지 못 갔으면(탭을 잠깐 가렸다 돌아옴 등) 여기서 (한 판에 한 번)
        celebrateStop(t, p, result, cx, cy, r, `${t.room.id}:${k}`);
      }
    } else {
      wheel.setRotation(restAngle(lastCell));
    }
    // 바늘 (위)
    const pin = scene.add.graphics();
    pin.fillStyle(T.COLOR.outline, 1).fillTriangle(cx - r * 0.1, cy - r - 14, cx + r * 0.1, cy - r - 14, cx, cy - r + r * 0.14 + 3);
    pin.fillStyle(T.COLOR.lose, 1).fillTriangle(cx - r * 0.08, cy - r - 12, cx + r * 0.08, cy - r - 12, cx, cy - r + r * 0.14);

    // 아래 안내: 남은 시간 / 결과
    const msgY = cy + r + 26;
    if (!p) {
      label(scene, cx, msgY, '모두 레디하면 시작해요', clamp(r * 0.12, 16, 26));
      return;
    }
    if (p.phase === 'bet') {
      const left = p.endsAt ? Math.max(0, Math.ceil((p.endsAt - serverNow()) / 1000)) : 20;
      label(scene, cx, msgY, `베팅 ${left}초 · ${p.confirmed.length}/${p.players.length}명 확정`, clamp(r * 0.11, 15, 24));
      // 1초마다 남은 시간 갱신 (타이머는 하나만)
      const room = t.room.id;
      const leftEl = document.getElementById('rl-left');
      if (leftEl) leftEl.textContent = `${left}초`;
      if (left > 0 && left <= 3 && lastTick !== `${p.spin}:${left}`) {
        lastTick = `${p.spin}:${left}`;
        sfx('tick');
      }
      if (!countdown) countdown = setTimeout(() => ((countdown = null), room === roomId && t.redrawTable()), 1000);
    } else if (p.phase === 'spin' && result !== null) {
      if (!stopped) label(scene, cx, msgY, '돌아가는 중…', clamp(r * 0.11, 15, 24));
      else {
        const animal = WHEEL[result];
        const ms = spinSeat(t, p);
        const mine = ms !== null ? (p.wins[String(ms)] ?? 0) : 0;
        const bet = ms !== null ? sumOf(p.bets[String(ms)] ?? []) : 0;
        label(scene, cx, msgY, `${NAME[animal]}! ${SEASONS[seasonOf(result)]} · ${result % 2 === 0 ? '양' : '음'}`, clamp(r * 0.13, 16, 28), tc('primary'));
        const oc = outcome(t, bet, mine);
        if (bet > 0) label(scene, cx, msgY + clamp(r * 0.15, 20, 32), oc.short, clamp(r * 0.11, 14, 22), oc.good ? tc('win') : tc('white'));
        // 멈춘 뒤 2.1초 동안 당첨 띠를 크게 (시각 기준이라 중간에 다시 그려도 이어진다)
        const since = performance.now() - ((spinStart.get(spinKey) ?? 0) + SPIN_ANIM);
        if (since >= 0 && since < 2100 && scene.textures.exists(`full-${animal}`)) {
          const big = scene.add.image(cx, cy, `full-${animal}`).setDepth(50);
          const s0 = (r * 0.36) / Math.max(big.width, big.height);
          const grow = Math.min(1, since / 420);
          big.setScale(s0 * (1 + 1.5 * (1 - Math.pow(1 - grow, 3))));
          big.setAlpha(since < 1600 ? 1 : 1 - (since - 1600) / 500);
          if (grow < 1) scene.tweens.add({ targets: big, scale: s0 * 2.5, duration: 420 - since, ease: 'Back.easeOut' });
          scene.tweens.add({ targets: big, alpha: 0, delay: Math.max(0, 1600 - since), duration: Math.min(500, 2100 - since), onComplete: () => big.destroy() });
        }
      }
    }
  },

  controls(t: Ctx, el: HTMLElement) {
    betControls(t, el);
    // 흐름 통계판 펼치기/접기 (어느 단계의 조작부에서나)
    el.querySelector('#rl-stats')?.addEventListener('click', () => {
      statsOpen = !statsOpen;
      t.redraw();
    });
  },

  resultHtml(t: Ctx) {
    const r = (t.pub as unknown as { result?: { stopReason?: string; spins?: number } })?.result;
    if (r?.stopReason === 'idle') return '<h3>🎡 잠깐 쉬어요</h3><p>3번 연속 아무도 걸지 않아 멈췄어요. 레디하면 다시 시작해요.</p>';
    return '<h3>🎡 룰렛을 멈췄어요</h3><p>레디하면 다시 시작해요.</p>';
  },

  cutin() {
    return null;
  },
};

/** 조작부: 베팅판 (칩 놓기 · 확정) 또는 안내 */
function betControls(t: Ctx, el: HTMLElement) {
  {
    const p = t.pub;
    // 자동 확정 예약은 그릴 때마다 새로 (확정했거나 회전 중이면 다시 걸지 않는다)
    if (autoTimer) clearTimeout(autoTimer);
    autoTimer = null;
    if (!p || t.mySeat === null) return;
    enterRoom(t.room.id, t.room.base_unit, t.redraw);
    const me = String(t.mySeat);
    const base = p.baseUnit;
    // 스핀이 바뀌면 놓던 칩은 새로
    const k = `${t.room.round_no}:${p.spin}`;
    if (k !== localKey) {
      localKey = k;
      local = [];
      undoLog = [];
      saving = false;
    }
    // 이번 스핀을 맡은 사람이 나인가 (스핀 도중 같은 자리에 새로 앉았으면 구경)
    const inSpin = spinSeat(t, p) !== null;
    const confirmed = inSpin && p.confirmed.includes(t.mySeat);
    if (p.phase !== 'spin') closeResult();
    if (p.phase === 'spin' || p.phase === 'done') {
      const mine = inSpin ? (p.bets[me] ?? []) : [];
      if (mine.length) lastBets = mine.map((b) => ({ ...b }));
      const acked = inSpin && (p.acked ?? []).includes(t.mySeat);
      const stopped = wheelStopped(`${p.spin}:${t.room.round_no}`);
      let msg = '';
      if (p.phase === 'spin') {
        if (!inSpin) msg = '다음 베팅부터 참여해요 (지금은 구경 중)';
        else if (acked) msg = '다른 사람이 결과를 확인하는 중…';
        else if (!stopped) msg = '돌아가는 중…';
        else msg = '결과를 확인하면 다음 판으로 넘어가요';
      }
      if (p.phase === 'spin' && inSpin && !acked && stopped && p.landed !== null) showResult(t, p, k);
      else if (acked) closeResult();
      el.innerHTML = `<p class="msg">${msg}</p>${board(p, t, false)}`;
      return;
    }
    if (!inSpin) {
      el.innerHTML = `<p class="msg">다음 베팅부터 참여해요 (지금은 구경 중)</p>${board(p, t, false)}`;
      return;
    }
    if (confirmed) {
      const mine = p.bets[me] ?? [];
      el.innerHTML = `<p class="msg">확정했어요 (${t.fmt(sumOf(mine))}칩) · 다른 사람을 기다리는 중</p>${board(p, t, false)}`;
      return;
    }
    const dis = t.busy ? 'disabled' : '';
    // 놓은 칩이 없으면 저장할 것도 없다: 저장 모드를 끈다 (취소·되돌리기로 비운 뒤 ★ 칸 불러오기가 막히지 않게)
    if (!local.length) saving = false;
    const total = sumOf(local);
    const cap = capOf(t, p);
    const slots = myPresets();
    // 따라 걸기: 이미 확정한 다른 사람 (아바타를 누르면 그 사람 배치를 내 놓기로 복사)
    // 따라 걸기는 지금 앉아 있는 사람만 (확정하고 나간 사람의 베팅은 판에 남아 있지만 얼굴을 띄우지 않는다)
    // (자리 번호만이 아니라 그 베팅 주인 uid 가 지금 앉은 사람과 같아야 한다)
    const seated = (n: number) => betAvatar(t, p, n) !== null && !t.seats.find((x) => x.seat_no === n)?.left_game;
    const leaders = Object.entries(p.bets).filter(([seat, bs]) => seat !== me && bs.length > 0 && seated(Number(seat)));
    el.innerHTML = `<div class="row rl-top">
        <span class="rl-units">${[1, 5, 10].map((n) => `<button class="btn small ${unit === n ? 'sel' : ''}" data-u="${n}">${t.fmt(base * n)}</button>`).join('')}</span>
        <span class="rl-left" id="rl-left">${p.endsAt ? Math.max(0, Math.ceil((p.endsAt - serverNow()) / 1000)) : 20}초</span>
        <span class="amount">${t.fmt(total)} / ${t.fmt(cap)}</span>
      </div>
      ${board(p, t, true)}
      <div class="row rl-tools">
        <button type="button" class="btn small" id="rl-repeat" ${dis || (lastBets.length ? '' : 'disabled')} title="지난 라운드와 같게">지난 판</button>
        <button type="button" class="btn small" id="rl-x2" ${dis || (local.length ? '' : 'disabled')} title="놓은 칩을 모두 2배로">2배</button>
        <span class="rl-slots ${saving ? 'saving' : ''}">${slots
          .map((s, i) => `<button type="button" class="btn small ${s ? 'has' : ''}" data-ps="${i}" ${dis} title="${s ? `자주 쓰는 배치 ${i + 1} (${s.length}칸 · ${t.fmt(s.reduce((a, b) => a + b.units, 0) * base)}칩)` : `빈 칸 ${i + 1}`}">★${i + 1}</button>`)
          .join('')}<button type="button" class="btn small ${saving ? 'sel' : ''}" id="rl-save" aria-pressed="${saving}" ${dis || (local.length ? '' : 'disabled')} title="지금 배치를 ★ 칸에 저장">저장</button></span>
      </div>
      ${saving ? '<p class="rl-tip">저장할 ★ 칸을 누르세요</p>' : !local.length ? '<p class="rl-tip">띠·계절·음양 칸을 눌러 칩을 놓고 <b>베팅 확정</b>을 누르세요</p>' : ''}
      ${
        leaders.length
          ? `<div class="row rl-follow"><span>따라 걸기</span>${leaders
              .map(([seat, bs]) => `<button type="button" class="rl-fav" data-follow="${seat}" ${dis} title="${esc(betName(t, p, Number(seat)))} 따라 걸기 (${t.fmt(sumOf(bs))}칩)"><img src="${faceUrl(betAvatar(t, p, Number(seat)) ?? 'tiger')}" alt=""/><i>${esc(short(betName(t, p, Number(seat))))}</i></button>`)
              .join('')}</div>`
          : ''
      }
      <div class="row rl-end">
        <button class="btn" id="rl-undo" ${dis || (undoLog.length ? '' : 'disabled')} title="방금 한 것 하나 되돌리기" aria-label="되돌리기">↩<span> 되돌리기</span></button>
        <button class="btn" id="rl-clear" ${dis || (local.length ? '' : 'disabled')}>취소</button>
        <button class="btn big ${local.length ? 'primary' : ''}" id="rl-go" ${dis}>${local.length ? '베팅 확정' : '이번엔 안 걸기'}</button>
      </div>`;
    el.querySelectorAll<HTMLButtonElement>('[data-u]').forEach((b) =>
      b.addEventListener('click', () => {
        unit = Number(b.dataset.u);
        t.redraw();
      }),
    );
    el.querySelectorAll<HTMLButtonElement>('[data-bk]').forEach((b) =>
      b.addEventListener('click', () => {
        if (!addBet(b.dataset.bk as BetKind, Number(b.dataset.bt), base * unit, capOf(t, p))) return void flash(el, overMsg(t, p));
        sfx('chip');
        t.redraw();
      }),
    );
    const over = overMsg(t, p);
    el.querySelector('#rl-clear')?.addEventListener('click', () => (setLocal([]), t.redraw()));
    el.querySelector('#rl-repeat')?.addEventListener('click', () => {
      const next = rlFollow(lastBets, capOf(t, p));
      if (!next) return void flash(el, over);
      setLocal(next);
      t.redraw();
    });
    // 한 번 되돌리기: 방금 놓은 칩 · 2배 · 불러오기 · 따라 걸기 · 취소를 하나씩 거슬러 간다
    el.querySelector('#rl-undo')?.addEventListener('click', () => {
      const u = rlUndo(undoLog);
      if (!u) return;
      undoLog = u.log;
      local = u.bets;
      t.redraw();
    });
    el.querySelector('#rl-x2')?.addEventListener('click', () => {
      const next = rlDouble(local, capOf(t, p));
      if (!next) return void flash(el, over);
      setLocal(next);
      sfx('chip');
      t.redraw();
    });
    el.querySelector('#rl-save')?.addEventListener('click', () => {
      saving = !saving;
      t.redraw();
    });
    // ★ 칸: 저장 중이면 지금 배치를 그 칸에 적고, 아니면 그 칸의 배치를 불러온다 (빈 칸은 놓은 칩이 있으면 바로 저장)
    el.querySelectorAll<HTMLButtonElement>('[data-ps]').forEach((b) =>
      b.addEventListener('click', () => {
        const i = Number(b.dataset.ps);
        const slot = myPresets()[i] ?? null;
        if (saving || !slot) {
          const made = rlToPreset(local, base);
          if (!made) return void flash(el, '먼저 칩을 놓고 저장하세요');
          savePreset(i, made);
          saving = false;
          t.redraw();
          return void flash(el, `★${i + 1}에 저장했어요`, true);
        }
        const next = rlFromPreset(slot, base, capOf(t, p));
        if (!next) return void flash(el, over);
        setLocal(next);
        sfx('chip');
        t.redraw();
      }),
    );
    el.querySelectorAll<HTMLButtonElement>('[data-follow]').forEach((b) =>
      b.addEventListener('click', () => {
        const next = rlFollow(p.bets[b.dataset.follow!], capOf(t, p));
        if (!next) return void flash(el, overMsg(t, p));
        setLocal(next);
        sfx('chip');
        t.redraw();
        flash(el, `${short(betName(t, p, Number(b.dataset.follow)))} 따라 놓았어요`, true);
      }),
    );
    const room = t.room.id;
    const send = () => {
      // 이미 보냈거나, 방을 나갔거나 다른 방이면 보내지 않는다
      if (sentFor === k || room !== roomId || !el.isConnected) return;
      sentFor = k;
      if (autoTimer) clearTimeout(autoTimer);
      autoTimer = null;
      const bets = local.map((b) => ({ ...b }));
      if (bets.length) lastBets = bets;
      void t.act({ type: 'bet', bets }).then((ok) => {
        // 서버가 받지 않았을 때만 다시 보낼 수 있게
        if (!ok && sentFor === k) sentFor = '';
      });
    };
    el.querySelector('#rl-go')?.addEventListener('click', send);
    // 마감 직전 자동 확정 (놓은 칩이 있을 때만, 없으면 서버가 '안 걸기'로 처리)
    if (p.endsAt && local.length && sentFor !== k && p.endsAt - serverNow() > 300) autoTimer = setTimeout(send, Math.max(0, p.endsAt - serverNow() - 1500));
  }
}

/** 회전 연출이 끝났는가 */
/** 결과 창: 휠이 멈추고 당첨 연출이 지난 뒤 한 번 띄운다. '확인'을 누르면 다음 판 (모두 확인하면 바로, 아니면 마감 때) */
let resultEl: HTMLElement | null = null;
let resultFor = '';
let resultTimer: ReturnType<typeof setTimeout> | null = null;
function closeResult() {
  if (resultTimer) clearTimeout(resultTimer);
  resultTimer = null;
  resultEl?.remove();
  resultEl = null;
}
function showResult(t: Ctx, p: RoulettePublic, key: string) {
  const id = `${t.room.id}:${key}`;
  if (resultFor === id) return;
  resultFor = id;
  closeResult();
  const room = t.room.id;
  const open = () => {
    resultTimer = null;
    const ms = spinSeat(t, p);
    if (room !== roomId || p.landed === null || ms === null) return;
    const animal = WHEEL[p.landed];
    const win = p.wins[String(ms)] ?? 0;
    const bet = sumOf(p.bets[String(ms)] ?? []);
    const oc = outcome(t, bet, win);
    const line = oc.long;
    const d = document.createElement('div');
    d.className = 'modal';
    d.innerHTML = `<div class="box result ${oc.good ? 'win' : ''}"><h3>🎡 결과: ${esc(NAME[animal])}</h3>
      <p>${SEASONS[seasonOf(p.landed)]} · ${p.landed % 2 === 0 ? '양' : '음'}</p><p>${line}</p>
      <div class="row"><button class="btn primary big" data-x>확인 ▶ 다음 판</button></div><p class="tap-note">화면을 누르면 넘어가요</p></div>`;
    if (!document.querySelector('#stage')) return; // 그 사이 방을 나갔다
    document.body.append(d);
    resultEl = d;
    const shownAt = performance.now();
    // 결과 창 어디를 눌러도 다음 판으로 (뜬 직후의 탭은 받지 않는다 — 다른 판들과 같은 FX 값)
    d.addEventListener('click', (ev) => {
      if ((ev.target as HTMLElement).closest('button')) return;
      if (performance.now() - shownAt < FX.RESULT_TAP_GUARD_MS) return;
      d.querySelector<HTMLButtonElement>('[data-x]:not(:disabled)')?.click();
    });
    // 방을 나가거나 판이 끝나면 (조작부가 더는 그려지지 않아 닫을 기회가 없다) 스스로 닫는다
    const watch = setInterval(() => {
      if (resultEl !== d) return clearInterval(watch);
      const others = [...document.querySelectorAll('.modal')].some((m) => m !== d && m.querySelector('.result'));
      if (!document.querySelector('#stage') || document.querySelector('#ready') || others) {
        clearInterval(watch);
        closeResult();
      }
    }, 400);
    sfx(oc.net > 0 ? 'win' : oc.net < 0 ? 'lose' : 'toggle');
    d.querySelector<HTMLButtonElement>('[data-x]')!.addEventListener('click', async (ev) => {
      (ev.currentTarget as HTMLButtonElement).disabled = true;
      // 판 정리: 결과 창을 접고 베팅판의 칩·표시를 걷은 뒤에 다음 판으로
      d.style.display = 'none';
      // (휴대폰은 결과를 보는 동안 베팅판을 숨긴다 — 보이지 않으면 걷는 연출 없이 바로)
      const boardEl = document.querySelector('.rboard');
      if (boardEl && boardEl.getClientRects().length > 0 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        boardEl.classList.add('sweep');
        sfx('chip');
        await new Promise((r) => setTimeout(r, 520));
      }
      void t.act({ type: 'next' }).then((ok) => {
        // 이미 다음 판으로 넘어갔으면 (마감) 그냥 닫는다
        if (resultEl === d) closeResult();
        // 보내지 못했으면 다시 띄울 수 있게
        if (!ok) {
          resultFor = '';
          t.redraw();
        }
      });
    });
  };
  // 당첨 띠 연출(약 2초)이 지난 뒤에
  const t0 = spinStart.get(`${p.spin}:${t.room.round_no}`);
  const wait = t0 === undefined ? 0 : Math.max(0, t0 + SPIN_ANIM + 1900 - performance.now());
  resultTimer = setTimeout(open, wait);
}

/**
 * 흐름 통계판: 공개 상태의 최근 결과(history, 20판까지)로 띠별 횟수 · 계절·음양 비율 · 눈에 띄는 흐름을 보여 준다.
 * 휠이 도는 동안에는 방금 정해진 결과를 빼고 센다 (멈추기 전에 결과가 보이지 않게)
 */
function statsPanel(p: RoulettePublic, t: Ctx) {
  const spinning = p.phase === 'spin' && !wheelStopped(`${p.spin}:${t.room.round_no}`);
  const s = rouletteStats(spinning ? p.history.slice(0, -1) : p.history);
  const names = WHEEL.map((id) => NAME[id]);
  const notes = s.n ? rouletteNotes(s, names, SEASONS) : [];
  // 확정했거나 돌아가는 동안에는 펼쳐 두었어도 접힌 모양 (휠이 작아지지 않게 — style.css 의 rl-watch 규칙과 짝)
  const betting = ui.pageClass?.(t) === 'rl-betting';
  const shown = statsOpen && betting;
  const head = `<div class="rstats-head"><button type="button" class="btn small" id="rl-stats" aria-expanded="${shown}" ${betting ? '' : 'disabled title="베팅하는 동안 펼칠 수 있어요"'}>📊 흐름 ${shown ? '▴' : '▾'}</button>${
    notes.length ? notes.map((n) => `<span class="tag">${esc(n)}</span>`).join('') : `<small>${s.n ? `최근 ${s.n}판` : '아직 결과가 없어요'}</small>`
  }</div>`;
  if (!shown) return `<div class="rstats">${head}</div>`;
  // 기록이 없으면 0% 막대 대신 안내 한 줄
  if (!s.n) return `<div class="rstats">${head}<div class="rstats-body"><p class="rs-empty">아직 결과가 없어요. 한 판이 끝나면 여기에 모여요</p></div></div>`;
  const most = Math.max(1, ...s.counts);
  // 휠 순서 대신 계절 순서(봄 → 겨울)로: 베팅판과 같은 줄 순서
  const order = [0, 1, 2, 3].flatMap((x) => seasonCells(x));
  const cells = order
    .map((c) => `<span class="rs-z ${SEASON_KEY[seasonOf(c)]} ${s.counts[c] ? '' : 'zero'} ${s.n && s.counts[c] === most ? 'top' : ''}"><img src="${faceUrl(WHEEL[c])}" alt=""/>${NAME[WHEEL[c]]}<b>${s.counts[c]}번</b><em>${
      s.n === 0 ? '-' : s.gaps[c] === 0 ? '방금' : s.counts[c] ? `${s.gaps[c]}판 전` : `${s.n}판째 없음`
    }</em></span>`)
    .join('');
  const seasons = [0, 1, 2, 3].map((x) => `<i class="${SEASON_KEY[x]}" style="flex-grow:${Math.max(1, s.seasons[x])}">${SEASONS[x]} ${share(s.seasons[x], s.n)}%</i>`).join('');
  const yy = `<i class="yang" style="flex-grow:${Math.max(1, s.yang)}">☀ 양 ${share(s.yang, s.n)}%</i><i class="yin" style="flex-grow:${Math.max(1, s.yin)}">☾ 음 ${share(s.yin, s.n)}%</i>`;
  return `<div class="rstats">${head}<div class="rstats-body">
    <div class="rs-grid">${cells}</div>
    <div class="rs-bar"><span>계절</span><div>${seasons}</div></div>
    <div class="rs-bar"><span>음양</span><div>${yy}</div></div>
    <p class="rs-note">최근 ${s.n}판 기록이에요. 휠은 매번 고르게 돌아서 다음 결과와는 상관없어요.</p>
  </div></div>`;
}

function wheelStopped(key: string) {
  const t0 = spinStart.get(key);
  return t0 === undefined || performance.now() - t0 >= SPIN_ANIM;
}

/** 금액 칸에 잠깐 알림 (ok: 경고가 아닌 안내). 다음에 조작부를 그리면 금액으로 돌아간다 */
function flash(el: HTMLElement, msg: string, ok = false) {
  const m = el.querySelector('.rl-top .amount');
  if (m) {
    m.textContent = msg;
    m.classList.toggle('warn', !ok);
  }
}

/** 베팅판 HTML: 계절마다 한 줄 [계절][띠][이웃][띠][이웃][띠][다음 줄로 이웃] + 음양 줄 */
function board(p: RoulettePublic, t: Ctx, active: boolean) {
  // 이번 스핀의 내 자리 (같은 자리라도 앞사람이 맡은 스핀이면 그 베팅은 '다른 사람' 것으로 보인다)
  const ms = spinSeat(t, p);
  const me = ms === null ? '' : String(ms);
  // 당첨 칸 표시는 휠이 멈춘 뒤에
  const result = p.phase === 'spin' && wheelStopped(`${p.spin}:${t.room.round_no}`) ? p.landed : null;
  // 다른 사람 베팅 (확정한 것): 칸마다 아바타
  const others = new Map<string, string[]>();
  for (const [seat, bets] of Object.entries(p.bets)) {
    if (seat === me) continue;
    // 얼굴은 그 자리에 지금 앉은 사람이 베팅 주인일 때만 (나간 자리에 다른 사람이 앉았으면 그 베팅의 얼굴은 뺀다)
    const av = betAvatar(t, p, Number(seat));
    if (!av) continue;
    for (const b of bets) others.set(keyOf(b), [...(others.get(keyOf(b)) ?? []), av]);
  }
  const mineConfirmed = new Map((p.bets[me] ?? []).map((b) => [keyOf(b), b.amount]));
  const mineLocal = new Map(local.map((b) => [keyOf(b), b.amount]));
  const cell = (kind: BetKind, target: number, inner: string, cls: string, title: string) => {
    const k = keyOf({ kind, target });
    const amt = active ? mineLocal.get(k) : mineConfirmed.get(k);
    const win = result !== null && hits({ kind, target }, result);
    const avs = (others.get(k) ?? []).slice(0, 3).map((a) => `<img class="oc" src="${faceUrl(a)}" alt=""/>`).join('');
    return `<button class="rc ${cls} ${win ? 'win' : ''} ${amt ? 'has' : ''}" ${active ? `data-bk="${kind}" data-bt="${target}"` : 'disabled'} title="${esc(title)} ×${MULT[kind]}">
      ${inner}${amt ? `<b class="amt">${t.fmt(amt)}</b>` : ''}${avs ? `<span class="ocs">${avs}</span>` : ''}</button>`;
  };
  const z = (i: number) => cell('zodiac', i, `<img src="${faceUrl(WHEEL[i])}" alt=""/><i>${NAME[WHEEL[i]]}</i>`, 'z', NAME[WHEEL[i]]);
  const pair = (i: number) => cell('pair', i, '<i>↔</i>', 'pr', `${NAME[WHEEL[i]]}·${NAME[WHEEL[(i + 1) % 12]]}`);
  const rows = [0, 1, 2, 3]
    .map((s) => {
      const [a, b, c] = seasonCells(s);
      return `<div class="rrow ${SEASON_KEY[s]}">${cell('season', s, `<i>${SEASONS[s]}</i><small>×4</small>`, 'ss', SEASONS[s])}${z(a)}${pair(a)}${z(b)}${pair(b)}${z(c)}${pair(c)}</div>`;
    })
    .join('');
  const yy = `<div class="rrow yy">${cell('yinyang', 0, '<i>☀ 양</i><small>×2</small>', 'y', '양')}${cell('yinyang', 1, '<i>☾ 음</i><small>×2</small>', 'y', '음')}</div>`;
  return `${statsPanel(p, t)}<div class="rboard ${active ? '' : 'off'}"><p class="rhint">띠 ×12 · ↔ 이웃 두 칸 ×6 · 계절 ×4 · 음양 ×2</p>${rows}${yy}</div>`;
}

void bootGame(ui);
