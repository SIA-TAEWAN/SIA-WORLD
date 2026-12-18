-- 닉네임 규칙과 욕설 필터 (주인 2026-12-18): 엘리멘탈 나이츠(balance.words)와 같은 목록 · 같은 규칙.
--  - 닉네임(profiles.nickname): 새로 짓거나 바꿀 때 숫자만 · 같은 글자 4번 잇기 → 'bad nickname', 욕설(숫자를 빼고 본다) → 'bad nickname word'.
--    가입(handle_new_user) · set_nickname · create_my_character 어디로 들어와도 걸리게 표의 트리거로 본다. 이미 있는 닉네임은 그대로.
--  - 방 이름(rooms · game_rooms) · 마을 이름(village_profiles) · 고양이 이름(nyang_cats): 욕설을 별표로 가려 저장한다 (거절하지 않는다).
--    글자 사이에 숫자 · 기호가 2개까지 끼어도 가린다. 띄어쓰기는 아니다 ('다시 발견' 같은 말이 걸리지 않게).
--  - 목록을 고칠 때는 이 두 함수를 새 마이그레이션에서 다시 정의하고 shared/auth.js 의 BAD_WORDS · NAME_ONLY_WORDS 도 같이 고친다.
create or replace function public._bad_words() returns text[]
language sql immutable set search_path = public as $$
  select array['시발', '씨발', '씨바', '씨팔', '시팔', '쓰발', 'ㅅㅂ', 'ㅆㅂ', '병신', '븅신', 'ㅂㅅ', '개새끼', '개새키', '개색기', '개색끼', '개세끼', '씹새', '씹년', '좆', '존나', '지랄', 'ㅈㄹ', '염병', '엿먹', '미친놈', '미친년', '미친새', '썅', '쌍놈', '쌍년', '씨방새', '느금', '니애미', '니미럴', '애미뒤', '창녀', '창년', '개년', '개놈', '닥쳐', '호로새', '후레자', 'ㄲㅈ', 'ㅗㅗ', 'fuck', 'shit', 'bitch', 'asshole', 'bastard', 'cunt', 'pussy', 'nigger', 'nigga', 'motherf'];
$$;
create or replace function public._bad_name_words() returns text[]
language sql immutable set search_path = public as $$
  select array['섹스', '야동', '보지', '자지', '걸레', '자살', '살인', '강간', 'sex', 'porn'];
$$;

create or replace function public._mask_words(p_text text) returns text
language plpgsql immutable set search_path = public as $$
declare
  w text;
  t text := coalesce(p_text, '');
begin
  foreach w in array public._bad_words() loop
    t := regexp_replace(t, array_to_string(regexp_split_to_array(w, ''), '[^\s가-힣ㄱ-ㅎㅏ-ㅣa-zA-Z]{0,2}'), repeat('*', char_length(w)), 'gi');
  end loop;
  return t;
end $$;

-- 이름에 못 쓰는 말이 들어 있는가 (숫자는 빼고, 대소문자 없이)
create or replace function public._name_has_bad_word(p_name text) returns boolean
language sql immutable set search_path = public as $$
  select exists (
    select 1 from unnest(public._bad_words() || public._bad_name_words()) w
    where position(w in regexp_replace(lower(coalesce(p_name, '')), '[0-9]', '', 'g')) > 0);
$$;
revoke all on function public._bad_words() from public, anon, authenticated;
revoke all on function public._bad_name_words() from public, anon, authenticated;
revoke all on function public._mask_words(text) from public, anon, authenticated;
revoke all on function public._name_has_bad_word(text) from public, anon, authenticated;

create or replace function public._profiles_nickname_rules() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.nickname is not distinct from old.nickname then
    return new;
  end if;
  if new.nickname ~ '^[0-9]+$' or lower(new.nickname) ~ '(.)\1{3}' then
    raise exception 'bad nickname';
  end if;
  if public._name_has_bad_word(new.nickname) then
    raise exception 'bad nickname word';
  end if;
  return new;
end $$;
revoke all on function public._profiles_nickname_rules() from public, anon, authenticated;
drop trigger if exists profiles_nickname_rules on public.profiles;
create trigger profiles_nickname_rules before insert or update of nickname on public.profiles
  for each row execute function public._profiles_nickname_rules();

-- 이름 열의 욕설을 가린다: 트리거 인자 = 열 이름
create or replace function public._mask_name_column() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_argv[0] = 'village_name' then
    new.village_name := public._mask_words(new.village_name);
  else
    new.name := public._mask_words(new.name);
  end if;
  return new;
end $$;
revoke all on function public._mask_name_column() from public, anon, authenticated;
drop trigger if exists rooms_mask_name on public.rooms;
create trigger rooms_mask_name before insert or update of name on public.rooms
  for each row execute function public._mask_name_column('name');
drop trigger if exists game_rooms_mask_name on public.game_rooms;
create trigger game_rooms_mask_name before insert or update of name on public.game_rooms
  for each row execute function public._mask_name_column('name');
drop trigger if exists nyang_cats_mask_name on public.nyang_cats;
create trigger nyang_cats_mask_name before insert or update of name on public.nyang_cats
  for each row execute function public._mask_name_column('name');
drop trigger if exists village_profiles_mask_name on public.village_profiles;
create trigger village_profiles_mask_name before insert or update of village_name on public.village_profiles
  for each row execute function public._mask_name_column('village_name');
