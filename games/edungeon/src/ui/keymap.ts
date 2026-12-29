/** 컴퓨터 키 설정의 공용 부분: 동작마다 키를 셋까지. 원소의 심연과 멈춘 종(games/ebell)이 같이 쓴다. 동작의 목록과 처음 값은 게임마다 따로 준다 */
/** 한 동작에 넣을 수 있는 키 수 */
export const SLOTS_PER_ACT = 3;

const MARK: Record<string, [string, string?]> = {
  ArrowUp: ['↑'], ArrowDown: ['↓'], ArrowLeft: ['←'], ArrowRight: ['→'], Space: ['Space', 'Sp'], Enter: ['Enter', '↵'], Tab: ['Tab'], ShiftLeft: ['왼쪽 Shift', '⇧'], ShiftRight: ['오른쪽 Shift', '⇧'],
  Minus: ['-'], Equal: ['='], BracketLeft: ['['], BracketRight: [']'], Backslash: ['\\'], Semicolon: [';'], Quote: ["'"], Backquote: ['`'], Comma: [','], Period: ['.'], Slash: ['/'],
  Insert: ['Insert', 'Ins'], Home: ['Home', 'Hm'], End: ['End'], PageUp: ['Page Up', 'PU'], PageDown: ['Page Down', 'PD'],
  NumpadAdd: ['숫자판 +', '+'], NumpadSubtract: ['숫자판 -', '-'], NumpadMultiply: ['숫자판 *', '*'], NumpadDivide: ['숫자판 /', '/'], NumpadDecimal: ['숫자판 .', '.'], NumpadEnter: ['숫자판 Enter', '↵'],
};
/** 쓸 수 있는 키인가. Esc(메뉴) · Ctrl · Alt · 윈도 키 · F1–F12 · 한/영은 브라우저나 컴퓨터가 먼저 가져가므로 받지 않는다 */
export const canBind = (code: string): boolean => /^(Key[A-Z]|Digit\d|Numpad\d)$/.test(code) || Object.hasOwn(MARK, code);
/** 화면에 적을 키 이름. short 는 조작 버튼 귀퉁이에 넣는 짧은 이름 */
export function keyName(code: string, short = false): string {
  const m = MARK[code]; if (m) return short ? m[1] ?? m[0] : m[0];
  return code.startsWith('Numpad') ? (short ? '' : '숫자판 ') + code.slice(6) : code.replace(/^(Key|Digit)/, '');
}
/** 움직이는 키를 한 줄로: 'WASD · 방향키', 바꿨으면 그 키들 */
export function moveNames(keys: Record<'u' | 'd' | 'l' | 'r', string[]>): string {
  const sets: string[] = [];
  for (let i = 0; i < SLOTS_PER_ACT; i++) { const l = (['u', 'l', 'd', 'r'] as const).map((a) => keys[a][i]).filter(Boolean); if (l.length) { const j = l.join(); sets.push(j === 'KeyW,KeyA,KeyS,KeyD' ? 'WASD' : j === 'ArrowUp,ArrowLeft,ArrowDown,ArrowRight' ? '방향키' : l.map((c) => keyName(c)).join(' ')); } }
  return sets.join(' · ');
}

export interface Keymap<A extends string> {
  acts: readonly A[]; names: Record<A, string>;
  /** 처음 값 (부를 때마다 새 값) */
  base(): Record<A, string[]>;
  /** 적어 둔 값을 읽는다: 모르는 키 · 겹친 키는 버리고, 비게 된 동작은 남은 처음 키로 채운다. 채울 것도 없으면 모두 처음 값 */
  fix(v: unknown): Record<A, string[]>;
  /** 키를 넣는다. 다른 동작이 쓰던 키면 가져오고, 그 동작에는 여기 있던 키를 넘긴다. from = 키를 내준 동작. 내준 동작에 키가 하나도 안 남게 되면 바꾸지 않는다 (ok: false) */
  bind(keys: Record<A, string[]>, act: A, slot: number, code: string): { ok: boolean; keys: Record<A, string[]>; from: A | null };
  /** 키를 뺀다. 마지막 하나는 남긴다 */
  drop(keys: Record<A, string[]>, act: A, slot: number): Record<A, string[]>;
}
export function keymap<A extends string>(acts: readonly A[], names: Record<A, string>, BASE: Record<A, string[]>): Keymap<A> {
  type Keys = Record<A, string[]>;
  const copy = (k: Keys): Keys => Object.fromEntries(acts.map((a) => [a, [...k[a]]])) as Keys, base = (): Keys => copy(BASE);
  return {
    acts, names, base,
    fix(v) {
      if (!v || typeof v !== 'object') return base();
      const src = v as Record<string, unknown>, used = new Set<string>(), out = {} as Keys;
      for (const a of acts) { const l = src[a]; out[a] = []; if (Array.isArray(l)) for (const c of l) if (typeof c === 'string' && canBind(c) && !used.has(c) && out[a].length < SLOTS_PER_ACT) { used.add(c); out[a].push(c); } }
      for (const a of acts) if (!out[a].length) { const c = BASE[a].find((q) => !used.has(q)); if (!c) return base(); used.add(c); out[a].push(c); }
      return out;
    },
    bind(keys, act, slot, code) {
      if (!canBind(code)) return { ok: false, keys, from: null };
      const next = copy(keys), mine = next[act], old = mine[slot] as string | undefined; if (old === code) return { ok: true, keys, from: null };
      const from = acts.find((a) => next[a].includes(code)) ?? null;
      if (from === act) { if (old !== undefined) { mine[mine.indexOf(code)] = old; mine[slot] = code; } return { ok: true, keys: next, from: null }; }
      if (from) { const l = next[from], i = l.indexOf(code); if (old !== undefined) l[i] = old; else if (l.length > 1) l.splice(i, 1); else return { ok: false, keys, from }; }
      if (old === undefined) mine.push(code); else mine[slot] = code;
      return { ok: true, keys: next, from };
    },
    drop: (keys, act, slot) => (keys[act].length > 1 && slot < keys[act].length ? { ...keys, [act]: keys[act].filter((_, i) => i !== slot) } : keys),
  };
}

/** 키 설정 칸들을 box 에 그리고 바꾸게 한다. 칸을 누르고 새 키를 누른다. 안내 한 줄은 line 에 (새 키를 기다리거나 알릴 것이 있으면 .gold). 창을 닫을 때 돌려준 stop 을 부른다 */
export function editKeys<A extends string>(box: HTMLElement, line: HTMLElement, map: Keymap<A>, get: () => Record<A, string[]>, keep: (k: Record<A, string[]>) => void, note = ''): () => void {
  const { acts, names } = map, safe = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  let at: { act: A; slot: number } | null = null;
  const stop = (): void => { at = null; removeEventListener('keydown', grab, true); };
  const grab = (e: KeyboardEvent): void => {
    if (!box.isConnected || !at) { stop(); return; } // 창이 다른 길로 닫혔다: 키를 삼키지 않는다
    e.preventDefault(); e.stopImmediatePropagation(); if (e.repeat) return; const { act, slot } = at, keys = get(), had = slot < keys[act].length;
    if (e.code === 'Escape') { note = ''; stop(); draw(); return; }
    if (e.code === 'Backspace' || e.code === 'Delete') { note = had && keys[act].length < 2 ? `${names[act]}에는 키가 하나는 있어야 해요` : ''; keep(map.drop(keys, act, slot)); stop(); draw(); return; }
    if (!canBind(e.code)) { note = '이 키는 컴퓨터나 브라우저가 쓰는 키라 넣을 수 없어요. 다른 키를 눌러 주세요'; draw(); return; }
    const r = map.bind(keys, act, slot, e.code), n = keyName(e.code);
    if (!r.ok) { note = `${n} 키는 ${names[r.from!]}의 하나뿐인 키예요. 다른 키를 눌러 주세요`; draw(); return; }
    note = r.from ? (had ? `${n} 키를 쓰던 ${names[r.from]}에는 여기 있던 키를 넣었어요` : `${n} 키를 ${names[r.from]}에서 가져왔어요`) : ''; keep(r.keys); stop(); draw();
  };
  const draw = (): void => {
    const keys = get(); line.textContent = note || (at ? `${names[at.act]}: 새 키를 누르세요 (지우기 Backspace · 그만두기 Esc)` : '바꿀 칸을 누른 뒤 새 키를 누르세요. 이 기기에 기억합니다.'); line.classList.toggle('gold', !!at || !!note);
    box.innerHTML = acts.map((a) => `<div class="keyrow"><span>${names[a]}</span>${Array.from({ length: SLOTS_PER_ACT }, (_, i) => { const c = keys[a][i], on = at?.act === a && at.slot === i, n = c ? safe(keyName(c)) : '비어 있음'; return i > keys[a].length ? '<i></i>' : `<button class="btn${on ? ' on' : c ? '' : ' none'}" type="button" data-k="${a}:${i}" aria-label="${names[a]} 키 ${i + 1}: ${n}">${on ? '…' : c ? n : '+'}</button>`; }).join('')}</div>`).join('');
    box.querySelectorAll<HTMLElement>('[data-k]').forEach((el) => el.addEventListener('click', () => { const [a, i] = el.dataset.k!.split(':'); note = ''; if (!at) addEventListener('keydown', grab, true); at = { act: a as A, slot: Number(i) }; draw(); }));
  };
  draw(); return stop;
}
