/**
 * 처음 하는 사람에게 판 안에서 한 번씩만 보이는 말풍선 (혼자하기 · AI 연습).
 *   summon — 카드를 눌러 영웅 부르기 (첫 소환까지 떠 있음)
 *   goal   — 영웅은 알아서 걷고, 요괴 성 체력을 0으로 (첫 소환 뒤 잠깐)
 *   jar    — 기운이 남으면 단지 키우기 (서툰 사람 봇: 단지를 쓰면 2-1 승률 23 % → 70 %)
 *   drum   — 천둥 북이 찼을 때
 * 본 것은 localStorage `siege:coach` 에 남는다. 화면만 다루고 판 규칙에는 손대지 않는다.
 */
import { $ } from './dom.ts';

export type CoachStep = 'summon' | 'goal' | 'jar' | 'drum';
const KEY = 'siege:coach';

function loadSeen(): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return new Set(Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

/** 테스트 모드 &reset=1 에서 처음부터 다시 보이게 */
export function resetCoach() {
  try {
    localStorage.removeItem(KEY);
  } catch { /* 저장소 없음 */ }
}

export class Coach {
  private seen = loadSeen();
  private cur: CoachStep | null = null;
  private until = 0;
  private target: HTMLElement | null = null;
  /** 말풍선이 가리지 말아야 할 묶음 (예: 단지 위의 기운 숫자) — 꼬리는 target 을 가리키고 높이는 anchor 밖에 둔다 */
  private anchor: HTMLElement | null = null;
  private readonly el = $('coach');

  constructor(private readonly on: boolean) {
    this.hide();
  }

  /** 아직 안 본 단계인가 (꺼져 있으면 늘 false) */
  wants(step: CoachStep) {
    return this.on && !this.seen.has(step);
  }
  get busy() {
    return this.cur !== null;
  }
  get showing() {
    return this.cur;
  }

  /** ms 0 = 직접 닫을 때까지 */
  show(step: CoachStep, html: string, target: HTMLElement, ms = 0, now = performance.now(), anchor: HTMLElement | null = null) {
    if (!this.wants(step)) return;
    this.cur = step;
    this.target = target;
    this.anchor = anchor;
    this.until = ms ? now + ms : 0;
    this.el.innerHTML = html;
    this.el.classList.remove('hidden');
    this.place();
    // 다시 하기를 눌러도 같은 말풍선이 또 뜨지 않게 띄울 때 바로 기억한다 (summon 은 실제로 불렀을 때)
    if (step !== 'summon') this.mark(step);
  }

  /** 이 단계를 해냈다 → 기억하고, 떠 있으면 닫는다 */
  done(step: CoachStep) {
    if (!this.on) return;
    this.mark(step);
    if (this.cur === step) this.hide();
  }

  /** 매 프레임: 시간이 지나면 닫고, 위치를 따라간다 (화면 크기가 바뀌어도) */
  tick(now: number) {
    if (!this.cur) return;
    if (this.until && now >= this.until) this.hide();
    else this.place();
  }

  hide() {
    this.cur = null;
    this.target = null;
    this.anchor = null;
    this.el.classList.add('hidden');
  }

  private mark(step: CoachStep) {
    if (this.seen.has(step)) return;
    this.seen.add(step);
    try {
      localStorage.setItem(KEY, JSON.stringify([...this.seen]));
    } catch { /* 저장소 없음 */ }
  }

  /** 대상 위(화면 아래쪽 대상) 또는 아래(위쪽 대상)에 꼬리를 대고 붙인다 */
  private place() {
    const t = this.target;
    if (!t) return;
    const r = t.getBoundingClientRect();
    const el = this.el;
    const below = r.top + r.height / 2 < innerHeight / 2;
    el.classList.toggle('below', below);
    const w = el.offsetWidth;
    const cx = r.left + r.width / 2;
    // 위쪽(성 체력 아래) 말풍선은 오른쪽 위 단추(⏸ · 배속)를 덮지 않게 그 왼쪽까지만
    const btns = below ? document.querySelector('.bbtns')?.getBoundingClientRect() : null;
    const maxRight = btns && btns.width > 0 ? btns.left - 6 : innerWidth - 8;
    const left = Math.max(8, Math.min(maxRight - w, cx - w / 2));
    el.style.left = `${left}px`;
    el.style.setProperty('--tail', `${Math.max(14, Math.min(w - 14, cx - left))}px`);
    if (below) {
      el.style.top = `${r.bottom + 12}px`;
      el.style.bottom = '';
    } else {
      const top = this.anchor ? Math.min(r.top, this.anchor.getBoundingClientRect().top) : r.top;
      el.style.bottom = `${innerHeight - top + 12}px`;
      el.style.top = '';
    }
  }
}
