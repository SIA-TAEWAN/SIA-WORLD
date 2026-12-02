/**
 * 조작: 키보드 (← → 이동 · X / ↑ 점프 · Z / Space 거품 · Esc 멈춤) + 터치 버튼 (ui/touch.ts 가 press / release 를 부른다).
 * 틱마다 read() 로 입력 비트를 읽는다. 두 틱 사이에 눌렀다 뗀 것은 한 틱 동안 눌린 것으로 붙잡아 준다 (빠른 연타도 거품이 나가게).
 */
import { INPUT } from '../rules.ts';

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
