import type { Request } from 'express';

const toStringValue = (value: unknown) => {
  if (Array.isArray(value)) return String(value[0] ?? '');
  return typeof value === 'string' ? value : '';
};

export const getPagination = (query: Request['query']) => {
  const page = Math.max(Number(toStringValue(query.page)) || 1, 1);
  const limit = Math.min(Math.max(Number(toStringValue(query.limit)) || 10, 1), 100);
  const from = (page - 1) * limit;
  const to = from + limit - 1;

  return { page, limit, from, to };
};

export const getQueryString = (query: Request['query'], key: string) => toStringValue(query[key]).trim();

export const paginationMeta = (page: number, limit: number, total = 0) => ({
  page,
  limit,
  total,
  totalPages: Math.max(Math.ceil(total / limit), 1)
});

export const cleanSearch = (value: string) => value.replace(/[,%]/g, ' ').trim();

/**
 * Search text safe inside a PostgREST or() filter as `column.ilike.%term%`.
 * There a comma ends a condition and a bracket ends the group (a '+44 (0) 7…'
 * phone or a 'Smith (UK)' name was a 500), a double quote or backslash starts
 * PostgREST quoting or LIKE escaping, and % and * are wildcards. At either end
 * of the search they are dropped with the spaces ('Juma,' finds 'Amina Juma');
 * inside it each becomes `_`, LIKE's any-one-character, so the filter always
 * parses and still finds the row holding exactly what was typed.
 * The ends are walked, not matched with `[…]+$`: on a public list a long run of
 * spaces mid-search made that regex backtrack for seconds.
 */
const OR_SPECIAL = /[\s,()"\\%*]/;
export const orSearchTerm = (value: string) => {
  let start = 0;
  let end = value.length;
  while (start < end && OR_SPECIAL.test(value[start])) start += 1;
  while (end > start && OR_SPECIAL.test(value[end - 1])) end -= 1;
  return value.slice(start, end).replace(/[,()"\\%*]/g, '_');
};

/** An or() filter matching the search in any of the columns; '' when there is nothing to search for. */
export const ilikeAnyOf = (columns: readonly string[], value: string) => {
  const term = orSearchTerm(value);
  return term ? columns.map((column) => `${column}.ilike.%${term}%`).join(',') : '';
};
