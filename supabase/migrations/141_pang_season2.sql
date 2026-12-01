-- 141: 시아팡팡 시즌2 — 101~200판 (113_pang_lives.sql · 119_review_fixes.sql 위에)
--
-- 1~100판 = 시즌1 (그대로), 101~200판 = 시즌2. 시즌2 는 100판을 깨야 열린다 (판은 차례대로 열리니 101판이 100판 다음).
-- 판은 기기에서 돌고 서버는 기록만 맡는 방식 그대로라, 새 장애물 규칙은 SQL 에 없다. 서버가 아는 건 판별 이동 수 · 별 기준뿐.
--   _pang_last()        → 마지막 판 번호 (200). 시즌3 을 더할 때 이 함수와 아래 표만 늘린다
--   _pang_open(stars)   → 열린 판 (깬 판 다음 판, 최대 _pang_last())
--   pang_start(p_stage) → 119 그대로 + 100 대신 _pang_last()
-- 표 제약: 스테이지 번호 1~200, 모은 별 0~600, 깬 판 0~200.
-- 별 기준 표는 이 파일이 최신이다 (games/pang 에서 npm run sqlrows. 113 의 표는 배포됐으니 그대로 둔다).

create or replace function public._pang_last() returns int language sql immutable as $$
  select 200
$$;
revoke all on function public._pang_last() from public, anon, authenticated;

alter table public._pang_stages drop constraint if exists _pang_stages_stage_check;
alter table public._pang_stages add constraint _pang_stages_stage_check check (stage between 1 and 200);
alter table public.pang_runs drop constraint if exists pang_runs_stage_check;
alter table public.pang_runs add constraint pang_runs_stage_check check (stage between 1 and 200);
alter table public.pang_profiles drop constraint if exists pang_profiles_total_stars_check;
alter table public.pang_profiles add constraint pang_profiles_total_stars_check check (total_stars between 0 and 600);
alter table public.pang_profiles drop constraint if exists pang_profiles_cleared_check;
alter table public.pang_profiles add constraint pang_profiles_cleared_check check (cleared between 0 and 200);

create or replace function public._pang_open(p_stars jsonb) returns int
language plpgsql immutable as $$
declare n int := 1; last_ int := public._pang_last();
begin
  while n <= last_ and coalesce((p_stars->>n::text)::int, 0) > 0 loop n := n + 1; end loop;
  return least(n, last_);
end $$;
revoke all on function public._pang_open(jsonb) from public, anon, authenticated;

create or replace function public.pang_start(p_stage int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.pang_profiles; rid uuid; lv record; adm boolean; left_ int; at timestamptz; nxt int;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  if p_stage is null or p_stage < 1 or p_stage > public._pang_last() or not exists (select 1 from public._pang_stages where stage = p_stage) then raise exception 'bad stage'; end if;
  r := public._pang_row(me);
  adm := public._pang_is_admin(me);
  if not adm and p_stage > public._pang_open(r.stars) then raise exception 'locked stage'; end if;
  -- _pang_refill 이 pang_profiles 줄을 잠근다 → 같은 사람의 시작은 한 번에 하나씩 (아래 재시도 확인도 그 뒤)
  select * into lv from public._pang_refill(me);
  left_ := lv.o_lives; nxt := lv.o_next;
  -- (119) 시간초과로 받지 못한 시작을 다시 누른 것: 2분 안에 시작한, 끝나지 않은 같은 스테이지 판을 돌려준다 (목숨은 그대로)
  select pr.id into rid from public.pang_runs pr
    where pr.user_id = me and pr.stage = p_stage and pr.finished_at is null and pr.started_at > now() - interval '2 minutes'
    order by pr.started_at desc limit 1;
  if rid is not null then
    return jsonb_build_object('run', rid, 'lives', left_, 'nextLife', nxt);
  end if;
  if not adm then
    if left_ < 1 then raise exception 'no lives'; end if;
    select lives_at into at from public.pang_profiles where user_id = me;
    left_ := left_ - 1;
    update public.pang_profiles set lives = left_, lives_at = coalesce(at, now()) where user_id = me;
    if at is null then nxt := (public._pang_lives_const()->>'regenSec')::int; end if;
  end if;
  delete from public.pang_runs where user_id = me and started_at < now() - interval '1 day';
  insert into public.pang_runs (user_id, stage) values (me, p_stage) returning pang_runs.id into rid;
  return jsonb_build_object('run', rid, 'lives', left_, 'nextLife', nxt);
end $$;
revoke all on function public.pang_start(int) from public, anon;
grant execute on function public.pang_start(int) to authenticated;

-- 스테이지 표 (games/pang 에서 npm run sqlrows 로 다시 쓴다. 손으로 고치지 않는다)
-- <gen:stages>
insert into public._pang_stages (stage, moves, star2, star3) values
  (1, 17, 6900, 9000),
  (2, 14, 4300, 6200),
  (3, 19, 9000, 11000),
  (4, 14, 4700, 5500),
  (5, 19, 7200, 9200),
  (6, 21, 9600, 12300),
  (7, 16, 6000, 7400),
  (8, 18, 7300, 8800),
  (9, 14, 4500, 6600),
  (10, 18, 6500, 9400),
  (11, 24, 12200, 14700),
  (12, 12, 5300, 6400),
  (13, 21, 10300, 13100),
  (14, 17, 7300, 11400),
  (15, 14, 5800, 7600),
  (16, 17, 7100, 9800),
  (17, 18, 8700, 12000),
  (18, 19, 9400, 11900),
  (19, 21, 10600, 12200),
  (20, 13, 6600, 8900),
  (21, 20, 7800, 9900),
  (22, 16, 6300, 8000),
  (23, 16, 5800, 7000),
  (24, 17, 5500, 7500),
  (25, 15, 5000, 6100),
  (26, 22, 10900, 12300),
  (27, 15, 5700, 8000),
  (28, 15, 5300, 6900),
  (29, 13, 3900, 6200),
  (30, 19, 8500, 10300),
  (31, 16, 6200, 7500),
  (32, 26, 5500, 8200),
  (33, 14, 4500, 6300),
  (34, 33, 7900, 10700),
  (35, 16, 5800, 8700),
  (36, 24, 5100, 7000),
  (37, 13, 5100, 7200),
  (38, 24, 6700, 8500),
  (39, 12, 3500, 5400),
  (40, 23, 5400, 8800),
  (41, 14, 5200, 7000),
  (42, 25, 6500, 9100),
  (43, 18, 5000, 6800),
  (44, 25, 7000, 8600),
  (45, 20, 4700, 7200),
  (46, 29, 10100, 12400),
  (47, 22, 7800, 9300),
  (48, 28, 7400, 10600),
  (49, 25, 6800, 8700),
  (50, 24, 9300, 10300),
  (51, 27, 8300, 10100),
  (52, 31, 7500, 9300),
  (53, 35, 7600, 10200),
  (54, 22, 4100, 7100),
  (55, 28, 7200, 8600),
  (56, 33, 6600, 8700),
  (57, 23, 6200, 7800),
  (58, 30, 7200, 9200),
  (59, 32, 8200, 10600),
  (60, 24, 7100, 8400),
  (61, 19, 4600, 6900),
  (62, 26, 7400, 9600),
  (63, 24, 6000, 8000),
  (64, 31, 7600, 10200),
  (65, 30, 7500, 9800),
  (66, 30, 7200, 9000),
  (67, 35, 7400, 9900),
  (68, 30, 8500, 9700),
  (69, 34, 9200, 12200),
  (70, 24, 7400, 11100),
  (71, 17, 10000, 12800),
  (72, 33, 11900, 14300),
  (73, 26, 8300, 10700),
  (74, 29, 9700, 11400),
  (75, 33, 10400, 12900),
  (76, 27, 7400, 9500),
  (77, 40, 10000, 14100),
  (78, 33, 11900, 14300),
  (79, 29, 9300, 11300),
  (80, 30, 8700, 12800),
  (81, 15, 6000, 8700),
  (82, 34, 8400, 9600),
  (83, 31, 7300, 10500),
  (84, 31, 8100, 10900),
  (85, 29, 7300, 9800),
  (86, 30, 7900, 12000),
  (87, 34, 9400, 11600),
  (88, 32, 9300, 10800),
  (89, 21, 5800, 9600),
  (90, 30, 9500, 11800),
  (91, 13, 9100, 11800),
  (92, 25, 8100, 12000),
  (93, 29, 10000, 13000),
  (94, 30, 8700, 12800),
  (95, 33, 9700, 12800),
  (96, 29, 10500, 12900),
  (97, 28, 11200, 13600),
  (98, 25, 8000, 11200),
  (99, 20, 8100, 9300),
  (100, 30, 13900, 15900),
  (101, 28, 11900, 14400),
  (102, 29, 10800, 14000),
  (103, 26, 10500, 12400),
  (104, 21, 7800, 10000),
  (105, 35, 16300, 17900),
  (106, 37, 16100, 20200),
  (107, 29, 11100, 12800),
  (108, 33, 12700, 14800),
  (109, 26, 9400, 10500),
  (110, 29, 10100, 12700),
  (111, 19, 7600, 9000),
  (112, 29, 7600, 10200),
  (113, 19, 8200, 9200),
  (114, 31, 9200, 11700),
  (115, 36, 10300, 12500),
  (116, 25, 9100, 12600),
  (117, 34, 9100, 13500),
  (118, 30, 9300, 11700),
  (119, 32, 8000, 10900),
  (120, 18, 7000, 8900),
  (121, 21, 10700, 12500),
  (122, 21, 7100, 9500),
  (123, 24, 11500, 13900),
  (124, 23, 7300, 9400),
  (125, 28, 13200, 17300),
  (126, 21, 6700, 8600),
  (127, 12, 4400, 5400),
  (128, 33, 10700, 13900),
  (129, 16, 5300, 7700),
  (130, 30, 7600, 10600),
  (131, 25, 12300, 15700),
  (132, 34, 10800, 12900),
  (133, 33, 17400, 22400),
  (134, 33, 8700, 10900),
  (135, 34, 13400, 16700),
  (136, 27, 8100, 10900),
  (137, 23, 9200, 12200),
  (138, 25, 8000, 10700),
  (139, 28, 13600, 16100),
  (140, 40, 9600, 11800),
  (141, 11, 4500, 5400),
  (142, 22, 4500, 7500),
  (143, 26, 7700, 10500),
  (144, 31, 10100, 12400),
  (145, 20, 6900, 8800),
  (146, 12, 3200, 4600),
  (147, 25, 7800, 9600),
  (148, 26, 9400, 11600),
  (149, 20, 6500, 8100),
  (150, 15, 4100, 5100),
  (151, 15, 5700, 8800),
  (152, 19, 5500, 7600),
  (153, 27, 8600, 12600),
  (154, 19, 7400, 9500),
  (155, 23, 6200, 7500),
  (156, 11, 3600, 5900),
  (157, 29, 10200, 13900),
  (158, 16, 6400, 7900),
  (159, 31, 11100, 15000),
  (160, 22, 9700, 13100),
  (161, 12, 7500, 9800),
  (162, 39, 10500, 14200),
  (163, 29, 8500, 11200),
  (164, 31, 9900, 11400),
  (165, 43, 16700, 18700),
  (166, 37, 13000, 15600),
  (167, 32, 11500, 13400),
  (168, 32, 10100, 11800),
  (169, 32, 10100, 13200),
  (170, 45, 17400, 23700),
  (171, 11, 6700, 8000),
  (172, 32, 11500, 13900),
  (173, 20, 8500, 10100),
  (174, 21, 8300, 10100),
  (175, 31, 9900, 12300),
  (176, 25, 9800, 12800),
  (177, 29, 7400, 10900),
  (178, 28, 12000, 14900),
  (179, 31, 13700, 15100),
  (180, 30, 10900, 13200),
  (181, 17, 6700, 8300),
  (182, 16, 6100, 6700),
  (183, 31, 10000, 11400),
  (184, 26, 6700, 9200),
  (185, 23, 9200, 10800),
  (186, 31, 10400, 12700),
  (187, 34, 10500, 12700),
  (188, 26, 7000, 11100),
  (189, 32, 10500, 12300),
  (190, 35, 10900, 15700),
  (191, 22, 14500, 20500),
  (192, 27, 8600, 12200),
  (193, 28, 12800, 15100),
  (194, 32, 11300, 13200),
  (195, 29, 13000, 16900),
  (196, 18, 9400, 13300),
  (197, 34, 14700, 18400),
  (198, 24, 11700, 14300),
  (199, 30, 14100, 18800),
  (200, 38, 19400, 20700)
on conflict (stage) do update set moves = excluded.moves, star2 = excluded.star2, star3 = excluded.star3;
-- </gen:stages>
