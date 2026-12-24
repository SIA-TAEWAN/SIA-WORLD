-- 맞고 · 카지노를 연다 (2026-12-24 주인).
-- 두 게임은 본 로비에서 숨기고(shared/games.js hidden) 별도 페이지 해피월드 카지노(cards/)에서만 하는데,
-- 운영 설정이 둘 다 닫힘이라 그 페이지에 '지금은 준비 중이에요' 만 나왔다. 값만 바꾼다 (관리자가 로비에서 다시 닫을 수 있다).
insert into public.app_settings (key, value) values
  ('game_open:matgo', 'true'::jsonb),
  ('game_open:casino', 'true'::jsonb)
on conflict (key) do update set value = excluded.value, updated_at = now();
