/**
 * 방 안을 돌아다니는 고양이 한 마리 (DOM). 자세 그림(ui/catart.ts) + 코드 움직임:
 * 숨쉬기(세로로 살짝) · 눈 깜빡임(sit ↔ sit-blink) · 통통 튀며 걷기(walk-1 ↔ walk-2, 왼쪽은 좌우 뒤집기).
 * 자리는 바닥 위의 비율 (x 0 ~ 1: 왼쪽 → 오른쪽, y 0 ~ 1: 벽 쪽 → 앞쪽). 모든 그림의 발 바닥 기준점을 그 자리에 놓는다.
 */
import type { ColorId } from '../data/balance';
import { POSE_ART } from '../data/poses.gen';
import { POSE_IMAGE, catArt, patternPose, roomArtScale, walkPose, type ArtName, type PatternArt, type Pose } from './catart';

/** 얼굴 연출: 눈 반짝(츄르를 볼 때) · 혀 낼름(핥기) · 입맛 다시기(다 먹고) */
export type FaceFx = 'none' | 'sparkle' | 'lick' | 'smack';
/** 그림 안의 눈 · 입 자리 (그림 크기에 대한 비율). 정면 그림만 — 없는 자세는 얼굴 연출을 숨긴다 */
const FACE: Partial<Record<ArtName, { eyes: [number, number][]; mouth: [number, number] }>> = {
  beg: { eyes: [[0.337, 0.335], [0.563, 0.338]], mouth: [0.43, 0.388] },
  sit: { eyes: [[0.336, 0.447], [0.617, 0.452]], mouth: [0.5, 0.535] },
  'sit-blink': { eyes: [[0.336, 0.447], [0.617, 0.452]], mouth: [0.5, 0.535] },
  // 츄르 핥기 칸: 입 자리만 쓴다 (눈 반짝 · 혀는 그림에 이미 있다 — 연출은 'none' 으로 둔다)
  ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7].map((i) => [`lick-${i}`, { eyes: [[0.33, 0.36], [0.57, 0.36]], mouth: [0.405, 0.44] }])),
};

/** CSS translate 속성 (iOS 14.5+) — 없으면 말풍선은 예전처럼 transform 으로 */
const HAS_TRANSLATE = typeof CSS !== 'undefined' && CSS.supports?.('translate', '1px');


/**
 * 자세 그림에서 맨 위 불투명 픽셀 (px, 그림 위 끝에서) — 말풍선 · 💢 · 하트를 '그림 속 머리 꼭대기 위'에 띄우는 기준.
 * art/cat/<자세>.png (public/art/cat/*.webp 와 같은 픽셀) 의 알파 > 40 인 영역 위 끝 (2026-11-30 잼). 자세 그림을 다시 만들면 tests/cat-head.test.ts 가 알려 준다.
 */
export const ART_TOP: Record<ArtName, number> = {
  sit: 6, 'sit-blink': 6, 'walk-1': 23, 'walk-2': 23, loaf: 6, sleep: 30, eat: 100, stretch: 37, pounce: 6, jump: 6, beg: 6, knead: 6,
  belly: 61, drink: 100, angry: 6,
  'lick-0': 6, 'lick-1': 9, 'lick-2': 15, 'lick-3': 7, 'lick-4': 6, 'lick-5': 7, 'lick-6': 14, 'lick-7': 7,
  'walk-a0': 23, 'walk-a1': 34, 'walk-a2': 28, 'walk-a3': 17, 'walk-a4': 23, 'walk-a5': 34, 'walk-a6': 28, 'walk-a7': 19,
};

/**
 * 옆모습 자세의 머리 (px, 그림 기준): dx = 발 기준점(fx)에서 머리 가운데까지 (오른쪽 보는 그림), top = 머리 꼭대기 y.
 * 그림 맨 위가 꼬리(먹기 · 마시기) · 엉덩이(기지개)라 ART_TOP 대신 쓴다 (2026-12-04 art/cat/*.png 에서 잼)
 */
export const HEAD_SIDE: Partial<Record<ArtName, { dx: number; top: number }>> = {
  // 걷기 프레임은 머리가 그림 맨 위 — top 은 ART_TOP 그대로
  ...Object.fromEntries((['walk-1', 'walk-2', 'walk-a0', 'walk-a1', 'walk-a2', 'walk-a3', 'walk-a4', 'walk-a5', 'walk-a6', 'walk-a7'] as const).map((a) => [a, { dx: 92, top: ART_TOP[a] }])),
  eat: { dx: 124, top: 134 }, drink: { dx: 124, top: 135 }, stretch: { dx: 77, top: 111 }, belly: { dx: -150, top: 61 },
};

export interface Spot2 {
  x: number;
  y: number;
}
/** 지금 하는 일 */
export type Act =
  | { kind: 'idle'; until: number }
  /**
   * to: 도착점 · via: 가는 길의 경유점 (처음 걸을 때 planner 가 가구를 돌아가는 길을 채운다 — planned) ·
   * enter: 도착점이 가구 안이면 마지막에 들어간다 (기본). false 면 가구 앞 닿는 칸에서 멈춘다 (바닥 누르기 따라오기)
   */
  | { kind: 'walk'; to: Spot2; speed: number; then?: Act; arrive?: () => void; via?: Spot2[]; planned?: boolean; enter?: boolean }
  /** ms: 걸어간 뒤에 시작하는 자세는 도착한 때부터 ms 동안 */
  | { kind: 'pose'; pose: Pose; until: number; ms?: number; face?: 1 | -1 }
  | { kind: 'pet' }
  | { kind: 'hold'; pose: Pose };

export class CatActor {
  readonly el: HTMLDivElement;
  private readonly body: HTMLDivElement;
  private readonly img: HTMLImageElement;
  private readonly bubbleEl: HTMLDivElement;
  private readonly fxEl: HTMLDivElement;
  private fx: FaceFx = 'none';
  /** 엉덩이 실룩 (덮치기 전) */
  wiggle = false;
  /** 그림을 위로 더 띄우기 (px, 화면) — 점프 높이 등 */
  lift = 0;
  /** 상자 속으로 가라앉기 (px, 화면): 그만큼 아래로 내리고 원래 바닥 아래는 잘라 낸다 */
  sink = 0;
  /** 방석 · 쿠션 위에서 잘 때 가구보다 앞에 그린다 (걸어 나가면 0) */
  bedLift = 0;
  /** 츄르 · 빗질 · 풀 주기 연출 중: 가구보다 늘 앞에 (집사와 마주 보는 장면) */
  front = false;
  /** 걸을 때 꼬리 세우고 통통 (따라다니기) */
  perky = false;
  /** 숨숨집 속에 숨었을 때 (그림을 감춘다) */
  vanish = false;
  /** 그림 덮어쓰기 (그루밍 혀 낼름처럼 자세를 코드로 돌릴 때) */
  forcePose: Pose | null = null;
  pos: Spot2;
  /** 길 찾기 (room.ts 가 꽂는다: 가구 · 그릇 · 화장실을 돌아가는 경유점, 마지막이 도착점) — 없으면 곧장 */
  planner: ((from: Spot2, to: Spot2, enter: boolean) => Spot2[]) | null = null;
  facing: 1 | -1 = 1;
  act: Act = { kind: 'idle', until: 0 };
  pose: Pose = 'sit';
  private color: ColorId;
  private pattern: string | null;
  private shown = '';
  /** 지금 자세의 그림 (무늬 고양이의 걷기 칸은 자세 그림과 다를 수 있다 — 크기 · 기준점은 pose 것) */
  private file: PatternArt = 'sit';
  private blinkAt = 0;
  private nextBlink = 0;
  private stepPhase = 0;
  private bubbleUntil = 0;
  /** 말풍선 너비 (방 가장자리에서 잘리지 않게 안쪽으로 민다) · 꼬리 자리 */
  private bubbleW = 0;
  private bubbleH = 0;
  private bubbleDx = 0;
  /** 아플 때: 축 처지고 색이 살짝 푸르스름 */
  sick = false;
  /** 바닥 → 화면 좌표 (방 크기가 바뀌면 다시 받는다) */
  floor = { left: 0, top: 0, width: 300, height: 300, scale: 0.5 };
  /** 그림 불러오기 실패 횟수 (자세 · 색 열쇠마다 — 다시 시도는 세 번까지) */
  private artFails = new Map<string, number>();
  shake = 0;

  constructor(parent: HTMLElement, color: ColorId, pattern: string | null, pos: Spot2) {
    this.color = color;
    this.pattern = pattern;
    this.pos = { ...pos };
    this.el = document.createElement('div');
    this.el.className = 'cat';
    this.body = document.createElement('div');
    this.body.className = 'cat-body';
    this.img = document.createElement('img');
    this.img.alt = '';
    this.img.draggable = false;
    this.fxEl = document.createElement('div');
    this.fxEl.className = 'face-fx';
    this.fxEl.innerHTML = '<i class="spark"></i><i class="spark"></i><b class="tongue"></b>';
    this.body.append(this.img, this.fxEl);
    // 말풍선은 고양이 층 밖(방)에 — 다른 고양이 · 가구보다 늘 위 (예전엔 고양이 층 안이라 앞에 누운 고양이에 가려졌다)
    this.bubbleEl = document.createElement('div');
    this.bubbleEl.className = 'bubble hidden';
    this.el.append(this.body);
    parent.append(this.el, this.bubbleEl);
  }

  /** 고양이 그림 · 말풍선을 함께 지운다 (말풍선은 고양이 층 밖에 있다) */
  remove() {
    this.el.remove();
    this.bubbleEl.remove();
  }

  setColor(color: ColorId, pattern: string | null) {
    if (color === this.color && pattern === this.pattern) return;
    this.color = color;
    this.pattern = pattern;
    this.shown = '';
  }

  /** 지금 화면 좌표 (방 안 px) */
  screen(p = this.pos) {
    const f = this.floor;
    return { x: f.left + p.x * f.width, y: f.top + p.y * f.height, s: f.scale * (0.86 + 0.22 * p.y) };
  }

  /**
   * 이 자세 그림이 방 양 끝(벽 테두리)에 잘리지 않는 발 자리 — x 만 안쪽으로 당긴다.
   * 누운 그림은 한 칸보다 넓어서 맨 왼쪽 · 오른쪽 칸 잠자리에서 몸이 방 밖으로 나갔다.
   * 어느 쪽을 볼지 아직 모르니 기준점 양쪽 중 넓은 쪽 너비로 잰다.
   */
  keepInside(p: Spot2, pose: Pose): Spot2 {
    const meta = POSE_ART[POSE_IMAGE[pose]];
    const f = this.floor;
    if (!(f.width > 0)) return p;
    const half = Math.max(meta.fx, meta.w - meta.fx) * this.screen(p).s + 4;
    const roomW = f.left * 2 + f.width;
    const lo = (half - f.left) / f.width;
    const hi = (roomW - half - f.left) / f.width;
    if (lo > hi) return p;
    return { x: Math.min(hi, Math.max(lo, p.x)), y: p.y };
  }

  say(text: string, ms = 1800, now = performance.now()) {
    this.bubbleEl.textContent = text;
    this.bubbleEl.classList.remove('hidden');
    this.bubbleEl.classList.remove('pop');
    this.bubbleW = this.bubbleEl.offsetWidth;
    this.bubbleH = this.bubbleEl.offsetHeight;
    this.bubbleDx = NaN;
    this.bubbleEl.classList.add('pop');
    this.bubbleUntil = now + ms;
  }

  /** 그림 안의 비율 (0 ~ 1) → 쓰다듬는 곳. 정면 앉은 그림 기준의 대강 */
  spotAt(clientX: number, clientY: number): 'head' | 'chin' | 'back' | 'belly' {
    const r = this.img.getBoundingClientRect();
    let x = (clientX - r.left) / r.width;
    const y = (clientY - r.top) / r.height;
    if (this.facing === -1) x = 1 - x;
    const cx = this.pose === 'sit' || this.pose === 'blink' ? 0.5 : 0.55;
    if (y < 0.5) return y > 0.36 && Math.abs(x - cx) < 0.14 ? 'chin' : 'head';
    return Math.abs(x - cx) < 0.16 && y > 0.6 ? 'belly' : 'back';
  }

  /** 입 자리 (방 안 px). 정면 그림이 아니면 머리 위쯤 */
  mouthPoint(): { x: number; y: number } {
    const art = POSE_IMAGE[this.pose];
    const meta = POSE_ART[art];
    const { x, y, s } = this.screen();
    const face = FACE[art];
    const lift = (meta.anchor === 'air' ? 40 : 0) + this.lift - this.sink;
    if (!face) return { x, y: y - meta.fy * s * 0.7 - lift };
    return { x: x + (face.mouth[0] * meta.w - meta.fx) * s * this.facing, y: y + (face.mouth[1] * meta.h - meta.fy) * s - lift };
  }

  /**
   * 왼쪽을 보고 서서 주둥이 끝(EAT_MOUTH)이 방 안 px 점 `mouth` 에 오게 하는 발 자리 (바닥 비율).
   * 크기가 바닥 깊이(y)에 따라 바뀌므로 몇 번 되풀이해 맞춘다.
   */
  standForMouth(pose: keyof typeof EAT_MOUTH, mouth: { x: number; y: number }, maxY = Infinity): Spot2 {
    const meta = POSE_ART[POSE_IMAGE[pose]];
    const [mx, my] = EAT_MOUTH[pose];
    const f = this.floor;
    let y = Math.min(maxY, (mouth.y - f.top) / f.height);
    // 왼쪽을 볼 때(facing -1) 주둥이는 발보다 (mx·w − fx)·s 만큼 왼쪽, (fy − my·h)·s 만큼 위
    for (let k = 0; k < 4; k++) y = Math.min(maxY, (mouth.y + (meta.fy - my * meta.h) * this.screen({ x: 0, y }).s - f.top) / f.height);
    // x 는 마지막 깊이(y)의 크기로 — maxY 로 뒤로 밀렸어도 주둥이가 그릇 가운데에 오게
    const { s } = this.screen({ x: 0, y });
    return { x: (mouth.x + (mx * meta.w - meta.fx) * s - f.left) / f.width, y };
  }

  /**
   * 그림 속 머리 꼭대기 (방 안 px): 지금 자세 그림의 맨 위 불투명 픽셀 — 크기(원근) · 점프 · lift(잠자리 · 캣타워) · sink(상자) 반영.
   * 말풍선 · 💢 · 하트는 모두 이 점 위에 띄운다.
   */
  headTop(): { x: number; y: number } {
    const art = POSE_IMAGE[this.pose];
    const meta = POSE_ART[art];
    const { x, y, s } = this.screen();
    const lift = (meta.anchor === 'air' ? 40 : 0) + this.lift - this.sink;
    // 옆모습 자세는 머리가 발 기준점 옆에 있고, 그림 맨 위가 꼬리 · 엉덩이일 수 있다 → 머리 자리를 따로
    const side = HEAD_SIDE[art];
    if (side) return { x: x + side.dx * s * this.facing, y: y - lift - (meta.fy - side.top) * s };
    return { x, y: y - lift - (meta.fy - (ART_TOP[art] ?? 6)) * s };
  }

  /** 숫자 · 글자 뜨기(친밀도 +n 등)를 띄울 자리: 머리 위, 말풍선이 떠 있으면 그 위 (겹치지 않게) */
  floatPoint(): { x: number; y: number } {
    const h = this.headTop();
    const bubble = this.bubbleUntil > performance.now() ? this.bubbleH + 10 : 0;
    return { x: h.x, y: Math.max(20, h.y - 22 - bubble) };
  }
  /** 머리 둘레 하트 자리 (머리 꼭대기 양옆 — 말풍선과 겹치지 않게) */
  heartPoint(): { x: number; y: number } {
    const h = this.headTop();
    const side = Math.random() < 0.5 ? -1 : 1;
    return { x: h.x + side * (24 + Math.random() * 30), y: h.y + 6 + Math.random() * 24 };
  }

  /** 얼굴 연출 바꾸기 */
  setFx(fx: FaceFx) {
    if (fx === this.fx) return;
    this.fx = fx;
    this.fxEl.dataset.fx = fx;
    this.shown = '';
  }

  /** 누를 수 있는 그림 */
  get hit(): HTMLElement {
    return this.img;
  }

  /** 자세 그림의 키 (px, 화면: 발 기준점에서 그림 맨 위 줄까지 — 담요 높이 등, 머리 자리와 따로) */
  artHeight(): number {
    const art = POSE_IMAGE[this.pose];
    return (POSE_ART[art].fy - (ART_TOP[art] ?? 6)) * this.screen().s;
  }

  /** 그림을 바닥에서 띄우는 높이 (px, 화면): 공중 자세 40 + 잠자리 · 캣타워 lift − 상자 sink */
  liftPx(): number {
    return (POSE_ART[POSE_IMAGE[this.pose]].anchor === 'air' ? 40 : 0) + this.lift - this.sink;
  }

  update(now: number, dt: number) {
    // 자리가 수가 아니게 되면(0 크기 방의 0/0 등) 방 앞쪽 가운데로 — 그대로면 걷기가 끝나지 않아 고양이가 사라진 채 멈췄다
    if (!Number.isFinite(this.pos.x) || !Number.isFinite(this.pos.y)) {
      this.pos = { x: 0.5, y: 0.85 };
      if (this.act.kind === 'walk') this.act = { kind: 'idle', until: 0 };
    }
    const a = this.act;
    let pose: Pose = 'sit';
    let hop = 0;
    if (a.kind === 'walk') {
      // 걸을 때는 바닥에 (해먹 · 소파 위에서 자다가 걸어 나가면 내려온다)
      this.lift = 0;
      if (!a.planned) {
        a.planned = true;
        const pts = this.planner?.(this.pos, a.to, a.enter ?? true);
        if (pts?.length) {
          a.to = pts[pts.length - 1];
          a.via = pts.slice(0, -1);
        }
      }
      // 경유점에 닿으면 다음 경유점으로 (도착 처리는 마지막 점에서만)
      while (a.via?.length && Math.hypot((a.via[0].x - this.pos.x) * this.floor.width, (a.via[0].y - this.pos.y) * this.floor.height) < 1) a.via.shift();
      const tgt = a.via?.length ? a.via[0] : a.to;
      const d = { x: tgt.x - this.pos.x, y: tgt.y - this.pos.y };
      // 바닥 비율 → 화면 거리로 재서 같은 빠르기로 걷는다
      const fx = this.floor.width;
      const fy = this.floor.height;
      const dist = Math.hypot(d.x * fx, d.y * fy);
      // dt 는 ms (speed 는 초당 걷는 빠르기). 예전엔 ms 를 그대로 곱해 한 프레임에 도착해 버렸다(순간이동)
      const step = ((a.speed * dt) / 1000) * this.floor.scale * 2.2;
      if (Math.abs(d.x) > 0.002) this.facing = d.x > 0 ? 1 : -1;
      if (a.via?.length && dist <= step) {
        this.pos = { ...tgt };
        a.via.shift();
      } else if (dist <= step || dist < 1) {
        this.pos = { ...a.to };
        const n = a.then;
        if (n?.kind === 'pose' && n.ms) n.until = now + n.ms;
        if (n?.kind === 'pose' && n.face) this.facing = n.face;
        this.act = n ?? { kind: 'idle', until: now + 2500 + Math.random() * 4000 };
        // 도착했을 때 할 일 (다음 동작을 바꿀 수 있다)
        a.arrive?.();
      } else {
        this.pos = { x: this.pos.x + (d.x * step) / dist, y: this.pos.y + (d.y * step) / dist };
      }
      // 다리는 걸은 거리만큼 (천천히 걸으면 천천히, 뛰면 빠르게)
      this.stepPhase += Math.min(step, dist) / (35 * this.floor.scale);
      pose = walkPose(Math.floor(this.stepPhase));
      // 걷기 칸에 이미 머리 오르내림이 있어 보통 걸음은 튀지 않고, 뛸 때(우다다)와 신날 때만 한 주기에 두 번 통통
      hop = a.speed > 260 || this.perky ? Math.abs(Math.sin((this.stepPhase / 4) * Math.PI)) * (a.speed > 260 ? 10 : 8) : 0;
    } else if (a.kind === 'pose') {
      pose = a.pose;
      if (now >= a.until) this.act = { kind: 'idle', until: now + 2000 + Math.random() * 3000 };
    } else if (a.kind === 'hold') {
      pose = a.pose;
    } else if (a.kind === 'pet') {
      pose = 'blink';
    } else {
      pose = this.sick ? 'loaf' : 'sit';
    }
    // 눈 깜빡임: 앉아 있을 때 3 ~ 6초마다 0.16초 (sit ↔ sit-blink)
    if (pose === 'sit') {
      if (now > this.nextBlink) {
        this.blinkAt = now;
        this.nextBlink = now + 3000 + Math.random() * 3000;
      }
      if (now - this.blinkAt < 160) pose = 'blink';
    }
    if (this.forcePose && a.kind !== 'walk') pose = this.forcePose;
    // 없는 자세가 들어와도 앉은 그림으로 (그림 정보가 없으면 render 가 던져 방 전체가 멈춘다)
    // 무늬 고양이는 무늬 그림이 있는 자세로 (걷기 8칸 → 4칸, 핥기 → 조르기 — catart.ts patternPose)
    const pp = patternPose(this.pattern, pose in POSE_IMAGE ? pose : 'sit');
    this.pose = pp.pose;
    this.file = pp.file;
    this.render(now, hop);
  }

  private last = new Map<string, string>();
  private set(el: HTMLElement, prop: 'transform' | 'translate' | 'clipPath' | 'zIndex' | 'visibility', v: string) {
    const k = (el === this.el ? 'e' : el === this.body ? 'b' : el === this.bubbleEl ? 'u' : 'x') + prop;
    if (this.last.get(k) === v) return;
    this.last.set(k, v);
    el.style[prop] = v;
  }

  private render(now: number, hop: number) {
    const art = POSE_IMAGE[this.pose];
    const meta = POSE_ART[art];
    const sc = roomArtScale();
    const file = this.file;
    const key = `${this.color}:${this.pattern ?? ''}:${file}:${sc}`;
    if (this.shown !== key) {
      this.shown = key;
      void catArt(this.color, file, this.pattern, sc).then(
        (url) => {
          this.artFails.delete(key);
          if (this.shown === key) this.img.src = url;
        },
        // 그림을 못 불러왔으면 (페이지를 옮기는 중 · 잠깐 끊긴 통신) 2초 뒤 다시, 세 번까지 — 처리 안 된 오류로 남기지 않는다
        () => {
          const n = (this.artFails.get(key) ?? 0) + 1;
          this.artFails.set(key, n);
          if (n <= 3) setTimeout(() => this.shown === key && (this.shown = ''), 2000 * n);
        },
      );
      this.img.style.width = `${meta.w}px`;
      this.img.style.height = `${meta.h}px`;
      this.img.style.left = `${-meta.fx}px`;
      this.img.style.top = `${-meta.fy}px`;
      // 얼굴 연출 자리 (그림이 바뀔 때마다)
      const face = FACE[art];
      this.fxEl.classList.toggle('hidden', !face || this.fx === 'none');
      if (face) {
        const at = ([x, y]: [number, number]) => `left:${x * meta.w - meta.fx}px;top:${y * meta.h - meta.fy}px`;
        const [s1, s2] = this.fxEl.querySelectorAll<HTMLElement>('.spark');
        s1.style.cssText = at(face.eyes[0]);
        s2.style.cssText = at(face.eyes[1]);
        this.fxEl.querySelector<HTMLElement>('.tongue')!.style.cssText = at(face.mouth);
      }
    }
    const { x, y, s } = this.screen();
    const breathe = this.pose.startsWith('walk') ? 1 : 1 + Math.sin(now / (this.pose === 'sleep' ? 900 : 520)) * (this.sick ? 0.008 : 0.016);
    const droop = this.sick ? 0.94 : 1;
    const sh = this.shake > now ? Math.sin(now / 22) * 4 : 0;
    const lift = (meta.anchor === 'air' ? 40 : 0) + this.lift - this.sink;
    const wig = this.wiggle ? Math.sin(now / 55) * 3 : 0;
    // 바뀐 것만 쓴다 (고양이 4마리 × 매 장면 — 쓸데없는 스타일 다시 계산을 줄인다)
    this.set(this.el, 'transform', `translate3d(${(x + sh + wig).toFixed(1)}px, ${(y - hop - lift).toFixed(1)}px, 0)`);
    this.set(this.el, 'clipPath', this.sink > 0 ? `inset(-3000px -3000px ${Math.round(this.sink)}px -3000px)` : '');
    if (this.act.kind === 'walk') this.bedLift = 0;
    this.set(this.el, 'zIndex', String(Math.round(y) + this.bedLift + (this.front ? 400 : 0)));
    this.set(this.el, 'visibility', this.vanish ? 'hidden' : '');
    this.set(this.body, 'transform', `scale(${(s * this.facing).toFixed(4)}, ${(s * breathe * droop).toFixed(4)})`);
    if (this.body.classList.contains('sick') !== this.sick) this.body.classList.toggle('sick', this.sick);
    // 말풍선은 그림 속 머리 꼭대기 위 (뒤집지 않는다). 방 양 끝 · 위 끝에서 잘리지 않게 안쪽으로 (꼬리는 머리 위 그대로)
    if (this.bubbleUntil) {
      const roomW = this.floor.left * 2 + this.floor.width;
      const half = this.bubbleW / 2;
      const head = this.headTop();
      // 옆모습 자세는 머리가 발 옆에 있다 — 💢 · 하트처럼 머리 위에 (headTop 의 x 는 발 x + 머리 쪽 dx)
      const hx = head.x + sh + wig;
      const top = Math.max(4, head.y - hop - 10 - this.bubbleH);
      const dx = this.bubbleW ? Math.round(Math.max(6 - (hx - half), Math.min(0, roomW - 6 - (hx + half)))) : 0;
      if (dx !== this.bubbleDx) {
        this.bubbleDx = dx;
        this.bubbleEl.style.setProperty('--tail', `${Math.round(half - dx)}px`);
      }
      // transform 이 아니라 translate 속성으로: 뜰 때 scale 애니메이션이 이동 거리까지 줄여 방 왼쪽 위에서 날아오던 것
      const bx = Math.round(hx + dx - half);
      const by = Math.round(top);
      if (HAS_TRANSLATE) this.set(this.bubbleEl, 'translate', `${bx}px ${by}px`);
      else this.set(this.bubbleEl, 'transform', `translate(${bx}px, ${by}px)`); // iOS 14.4 이하
      this.set(this.bubbleEl, 'zIndex', '3900');
    }
    if (this.bubbleUntil && now > this.bubbleUntil) {
      this.bubbleUntil = 0;
      this.bubbleEl.classList.add('hidden');
    }
  }
}

/**
 * 방 · 베란다의 고양이 크기 (그림 381px 기준 배율). 가구 · 그릇은 방 너비 비율이라 이 값으로 둘의 크기가 맞는다.
 * 2026-11-30: 0.6배로 — 고양이가 캣타워보다 크고 물그릇을 덮었다 (그릇 너비의 약 2.5배 몸길이가 되게)
 */
export const CAT_SIZE = 0.6;
export const catScale = (W: number, H: number) => (Math.min(H * 0.27, W * 0.42) / 381) * CAT_SIZE;
/**
 * 먹기 · 마시기 그림에서 주둥이 끝 (그림 비율, 오른쪽을 보는 그림 기준 — art/cat/eat.png · drink.png 에서 잰 값).
 * 2026-12-01: 예전엔 그릇에서 오른쪽으로 고정 0.1 떨어져 서서 화면 비율에 따라 머리가 그릇 뒤에 묻히거나 그릇 옆 바닥을 먹었다 →
 * 이 점이 그릇 뒤쪽 테두리에 오도록 설 자리를 계산한다 (CatActor.standForMouth).
 */
export const EAT_MOUTH = { eat: [0.772, 0.655], drink: [0.768, 0.68] } as const;
/** 그릇 그림에서 주둥이를 댈 높이 (그릇 위 끝에서 그릇 높이의 비율만큼 아래 = 뒤쪽 테두리 안쪽) */
export const BOWL_LIP = 0.22;
/** 밥 자리 (바닥 좌표): 고양이마다 밥그릇(food 줄) · 물그릇(water 줄)을 x0 ~ x1 에 나란히 — 꾸미기에서 막힌 칸 0 ~ 2열 × 2 ~ 3줄 안 */
export const BOWL_AREA = { x0: 0.01, x1: 0.36, food: 0.58, water: 0.79 };
/** 그릇 너비 (방 너비 비율): 고양이 수만큼 나란히 놓아도 겹치지 않게 */
export const bowlWidth = (n: number) => Math.min(0.17, 0.27 / Math.max(1, n));
