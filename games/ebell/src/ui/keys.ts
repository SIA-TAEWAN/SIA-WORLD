/** 컴퓨터 키 설정: 동작마다 키를 셋까지. 화면 없이 도는 순수한 값 계산만 둔다 (창은 app.ts 의 keysWin, 읽는 곳은 input.ts) */
export const ACTS = ['u', 'd', 'l', 'r', 'atk', 'jump', 'swap', 's1', 's2', 'pot', 'lock', 'use'] as const;
export type Act = (typeof ACTS)[number];
export type Keys = Record<Act, string[]>;
/** 한 동작에 넣을 수 있는 키 수 */
export const SLOTS_PER_ACT = 3;
export const ACT_NAME: Record<Act, string> = { u: '위로', d: '아래로', l: '왼쪽으로', r: '오른쪽으로', atk: '공격', jump: '점프', swap: '교대', s1: '스킬 1', s2: '스킬 2', pot: '물약', lock: '조준 고정', use: '말 걸기' };
const BASE: Keys = {
  u: ['KeyW', 'ArrowUp'], d: ['KeyS', 'ArrowDown'], l: ['KeyA', 'ArrowLeft'], r: ['KeyD', 'ArrowRight'],
  atk: ['KeyJ', 'KeyZ'], jump: ['KeyK', 'KeyX', 'Space'], swap: ['KeyL', 'KeyC', 'ShiftLeft'], s1: ['KeyU', 'Digit1'], s2: ['KeyI', 'Digit2'],
  pot: ['KeyQ', 'KeyR'], lock: ['KeyT', 'KeyG'], use: ['KeyE', 'KeyF', 'Enter'],
};
export const baseKeys = (): Keys => Object.fromEntries(ACTS.map((a) => [a, [...BASE[a]]])) as Keys;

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

/** 적어 둔 값을 읽는다: 모르는 키 · 겹친 키는 버리고, 비게 된 동작은 남은 처음 키로 채운다. 채울 것도 없으면 모두 처음 값 */
export function fixKeys(v: unknown): Keys {
  if (!v || typeof v !== 'object') return baseKeys();
  const src = v as Record<string, unknown>, used = new Set<string>(), out = {} as Keys;
  for (const a of ACTS) { const l = src[a]; out[a] = []; if (Array.isArray(l)) for (const c of l) if (typeof c === 'string' && canBind(c) && !used.has(c) && out[a].length < SLOTS_PER_ACT) { used.add(c); out[a].push(c); } }
  for (const a of ACTS) if (!out[a].length) { const c = BASE[a].find((q) => !used.has(q)); if (!c) return baseKeys(); used.add(c); out[a].push(c); }
  return out;
}

/** 키를 넣는다. 다른 동작이 쓰던 키면 가져오고, 그 동작에는 여기 있던 키를 넘긴다. from = 키를 내준 동작. 내준 동작에 키가 하나도 안 남게 되면 바꾸지 않는다 (ok: false) */
export function bindKey(keys: Keys, act: Act, slot: number, code: string): { ok: boolean; keys: Keys; from: Act | null } {
  const next = Object.fromEntries(ACTS.map((a) => [a, [...keys[a]]])) as Keys, mine = next[act], old = mine[slot] as string | undefined;
  if (!canBind(code)) return { ok: false, keys, from: null };
  if (old === code) return { ok: true, keys, from: null };
  const from = ACTS.find((a) => next[a].includes(code)) ?? null, put = (): void => { if (old === undefined) mine.push(code); else mine[slot] = code; };
  if (from === act) { const i = mine.indexOf(code); if (old !== undefined) { mine[i] = old; mine[slot] = code; } return { ok: true, keys: next, from: null }; }
  if (from) { const l = next[from], i = l.indexOf(code); if (old !== undefined) l[i] = old; else if (l.length > 1) l.splice(i, 1); else return { ok: false, keys, from }; }
  put(); return { ok: true, keys: next, from };
}
/** 키를 뺀다. 마지막 하나는 남긴다 */
export function dropKey(keys: Keys, act: Act, slot: number): Keys { return keys[act].length > 1 && slot < keys[act].length ? { ...keys, [act]: keys[act].filter((_, i) => i !== slot) } : keys; }

/** 움직이는 키를 한 줄로: 'WASD · 방향키', 바꿨으면 그 키들 */
export function moveNames(keys: Keys): string {
  const sets: string[] = [];
  for (let i = 0; i < SLOTS_PER_ACT; i++) { const l = (['u', 'l', 'd', 'r'] as const).map((a) => keys[a][i]).filter(Boolean); if (l.length) { const j = l.join(); sets.push(j === 'KeyW,KeyA,KeyS,KeyD' ? 'WASD' : j === 'ArrowUp,ArrowLeft,ArrowDown,ArrowRight' ? '방향키' : l.map((c) => keyName(c)).join(' ')); } }
  return sets.join(' · ');
}
