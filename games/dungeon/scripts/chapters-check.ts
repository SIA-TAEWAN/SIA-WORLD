/**
 * 장 데이터 검사: npm run chapters  (PRD 「장 데이터 검사」 — 규칙은 supabase/functions/_shared/dungeon/chapters/check.ts, vitest 에서도 돈다)
 * 오류가 있으면 1 로 끝난다.
 */
import { CHAPTER_LIST } from '../../../supabase/functions/_shared/dungeon/chapters/index.ts';
import { checkChapter } from '../../../supabase/functions/_shared/dungeon/chapters/check.ts';

let bad = 0;
for (const ch of CHAPTER_LIST) {
  const r = checkChapter(ch);
  console.log(`${ch.no}장 ${ch.name} (${ch.id}): ${r.errors.length ? `오류 ${r.errors.length}` : '좋음'} · 경험치 ${r.xp} / 목표 ${r.xpWant}`);
  for (const e of r.errors) console.log(`  ✗ ${e}`);
  for (const n of r.notes) console.log(`  · ${n}`);
  bad += r.errors.length;
}
process.exit(bad ? 1 : 0);
