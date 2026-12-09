-- Hotel and camp rates, for costing safaris (CMS → Hotel Rates).
--
-- lodge_rate_sheets       per lodge: the currency its rates are in, where they
--                         come from (contract or rate sheet) and notes.
-- lodge_rate_room_types   the named room types the lodge sells (Standard Tent,
--                         Family Suite …). Separate from the public lodge_rooms.
-- lodge_rate_seasons      dated seasons for the whole property, first night to
--                         last night inclusive. Seasons of one lodge may not
--                         overlap, so every night finds one season.
-- lodge_room_rates        the total price of one room for one night: season ×
--                         room type × adults in the room (1 single, 2 double or
--                         twin, 3 triple, 4 quadruple) × meal plan (BB, HB,
--                         FB). A double at 150 per adult sharing is saved as
--                         300. 0 means free; no row means the lodge does not
--                         sell that setup (the editor leaves it blank).
-- lodge_child_rates       a fixed amount per child per night, by season, room
--                         type, child age (inclusive), how many adults share
--                         the room and meal plan. Two child rates for the same
--                         setup may not cover the same age.
--
-- These are internal costs, never read by the public pages. Run once in the
-- Supabase SQL editor; it only adds tables and a function.

create extension if not exists btree_gist;

create table if not exists public.lodge_rate_sheets (
  lodge_id uuid primary key references public.lodges(id) on delete cascade,
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  source_reference text check (char_length(source_reference) <= 500),
  notes text check (char_length(notes) <= 2000),
  updated_by uuid references public.admin_users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.lodge_rate_room_types (
  id uuid primary key default gen_random_uuid(),
  lodge_id uuid not null references public.lodges(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  sort_order integer not null default 0
);
create index if not exists idx_lodge_rate_room_types_lodge on public.lodge_rate_room_types (lodge_id, sort_order);

create table if not exists public.lodge_rate_seasons (
  id uuid primary key default gen_random_uuid(),
  lodge_id uuid not null references public.lodges(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  valid_from date not null,
  valid_to date not null,
  sort_order integer not null default 0,
  check (valid_to >= valid_from),
  constraint lodge_rate_seasons_no_overlap exclude using gist (
    lodge_id with =,
    daterange(valid_from, valid_to, '[]') with &&
  ) deferrable initially deferred
);
create index if not exists idx_lodge_rate_seasons_lodge on public.lodge_rate_seasons (lodge_id, valid_from);

create table if not exists public.lodge_room_rates (
  season_id uuid not null references public.lodge_rate_seasons(id) on delete cascade,
  room_type_id uuid not null references public.lodge_rate_room_types(id) on delete cascade,
  occupancy smallint not null check (occupancy between 1 and 4),
  meal_plan text not null check (meal_plan in ('BB', 'HB', 'FB')),
  amount numeric(12, 2) not null check (amount >= 0),
  primary key (season_id, room_type_id, occupancy, meal_plan)
);
create index if not exists idx_lodge_room_rates_room on public.lodge_room_rates (room_type_id);

create table if not exists public.lodge_child_rates (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.lodge_rate_seasons(id) on delete cascade,
  room_type_id uuid not null references public.lodge_rate_room_types(id) on delete cascade,
  min_age smallint not null check (min_age between 0 and 17),
  max_age smallint not null check (max_age between 0 and 17),
  adults_sharing smallint not null check (adults_sharing between 1 and 4),
  meal_plan text not null check (meal_plan in ('BB', 'HB', 'FB')),
  amount numeric(12, 2) not null check (amount >= 0),
  sort_order integer not null default 0,
  check (max_age >= min_age),
  constraint lodge_child_rates_no_overlap exclude using gist (
    season_id with =,
    room_type_id with =,
    adults_sharing with =,
    meal_plan with =,
    int4range(min_age, max_age, '[]') with &&
  )
);
create index if not exists idx_lodge_child_rates_season on public.lodge_child_rates (season_id, room_type_id);

alter table public.lodge_rate_sheets enable row level security;
alter table public.lodge_rate_room_types enable row level security;
alter table public.lodge_rate_seasons enable row level security;
alter table public.lodge_room_rates enable row level security;
alter table public.lodge_child_rates enable row level security;
grant all on public.lodge_rate_sheets, public.lodge_rate_room_types, public.lodge_rate_seasons,
  public.lodge_room_rates, public.lodge_child_rates to service_role;

-- A lodge's whole rate sheet, saved together. Room types and seasons sent with
-- their existing id as "key" keep that id; new ones (any other key) are added;
-- those not sent are removed with their prices. Prices and child rates refer to
-- room types and seasons by key and are replaced in full.
create or replace function public.set_lodge_rates(p_lodge_id uuid, p_sheet jsonb, p_user uuid)
returns void language plpgsql set search_path = public as $$
declare
  item jsonb;
  ids jsonb := '{}'::jsonb;
  row_id uuid;
  n integer;
begin
  if not exists (select 1 from lodges where id = p_lodge_id) then
    raise exception 'Lodge not found.' using errcode = '23514';
  end if;
  if jsonb_typeof(p_sheet->'room_types') <> 'array' or jsonb_typeof(p_sheet->'seasons') <> 'array'
     or jsonb_typeof(p_sheet->'rates') <> 'array' or jsonb_typeof(p_sheet->'child_rates') <> 'array' then
    raise exception 'Send room types, seasons, rates and child rates.' using errcode = '23514';
  end if;

  insert into lodge_rate_sheets (lodge_id, currency, source_reference, notes, updated_by, updated_at)
  values (p_lodge_id, p_sheet->>'currency', nullif(p_sheet->>'source_reference', ''), nullif(p_sheet->>'notes', ''), p_user, now())
  on conflict (lodge_id) do update
    set currency = excluded.currency, source_reference = excluded.source_reference, notes = excluded.notes,
        updated_by = excluded.updated_by, updated_at = now();

  delete from lodge_room_rates r using lodge_rate_seasons s where r.season_id = s.id and s.lodge_id = p_lodge_id;
  delete from lodge_child_rates r using lodge_rate_seasons s where r.season_id = s.id and s.lodge_id = p_lodge_id;
  delete from lodge_rate_room_types
   where lodge_id = p_lodge_id and id::text not in (select x->>'key' from jsonb_array_elements(p_sheet->'room_types') x);
  delete from lodge_rate_seasons
   where lodge_id = p_lodge_id and id::text not in (select x->>'key' from jsonb_array_elements(p_sheet->'seasons') x);

  n := 0;
  for item in select * from jsonb_array_elements(p_sheet->'room_types') loop
    row_id := null;
    update lodge_rate_room_types set name = item->>'name', sort_order = n
     where lodge_id = p_lodge_id and id::text = item->>'key' returning id into row_id;
    if row_id is null then
      insert into lodge_rate_room_types (lodge_id, name, sort_order) values (p_lodge_id, item->>'name', n) returning id into row_id;
    end if;
    ids := ids || jsonb_build_object('room:' || (item->>'key'), row_id);
    n := n + 1;
  end loop;

  n := 0;
  for item in select * from jsonb_array_elements(p_sheet->'seasons') loop
    row_id := null;
    update lodge_rate_seasons
       set name = item->>'name', valid_from = (item->>'valid_from')::date, valid_to = (item->>'valid_to')::date, sort_order = n
     where lodge_id = p_lodge_id and id::text = item->>'key' returning id into row_id;
    if row_id is null then
      insert into lodge_rate_seasons (lodge_id, name, valid_from, valid_to, sort_order)
      values (p_lodge_id, item->>'name', (item->>'valid_from')::date, (item->>'valid_to')::date, n) returning id into row_id;
    end if;
    ids := ids || jsonb_build_object('season:' || (item->>'key'), row_id);
    n := n + 1;
  end loop;

  for item in select * from jsonb_array_elements(p_sheet->'rates') loop
    insert into lodge_room_rates (season_id, room_type_id, occupancy, meal_plan, amount)
    values ((ids->>('season:' || (item->>'season')))::uuid, (ids->>('room:' || (item->>'room')))::uuid,
            (item->>'occupancy')::smallint, item->>'meal_plan', (item->>'amount')::numeric);
  end loop;

  n := 0;
  for item in select * from jsonb_array_elements(p_sheet->'child_rates') loop
    insert into lodge_child_rates (season_id, room_type_id, min_age, max_age, adults_sharing, meal_plan, amount, sort_order)
    values ((ids->>('season:' || (item->>'season')))::uuid, (ids->>('room:' || (item->>'room')))::uuid,
            (item->>'min_age')::smallint, (item->>'max_age')::smallint, (item->>'adults_sharing')::smallint,
            item->>'meal_plan', (item->>'amount')::numeric, n);
    n := n + 1;
  end loop;

  set constraints lodge_rate_seasons_no_overlap immediate;
exception
  when exclusion_violation then
    if sqlerrm like '%lodge_rate_seasons_no_overlap%' then
      raise exception 'Two seasons cover the same night.' using errcode = '23514';
    end if;
    raise exception 'Two child rates for the same room, adults and meal plan cover the same age.' using errcode = '23514';
  when not_null_violation then
    raise exception 'A price refers to a room type or season that was not sent.' using errcode = '23514';
  when unique_violation then
    raise exception 'The same room price was sent twice.' using errcode = '23514';
end $$;
revoke all on function public.set_lodge_rates(uuid, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.set_lodge_rates(uuid, jsonb, uuid) to service_role;
