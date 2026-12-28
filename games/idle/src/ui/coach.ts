/**
 * 손잡고 끌어 주는 첫 안내. 화면을 어둡게 가리고 누를 곳만 밝게 뚫어 손가락으로 짚는다.
 * 손가락과 말풍선 위의 안내 정령은 그림 (art/show/hand · guide, 안내가 처음 보일 때 받는다). 못 받으면 코드로 그린 손가락이 그대로 나오고 정령은 빠진다.
 *
 *   훈련 올리기 → 방치 보상 설명   처음 들어온 그때
 *   장비 끼기                      첫 장비가 떨어졌을 때 (아무것도 안 낀 동안)
 *   보스 도전                      처음 보스 스테이지에 닿았을 때
 *
 * 배운 것은 이 기기에 적어 두고 (sia:idle:coach) 다시 보여 주지 않는다. '건너뛰기' 는 남은 안내를 모두 끝낸 것으로 친다.
 * 이미 진행한 계정이 새 기기에서 들어오면 저절로 나오지 않는다. 설정의 '안내 다시 보기' (replay) 는 네 가지를 차례로 한 번에 보여 준다.
 * 자동으로 모는 브라우저(navigator.webdriver: 저장소 E2E)에서는 저절로 뜨지 않는다 — E2E 는 시작하자마자 탭을 누른다. 테스트 모드의 &coach=1 은 처음 온 기기처럼, &coach=2 는 적어 둔 것을 지키며 연다.
 * 창(팝업)이 떠 있거나 던전을 보는 동안에는 비켜 있다가 이어서 한다. 규칙과는 상관없다 (화면 안내뿐).
 */
import { isBoss } from '../../../../supabase/functions/_shared/idle/balance.ts';
import { idleCap, itemScore, type IdleState } from '../../../../supabase/functions/_shared/idle/rules.ts';
import { LOCAL_MODE, params } from '../net/local';
import { art } from '../util/fmt';

export type Lesson = 'train' | 'gear' | 'boss';
export const LESSONS: Lesson[] = ['train', 'gear', 'boss'];
const KEY = 'sia:idle:coach';

export interface Step {
  /** 짚을 곳 */
  sel: string;
  html: string;
  /** true = 그 자리를 직접 누른다 (done 이 될 때까지). false = 읽고 '다음' */
  press: boolean;
  /** 눌러서 끝났는가 (base = 이 단계가 시작될 때의 상태) */
  done?(s: IdleState, base: IdleState): boolean;
  /** 이 단계에 들어설 때 열어 둘 탭 */
  tab?: 'train';
  /** 끝나면 배운 것으로 적는다 */
  learn?: Lesson;
  last?: string;
}

/** 가방에 지금 낀 것보다 좋은 장비가 있는가 */
export const hasBetter = (s: IdleState): boolean => s.bag.some((it) => itemScore(it) > (s.equip[it[0]] ? itemScore(s.equip[it[0]]!) : 0));
/** 처음 온 사람이 아니다: 새 기기에서 들어와도 안내를 저절로 띄우지 않는다 */
export const progressed = (s: IdleState): boolean => s.stones > 0 || s.best > 5 || s.cnt.train >= 3 || s.equip.some((e) => !!e) || s.cnt.boss > 0;

const idleHours = (s: IdleState): number => Math.round(idleCap(s) / 3600);
const TRAIN_SEL = '#panel [data-train="atk"]';
const stepTrain = (canPress: boolean): Step => canPress
  ? { sel: TRAIN_SEL, tab: 'train', press: true, html: '골드로 <b>올리기</b>를 눌러 기사단을 키워요<small>꾹 누르면 이어서 올라가요</small>', done: (s, b) => s.cnt.train > b.cnt.train || s.train.atk > b.train.atk }
  : { sel: TRAIN_SEL, tab: 'train', press: false, html: '골드가 모이면 <b>올리기</b>를 눌러 기사단을 키워요<small>꾹 누르면 이어서 올라가요</small>' };
const stepIdle = (s: IdleState, last: boolean): Step => ({
  sel: '#rewardBtn', press: false, learn: 'train', last: last ? '알겠어요' : undefined,
  html: `기사는 알아서 싸워요. 게임을 꺼 둬도 <b>${idleHours(s)}시간</b>까지 보상이 쌓여요<small>다시 오면 한 번에 받아요. 임무 · 출석은 보상 단추에 있어요</small>`,
});
const stepsGear = (): Step[] => [
  { sel: '#tabGear', press: true, html: '장비가 떨어졌어요! <b>장비</b> 탭을 눌러요', done: () => !!document.querySelector('#tabGear.on') },
  { sel: '#panel [data-best]', press: true, learn: 'gear', html: '<b>모두 바꾸기</b>를 누르면 가장 좋은 장비를 껴요<small>장비는 네 기사가 함께 써요</small>', done: (s) => !hasBetter(s) },
];
const stepGearTalk = (): Step => ({ sel: '#tabGear', press: false, learn: 'gear', html: '몬스터가 장비를 떨어뜨리면 <b>장비</b> 탭에 빨간 점이 떠요<small>들어가서 모두 바꾸기를 누르면 가장 좋은 것을 껴요</small>' });
const stepBoss = (): Step => ({ sel: '#bossBtn', press: true, learn: 'boss', html: '보스 스테이지예요! <b>보스 도전</b>을 누르면 바로 싸워요<small>져도 잃는 것은 없어요</small>', done: (s) => !!s.fight || !isBoss(s.stage) });
const stepBossTalk = (): Step => ({ sel: '#bossBtn', press: false, learn: 'boss', html: '10스테이지마다 보스가 나와요. <b>보스 도전</b>으로 언제든 싸워요<small>져도 잃는 것은 없어요</small>' });

/** 지금 저절로 시작할 안내 (없으면 null). done = 이미 배운 것. 조용히 '배운 것' 으로 칠 것은 skip 에 담는다 */
export function nextLesson(s: IdleState, done: ReadonlySet<Lesson>, canTrain: boolean, skip: Lesson[] = []): Step[] | null {
  if (!done.has('train')) return [stepTrain(canTrain), stepIdle(s, true)];
  if (!done.has('gear') && s.bag.length > 0 && hasBetter(s)) {
    // 이미 무언가 껴 본 사람에게는 가르치지 않는다
    if (s.equip.some((e) => !!e)) skip.push('gear');
    else return stepsGear();
  }
  if (!done.has('boss') && isBoss(s.stage) && !s.fight) {
    if (s.cnt.boss > 0 || s.boss > 0 || s.last) skip.push('boss');
    else return [stepBoss()];
  }
  return null;
}
/** '안내 다시 보기': 훈련 → 장비 → 보스 → 방치 보상을 차례로. 지금 할 수 없는 것은 읽고 넘어간다 */
export function replaySteps(s: IdleState, canTrain: boolean): Step[] {
  return [stepTrain(canTrain), ...(hasBetter(s) ? stepsGear() : [stepGearTalk()]), s.fight || !isBoss(s.stage) ? stepBossTalk() : stepBoss(), stepIdle(s, true)];
}

function readDone(): Set<Lesson> | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return null;
    return new Set(raw.split(',').filter((x): x is Lesson => (LESSONS as string[]).includes(x)));
  } catch { return new Set(LESSONS); } // 저장소를 못 쓰는 기기: 들어올 때마다 되풀이하지 않는다
}
function writeDone(done: Set<Lesson>): void {
  try { localStorage.setItem(KEY, [...done].join(',')); } catch { /* 이번만 */ }
}

// 손가락 (그림을 못 받았을 때 쓰는 것): 집게손가락을 편 손 (위를 가리킨다. 아래를 가리킬 때는 뒤집는다)
const HAND = '<svg viewBox="0 0 48 58" width="48" height="58" aria-hidden="true"><path d="M19 31V8a5 5 0 0 1 10 0v15l9.2 2.6a6 6 0 0 1 4.3 6.6L40.6 46a8 8 0 0 1-7.9 6.9H22.8a8 8 0 0 1-6.4-3.2L7 37.7a4 4 0 0 1 6-5.3z" fill="#fff6dc" stroke="#3a2208" stroke-width="3" stroke-linejoin="round"/><path d="M29 25v7M35.5 27v6" fill="none" stroke="#3a2208" stroke-width="2.5" stroke-linecap="round"/></svg>';

export interface CoachDeps {
  sfx(name: string): void;
  setTab(t: 'train'): void;
  toast(html: string): void;
}
export interface Coach {
  /** 0.2초마다: 시작할 안내 · 끝난 단계 · 뚫린 자리 맞추기 */
  tick(s: IdleState, popOpen: string): void;
  /** 설정의 '안내 다시 보기' */
  replay(s: IdleState): void;
  /** 지금 화면을 가리고 있는가 */
  active(): boolean;
}

export function startCoach(d: CoachDeps, s0: IdleState): Coach {
  // 테스트 모드: &coach=1 처음 온 기기처럼 (적어 둔 것을 잊는다) · &coach=2 적어 둔 것은 두고 자동으로 모는 브라우저에서도 띄운다
  const opt = LOCAL_MODE ? params.get('coach') : null;
  const forced = opt === '1' || opt === '2';
  let done = opt === '1' ? null : readDone();
  if (done === null) {
    // 이 기기에 처음: 이미 진행한 계정이면 모두 배운 것으로 적는다
    done = new Set(opt !== '1' && progressed(s0) ? LESSONS : []);
    if (done.size) writeDone(done);
  }
  // 자동으로 모는 브라우저에서는 저절로 띄우지 않는다 (E2E 가 시작 직후 탭을 누른다)
  const auto = forced || !navigator.webdriver;
  const learned = done;

  const root = document.createElement('div');
  root.id = 'coach';
  root.className = 'coach hidden';
  root.innerHTML = `<i class="ch-b"></i><i class="ch-b"></i><i class="ch-b"></i><i class="ch-b"></i><i class="ch-hole"></i><i class="ch-hand">${HAND}</i>
    <div class="ch-say panel" role="dialog" aria-label="안내"><img class="ch-guide hidden" alt="" /><p></p><div class="ch-btns"><button class="mini ch-skip" type="button">건너뛰기</button><button class="btn gold ch-next" type="button">다음</button></div></div>`;
  document.body.appendChild(root);
  const blocks = [...root.querySelectorAll<HTMLElement>('.ch-b')];
  const hole = root.querySelector<HTMLElement>('.ch-hole')!;
  const hand = root.querySelector<HTMLElement>('.ch-hand')!;
  const say = root.querySelector<HTMLElement>('.ch-say')!;
  const text = say.querySelector<HTMLElement>('p')!;
  const nextBtn = say.querySelector<HTMLElement>('.ch-next')!;

  let steps: Step[] = [];
  let at = 0;
  let base: IdleState | null = null;
  /** 짚을 곳이 없어진 지 (눌러야 하는 단계에서 오래 없으면 넘어간다) */
  let lostAt = 0;
  let shown = false;
  /** 손가락 · 안내 정령 그림: 안내가 처음 보일 때 한 번 받는다 (안내를 안 보는 사람은 받지 않는다) */
  let pics = false;
  function loadPics(): void {
    if (pics) return;
    pics = true;
    const h = new Image();
    h.className = 'ch-pic';
    h.alt = '';
    h.addEventListener('load', () => { hand.appendChild(h); hand.classList.add('pic'); }, { once: true });
    h.src = art('show/hand.webp');
    const g = say.querySelector<HTMLImageElement>('.ch-guide')!;
    g.addEventListener('load', () => g.classList.remove('hidden'), { once: true });
    g.addEventListener('error', () => g.remove(), { once: true });
    g.src = art('show/guide.webp');
  }

  const cur = (): Step | undefined => steps[at];
  const canTrain = (): boolean => { const b = document.querySelector<HTMLButtonElement>(TRAIN_SEL); return !!b && !b.disabled; };
  function hide(): void { if (shown) { shown = false; root.classList.add('hidden'); } }
  function finish(): void { steps = []; at = 0; base = null; hide(); }
  function learn(l: Lesson): void { if (!learned.has(l)) { learned.add(l); writeDone(learned); } }
  function begin(list: Step[], s: IdleState): void { steps = list; at = 0; enter(s); }
  function enter(s: IdleState): void {
    const st = cur();
    if (!st) { finish(); return; }
    base = JSON.parse(JSON.stringify(s)) as IdleState;
    lostAt = 0;
    if (st.tab) d.setTab(st.tab);
    text.innerHTML = st.html;
    nextBtn.textContent = st.last ?? '다음';
    nextBtn.classList.toggle('hidden', st.press);
    root.classList.toggle('talk', !st.press);
  }
  function advance(s: IdleState): void {
    const st = cur();
    if (st?.learn) learn(st.learn);
    at++;
    enter(s);
  }
  /** 뚫린 자리 · 손가락 · 말풍선을 짚을 곳에 맞춘다. 짚을 곳이 안 보이면 false */
  function place(st: Step): boolean {
    const el = document.querySelector<HTMLElement>(st.sel);
    const r = el?.getBoundingClientRect();
    if (!el || !r || r.width < 4 || r.height < 4 || (st.press && (el as HTMLButtonElement).disabled)) return false;
    const W = innerWidth;
    const H = innerHeight;
    const pad = 5;
    const x0 = Math.max(0, r.left - pad);
    const y0 = Math.max(0, r.top - pad);
    const x1 = Math.min(W, r.right + pad);
    const y1 = Math.min(H, r.bottom + pad);
    const px = (el2: HTMLElement, l: number, t: number, w: number, h: number): void => { el2.style.left = `${l}px`; el2.style.top = `${t}px`; el2.style.width = `${Math.max(0, w)}px`; el2.style.height = `${Math.max(0, h)}px`; };
    px(blocks[0], 0, 0, W, y0);
    px(blocks[1], 0, y1, W, H - y1);
    px(blocks[2], 0, y0, x0, y1 - y0);
    px(blocks[3], x1, y0, W - x1, y1 - y0);
    px(hole, x0, y0, x1 - x0, y1 - y0);
    // 말풍선은 짚은 곳의 반대쪽 넓은 데에, 손가락은 그 사이에서 짚은 곳을 가리킨다
    const below = (y0 + y1) / 2 < H / 2;
    const cx = Math.min(W - 30, Math.max(30, (x0 + x1) / 2));
    hand.classList.toggle('dn', !below);
    // 안내 정령은 말풍선 위 모서리에, 손가락과 반대쪽에 앉는다
    say.classList.toggle('gr', cx < W / 2);
    hand.style.left = `${cx}px`;
    hand.style.top = `${below ? y1 + 2 : y0 - 60}px`;
    say.style.top = below ? `${y1 + 66}px` : 'auto';
    say.style.bottom = below ? 'auto' : `${H - y0 + 66}px`;
    return true;
  }

  nextBtn.addEventListener('click', () => { if (base) { d.sfx('button'); advance(base); } });
  root.querySelector('.ch-skip')!.addEventListener('click', () => {
    d.sfx('button');
    for (const l of LESSONS) learn(l);
    finish();
    d.toast('안내는 설정에서 다시 볼 수 있어요');
  });
  window.addEventListener('resize', () => { const st = cur(); if (st && shown) place(st); });

  return {
    tick(s, popOpen) {
      const busy = !!popOpen || document.body.classList.contains('indungeon');
      if (!cur()) {
        if (!auto || busy) return;
        const skip: Lesson[] = [];
        const list = nextLesson(s, learned, canTrain(), skip);
        for (const l of skip) learn(l);
        if (!list) return;
        begin(list, s);
      }
      // 눌러서 끝난 단계는 창이 떠 있어도 넘긴다 (누른 바로 그 일로 창이 뜨기도 한다)
      for (let st = cur(); st && st.press && base && st.done?.(s, base); st = cur()) advance(s);
      const st = cur();
      if (!st || busy) { hide(); return; }
      if (!place(st)) {
        // 짚을 곳이 없다 (다시 그리는 사이 · 못 누르게 됨): 잠깐은 기다리고, 오래가면 넘어간다
        hide();
        if (!lostAt) lostAt = performance.now();
        else if (performance.now() - lostAt > 1500) advance(s);
        return;
      }
      lostAt = 0;
      if (!shown) { shown = true; root.classList.remove('hidden'); loadPics(); }
    },
    replay(s) {
      d.setTab('train');
      begin(replaySteps(s, s.gold > 0 && canTrain()), s);
    },
    active: () => shown,
  };
}
