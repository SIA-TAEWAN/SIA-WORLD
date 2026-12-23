/** 전투 화면에 데리고 다닐 펫 (꾸밈뿐이라 이 기기에만 저장한다. 처음에는 모두 데리고 다닌다) */
const KEY = 'sia:idle:petshow';
let cache: boolean[] | null = null;
export function petShown(): boolean[] {
  if (cache) return cache;
  let raw: unknown = null;
  try { raw = JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { /* 처음부터 */ }
  cache = [0, 1, 2, 3, 4, 5].map((i) => !(Array.isArray(raw) && raw[i] === false));
  return cache;
}
export function togglePet(i: number): boolean {
  const v = petShown();
  v[i] = !v[i];
  try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* 저장 못 해도 이번에는 적용 */ }
  return v[i];
}
