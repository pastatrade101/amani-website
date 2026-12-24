-- Activity costs per park and per child (CMS → Activity Costs).
--
-- activity_cost_rates.destination_id  the park or place this price is for; null = every place
--                                     without its own price
-- activity_cost_rates.child_amount    what a child costs when charged per participant;
--                                     null = the adult price (amount)
--
-- Two prices may cover the same dates when they are for different places.
-- Existing rows keep their meaning: every place, children at the adult price.
--
-- Additive and idempotent. Run in the Supabase SQL editor before deploying the code that uses it.

begin;

alter table public.activity_cost_rates
  add column if not exists destination_id uuid references public.destinations(id) on delete cascade,
  add column if not exists child_amount numeric(12,2) check (child_amount >= 0);

alter table public.activity_cost_rates drop constraint if exists activity_cost_rates_no_overlap;
alter table public.activity_cost_rates add constraint activity_cost_rates_no_overlap exclude using gist (
  activity_id with =,
  (coalesce(destination_id, '00000000-0000-0000-0000-000000000000'::uuid)) with =,
  daterange(valid_from, valid_to, '[]') with &&
);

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
    insert into activity_cost_rates (activity_id, destination_id, amount, child_amount, currency, basis, valid_from, valid_to, sort_order, updated_by)
    values ((item->>'activity_id')::uuid, (item->>'destination_id')::uuid, (item->>'amount')::numeric, (item->>'child_amount')::numeric,
            item->>'currency', item->>'basis', (item->>'valid_from')::date, (item->>'valid_to')::date, n, p_user);
    n := n + 1;
  end loop;
exception
  when exclusion_violation then
    raise exception 'Two prices for the same activity and place cover the same dates.' using errcode = '23514';
end $$;
revoke all on function public.set_activity_cost_rates(uuid[], jsonb, uuid) from public, anon, authenticated;
grant execute on function public.set_activity_cost_rates(uuid[], jsonb, uuid) to service_role;

commit;

notify pgrst, 'reload schema';
