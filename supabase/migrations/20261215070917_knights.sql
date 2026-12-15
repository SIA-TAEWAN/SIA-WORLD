-- 엘리멘탈 나이츠: 게임 열림 값 (처음에는 닫힘 — 관리자가 로비에서 연다). 게임 기록은 다른 데이터베이스에 있다
insert into public.app_settings (key, value) values ('game_open:knights', 'false'::jsonb) on conflict (key) do nothing;
