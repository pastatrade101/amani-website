-- Transport and service rates, and costing defaults (CMS → Rates).
--
-- service_rates         what a costed item other than a hotel, park fee or
--                       activity costs the company: safari vehicles, airport
--                       transfers, domestic flights, lunch boxes and meals,
--                       crater service fees, guides. Name, category, how it is
--                       charged (per person, per vehicle, per room, per group,
--                       per day), currency, supplier and notes. auto_fill marks
--                       the rate a new quote day picks for its category.
-- service_rate_prices   one row per rate and site season (public.seasons, the
--                       same seasons the website shows). season_id null is the
--                       all-year price, used when a season has no price of its
--                       own. amount is the adult (or unit) price; child,
--                       resident, resident_child and single_supplement are
--                       optional and fall back to amount when blank.
-- rate_settings         one row: the markup, agent commission, rounding and
--                       people-per-vehicle a new quote starts with.
--
-- Internal costs: RLS on, no policies, only the API (service_role) reads or
-- writes them. No rates are seeded; the defaults row starts at 0% markup.
-- Additive and idempotent. Run in the Supabase SQL editor.

begin;

create table if not exists public.service_rates (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 160),
  category text not null check (category in ('vehicle', 'transfer', 'flight', 'meal', 'crater', 'guide', 'other')),
  basis text not null check (basis in ('per_person', 'per_vehicle', 'per_room', 'per_group', 'per_day')),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  supplier text check (supplier is null or length(supplier) <= 160),
  notes text check (notes is null or length(notes) <= 1000),
  auto_fill boolean not null default false,
  sort_order integer not null default 0,
  updated_by uuid references public.admin_users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists idx_service_rates_category on public.service_rates (category, sort_order) where deleted_at is null;

create table if not exists public.service_rate_prices (
  id uuid primary key default gen_random_uuid(),
  service_rate_id uuid not null references public.service_rates(id) on delete cascade,
  season_id uuid references public.seasons(id) on delete cascade,
  amount numeric(12, 2) check (amount >= 0),
  child numeric(12, 2) check (child >= 0),
  resident numeric(12, 2) check (resident >= 0),
  resident_child numeric(12, 2) check (resident_child >= 0),
  single_supplement numeric(12, 2) check (single_supplement >= 0),
  check (coalesce(amount, child, resident, resident_child, single_supplement) is not null)
);
create unique index if not exists service_rate_prices_one_per_season
  on public.service_rate_prices (service_rate_id, coalesce(season_id, '00000000-0000-0000-0000-000000000000'::uuid));

create table if not exists public.rate_settings (
  id smallint primary key default 1 check (id = 1),
  markup_percent numeric(5, 2) not null default 0 check (markup_percent between 0 and 300),
  commission_percent numeric(5, 2) not null default 0 check (commission_percent between 0 and 90),
  round_to numeric(8, 2) not null default 1 check (round_to >= 1),
  vehicle_capacity smallint not null default 6 check (vehicle_capacity between 1 and 20),
  updated_by uuid references public.admin_users(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.rate_settings (id) values (1) on conflict (id) do nothing;

alter table public.service_rates enable row level security;
alter table public.service_rate_prices enable row level security;
alter table public.rate_settings enable row level security;
grant all on public.service_rates, public.service_rate_prices, public.rate_settings to service_role;

-- One rate and all its season prices, saved together. p_id null creates it.
create or replace function public.set_service_rate(p_id uuid, p_rate jsonb, p_prices jsonb, p_user uuid)
returns uuid language plpgsql set search_path = public as $$
declare rid uuid := p_id; item jsonb;
begin
  if rid is null then
    insert into service_rates (name, category, basis, currency, supplier, notes, auto_fill, sort_order, updated_by)
    values (btrim(p_rate->>'name'), p_rate->>'category', p_rate->>'basis', coalesce(p_rate->>'currency', 'USD'),
            nullif(btrim(coalesce(p_rate->>'supplier', '')), ''), nullif(btrim(coalesce(p_rate->>'notes', '')), ''),
            coalesce((p_rate->>'auto_fill')::boolean, false), coalesce((p_rate->>'sort_order')::integer, 0), p_user)
    returning id into rid;
  else
    update service_rates set
      name = btrim(p_rate->>'name'), category = p_rate->>'category', basis = p_rate->>'basis',
      currency = coalesce(p_rate->>'currency', 'USD'),
      supplier = nullif(btrim(coalesce(p_rate->>'supplier', '')), ''), notes = nullif(btrim(coalesce(p_rate->>'notes', '')), ''),
      auto_fill = coalesce((p_rate->>'auto_fill')::boolean, false), sort_order = coalesce((p_rate->>'sort_order')::integer, 0),
      updated_by = p_user, updated_at = now()
    where id = rid and deleted_at is null;
    if not found then raise exception 'Rate not found.' using errcode = 'P0002'; end if;
    delete from service_rate_prices where service_rate_id = rid;
  end if;
  -- One auto-fill rate per category, so a new quote day knows which to take.
  if coalesce((p_rate->>'auto_fill')::boolean, false) then
    update service_rates set auto_fill = false where category = p_rate->>'category' and id <> rid and auto_fill;
  end if;
  for item in select * from jsonb_array_elements(coalesce(p_prices, '[]'::jsonb)) loop
    insert into service_rate_prices (service_rate_id, season_id, amount, child, resident, resident_child, single_supplement)
    values (rid, nullif(item->>'season_id', '')::uuid, (item->>'amount')::numeric, (item->>'child')::numeric,
            (item->>'resident')::numeric, (item->>'resident_child')::numeric, (item->>'single_supplement')::numeric);
  end loop;
  return rid;
end $$;
revoke all on function public.set_service_rate(uuid, jsonb, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.set_service_rate(uuid, jsonb, jsonb, uuid) to service_role;

notify pgrst, 'reload schema';

commit;
