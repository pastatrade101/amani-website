-- The quotation builder's day-by-day costing (CMS → Quotations → Build costing).
--
-- quotations.costing   the builder's options, days and cost lines, the group
--                      settings (residency, single rooms, vehicles, rooms) and
--                      this quote's markup and commission. Internal: the
--                      traveller's view selects its own columns and never reads
--                      it. Null for quotations written by hand. The builder
--                      also writes the selling total and the per-person lines
--                      into total_amount and items, which the traveller sees.
--
-- Additive and idempotent. Run in the Supabase SQL editor.

begin;
alter table public.quotations add column if not exists costing jsonb;
notify pgrst, 'reload schema';
commit;
