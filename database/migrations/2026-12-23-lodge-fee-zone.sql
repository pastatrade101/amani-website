-- Where a lodge stands, so the quotation builder adds the right nightly fee
-- (CMS → Hotel Rates → the lodge → Where it stands).
--
-- lodge_rate_sheets.fee_zone          national_park      inside a national park or reserve: the
--                                                        park's concession fee per guest per night
--                                     conservation_area  inside a conservation area (Ngorongoro):
--                                                        the authority's fee per guest per night
--                                     wma                in a Wildlife Management Area: the lower
--                                                        WMA bed-night fee per guest per night
--                                     outside            outside protected areas: no nightly fee
--                                     null               not set yet (the builder says so)
-- lodge_rate_sheets.fee_destination_id  the park or area whose concession fee applies (Park Fees)
-- lodge_rate_sheets.fee_service_rate_id the WMA fee, kept in Rates as an "Area fee" rate
-- lodge_rate_sheets.fees_included       the lodge's contract rates already include that fee
--
-- service_rates.category gains area_fee, for WMA and other community-area fees.
--
-- Additive and idempotent. Run in the Supabase SQL editor.

begin;

alter table public.lodge_rate_sheets
  add column if not exists fee_zone text,
  add column if not exists fee_destination_id uuid references public.destinations(id) on delete set null,
  add column if not exists fee_service_rate_id uuid references public.service_rates(id) on delete set null,
  add column if not exists fees_included boolean not null default false;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'lodge_rate_sheets_fee_zone_check') then
    alter table public.lodge_rate_sheets add constraint lodge_rate_sheets_fee_zone_check
      check (fee_zone is null or fee_zone in ('national_park', 'conservation_area', 'wma', 'outside'));
  end if;
end $$;

do $$
declare c text;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.service_rates'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%category%'
  loop
    execute format('alter table public.service_rates drop constraint %I', c);
  end loop;
  alter table public.service_rates add constraint service_rates_category_check
    check (category in ('vehicle', 'transfer', 'flight', 'meal', 'crater', 'guide', 'area_fee', 'other'));
end $$;

notify pgrst, 'reload schema';
commit;
