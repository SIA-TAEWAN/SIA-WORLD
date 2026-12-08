/**
 * 메뉴 뒤 그림 (타이틀 · 직업 고르기 · 결과): 타이틀 그림 (요괴 궁궐 문 앞, 왼쪽 위가 로고 자리) + 다섯 모험가가 서 있다. 고른 직업은 앞으로 나와 밝게.
 * 엔딩 ('dungeon-ending' 에 엔딩 그림 id · 함께 깬 직업): 그 엔딩 그림 (public/art/bg/ending-<id>) + 아침 햇살 + 파티가 기뻐하는 자세 + 색종이.
 * 타이틀로 돌아가면 ('dungeon-lead' 에 빈 id) 타이틀 그림으로 되돌린다.
 */
import Phaser from 'phaser';
import { HERO_IDS, REGION_LOOK, SHEETS, TITLE_BG, animOf, bgKey, heroKey, loadRegionBg } from '../assets.ts';
import { hiDpi } from '../ui/dpr.ts';

export class TitleScene extends Phaser.Scene {
  private heroes: Phaser.GameObjects.Sprite[] = [];
  private lead = '';
  private side: 'left' | 'right' = 'left';
  private bg: Phaser.GameObjects.Image | null = null;
  private shade!: Phaser.GameObjects.Rectangle;
  private fxg!: Phaser.GameObjects.Graphics;
  /** 엔딩 그림: 배경 id ('' = 아님) · 파티 직업 */
  private ending = '';
  private party: string[] = [];

  constructor() { super('title'); }

  create() {
    hiDpi(this);
    this.cameras.main.setBackgroundColor('#4aa8ff');
    this.bg = null;
    this.ending = '';
    this.party = [];
    this.setBackdrop(TITLE_BG);
    this.shade = this.add.rectangle(480, 270, 960, 540, 0x1a1030, 0.28).setDepth(1);
    this.fxg = this.add.graphics().setDepth(2).setBlendMode(Phaser.BlendModes.ADD);
    this.heroes = HERO_IDS.map((id) => {
      const sh = SHEETS[id]!;
      return this.add.sprite(0, 0, heroKey(id), animOf(sh, 'idle').start).setOrigin(sh.cx / sh.fw, sh.foot / sh.fh);
    });
    this.layout();
    this.game.events.on('dungeon-lead', this.onLead, this);
    this.game.events.on('dungeon-ending', this.onEnding, this);
    // 화면 크기가 바뀌면 (세로 → 가로) 직업 카드 위치가 바뀌니 다시 세운다
    // (Phaser 의 FIT 은 다음 프레임에 캔버스 크기를 고치므로 한 프레임 뒤에 잰다)
    const relayout = () => requestAnimationFrame(() => this.sys.isActive() && this.layout());
    window.addEventListener('resize', relayout);
    this.events.once('shutdown', () => {
      this.game.events.off('dungeon-lead', this.onLead, this);
      this.game.events.off('dungeon-ending', this.onEnding, this);
      window.removeEventListener('resize', relayout);
    });
  }

  /** 지금 보여야 할 배경 id (늦게 불러와진 그림은 update 가 다시 맞춘다) */
  private want = TITLE_BG;
  private setBackdrop(id: string, fallback = '') {
    this.want = id;
    const show = () => {
      if (this.want !== id) return;
      const key = this.textures.exists(bgKey(id)) ? bgKey(id) : bgKey(TITLE_BG);
      if (!this.textures.exists(key)) return;
      if (!this.bg) this.bg = this.add.image(480, 270, key).setDepth(0);
      else this.bg.setTexture(key);
      this.bg.setScale(Math.max(960 / this.bg.width, 540 / this.bg.height));
    };
    if (this.textures.exists(bgKey(id))) show();
    // 못 불러오면 대신할 그림 (엔딩 → 그 엔딩의 지역 배경), 그것도 없으면 타이틀 그림
    else loadRegionBg(this, id, (ok) => { if (!ok && fallback && this.want === id) this.setBackdrop(fallback); else show(); });
  }

  private onLead(id: string, side: 'left' | 'right' = 'left') {
    this.lead = id; this.side = side;
    // 타이틀로 돌아옴: 엔딩 그림을 거둔다
    if (!id && this.ending) { this.ending = ''; this.party = []; this.setBackdrop(TITLE_BG); }
    this.layout();
  }

  /** 엔딩 그림 (bg '' = 끄기) */
  private onEnding(bg: string, party: string[] = [], fallback = '') {
    if (this.ending === bg && bg) return;
    const was = this.ending;
    this.ending = bg;
    this.party = bg ? party : [];
    if (bg) this.setBackdrop(bg, fallback !== bg ? fallback : '');
    else if (was) this.setBackdrop(TITLE_BG);
    this.layout();
  }

  /**
   * 직업 고르기 화면: 오른쪽 아래 직업 카드 묶음(.select .grid)의 윗선 (세계 y). 왼쪽 글 상자 · 카드 밑에 서면 다리만 보이므로
   * 모험가들은 카드 위(궁궐 문 앞마당)에 세운다. 못 재면 기본값.
   */
  private cardsTop(): number {
    const grid = document.querySelector('.select .grid');
    const cv = this.game.canvas;
    if (!grid || !cv) return 380;
    const g = grid.getBoundingClientRect();
    const c = cv.getBoundingClientRect();
    if (!g.height || !c.height) return 380;
    return Math.max(300, Math.min(520, ((g.top - c.top) * 540) / c.height));
  }

  private layout() {
    if (!this.heroes.length) return;
    const right = this.side === 'right';
    const x0 = right ? 560 : 90, gap = 78;
    // 'right' (직업 고르기) = 카드 위에 서기: 고른 직업은 카드 윗선 바로 위, 나머지는 조금 뒤
    const footOn = right ? this.cardsTop() - 6 : 520;
    const footOff = right ? footOn - 22 : 490;
    // 타이틀 그림은 그대로 보이게 옅게만 (직업을 고르는 동안은 조금 더 어둡게), 엔딩은 따뜻한 빛
    this.shade.setFillStyle(this.ending ? 0xffe2a0 : 0x1a1030, this.ending ? 0.06 : this.lead ? 0.3 : 0.12);
    // 엔딩 그림의 땅 (그림 높이 비율 → 화면) — 파티는 비어 있는 가운데 아래 (왼쪽 글 상자와 오른쪽 결과 창 사이) 에 선다
    const gy = this.ending && REGION_LOOK[this.ending] ? Math.min(520, 270 + (REGION_LOOK[this.ending].groundAt - 0.5) * 960 * Math.max(960 / 1920, 540 / 960) + 62) : 510;
    const n = Math.max(1, this.party.length);
    this.heroes.forEach((h, i) => {
      const id = HERO_IDS[i];
      if (this.ending) {
        // 엔딩: 함께 깬 사람만 크게
        const at = this.party.indexOf(id);
        h.setVisible(at >= 0);
        if (at >= 0) h.setPosition(330 + (at - (n - 1) / 2) * 140, gy).setDepth(10 + at).setAlpha(1).setScale(1.2).setTint(0xffffff);
        return;
      }
      const on = id === this.lead;
      h.setVisible(true).setPosition(x0 + i * gap, on ? footOn : footOff - (i % 2) * 10).setDepth(on ? 10 : 3 + i);
      h.setAlpha(this.lead && !on ? 0.55 : 1).setScale(on ? 1.08 : 0.92);
      h.setTint(this.lead && !on ? 0x8888aa : 0xffffff);
    });
  }

  update(time: number) {
    this.heroes.forEach((h, i) => {
      const sh = SHEETS[HERO_IDS[i]]!;
      const a = animOf(sh, this.ending ? 'win' : 'idle');
      h.setFrame(a.start + (Math.floor(time / (this.ending ? 180 : 240) + i) % a.count));
    });
    // 배경 그림이 늦게 왔거나 다른 장면이 지웠다 다시 불러온 경우
    if (this.bg && this.bg.texture.key !== bgKey(this.want) && this.textures.exists(bgKey(this.want))) {
      this.bg.setTexture(bgKey(this.want));
      this.bg.setScale(Math.max(960 / this.bg.width, 540 / this.bg.height));
    }
    const g = this.fxg;
    g.clear();
    if (!this.ending) return;
    // 아침 햇살 (왼쪽 위에서 퍼지는 빛줄기) + 떨어지는 색종이
    const t = time / 1000;
    for (let i = 0; i < 7; i++) {
      const a = 0.25 + i * 0.16 + Math.sin(t * 0.4 + i) * 0.03;
      g.fillStyle(0xfff0b0, 0.05 + 0.03 * Math.sin(t + i * 2));
      g.fillTriangle(-40, -40, -40 + Math.cos(a) * 1300, -40 + Math.sin(a) * 1300, -40 + Math.cos(a + 0.07) * 1300, -40 + Math.sin(a + 0.07) * 1300);
    }
    const cols = [0xffe066, 0xff9ad5, 0x9fd6ff, 0x9be27a, 0xffffff];
    for (let i = 0; i < 46; i++) {
      const sp = 40 + (i % 7) * 12;
      const y = ((t * sp + i * 71) % 600) - 30;
      const x = ((i * 127) % 960) + Math.sin(t * 1.3 + i) * 24;
      const w = 5 + (i % 3) * 2;
      g.fillStyle(cols[i % cols.length], 0.75);
      g.fillRect(x, y, w * Math.abs(Math.cos(t * 3 + i)) + 1, w);
    }
  }
}
