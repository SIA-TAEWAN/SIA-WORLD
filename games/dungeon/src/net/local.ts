/**
 * 테스트 모드 주소 값 (localhost 개발 서버에서만, 로그인 · Supabase 없이 — 아직 서버 연결이 없다).
 *   ?local=1          테스트 모드
 *   &class=mage       1P 직업 (knight · mage · elf · cleric · thief) — 직업 고르기 화면의 처음 값
 *   &ch=ox | &ch=2    그 장부터 (지역 id 또는 장 번호 — 레벨 · 금화 · 장비는 목표 곡선대로 엔진이 채움)
 *   &route=ox,snake   갈림길에서 저절로 고를 길
 *   &lv=4 &gold=500   시작 레벨 · 금화
 *   &seed=123         시드 고정 (없으면 무작위)
 *   &god=1            안 죽음 (엔진 상태에 남아 기록과 같이 다시 돌려도 같다)
 *   &duo=bot          둘이 하기 규칙: 2P 자리에 자동 플레이 봇 (&class2= 로 직업, 없으면 1P 와 다른 직업)
 *   &bot=1            1P 도 자동 플레이 (src/bot.ts — 연출 확인용)
 */
import { CLASS_IDS, ROUTES, hasChapter, type ClassId } from '../rules.ts';

const loc = typeof location !== 'undefined' ? location : null;
const params = new URLSearchParams(loc?.search ?? '');
const int = (v: string | null) => (v && /^\d+$/.test(v) ? Number(v) : null);
const cls = (v: string | null): ClassId | null => (v && (CLASS_IDS as readonly string[]).includes(v) ? (v as ClassId) : null);

export const LOCAL_MODE = !!loc && params.get('local') === '1' && (import.meta.env.DEV || ['localhost', '127.0.0.1'].includes(loc.hostname));
export const LOCAL_CLASS = LOCAL_MODE ? cls(params.get('class')) : null;
export const LOCAL_CLASS2 = LOCAL_MODE ? cls(params.get('class2')) : null;
export const LOCAL_SEED = LOCAL_MODE ? int(params.get('seed')) : null;
export const LOCAL_GOD = LOCAL_MODE && params.get('god') === '1';
export const LOCAL_LV = LOCAL_MODE && int(params.get('lv')) ? Math.min(20, Math.max(1, int(params.get('lv'))!)) : null;
export const LOCAL_GOLD = LOCAL_MODE ? int(params.get('gold')) : null;
export const LOCAL_BOT = LOCAL_MODE && params.get('bot') === '1';
export const LOCAL_DUO = LOCAL_MODE && params.get('duo') === 'bot';
/** 시작 장: 지역 id 또는 장 번호 (1~8 → 그 번호의 첫 열린 지역) */
export const LOCAL_START: string | null = (() => {
  if (!LOCAL_MODE) return null;
  const v = params.get('ch');
  if (!v) return null;
  const n = int(v);
  if (n) return ROUTES[n - 1]?.find(hasChapter) ?? null;
  return hasChapter(v) ? v : null;
})();
export const LOCAL_ROUTE: string[] = LOCAL_MODE ? (params.get('route') ?? '').split(',').map((x) => x.trim()).filter(Boolean) : [];

/** 둘이 하기 봇 직업: &class2= 또는 1P 와 다른 직업 */
export function partnerOf(c: ClassId): ClassId {
  if (LOCAL_CLASS2 && LOCAL_CLASS2 !== c) return LOCAL_CLASS2;
  const pref: Record<ClassId, ClassId> = { knight: 'mage', mage: 'knight', elf: 'knight', cleric: 'knight', thief: 'cleric' };
  return pref[c];
}
