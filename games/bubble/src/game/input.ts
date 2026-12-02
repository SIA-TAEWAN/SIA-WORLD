/**
 * 조작: 키보드 (← → 이동 · X / ↑ 점프 · Z / Space 거품 · Esc 멈춤) + 터치 버튼 (ui/touch.ts 가 press / release 를 부른다).
 * 틱마다 read() 로 입력 비트를 읽는다. 두 틱 사이에 눌렀다 뗀 것은 한 틱 동안 눌린 것으로 붙잡아 준다 (빠른 연타도 거품이 나가게).
 *
 * 거품 연사: 엔진은 FIRE 가 0→1 로 바뀐 틱에만 쏘고 쏜 뒤 fireCd 틱 동안 쉰다. 그래서 거품 버튼(🫧 · Z · Space)을
 * 누르고 있으면 여기서 누름을 만들어 준다 — 첫 틱에 1, 다음 틱에 0, 그리고 fireCd 가 0 이 되는 틱(틱 전 fireCd ≤ 1)에
 * 다시 1. 그래서 가장 빠른 속도(사탕이면 그 절반 간격)로 나간다. 기기가 실제로 보낸 값이 그대로 기록(LogWriter)에
 * 들어가므로 서버 다시 돌리기와 어긋나지 않는다. fireInfo 가 없으면(테스트 등) 기본 쉬는 틱마다 누른다.
 */
import { BUBBLE, INPUT, type GameState, type Player } from '../rules.ts';

const KEYS: Record<string, number> = {
  ArrowLeft: INPUT.LEFT, ArrowRight: INPUT.RIGHT, ArrowUp: INPUT.JUMP, KeyX: INPUT.JUMP, KeyZ: INPUT.FIRE, Space: INPUT.FIRE,
};

export class Input {
  enabled = false;
  onPause: (() => void) | null = null;
  /** 터치 기기를 썼다 (화면 버튼 보이기) */
  onTouchUsed: (() => void) | null = null;
  private keys = new Map<string, number>();
  private sources = new Map<string, number>();
  private latched = 0;
  /** 지난 틱에 내보낸 값 */
  private lastOut = 0;
  /** 마지막으로 거품 누름을 내보낸 뒤 지난 틱 */
  private sinceFire = 1 << 20;
  /**
   * 거품을 누르고 있을 때 볼 내 캐릭터 (이번 틱 전 상태). null = 지금은 쏠 수 없다 (죽음 · 라운드 시작 글자 등) —
   * 그동안은 누름을 만들지 않는다 (기록이 쓸데없이 길어지지 않게).
   */
  fireInfo: (() => FireInfo | null) | null = null;

  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (this.enabled && !e.repeat) this.onPause?.();
        return;
      }
      const bit = KEYS[e.code];
      if (!bit) return;
      if (this.enabled) e.preventDefault();
      if (e.repeat || this.keys.has(e.code)) return;
      this.keys.set(e.code, bit);
      this.latched |= bit;
    });
    target.addEventListener('keyup', (e) => { this.keys.delete(e.code); });
    target.addEventListener('blur', () => this.clear());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.clear(); });
  }

  /** 터치 버튼 등 다른 입력: source 별로 지금 누른 비트 */
  set(source: string, bits: number) {
    const before = this.sources.get(source) ?? 0;
    this.latched |= bits & ~before;
    if (bits) this.sources.set(source, bits); else this.sources.delete(source);
  }

  /** 지금 눌린 비트 (키보드 + 터치) */
  get held(): number {
    let v = 0;
    for (const b of this.keys.values()) v |= b;
    for (const b of this.sources.values()) v |= b;
    return v;
  }

  /** 한 틱의 입력. 꺼져 있으면 0 */
  read(): number {
    if (!this.enabled) { this.latched = 0; this.lastOut = 0; return 0; }
    const held = this.held;
    let v = held | this.latched;
    let info: FireInfo | null | undefined;
    const fi = () => (info === undefined ? (info = this.fireInfo ? this.fireInfo() : { cd: 0, gap: BUBBLE.fireCd }) : info);
    // 거품을 누르고 있다 (이번 틱 새로 누른 것 말고): 쏠 수 있는 틱에만 다시 누른다
    if (held & INPUT.FIRE && !(this.latched & INPUT.FIRE)) {
      v &= ~INPUT.FIRE;
      if (!(this.lastOut & INPUT.FIRE)) {
        const f = fi();
        if (f && f.cd <= 1 && this.sinceFire >= f.gap) v |= INPUT.FIRE;
      }
    }
    this.latched = 0;
    // 쉬는 틱 세기는 실제로 쏠 수 있었던 누름부터 (쉬는 중에 톡 친 것이 연사를 늦추지 않게)
    const edge = v & INPUT.FIRE && !(this.lastOut & INPUT.FIRE);
    const f = edge ? fi() : null;
    this.sinceFire = f && f.cd <= 1 ? 1 : this.sinceFire + 1;
    this.lastOut = v;
    return v;
  }

  clear() {
    this.keys.clear();
    this.sources.clear();
    this.latched = 0;
    this.lastOut = 0;
    this.sinceFire = 1 << 20;
  }
}

/** 연사에 쓰는 내 캐릭터 정보: cd = 이번 틱 전 fireCd, gap = 한 번 쏘면 쉬는 틱 (사탕이면 짧다) */
export interface FireInfo { cd: number; gap: number }

/** 엔진 상태의 사람 하나 → 연사 정보 (쏠 수 없는 때는 null) */
export function fireInfoOf(s: GameState | null | undefined, p: Player | null | undefined): FireInfo | null {
  if (!s || !p || p.mode !== 'play' || s.phase === 'intro' || s.phase === 'over' || s.phase === 'ending') return null;
  return { cd: p.fireCd, gap: p.candyRate ? BUBBLE.fireCdCandy : BUBBLE.fireCd };
}
