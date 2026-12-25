// 게임 화면: Sim 을 고정 스텝(1/60초)으로 돌리고, 미리 만들어 둔 그림(풀)을 같은 칸 번호대로 옮긴다.
// 새 그림 객체는 실행 중에 만들지 않는다 (모바일 60fps). 그림은 모두 아틀라스 'art' 한 장 + 바닥 무늬.
// 스테이지·기체를 바꿀 때는 restartWith() 로 장면을 다시 만든다 (그 판에 필요한 그림만 읽어 아틀라스를 새로 짠다).
import Phaser from 'phaser';
import { BOLT_WARN, CAP, CHARGE_MAX, H, NO_INPUT, SCROLL, Sim, W, type Input, type SimEvent, type SimOptions } from '../game/sim';
import { artFiles, makeArt, makeSea, makeSky, type BossArt, type Looks } from './art';
import { MEDIUM_LOOKS, SMALL_LOOKS, groupLook, stageLook } from '../data/looks';
import { SHIPS } from '../data/ships';
import { BOSSES, RUSH } from '../data/bosses';
import type { StageDef, WaveScript } from '../data/waves';
import { CONTINUE, LogWriter, SERVER, quantize } from '../../../../supabase/functions/_shared/ace/replay.ts';
import { FONT, COLOR, css } from '../theme';
import { phaserFx, phaserLoadFx } from '../../../../shared/pixelfx.js';

export interface BossHud { name: string; hp: number; left: number; phase: number; phases: number; mid: boolean }
export interface HudState {
  score: number; lives: number; bombs: number; power: number; kills: number;
  bullets: number; seconds: number; dragging: boolean; coinChain: number; nextCoin: number;
  shield: boolean; boss: BossHud | null;
}
export interface StageHooks {
  hud(s: HudState): void;
  event(e: SimEvent): void;
  over(s: HudState): void;
  clear(sim: Sim): void;
  /** 장면을 새로 만든 뒤 (그림을 다 읽고 첫 화면을 그린 때) */
  ready?(): void;
  /** 입력 기록이 한 조각(SERVER.cutTicks)만큼 쌓였다 — 서버로 보낼 때 */
  cut?(): void;
  /** 매 그림마다 기체 자리 (판 좌표, 보일 때만) — 기체가 지나가는 HUD 알약을 흐리게 하려고 */
  ship?(x: number, y: number, shown: boolean): void;
  /** 내 탄이 적(boss = 보스 몸통 · 부위)을 맞혔다 — 맞는 소리 (화면 쪽에서 너무 잦지 않게 줄여서 부른다) */
  strike?(boss: boolean): void;
}

const FX_CAP = 96;
/** 타격감: 짧은 멈춤(hit-stop, ms). 화면만 잠깐 멈추고 Sim 스텝은 그만큼 늦게 이어 간다 (규칙 · 기록과 상관없음) */
const STOP = { medium: 65, part: 85, mid: 125, boss: 210, bomb: 75, hurt: 95 } as const;
/** 맞은 흰 번쩍임을 화면에서 이만큼(스텝) 이어 보인다 (Sim 의 flash 는 3스텝 — 규칙은 그대로, 그림만 조금 길게) */
const HIT_GLOW = 6;
/** 맞는 소리 · 맞은 자리 불꽃을 너무 자주 내지 않게 (ms) */
const STRIKE_SFX_MS = 75;
const TXT_CAP = 12;
const STEP_MS = 1000 / 60;
/** 에이스 전용 바닥(SpriteCook) → 그 그림이 없을 때 쓰는 열두길 바닥 */
const FLOOR_BACKUP: Record<string, string | undefined> = { 'floor-lava': 'floor-r10', 'floor-castle': 'floor-r12' };
/** 보스 그림 칸 이름 */
const bossKey = (id: string) => 'boss-' + id;
const DASH = new Set(['dash', 'tigerDash', 'pierceDash']);
const RINGS = new Set(['wool', 'absorb', 'magnet']);

interface Fx { img: Phaser.GameObjects.Image; life: number; max: number; s0: number; s1: number }
interface Txt { t: Phaser.GameObjects.Text; life: number }
/** pixelfx 폭발 하나. ground = 지상 적 자리라 바닥과 같이 흐른다 */
interface Pfx { fx: NonNullable<ReturnType<typeof phaserFx>>; ground: boolean }

export class StageScene extends Phaser.Scene {
  sim!: Sim;
  paused = true;
  /** 드래그 감도 (손가락 1px = 기체 몇 px) */
  sens = 1;
  /** 가벼운 화면: 느린 폰에서 흔들림·번쩍임·반짝임·작은 효과를 줄인다 (main 이 fps 를 보고 켠다) */
  lite = false;
  private simOpts!: SimOptions;
  private acc = 0;
  private bg!: Phaser.GameObjects.TileSprite;
  private bgScale = 1;
  private sea: Phaser.GameObjects.TileSprite | null = null;
  private ship!: Phaser.GameObjects.Image;
  private flame!: Phaser.GameObjects.Image;
  private dot!: Phaser.GameObjects.Image;
  private laser!: Phaser.GameObjects.Image;
  private aura!: Phaser.GameObjects.Image;
  private ring!: Phaser.GameObjects.Image;
  private cells: Phaser.GameObjects.Image[] = [];
  private optImgs: Phaser.GameObjects.Image[] = [];
  private ebImgs: Phaser.GameObjects.Image[] = [];
  private psImgs: Phaser.GameObjects.Image[] = [];
  private enImgs: Phaser.GameObjects.Image[] = [];
  private itImgs: Phaser.GameObjects.Image[] = [];
  private twImgs: Phaser.GameObjects.Image[] = [];
  private zoneImgs: Phaser.GameObjects.Image[] = [];
  private boltImgs: Phaser.GameObjects.Image[] = [];
  private bossImg!: Phaser.GameObjects.Image;
  /** 보스가 맞을 때 위에 겹치는 흰 실루엣 (몸 전체를 하얗게 칠하면 쏘는 내내 하얘서 반투명으로) */
  private bossFlash!: Phaser.GameObjects.Image;
  /** 짧은 멈춤 남은 시간 (ms) · 마지막으로 멈춘 때 · 마지막 맞는 소리 */
  private stopMs = 0;
  private lastStop = -1e9;
  private lastStrike = -1e9;
  /** WebGL 이 되살아난 뒤 장면을 다시 만들 때: 지금 판(Sim)을 그대로 이어 간다 */
  private keepSim = false;
  /** 적 칸마다 · 보스의 흰 번쩍임 남은 스텝 (화면만) */
  private enGlow = new Uint8Array(CAP.en);
  private bossGlow = 0;
  private partImgs: Phaser.GameObjects.Image[] = [];
  private fx: Fx[] = [];
  private txt: Txt[] = [];
  /** 지금 도는 pixelfx 폭발 (멈춤 때 같이 멈추고 새 판에서 지운다) */
  private pfx = new Set<Pfx>();
  private drag: { id: number; x: number; y: number } | null = null;
  private pend = { dx: 0, dy: 0 };
  private bombReq = false;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private tilt = 0;
  private lastHud = '';
  private ended = false;
  private wantPlay = false;
  /** 서버 판이면 스텝마다 넣은 입력을 여기에 기록한다 (ace-finish 가 같은 입력으로 다시 돌려 본다). 연습은 null */
  rec: LogWriter | null = null;

  constructor(private hooks: StageHooks, opts: SimOptions) {
    super('stage');
    this.simOpts = opts;
  }

  get stage(): WaveScript & Partial<StageDef> { return this.simOpts.waves; }
  get options() { return this.simOpts; }

  /** 잡몹 그림 묶음: 아케이드 · 연습은 스테이지 지역 하나, 보스 러시 · 끝없는 모드는 전부 (편대 번호로 돌려 쓴다) */
  private looks(): Looks {
    const l = stageLook(this.stage.id);
    return l ? { small: [l[0]], medium: [l[1]] } : { small: SMALL_LOOKS, medium: MEDIUM_LOOKS };
  }

  private bossArts(): BossArt[] {
    // 보스 러시 · 끝없는 모드는 스테이지 보스 12마리를 모두 아틀라스에 넣는다
    const ids = this.stage.rush || this.stage.endless ? RUSH : [this.stage.midboss?.id, this.stage.boss].filter((v): v is string => !!v && !!BOSSES[v]);
    return ids.map(id => { const b = BOSSES[id]; return { key: bossKey(id), name: b.image, width: b.width, hull: b.hull, rider: b.rider }; });
  }

  /** 다른 스테이지·기체로 장면을 새로 만든다. play = 다 만들면 바로 시작 */
  restartWith(opts: Partial<SimOptions>, play = false) {
    this.simOpts = { ...this.simOpts, ...opts };
    this.wantPlay = play;
    this.paused = true;
    // 장면을 다시 만드는 일은 루프가 돌아야 진행된다 (메뉴에서는 재워 둔다)
    this.made = false;
    this.wakeLoop();
    this.scene.restart();
  }

  /** create() 가 끝나 그릴 것이 다 있나 (장면을 다시 만드는 동안은 false — 그동안은 루프가 돌아야 한다) */
  private made = false;
  private napQueued = false;
  /**
   * 멈춘 동안(제목 · 기체 고르기 · 멈춤 창 · 결과 창)은 Phaser 루프를 재운다 — 메뉴 뒤에서 60fps 로 같은 그림을 다시 그리지 않게.
   * 멈춘 모습 한 장을 그린 뒤에 재운다. 깨우기는 setPaused(false) · restartWith() · rebuildArt()
   */
  private nap() {
    if (this.napQueued || !this.made) return;
    this.napQueued = true;
    this.game.events.once(Phaser.Core.Events.POST_RENDER, () => {
      this.napQueued = false;
      if (this.paused && this.made) this.game.loop.sleep();
    });
  }
  private wakeLoop() {
    const loop = this.game?.loop;
    if (!loop || loop.running) return;
    loop.resetDelta(); // 자던 시간이 첫 프레임의 delta 로 들어가지 않게
    loop.wake();
  }

  preload() {
    this.load.image('face-' + this.simOpts.ship, shared(`images/zodiac/face/${this.simOpts.ship}.webp`));
    const floor = this.stage.floor ?? 'floor-r01';
    // 에이스 전용 바닥이 안 불러와지면 쓸 열두길 바닥도 같이 (바다·구름은 코드 무늬가 대신한다)
    for (const f of [floor, FLOOR_BACKUP[floor], this.stage.sea && this.stage.sea !== 'full' ? 'floor-sea' : undefined]) if (f) this.load.image('floor:' + f, `art/${f}.webp`);
    for (const f of artFiles(this.simOpts.ship, this.stage.ground ?? 'harbor', this.bossArts(), this.looks())) this.load.image('img:' + f, `art/${f}.webp`);
    // 없는 그림은 코드 그림으로 (오류로 멈추지 않음)
    this.load.on('loaderror', () => {});
    // pixelfx 폭발 (shared/images/pixelfx) — 못 읽으면 원래 코드 효과만
    phaserLoadFx(this, ['boom', 'plasma'], (n) => shared(`images/pixelfx/${n}.webp`));
  }

  create() {
    // 장면을 다시 만들 때 예전 그림 칸 목록은 비운다
    for (const a of [this.cells, this.optImgs, this.ebImgs, this.psImgs, this.enImgs, this.itImgs, this.twImgs, this.zoneImgs, this.boltImgs, this.partImgs]) a.length = 0;
    this.fx = []; this.txt = [];
    makeArt(this, SHIPS[this.simOpts.ship], this.bossArts(), this.stage.ground ?? 'harbor', this.looks());
    makeSea(this);
    makeSky(this);
    // 바닥: 에이스 전용 그림(바다·구름·화산·하늘성) 또는 열두길 지형 무늬. 못 불러오면 예전 방식(코드 바다·하늘 / 열두길 바닥).
    // TileSprite 는 보이는 크기만큼 캔버스를 만들므로 화면 크기 하나 + 바다 띠 하나만
    const st = this.stage;
    const has = (k: string) => this.textures.exists(k);
    const own = 'floor:' + (st.floor ?? 'floor-r01'), back = 'floor:' + FLOOR_BACKUP[st.floor ?? ''];
    const bgKey = has(own) ? own : st.sea === 'full' ? 'sea' : st.sky ? 'skyTile' : has(back) ? back : 'sea';
    this.bgScale = bgKey === 'sea' ? 1.4 : bgKey.startsWith('floor:floor-r') || bgKey === 'skyTile' ? 0.9 : 1;
    this.bg = this.add.tileSprite(W / 2, H / 2, W, H, bgKey).setTileScale(this.bgScale);
    this.sea = null;
    if (st.sea === 'left' || st.sea === 'right') {
      const sw = 190, left = st.sea === 'left';
      this.sea = this.add.tileSprite(left ? sw / 2 : W - sw / 2, H / 2, sw, H, has('floor:floor-sea') ? 'floor:floor-sea' : 'sea').setDepth(0.5);
      // 모래 해변 + 외곽선 (곧은 띠라 한 번만 그림)
      const g = this.add.graphics().setDepth(0.6);
      const ex = left ? sw : W - sw;
      g.fillStyle(COLOR.skyBottom, 1).fillRect(left ? ex : ex - 16, 0, 16, H);
      g.lineStyle(4, COLOR.outline, 1).lineBetween(ex, 0, ex, H);
    }
    const img = (frame: string, depth: number) => this.add.image(-300, -300, 'art', frame).setVisible(false).setDepth(depth);
    for (let i = 0; i < CAP.zone; i++) this.zoneImgs.push(img('zone', 0.8));
    for (let i = 0; i < CAP.en; i++) this.enImgs.push(img('carrier', 3));
    const bk = this.bossArts().map(b => b.key);
    this.bossImg = img(bk[0] ?? 'boom', 2.8);
    this.bossFlash = img(bk[0] ?? 'boom', 2.85).setTintFill(0xffffff);
    for (let i = 0; i < 6; i++) this.partImgs.push(img('partBroken', 2.9));
    for (let i = 0; i < CAP.item; i++) { this.twImgs.push(img('twinkle', 3.4)); this.itImgs.push(img('itemP', 3.5)); }
    for (let i = 0; i < CAP.ps; i++) this.psImgs.push(img('ps', 4));
    this.laser = img('laser', 4.1).setOrigin(0.5, 1);
    this.aura = img('aura', 4.2);
    this.flame = img('flame', 5).setOrigin(0.5, 0);
    this.ship = img('ship', 6);
    this.ring = img('shieldRing', 6.2);
    for (let i = 0; i < 2; i++) this.optImgs.push(img('opt', 6));
    for (let i = 0; i < CHARGE_MAX; i++) this.cells.push(img('cell0', 6.5));
    for (let i = 0; i < FX_CAP; i++) this.fx.push({ img: img('boom', 7), life: 0, max: 1, s0: 0, s1: 1 });
    for (let i = 0; i < CAP.bolt; i++) this.boltImgs.push(img('boltWarn', 7.5).setOrigin(0.5, 0));
    for (let i = 0; i < CAP.eb; i++) this.ebImgs.push(img('eb', 8));
    this.dot = img('dot', 9);
    for (let i = 0; i < TXT_CAP; i++) {
      const t = this.add.text(0, 0, '', { fontFamily: FONT, fontSize: '34px', color: css(COLOR.white), stroke: css(COLOR.outline), strokeThickness: 7 })
        .setOrigin(0.5).setDepth(10).setVisible(false);
      this.txt.push({ t, life: 0 });
    }

    // 입력: 화면 어디든 드래그 → 손가락이 움직인 만큼 기체가 움직인다 (기체를 가리지 않게 상대 이동).
    // 손가락을 대고 있는 동안 차지 게이지가 차고, 떼면 차지샷
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (this.drag || this.paused) return;
      this.drag = { id: p.id, x: p.x, y: p.y };
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!this.drag || this.drag.id !== p.id) return;
      this.pend.dx += (p.x - this.drag.x) * this.sens;
      this.pend.dy += (p.y - this.drag.y) * this.sens;
      this.drag.x = p.x; this.drag.y = p.y;
    });
    const up = (p: Phaser.Input.Pointer) => { if (this.drag?.id === p.id) this.drag = null; };
    this.input.on('pointerup', up);
    this.input.on('pointerupoutside', up);
    const kb = this.input.keyboard!;
    this.keys = kb.addKeys('UP,DOWN,LEFT,RIGHT,W,A,S,D,SHIFT') as Record<string, Phaser.Input.Keyboard.Key>;
    kb.on('keydown-SPACE', () => this.bomb());
    this.watchContext();
    if (this.keepSim && this.sim) {
      // WebGL 을 잃었다 되살아나 그림을 다시 만든 것: 판은 그대로, 그림만 새로
      this.keepSim = false;
      this.pfx.clear();
      this.lastHud = '';
      // 결과를 띄우기 직전에 다시 만들었으면 결과 띄우기를 다시 건다
      if (this.sim.state !== 'play' && !this.paused) this.ended = false;
      this.render();
      this.pushHud();
      this.made = true;
      if (this.paused) this.nap();
      return;
    }
    this.newRun({}, this.simOpts.seed);
    this.made = true;
    if (this.wantPlay) { this.wantPlay = false; this.setPaused(false); }
    this.hooks.ready?.();
    // 아직 멈춘 채면(제목 화면 · 첫 판 안내) 한 장 그리고 재운다
    if (this.paused) this.nap();
  }

  private ctxHooked = false;
  /**
   * 휴대폰은 앱을 오래 뒤로 보내면 WebGL 을 잃었다가 돌아올 때 되살린다. 그때 코드로 그린 캔버스(아틀라스 · 바다 · 하늘 무늬 ·
   * 글자)의 내용이 비어 있으면 Phaser 가 빈 그림을 다시 올려 적 · 탄 · 바닥이 안 보이고 화면이 하늘색만 남았다
   * (2026-12-13 '멈췄다가 다시 시작하니 화면이 안 보임'). 되살아나면 장면을 다시 만들어 그림을 새로 그리고, 판(Sim)은 그대로 이어 간다.
   */
  private watchContext() {
    if (this.ctxHooked) return;
    const r = this.game.renderer as Phaser.Renderer.WebGL.WebGLRenderer;
    if (!r || typeof r.on !== 'function' || !('gl' in r)) return;
    this.ctxHooked = true;
    r.on(Phaser.Renderer.Events.RESTORE_WEBGL, () => this.rebuildArt());
  }

  /** 그림을 모두 새로 그린다 (판 · 입력 기록은 그대로). 코드 그림 텍스처는 지우고 다시 만든다 */
  rebuildArt() {
    if (!this.sim || !this.sys.isActive()) return;
    for (const k of ['sea', 'skyTile']) if (this.textures.exists(k)) this.textures.remove(k);
    this.keepSim = true;
    this.drag = null;
    this.made = false;
    this.wakeLoop();
    this.scene.restart();
  }

  /** 새 판 (같은 설정, 씨앗은 seed — 없으면 아무거나: 연습 '처음부터') */
  newRun(opts: Partial<SimOptions> = {}, seed = (Math.random() * 2147483648) | 0) {
    this.simOpts = { ...this.simOpts, ...opts, seed };
    this.sim = new Sim(this.simOpts);
    this.acc = 0;
    this.stopMs = 0;
    this.enGlow.fill(0); this.bossGlow = 0;
    this.drag = null;
    this.ended = false;
    this.pend.dx = this.pend.dy = 0;
    for (const f of this.fx) { f.life = 0; f.img.setVisible(false); }
    for (const t of this.txt) { t.life = 0; t.t.setVisible(false); }
    for (const p of [...this.pfx]) p.fx.destroy();
    this.pfx.clear();
    this.lastHud = '';
    this.render();
    this.pushHud();
  }

  bomb() { if (!this.paused) this.bombReq = true; }

  /** 아케이드 이어하기: 그 자리에서 다시 (점수 0) */
  continueRun() {
    if (this.sim.state === 'over') this.rec?.mark(CONTINUE);
    this.sim.continueRun();
    this.ended = false;
    this.lastHud = '';
    this.setPaused(false);
  }

  setPaused(p: boolean) {
    this.paused = p;
    this.drag = null;
    this.acc = 0;
    // pixelfx 폭발도 같이 멈춘다 (그림 재생 · 사라지는 트윈)
    for (const { fx } of this.pfx) for (const sp of [fx.solid, fx.glow]) { if (p) sp.anims?.pause(); else sp.anims?.resume(); }
    if (p) this.tweens?.pauseAll(); else this.tweens?.resumeAll();
    if (p) this.nap(); else this.wakeLoop();
  }

  update(time: number, delta: number) {
    if (this.paused || !this.sim) return;
    // 타격감: 짧은 멈춤 동안은 Sim 을 돌리지 않는다 (그만큼 늦게 이어 갈 뿐 같은 입력 · 같은 결과)
    if (this.stopMs > 0) { this.stopMs -= Math.min(delta, 100); return; }
    this.acc += Math.min(delta, 100);
    let steps = 0;
    while (this.acc >= STEP_MS && steps < 4) {
      this.acc -= STEP_MS; steps++;
      const inp = this.input_(steps === 1);
      if (this.rec && this.sim.state === 'play') {
        this.rec.push(inp);
        if (this.rec.ticks >= SERVER.cutTicks) this.hooks.cut?.();
      }
      this.sim.step(inp);
      for (const e of this.sim.events) this.onEvent(e);
      this.strikes(time);
      if (this.sim.state !== 'play' || this.stopMs > 0) break;
    }
    if (steps >= 4 || this.stopMs > 0) this.acc = 0;
    // 바닥은 판이 진행 중일 때만 흐른다 (끝난 뒤 결과까지 기다리는 동안 적은 멈췄는데 바닥만 흐르지 않게)
    if (this.sim.freezeT <= 0 && this.sim.state === 'play' && steps) {
      this.bg.tilePositionY -= (SCROLL / this.bgScale) * steps;
      if (this.sea) this.sea.tilePositionY -= SCROLL * steps;
      for (const p of this.pfx) if (p.ground) p.fx.setPosition(p.fx.solid.x, p.fx.solid.y + SCROLL * steps);
    }
    this.tickFx(steps);
    this.render();
    this.pushHud();
    if (this.sim.state !== 'play' && !this.ended) {
      this.ended = true;
      // 마지막 폭발이 보이게 조금 뒤에 결과
      this.time.delayedCall(this.sim.state === 'over' ? 900 : 300, () => {
        this.setPaused(true);
        if (this.sim.state === 'over') this.hooks.over(this.hudState()); else this.hooks.clear(this.sim);
      });
    }
  }

  /** 이번 스텝 입력. 드래그 이동량은 첫 스텝에 모두 넣는다 */
  private input_(first: boolean): Input {
    const k = this.keys;
    const charge = !!this.drag || k.SHIFT.isDown;
    if (!first) return charge ? { ...NO_INPUT, charge } : NO_INPUT;
    // 드래그는 정수 px 로 (서버가 같은 값으로 다시 돌린다). 남은 소수는 다음 스텝으로
    const dx = Math.round(this.pend.dx), dy = Math.round(this.pend.dy);
    const inp: Input = quantize({
      dx, dy,
      kx: (k.RIGHT.isDown || k.D.isDown ? 1 : 0) - (k.LEFT.isDown || k.A.isDown ? 1 : 0),
      ky: (k.DOWN.isDown || k.S.isDown ? 1 : 0) - (k.UP.isDown || k.W.isDown ? 1 : 0),
      bomb: this.bombReq,
      charge,
    });
    this.pend.dx -= dx; this.pend.dy -= dy;
    this.bombReq = false;
    return inp;
  }

  /** 짧은 멈춤 (화면만). 잇따라 오면 처음 것만 (boss = 보스 격파는 늘 멈춘다) */
  private hitStop(ms: number, always = false) {
    const now = this.time.now;
    if (!always && now - this.lastStop < 220) return;
    this.lastStop = now;
    this.stopMs = Math.max(this.stopMs, ms);
  }

  /** 이번 스텝에 내 탄 · 레이저 · 폭탄에 맞은 적 (Sim 이 맞은 적에 flash = 3 을 넣는다): 맞은 자리 불꽃 + 맞는 소리 */
  private strikes(time: number) {
    const s = this.sim;
    for (let i = 0; i < CAP.en; i++) if (this.enGlow[i]) this.enGlow[i]--;
    if (this.bossGlow) this.bossGlow--;
    let n = 0, boss = false;
    for (let i = 0; i < CAP.en; i++) {
      const e = s.en[i];
      if (!e.alive || e.flash !== 3) continue;
      this.enGlow[i] = HIT_GLOW;
      if (n >= 6) continue;
      n++;
      const small = e.kind === 'small', x = e.x + (Math.random() - 0.5) * e.r, y = e.y + e.r * (0.2 + Math.random() * 0.5);
      // 불꽃 + 작은 튀김 (작은 적에게도)
      this.spawnFx('hit', x, y, 0.7, small ? 2.2 : 3, 10);
      this.spawnFx('ring', x, y, 0.1, small ? 0.4 : 0.55, 6);
    }
    const b = s.boss;
    if (b && b.state === 'fight') {
      for (const p of b.parts) if (p.alive && p.flash === 3 && n < 8) {
        n++; boss = true;
        const x = b.x + p.x + (Math.random() - 0.5) * p.r, y = b.y + p.y + p.r * 0.4;
        this.spawnFx('hit', x, y, 0.8, 3.2, 11);
      }
      if (b.flash === 3) {
        this.bossGlow = HIT_GLOW;
        if (n < 8) {
          n++; boss = true;
          const c = b.def.core;
          for (let k = 0; k < 2; k++) this.spawnFx('hit', b.x + c.x + (Math.random() - 0.5) * c.r * 1.3, b.y + c.y + c.r * (0.3 + Math.random() * 0.55), 0.8, 3.4, 11);
        }
      }
    }
    if (n && time - this.lastStrike >= STRIKE_SFX_MS) { this.lastStrike = time; this.hooks.strike?.(boss); }
  }

  private onEvent(e: SimEvent) {
    const real = this.cameras.main;
    // 가벼운 화면이면 화면 번쩍임 없이, 흔들림은 큰 것만 약하게 (맞은 적 흰 번쩍임 · 떨림은 남긴다)
    // 가벼운 화면에서도 크게 맞은 때(피격 · 보스 격파)는 약하게 흔든다
    const weak = (ms: number, k: number) => real.shake(ms * 0.6, k * 0.4);
    const cam = this.lite ? { shake: (ms: number, k: number) => { if (k >= 0.014) weak(ms, k); }, flash: () => {} } : real;
    switch (e.t) {
      case 'kill':
        this.spawnFx('boom', e.x, e.y, e.kind === 'medium' ? 0.5 : 0.3, e.kind === 'medium' ? 1.6 : 0.9, 18);
        if (!this.lite) {
          const fx = phaserFx(this, e.kind === 'small' ? 'boom' : 'plasma', e.x, e.y, { scale: e.kind === 'small' ? 0.42 : 0.8, center: true, depth: 6 });
          if (fx) {
            const p: Pfx = { fx, ground: e.kind === 'ground' };
            this.pfx.add(p);
            fx.solid.once('destroy', () => this.pfx.delete(p));
          }
        }
        if (e.kind !== 'small') {
          this.floatText(e.x, e.y - 30, '+' + e.score.toLocaleString());
          // 큰 적: 파편 몇 조각 + 흔들림 + 짧은 멈춤
          for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2 + Math.random(); this.spawnFx('spark', e.x + Math.cos(a) * 50, e.y + Math.sin(a) * 50, 1.4, 3.2, 15 + i * 2); }
          this.spawnFx('ring', e.x, e.y, 0.3, 2.8, 20);
          cam.shake(200, 0.011);
          this.hitStop(STOP.medium);
        } else { this.spawnFx('ring', e.x, e.y, 0.2, 1.1, 10); cam.shake(70, 0.0035); }
        break;
      case 'hit':
        this.spawnFx('ring', e.x, e.y, 0.2, 1.6, 26);
        cam.shake(260, 0.014);
        cam.flash(180, 255, 77, 109);
        this.hitStop(STOP.hurt, true);
        break;
      case 'shield':
        this.spawnFx('ring', e.x, e.y, 0.4, 1.4, 22);
        this.floatText(e.x, e.y - 60, '실드!');
        break;
      case 'bomb':
        this.spawnFx('ring', e.x, e.y, 0.3, 9, 40);
        this.spawnFx('ring', e.x, e.y, 0.2, 6, 30);
        cam.flash(260, 255, 248, 232);
        cam.shake(380, 0.015);
        this.hitStop(STOP.bomb, true);
        break;
      case 'boom':
        this.spawnFx('boom', e.x, e.y, 0.4, e.r / 60, 22);
        break;
      case 'pick':
        this.spawnFx('spark', e.x, e.y, 1, 3, 14);
        if (e.kind === 'C') this.floatText(e.x, e.y - 30, '+' + e.score.toLocaleString(), true);
        else this.floatText(e.x, e.y - 34, e.kind === 'B' ? '폭탄 +1' : e.score ? '+' + e.score.toLocaleString() : '파워 업!');
        break;
      case 'charge':
        cam.shake(90 + e.cells * 50, 0.004 * e.cells);
        if (e.kind === 'burst' || e.kind === 'teleport') this.spawnFx('ring', e.x, e.y, 0.3, 2 + e.cells, 24);
        break;
      case 'partDown':
        this.spawnFx('boom', e.x, e.y, 0.4, 1.4, 22);
        this.floatText(e.x, e.y - 40, '부위 파괴 +' + e.score.toLocaleString());
        for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; this.spawnFx('spark', e.x + Math.cos(a) * 44, e.y + Math.sin(a) * 44, 1.4, 3.4, 17); }
        this.spawnFx('ring', e.x, e.y, 0.3, 2.4, 18);
        cam.shake(240, 0.015);
        this.hitStop(STOP.part);
        break;
      case 'phase': {
        cam.flash(220, 255, 248, 232);
        // 보스가 다음 단계로: 고리가 퍼지고 불꽃이 튀며 화면이 흔들린다 (가벼운 화면에서는 뺀다)
        const b = this.sim.boss;
        if (b && !this.lite) {
          cam.shake(280, 0.012);
          this.spawnFx('ring', b.x, b.y, 0.4, 5.5, 32);
          this.spawnFx('ring', b.x, b.y, 0.2, 3, 22);
          for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 + Math.random() * 0.4; this.spawnFx('spark', b.x + Math.cos(a) * 64, b.y + Math.sin(a) * 64, 1.4, 3.8, 16 + i); }
        }
        break;
      }
      case 'bossDown': {
        if (this.lite) for (let i = 0; i < 8; i++) this.spawnFx('boom', e.x + (i % 4 - 1.5) * 70, e.y + (i < 4 ? -40 : 50), 0.5, 1.8, 30 + i * 4);
        else {
          // 한꺼번에가 아니라 몸 여기저기서 차례로 터지고, 마지막에 크게 한 번
          const n = e.mid ? 7 : 11;
          for (let i = 0; i < n; i++) this.time.delayedCall(i * 80, () => {
            const bx = e.x + (Math.random() - 0.5) * 230, by = e.y + (Math.random() - 0.5) * 150;
            this.spawnFx('boom', bx, by, 0.5, 1.5 + Math.random() * 0.9, 28);
            for (let k = 0; k < 3; k++) { const a = Math.random() * Math.PI * 2; this.spawnFx('spark', bx + Math.cos(a) * 36, by + Math.sin(a) * 36, 1.2, 3, 14 + k * 2); }
            if (i % 3 === 2) real.shake(110, 0.008);
          });
          this.time.delayedCall(n * 80 + 60, () => { this.spawnFx('boom', e.x, e.y, 0.8, 3.4, 36); this.spawnFx('ring', e.x, e.y, 0.5, 8.5, 46); });
        }
        this.spawnFx('ring', e.x, e.y, 0.5, 6, 40);
        this.floatText(e.x, e.y, '+' + e.score.toLocaleString(), true);
        cam.shake(e.mid ? 550 : 800, e.mid ? 0.019 : 0.026);
        cam.flash(300, 255, 248, 232);
        this.hitStop(e.mid ? STOP.mid : STOP.boss, true);
        break;
      }
    }
    this.hooks.event(e);
  }

  private spawnFx(frame: string, x: number, y: number, s0: number, s1: number, life: number) {
    // 가벼운 화면: 불꽃은 줄이고(셋 중 하나) 튀김 고리는 둔다
    if (this.lite && (frame === 'spark' || frame === 'hit') && Math.random() < 0.67) return;
    const f = this.fx.find(v => v.life <= 0);
    if (!f) return;
    f.life = f.max = life; f.s0 = s0; f.s1 = s1;
    f.img.setFrame(frame).setPosition(x, y).setScale(s0).setAlpha(1).setVisible(true);
  }

  private floatText(x: number, y: number, s: string, gold = false) {
    const t = this.txt.find(v => v.life <= 0);
    if (!t) return;
    t.life = 50;
    t.t.setText(s).setColor(gold ? css(COLOR.primary) : css(COLOR.white)).setFontSize(gold ? 30 : 34)
      .setPosition(Phaser.Math.Clamp(x, 110, W - 110), y).setAlpha(1).setVisible(true);
  }

  private tickFx(steps: number) {
    for (const f of this.fx) {
      if (f.life <= 0) continue;
      f.life -= steps;
      if (f.life <= 0) { f.img.setVisible(false); continue; }
      const k = 1 - f.life / f.max;
      f.img.setScale(f.s0 + (f.s1 - f.s0) * Math.sqrt(k)).setAlpha(1 - k * k);
    }
    for (const t of this.txt) {
      if (t.life <= 0) continue;
      t.life -= steps;
      if (t.life <= 0) { t.t.setVisible(false); continue; }
      t.t.y -= 1.2 * steps;
      t.t.setAlpha(Math.min(1, t.life / 15));
    }
  }

  private render() {
    const s = this.sim;
    const alive = s.state === 'play', shown = alive || s.state === 'clear';
    const act = s.act.t > 0 ? s.act.kind : '';
    // 기체: 좌우로 움직이면 살짝 기울고 납작해진다 (애니메이션 그림 대신 코드). 돌진 중에는 앞으로 내민다
    this.tilt += (Phaser.Math.Clamp(s.pvx * 0.06, -1, 1) - this.tilt) * 0.3;
    const blink = s.iframes > 0 && (s.frame >> 2) & 1;
    const lunge = DASH.has(act) ? -36 * Math.sin((1 - s.act.t / s.act.max) * Math.PI) : 0;
    this.ship.setVisible(shown).setPosition(s.px, s.py + lunge).setRotation(this.tilt * 0.12).setScale(1 - Math.abs(this.tilt) * 0.14, 1).setAlpha(blink ? 0.35 : 1);
    this.flame.setVisible(shown).setPosition(s.px - this.tilt * 6, s.py + lunge + 56).setScale(1, 0.8 + ((s.frame >> 1) & 1) * 0.35).setAlpha(blink ? 0.35 : 1);
    this.dot.setVisible(!!this.drag && alive).setPosition(s.px, s.py);
    this.hooks.ship?.(s.px, s.py + lunge, shown);
    for (let i = 0; i < 2; i++) this.optImgs[i].setVisible(s.power >= 3 && alive).setPosition(s.opts[i].x, s.opts[i].y).setRotation(s.frame * 0.15).setScale(s.ship.option === 'cloud' ? 1.5 : 1);
    // 돌진 기운 · 방어막 (양털·흡수·자석·깃털 폭탄·황소 실드)
    if (DASH.has(act)) this.aura.setVisible(true).setPosition(s.px, s.py - 80).setScale((180 + s.act.cells * 40) / 116).setAlpha(0.8);
    else if (this.aura.visible) this.aura.setVisible(false);
    const ringR = RINGS.has(act) ? (act === 'magnet' ? 200 : act === 'absorb' ? 150 : 125) : s.bombAct.t > 0 && s.bombAct.kind === 'feather' ? 160 : s.shieldUp ? 60 : 0;
    if (ringR && alive) this.ring.setVisible(true).setPosition(s.px, s.py).setScale((ringR * 2) / 120).setAlpha(act === 'magnet' ? 0.5 + Math.sin(s.frame * 0.3) * 0.2 : 0.85);
    else if (this.ring.visible) this.ring.setVisible(false);
    // 차지 게이지 3칸 (기체 아래, 누르고 있을 때만)
    const cells = s.chargeCells, showCells = alive && s.chargeT > 6 && s.act.t <= 0;
    for (let i = 0; i < CHARGE_MAX; i++) {
      const im = this.cells[i];
      if (!showCells) { if (im.visible) im.setVisible(false); continue; }
      const fr = i < cells ? 'cell1' : 'cell0';
      if (im.frame.name !== fr) im.setFrame(fr);
      im.setVisible(true).setPosition(s.px + (i - 1) * 24, s.py + 86).setScale(cells === CHARGE_MAX ? 1 + ((s.frame >> 2) & 1) * 0.15 : 1);
    }
    // 관통 레이저 · 화염 폭탄 (세로 띠)
    if (s.laserOn) {
      const k = s.act.t / s.act.max, half = s.laserHalf();
      this.laser.setVisible(true).setPosition(s.px, s.py - 40).setDisplaySize(half * 2 * (0.75 + 0.25 * Math.sin(s.frame * 0.8)), s.py - 40).setAlpha(Math.min(1, k * 3));
    } else if (s.bombAct.t > 0 && s.bombAct.kind === 'flame') {
      this.laser.setVisible(true).setPosition(s.px, H).setDisplaySize(320 * (0.85 + 0.15 * Math.sin(s.frame * 0.7)), H).setAlpha(Math.min(1, s.bombAct.t / 15));
    } else if (this.laser.visible) this.laser.setVisible(false);
    for (let i = 0; i < CAP.eb; i++) {
      const b = s.eb[i], im = this.ebImgs[i];
      if (!b.alive) { if (im.visible) im.setVisible(false); continue; }
      const fr = b.big ? 'ebBig' : 'eb';
      if (!im.visible) im.setVisible(true);
      if (im.frame.name !== fr) im.setFrame(fr);
      im.setPosition(b.x, b.y);
    }
    for (let i = 0; i < CAP.ps; i++) {
      const b = s.ps[i], im = this.psImgs[i];
      if (!b.alive) { if (im.visible) im.setVisible(false); continue; }
      const fr = b.big || b.r >= 14 ? 'psBig' : b.kind === 1 ? 'psHoming' : b.kind === 2 ? 'psWave' : b.kind === 3 ? 'psClaw' : 'ps';
      if (im.frame.name !== fr) im.setFrame(fr);
      im.setVisible(true).setPosition(b.x, b.y).setRotation(b.kind === 0 && !b.big && b.r < 14 ? 0 : Math.atan2(b.vy, b.vx) + Math.PI / 2).setScale(b.big && b.r > 20 ? b.r / 16 : 1);
    }
    for (let i = 0; i < CAP.en; i++) {
      const e = s.en[i], im = this.enImgs[i];
      if (!e.alive) { if (im.visible) im.setVisible(false); continue; }
      const seaSide = this.stage.sea === 'full' || (!!this.stage.sea && (e.x < 200) === (this.stage.sea === 'left'));
      const look = e.kind === 'small' || e.kind === 'medium' ? (stageLook(this.stage.id) ?? groupLook(e.group)) : null;
      const fr = e.kind === 'ground' ? (seaSide ? 'groundSea' : 'ground') : e.kind === 'small' ? 'small-' + look![0] : e.kind === 'medium' ? 'medium-' + look![1] : e.kind;
      if (im.frame.name !== fr) im.setFrame(fr).setDepth(e.kind === 'ground' ? 1 : 3);
      // 물·안개에서 솟는 적: 나타날 때·가라앉을 때 흐리게
      const a = e.path === 'rise' ? Math.min(1, e.t / 36, Math.max(0, (366 - e.t) / 36)) : e.path === 'popup' && s.hidden(e) ? 0.4 : 1;
      // 맞은 큰 적은 살짝 떨린다 (그림만)
      const glow = alive ? this.enGlow[i] : 0;
      const jit = glow > 0 && e.kind !== 'small' ? (this.lite ? (glow & 1 ? 2 : -2) : (glow & 1 ? 4 : -4)) : 0;
      im.setVisible(true).setPosition(e.x + jit, e.y).setRotation(e.kind === 'small' ? Math.sin(e.t / 8) * 0.12 : 0).setAlpha(a).setScale(e.path === 'rise' ? 0.7 + 0.3 * a : e.path === 'popup' ? 0.8 + 0.2 * a : 1);
      // 맞은 번쩍임은 판이 진행 중일 때만 (끝난 순간의 흰 실루엣이 그대로 굳지 않게)
      if (glow > 0) im.setTintFill(0xffffff); else if (im.isTinted) im.clearTint();
    }
    for (let i = 0; i < CAP.item; i++) {
      const it = s.items[i], im = this.itImgs[i], tw = this.twImgs[i];
      if (!it.alive) { if (im.visible) { im.setVisible(false); tw.setVisible(false); } continue; }
      const fr = it.kind === 'P' ? 'itemP' : it.kind === 'B' ? 'itemB' : 'itemC';
      if (im.frame.name !== fr) im.setFrame(fr);
      im.setVisible(true).setPosition(it.x, it.y).setScale(it.kind === 'C' ? 0.85 + Math.abs(Math.sin(s.frame * 0.15 + i)) * 0.15 : 1, 1);
      // 반짝임은 P · B 만 (금화는 많이 떨어져서 가볍게)
      if (it.kind === 'C' || this.lite) { if (tw.visible) tw.setVisible(false); }
      else tw.setVisible(true).setPosition(it.x, it.y).setRotation(s.frame * 0.05).setScale(0.9 + Math.sin(s.frame * 0.2) * 0.15);
    }
    for (let i = 0; i < CAP.zone; i++) {
      const z = s.zones[i], im = this.zoneImgs[i];
      if (!z.alive) { if (im.visible) im.setVisible(false); continue; }
      im.setVisible(true).setPosition(z.x, z.y).setScale((z.r * 2) / 110).setRotation(s.frame * 0.01).setAlpha(Math.min(1, z.t / 30));
    }
    for (let i = 0; i < CAP.bolt; i++) {
      const b = s.bolts[i], im = this.boltImgs[i];
      if (!b.alive) { if (im.visible) im.setVisible(false); continue; }
      const hit = b.t > BOLT_WARN, fr = hit ? 'boltHit' : 'boltWarn';
      if (im.frame.name !== fr) im.setFrame(fr);
      // 불기둥(화산)은 주황으로 아래에서 솟는다 · 번개는 위에서 한 번에
      const rise = b.fire && hit ? Math.min(1, (b.t - BOLT_WARN) / 6) : 1;
      im.setVisible(true).setPosition(b.x, H * (1 - rise)).setDisplaySize(b.w * 2, H * rise).setAlpha(hit ? 1 : 0.5 + ((b.t >> 3) & 1) * 0.5);
      if (b.fire) im.setTint(0xff9a2e); else if (im.isTinted) im.clearTint();
    }
    // 보스: 그림 한 장 + 부서진 부위 자리
    const b = s.boss;
    if (b) {
      const key = bossKey(b.def.id);
      if (this.bossImg.frame.name !== key) this.bossImg.setFrame(key);
      // 맞으면 살짝 떨리고 흰 실루엣이 반투명하게 겹친다
      const glow = alive && b.state === 'fight' ? this.bossGlow : 0, hitNow = glow > 0;
      // 떨림: 보스 4~5px (가벼운 화면 2px)
      const jit = hitNow ? (this.lite ? (glow & 1 ? 2 : -2) : (glow & 1 ? 5 : -4)) : 0;
      // 숨 쉬듯 아래위로 살짝 (그림만 — 맞는 범위는 그대로. 가벼운 화면에서는 뺀다)
      const bob = this.lite ? 0 : Math.sin(this.time.now / 520) * 3;
      this.bossImg.setVisible(true).setPosition(b.x + jit, b.y + bob);
      if (hitNow) this.bossImg.setTint(0xffe4ea); else if (this.bossImg.isTinted) this.bossImg.clearTint();
      if (this.bossFlash.frame.name !== key) this.bossFlash.setFrame(key);
      this.bossFlash.setVisible(hitNow).setPosition(b.x + jit, b.y + bob).setAlpha(0.3 + 0.42 * (glow / HIT_GLOW));
      for (let i = 0; i < this.partImgs.length; i++) {
        const p = b.parts[i], im = this.partImgs[i];
        if (!p || p.alive) { if (p && p.flash > 0) im.setFrame('spark').setVisible(true).setPosition(b.x + p.x, b.y + p.y + bob).setScale(p.r / 8).setAlpha(0.6); else im.setVisible(false); continue; }
        im.setFrame('partBroken').setVisible(true).setPosition(b.x + p.x, b.y + p.y + bob).setScale((p.r * 2) / 60).setAlpha(1);
      }
    } else if (this.bossImg.visible) {
      this.bossImg.setVisible(false);
      this.bossFlash.setVisible(false);
      for (const im of this.partImgs) im.setVisible(false);
    }
  }

  hudState(): HudState {
    const s = this.sim, b = s.boss;
    return {
      score: s.score, lives: s.lives, bombs: s.bombs, power: s.power, kills: s.kills, bullets: s.ebCount,
      seconds: s.frame / 60, dragging: !!this.drag, coinChain: s.coinChain, nextCoin: s.nextCoin, shield: s.shieldUp,
      boss: b && b.state !== 'down' ? {
        name: b.def.name, hp: b.hp / b.maxHp, left: Math.ceil(b.left / 60), phase: b.phase, phases: b.def.phases.length, mid: b.def.kind === 'mid',
      } : null,
    };
  }

  private pushHud() {
    const h = this.hudState();
    const bk = h.boss ? `${Math.round(h.boss.hp * 200)}|${h.boss.left}|${h.boss.phase}` : '-';
    const key = `${h.score}|${h.lives}|${h.bombs}|${h.power}|${h.coinChain}|${h.shield}|${bk}`;
    if (key === this.lastHud) return;
    this.lastHud = key;
    this.hooks.hud(h);
  }
}

/** shared/ 폴더 주소: 배포에서는 games/ace/ 에서 두 단계 위. 미리보기 페이지는 window.ACE_SHARED 로 바꾼다 */
export function shared(rel: string) {
  const base = (window as unknown as { ACE_SHARED?: string }).ACE_SHARED ?? '../../shared/';
  return base + rel;
}
