-- 크리스마스의꿈 · 발렌타인데이 (미연시): 게임 열림 값 (처음에는 닫힘 — 관리자가 운영자 페이지에서 연다). 기록 · 랭킹 · 해피코인은 없다
insert into public.app_settings (key, value) values ('game_open:christmas', 'false'::jsonb), ('game_open:valentine', 'false'::jsonb) on conflict (key) do nothing;
