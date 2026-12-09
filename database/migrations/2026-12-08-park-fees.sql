-- Park fees and experience rates, for costing safaris (CMS → Park Fees).
--
-- park_fee_parks        per destination: the authority that sets the fees and
--                       where the rates come from (tariff document or page).
-- park_fee_rates        one row per fee: kind (entry, camping, concession),
--                       traveller category, currency, the dates it applies
--                       (inclusive), the ages it covers (inclusive), the
--                       charging unit (per traveller per permit, or per
--                       traveller per night) and the final amount, tax included.
--                       Two rates for the same park, kind and category may not
--                       cover the same day and the same age: the database
--                       refuses the overlap, so a traveller always matches one.
-- activity_cost_rates   what an activity (an experience or excursion) costs the
--                       company, in dated versions: amount, currency, charging
--                       unit (participant, group, vehicle, boat) and the dates
--                       it applies. One source for the park page and the
--                       excursions sheet; a quote takes the version for its
--                       service date. Versions of one activity may not overlap.
--
-- These are internal costs. They live in their own tables, not on destinations
-- or activities, because the public pages read those rows whole. RLS is on with
-- no policies: only the API (service_role) reads or writes them.
--
-- Nothing is seeded: rates are entered from the official tariffs.
-- Additive and idempotent. Run in the Supabase SQL editor.

begin;

create extension if not exists btree_gist;

create table if not exists public.park_fee_parks (
  destination_id uuid primary key references public.destinations(id) on delete cascade,
  authority text check (authority is null or length(authority) <= 120),
  source_reference text check (source_reference is null or length(source_reference) <= 500),
  updated_by uuid references public.admin_users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.park_fee_rates (
  id uuid primary key default gen_random_uuid(),
  destination_id uuid not null references public.destinations(id) on delete cascade,
  fee_kind text not null check (fee_kind in ('entry', 'camping', 'concession')),
  traveller_category text not null check (traveller_category in ('non_resident', 'resident', 'citizen')),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  valid_from date not null,
  valid_to date not null,
  min_age smallint not null check (min_age between 0 and 120),
  max_age smallint not null check (max_age between 0 and 120),
  charging_unit text not null check (charging_unit in ('per_permit', 'per_night')),
  amount numeric(12, 2) not null check (amount >= 0),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  check (valid_to >= valid_from),
  check (max_age >= min_age),
  constraint park_fee_rates_no_overlap exclude using gist (
    destination_id with =,
    fee_kind with =,
    traveller_category with =,
    daterange(valid_from, valid_to, '[]') with &&,
    int4range(min_age, max_age, '[]') with &&
  )
);
create index if not exists idx_park_fee_rates_destination on public.park_fee_rates (destination_id, fee_kind, sort_order);

create table if not exists public.activity_cost_rates (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.activities(id) on delete cascade,
  amount numeric(12, 2) not null check (amount >= 0),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  basis text not null check (basis in ('per_participant', 'per_group', 'per_vehicle', 'per_boat')),
  valid_from date not null,
  valid_to date not null,
  sort_order integer not null default 0,
  updated_by uuid references public.admin_users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (valid_to >= valid_from),
  constraint activity_cost_rates_no_overlap exclude using gist (
    activity_id with =,
    daterange(valid_from, valid_to, '[]') with &&
  )
);
create index if not exists idx_activity_cost_rates_activity on public.activity_cost_rates (activity_id, valid_from);

alter table public.park_fee_parks enable row level security;
alter table public.park_fee_rates enable row level security;
alter table public.activity_cost_rates enable row level security;
grant all on public.park_fee_parks, public.park_fee_rates, public.activity_cost_rates to service_role;

-- One park's details and all its rates, replaced together: a half-saved set of
-- rates could leave travellers with no matching fee.
create or replace function public.set_park_fees(p_destination_id uuid, p_authority text, p_source text, p_rates jsonb, p_user uuid)
returns void language plpgsql set search_path = public as $$
declare item jsonb; n integer := 0;
begin
  if not exists (select 1 from destinations where id = p_destination_id and deleted_at is null) then
    raise exception 'Destination not found.' using errcode = '23514';
  end if;
  if p_rates is null or jsonb_typeof(p_rates) <> 'array' or jsonb_array_length(p_rates) > 300 then
    raise exception 'Send up to 300 rates.' using errcode = '23514';
  end if;

  insert into park_fee_parks (destination_id, authority, source_reference, updated_by, updated_at)
  values (p_destination_id, nullif(trim(p_authority), ''), nullif(trim(p_source), ''), p_user, now())
  on conflict (destination_id) do update
    set authority = excluded.authority, source_reference = excluded.source_reference, updated_by = excluded.updated_by, updated_at = now();

  delete from park_fee_rates where destination_id = p_destination_id;
  for item in select * from jsonb_array_elements(p_rates) loop
    insert into park_fee_rates (destination_id, fee_kind, traveller_category, currency, valid_from, valid_to, min_age, max_age, charging_unit, amount, sort_order)
    values (p_destination_id, item->>'fee_kind', item->>'traveller_category', item->>'currency',
            (item->>'valid_from')::date, (item->>'valid_to')::date,
            (item->>'min_age')::smallint, (item->>'max_age')::smallint, item->>'charging_unit', (item->>'amount')::numeric, n);
    n := n + 1;
  end loop;
exception
  when exclusion_violation then
    raise exception 'Two rates for the same fee and traveller category cover the same dates and ages.' using errcode = '23514';
end $$;
revoke all on function public.set_park_fees(uuid, text, text, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.set_park_fees(uuid, text, text, jsonb, uuid) to service_role;

-- Every rate version of the given activities, replaced together. Activities
-- left out of p_activity_ids keep theirs.
create or replace function public.set_activity_cost_rates(p_activity_ids uuid[], p_rates jsonb, p_user uuid)
returns void language plpgsql set search_path = public as $$
declare item jsonb; n integer := 0;
begin
  if p_rates is null or jsonb_typeof(p_rates) <> 'array' or jsonb_array_length(p_rates) > 500 then
    raise exception 'Send up to 500 rates.' using errcode = '23514';
  end if;
  if exists (select 1 from jsonb_array_elements(p_rates) x where not ((x->>'activity_id')::uuid = any (p_activity_ids))) then
    raise exception 'A rate belongs to an experience that was not sent.' using errcode = '23514';
  end if;
  delete from activity_cost_rates where activity_id = any (p_activity_ids);
  for item in select * from jsonb_array_elements(p_rates) loop
    insert into activity_cost_rates (activity_id, amount, currency, basis, valid_from, valid_to, sort_order, updated_by)
    values ((item->>'activity_id')::uuid, (item->>'amount')::numeric, item->>'currency', item->>'basis',
            (item->>'valid_from')::date, (item->>'valid_to')::date, n, p_user);
    n := n + 1;
  end loop;
exception
  when exclusion_violation then
    raise exception 'Two rates for the same experience cover the same dates.' using errcode = '23514';
end $$;
revoke all on function public.set_activity_cost_rates(uuid[], jsonb, uuid) from public, anon, authenticated;
grant execute on function public.set_activity_cost_rates(uuid[], jsonb, uuid) to service_role;

notify pgrst, 'reload schema';
commit;
