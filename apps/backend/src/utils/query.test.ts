import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ilikeAnyOf, orSearchTerm } from './query';

/**
 * List searches go into a PostgREST or() filter, where a comma ends a
 * condition and a bracket ends the group: a 'Smith (UK)' name or a
 * '+44 (0) 7700' phone used to fail the whole list with a 500. The search
 * must always parse, and still find the row with exactly that text.
 */

/**
 * PostgREST's or() grammar, as far as these filters go: conditions split by a
 * comma, the group closed by a bracket, a value read up to the next comma or
 * bracket (a leading double quote would start a quoted value instead).
 */
const parseOr = (filter: string): string[] => {
  const conditions: string[] = [];
  let rest = `${filter})`;
  while (rest.length) {
    if (rest.startsWith('"')) throw new Error('quoted value');
    const end = rest.search(/[,)]/);
    conditions.push(rest.slice(0, end));
    if (rest[end] === ')') {
      if (end !== rest.length - 1) throw new Error(`text after the group closed: ${rest.slice(end + 1)}`);
      break;
    }
    rest = rest.slice(end + 1);
  }
  return conditions;
};

/** Postgres ILIKE: % any run, _ any one character, \ escapes the next one. */
const ilike = (text: string, pattern: string): boolean => {
  if (/\\/.test(pattern)) throw new Error('escape in pattern');
  const source = pattern.replace(/[.*+?^${}()|[\]]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.');
  return new RegExp(`^${source}$`, 'is').test(text);
};

describe('orSearchTerm', () => {
  it('leaves names, emails, phones and booking codes as typed', () => {
    for (const value of ['Amina Juma', "O'Brien", 'amina.juma+safari@example.test', '+255 754 123 456', 'K2A-2026-0042', 'Zoë Müller']) {
      assert.equal(orSearchTerm(` ${value} `), value);
    }
  });

  it('turns every character special to or() or LIKE inside the search into one any-character', () => {
    assert.equal(orSearchTerm('Smith (UK)'), 'Smith _UK');
    assert.equal(orSearchTerm('+44 (0) 7700 900123'), '+44 _0_ 7700 900123');
    assert.equal(orSearchTerm('Smith, John'), 'Smith_ John');
    assert.equal(orSearchTerm('"quoted" back\\slash 100% *'), 'quoted_ back_slash 100');
  });

  it('drops them at either end, where they would only stop a match', () => {
    assert.equal(orSearchTerm('Juma,'), 'Juma');
    assert.equal(orSearchTerm('(Juma)'), 'Juma');
    assert.equal(orSearchTerm(' "Amina Juma", '), 'Amina Juma');
    assert.equal(orSearchTerm('%*\\'), '');
  });

  it('takes linear time on a long run of spaces or commas inside the search', () => {
    // Public lists take any ?search= up to the 16 KB header limit; a `[…]+$`
    // trim backtracked over every run like this one (about 140 ms at 16 KB, seconds at 80 KB).
    const spaces = `a${' '.repeat(15_998)}b`;
    const commas = `a${', '.repeat(40_000)}b`;
    const started = performance.now();
    const terms = [orSearchTerm(spaces), orSearchTerm(` ${commas},`)];
    const took = performance.now() - started;
    assert.deepEqual(terms, [spaces, `a${'_ '.repeat(40_000)}b`]);
    assert.ok(took < 20, `took ${took} ms`);
  });
});

describe('ilikeAnyOf', () => {
  const columns = ['booking_code', 'full_name', 'email', 'phone'];

  it('is empty when there is nothing to search for', () => {
    assert.equal(ilikeAnyOf(columns, ''), '');
    assert.equal(ilikeAnyOf(columns, '   '), '');
    for (const value of [')', '(', '"', ' , ', '%*']) assert.equal(ilikeAnyOf(columns, value), '', value);
  });

  it('always parses as one condition per column', () => {
    for (const value of ['Smith (UK)', '+44 (0) 7700 900123', 'Smith, John', 'a\\', 'x),id.eq.1,(y', 'Juma,', '(Juma)', 'a(b']) {
      const conditions = parseOr(ilikeAnyOf(columns, value));
      assert.deepEqual(
        conditions.map((c) => c.split('.ilike.')[0]),
        columns,
        value
      );
    }
  });

  it('still finds the row holding exactly what was typed', () => {
    const rows = ['+44 (0) 7700 900123', 'Smith (UK)', 'Smith, John', 'K2A-2026-0042', 'Amina Juma'];
    for (const typed of ['(0) 7700', 'Smith (UK)', 'Smith, John', 'k2a-2026', 'Juma,', '(Juma)']) {
      const [condition] = parseOr(ilikeAnyOf(['phone'], typed));
      const pattern = condition!.slice('phone.ilike.'.length);
      assert.ok(rows.some((row) => ilike(row, pattern)), typed);
    }
  });
});
