/**
 * 판 개수를 SQL 에 맞추는 줄을 찍는다 (판을 덧붙인 뒤 새 마이그레이션에 넣는다. 이미 올라간 마이그레이션은 고치지 않는다).
 *   npm run sqlrows
 * 마지막 정의의 _hive_level_count 와 LEVELS.length 가 같은지는 tests/sql.test.ts 가 본다.
 */
import { HIVE_LEVELS, LEVELS } from '../src/rules.ts';

console.log(`-- 시아벌집 판 ${LEVELS.length}개 (HIVE_LEVELS ${HIVE_LEVELS}): supabase/functions/_shared/hive/levels.ts 와 같다`);
console.log(`create or replace function public._hive_level_count() returns int language sql immutable as $$ select ${LEVELS.length} $$;`);
console.log(`revoke all on function public._hive_level_count() from public, anon, authenticated;`);
