-- 시아마을: 낚시에 걸린 물고기(fish_cast)를 감는 순간까지 숨긴다 (전체검사 12-05).
-- village_profiles 는 047 부터 본인 줄을 직접 읽을 수 있었다 (select 권한 + RLS read_own). 그래서 fish_cast 를 던지고 나서
-- supabase.from('village_profiles').select('fish_cast') 로 무엇이 걸렸는지(희귀인지) 미리 볼 수 있었다.
-- 화면은 이 표를 직접 읽지 않는다 (모든 읽기가 village-action · village_load · village_ranking 뷰를 거친다) — 직접 읽기를 막는다.
revoke select on public.village_profiles from authenticated;
