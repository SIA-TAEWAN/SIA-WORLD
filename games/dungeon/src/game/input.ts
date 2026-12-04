/**
 * 조작: 키보드 + 터치 버튼 (ui/touch.ts 가 set(source, bits) 를 부른다). 틱마다 read() 로 11비트 입력을 읽는다.
 * PC: 방향키 · Z 공격 · X 점프 · C 아이템 · V 특수 · A/S 링 돌리기 · Shift 또는 방향키 두 번 = 대시 · Esc 멈춤.
 * 두 틱 사이에 눌렀다 뗀 것은 한 틱 동안 눌린 것으로 붙잡아 준다 (빠른 연타도 놓치지 않게).
 * 방향키 두 번 → 대시는 여기서 DASH 비트로 바꾼다 (기록에는 DASH 로 남아 서버 다시 돌리기와 같다. 터치 조이스틱에는 없음 — PRD).
 */
import { INPUT } from '../rules.ts';

const KEYS: Record<string, number> = {
  ArrowLeft: INPUT.LEFT, ArrowRight: INPUT.RIGHT, ArrowUp: INPUT.UP, ArrowDown: INPUT.DOWN,
  KeyZ: INPUT.ATTACK, KeyX: INPUT.JUMP, KeyC: INPUT.ITEM, KeyV: INPUT.SPECIAL, KeyA: INPUT.RING_PREV, KeyS: INPUT.RING_NEXT,
  ShiftLeft: INPUT.DASH, ShiftRight: INPUT.DASH,
};
/** 방향키 두 번 사이 (ms) */
const DOUBLE_TAP_MS = 260;

export class Input {
  enabled = false;
  onPause: (() => void) | null = null;
  /** 멈춤 창이 열려 있나 — 그때는 입력이 꺼져 있어도 Esc/P 로 다시 풀 수 있게 */
  pausedNow: (() => boolean) | null = null;
  private keys = new Map<string, number>();
  private sources = new Map<string, number>();
  private latched = 0;
  private lastTap = { code: '', at: 0 };

  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if ((this.enabled || this.pausedNow?.()) && !e.repeat) this.onPause?.();
        return;
      }
      const bit = KEYS[e.code];
      if (!bit) return;
      if (this.enabled) e.preventDefault();
      if (e.repeat || this.keys.has(e.code)) return;
      this.keys.set(e.code, bit);
      this.latched |= bit;
      if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        const now = performance.now();
        if (this.lastTap.code === e.code && now - this.lastTap.at < DOUBLE_TAP_MS) { this.latched |= INPUT.DASH; this.lastTap.code = ''; }
        else this.lastTap = { code: e.code, at: now };
      }
    });
    target.addEventListener('keyup', (e) => { this.keys.delete(e.code); });
    target.addEventListener('blur', () => this.clear());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.clear(); });
  }

  /** 터치 등 다른 입력: source 별 지금 누른 비트 */
  set(source: string, bits: number) {
    const before = this.sources.get(source) ?? 0;
    this.latched |= bits & ~before;
    if (bits) this.sources.set(source, bits); else this.sources.delete(source);
  }
  /** 한 번 누른 것 (링 칸 탭 등) */
  pulse(bits: number) { this.latched |= bits; }

  get held(): number {
    let v = 0;
    for (const b of this.keys.values()) v |= b;
    for (const b of this.sources.values()) v |= b;
    return v;
  }

  /** 한 틱의 입력. 꺼져 있으면 0 */
  read(): number {
    if (!this.enabled) { this.latched = 0; return 0; }
    const v = this.held | this.latched;
    this.latched = 0;
    return v;
  }

  clear() {
    this.keys.clear();
    this.sources.clear();
    this.latched = 0;
  }
}
