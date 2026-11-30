-- 136: 시아집사 — 가구 좌우 뒤집기 (거실 · 다락방 꾸미기, games/nyang)
--
--   배치 항목에 flip(불리언, 없으면 false)을 더한다. 134 의 _nyang_place_items 는 항목을 { id, x, y } 로 다시 만들어 flip 을 버렸다 →
--   같은 확인 순서 그대로 flip 만 더 본다: 있으면 불리언이어야 하고(아니면 'bad layout' — 모양 확인과 같은 때, 'not owned' 보다 먼저),
--   true 일 때만 { id, x, y, flip: true } 로 남긴다 (false · 없음은 { id, x, y } 그대로 — 예전 배치와 같은 모양).
--   nyang_place · nyang_place_attic 은 이 함수를 그대로 부르므로 다시 정의하지 않는다. 같은 규칙이 rules.ts 의 checkItems 에 있다.

create or replace function public._nyang_place_items(p_user uuid, p_items jsonb, p_blocked text[]) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare items jsonb := p_items; it jsonb; f record; used text[] := p_blocked; ids text[] := '{}';
  px numeric; py numeric; ncols int; nrows int; k text; dx int; dy int; cell text; placed jsonb := '[]'::jsonb; one jsonb;
begin
  if items is null or items = 'null'::jsonb then items := '[]'::jsonb; end if;
  if jsonb_typeof(items) <> 'array' or jsonb_array_length(items) > (select count(*) from public._nyang_furniture()) then raise exception 'bad layout'; end if;
  for it in select e from jsonb_array_elements(items) with ordinality a(e, o) order by o loop
    if jsonb_typeof(it) <> 'object' or jsonb_typeof(it->'id') is distinct from 'string' or jsonb_typeof(it->'x') is distinct from 'number'
      or jsonb_typeof(it->'y') is distinct from 'number' or (it ? 'flip' and jsonb_typeof(it->'flip') <> 'boolean') then raise exception 'bad layout'; end if;
    select * into f from public._nyang_furniture() z where z.id = it->>'id';
    if not found or f.id = any(ids) then raise exception 'bad layout'; end if;
    ids := ids || f.id;
    if not public._nyang_owns_furniture(p_user, f.id) then raise exception 'not owned'; end if;
    px := (it->>'x')::numeric;
    py := (it->>'y')::numeric;
    ncols := case when f.kind = 'wall' then public._nyang_const('wall_cols') else public._nyang_const('grid_cols') end;
    nrows := case when f.kind = 'wall' then public._nyang_const('wall_rows') else public._nyang_const('grid_rows') end;
    if px <> trunc(px) or py <> trunc(py) or px < 0 or py < 0 or px + f.w > ncols or py + f.h > nrows then raise exception 'bad layout'; end if;
    k := case when f.kind = 'wall' then 'w' else 'f' end;
    for dx in 0 .. f.w - 1 loop
      for dy in 0 .. f.h - 1 loop
        cell := k || (px::int + dx) || '_' || (py::int + dy);
        if cell = any(used) then raise exception 'bad layout'; end if;
        used := used || cell;
      end loop;
    end loop;
    one := jsonb_build_object('id', f.id, 'x', px::int, 'y', py::int);
    if (it->'flip') = 'true'::jsonb then one := one || jsonb_build_object('flip', true); end if;
    placed := placed || jsonb_build_array(one);
  end loop;
  return placed;
end $$;
revoke all on function public._nyang_place_items(uuid, jsonb, text[]) from public, anon, authenticated;
