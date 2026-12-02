import { supabase } from '../config/supabase';
import { AppError } from '../utils/api-response';
import { pricingSummary } from '../utils/tour-pricing';

/**
 * Keeps tours.price_from, the "from" price on cards, search and structured
 * data, in step with what the tour page quotes.
 *
 * - A tour with a season price table: the lowest fixed price of each style's
 *   current season (pricingSummary, the same rule the page uses). A table that
 *   is all "on request" sets 0, which reads as "price on request".
 * - Otherwise: the lowest per-person pricing option that is not an add-on.
 * - Neither: the hand-entered price stays as it is; this never wipes it to 0.
 */
export const startingPriceFor = async (tourId: string): Promise<number | null> => {
  const { data: seasons, error: seasonError } = await supabase
    .from('tour_pricing_seasons')
    .select('safari_style, season_type, start_date, end_date, currency, pricing_basis, status, sort_order, group_prices:tour_group_prices(price, price_status)')
    .eq('tour_id', tourId);
  if (seasonError) throw new AppError('Unable to read the season prices.', 500, [seasonError]);
  const summary = pricingSummary(seasons ?? []);
  if (summary.styles.length) return summary.from ?? 0;

  const { data: links, error: linkError } = await supabase.from('tour_activities').select('pricing_option_id').eq('tour_id', tourId).eq('is_optional', true).not('pricing_option_id', 'is', null);
  if (linkError) throw new AppError('Unable to validate optional activity rates.', 500, [linkError]);
  const addOns = (links ?? []).map((row) => row.pricing_option_id);
  let query = supabase
    .from('tour_price_options')
    .select('price')
    .eq('tour_id', tourId)
    .eq('price_type', 'per_person')
    .eq('is_addon', false)
    .gt('price', 0)
    .order('price', { ascending: true });
  if (addOns.length) query = query.not('id', 'in', `(${addOns.join(',')})`);
  const { data, error } = await query.limit(1).maybeSingle();
  if (error) throw new AppError('Unable to read the pricing options.', 500, [error]);
  return data ? Number(data.price) : null;
};

export const syncTourStartingPrice = async (tourId: string) => {
  if (!tourId) return;
  const next = await startingPriceFor(tourId);
  if (next === null) return;
  const { data: tour, error: readError } = await supabase.from('tours').select('price_from').eq('id', tourId).maybeSingle();
  if (readError) throw new AppError('Prices saved, but the tour starting price could not be synchronized.', 500, [readError]);
  if (!tour || Number(tour.price_from) === next) return;
  const { error: updateError } = await supabase.from('tours').update({ price_from: next }).eq('id', tourId);
  if (updateError) throw new AppError('Prices saved, but the tour starting price could not be synchronized.', 500, [updateError]);
};
