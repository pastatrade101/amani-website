import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  matchRegistryWithMeta,
  metaTemplateRequest,
  placeholdersIn,
  registryStatus,
  templateNameFrom,
  validateTemplateDraft
} from './whatsapp-templates.service';
import type { MetaTemplate } from './whatsapp-templates.service';

/**
 * Each refusal here is one Meta would make at creation. Catching it on the
 * server gives the person on the phone a reason they can act on instead of a
 * Graph error code. No test reaches Meta.
 */

const draft = (overrides: Record<string, unknown> = {}) => ({
  label: 'Payment received',
  category: 'UTILITY',
  language: 'en',
  body: 'Hello {{1}}, we received your payment for booking {{2}}. Thank you.',
  variables: ['first name', 'booking reference'],
  examples: ['Maria', 'K2A-BKG-000045'],
  ...overrides
});

const refusal = (input: Record<string, unknown>, pattern: RegExp) =>
  assert.throws(() => validateTemplateDraft(input, 'gf_'), (error: Error & { statusCode?: number }) => {
    assert.match(error.message, pattern);
    return true;
  });

describe('template names', () => {
  it('slugs a label and adds the site prefix once', () => {
    assert.equal(templateNameFrom('Payment received!', 'gf_'), 'gf_payment_received');
    assert.equal(templateNameFrom('gf_payment_received', 'gf_'), 'gf_payment_received');
    assert.equal(templateNameFrom('Café  Résumé', 'gf_'), 'gf_cafe_resume');
    assert.equal(templateNameFrom('Hello', ''), 'hello');
  });

  it('gives nothing for a name with no letters or numbers', () => {
    assert.equal(templateNameFrom('!!!', 'gf_'), '');
    refusal(draft({ label: '***' }), /name/);
  });
});

describe('a draft Meta will accept', () => {
  it('passes a well-formed utility template through', () => {
    const result = validateTemplateDraft(draft(), 'gf_');
    assert.equal(result.name, 'gf_payment_received');
    assert.equal(result.category, 'UTILITY');
    assert.deepEqual(result.variables, ['first name', 'booking reference']);
    assert.equal(result.footer, null);
  });

  it('allows a value just before closing punctuation', () => {
    assert.doesNotThrow(() =>
      validateTemplateDraft(draft({ body: 'Your reference is {{1}}.', variables: ['ref'], examples: ['A1'] }), 'gf_')
    );
  });

  it('needs no examples when nothing changes', () => {
    const result = validateTemplateDraft(draft({ body: 'Thank you for travelling with us.', variables: [], examples: [] }), 'gf_');
    assert.deepEqual(metaTemplateRequest(result).components, [{ type: 'BODY', text: 'Thank you for travelling with us.' }]);
  });

  it('builds the request Meta takes, examples and footer included', () => {
    const result = validateTemplateDraft(draft({ footer: 'Key2africa Safaris' }), 'gf_');
    assert.deepEqual(metaTemplateRequest(result), {
      name: 'gf_payment_received',
      language: 'en',
      category: 'UTILITY',
      components: [
        {
          type: 'BODY',
          text: 'Hello {{1}}, we received your payment for booking {{2}}. Thank you.',
          example: { body_text: [['Maria', 'K2A-BKG-000045']] }
        },
        { type: 'FOOTER', text: 'Key2africa Safaris' }
      ]
    });
  });
});

describe('drafts Meta would refuse', () => {
  it('refuses values out of order or skipped', () => {
    refusal(draft({ body: 'Hi {{2}}, booking {{1}} is set.' }), /order/);
    refusal(draft({ body: 'Hi {{1}}, booking {{3}} is set.' }), /order/);
  });

  it('refuses a message that starts or ends with a value', () => {
    refusal(draft({ body: '{{1}}, your booking {{2}} is confirmed.' }), /start or end/);
    refusal(draft({ body: 'Hello {{1}}, your booking is {{2}}' }), /start or end/);
  });

  it('refuses named or broken placeholders', () => {
    refusal(draft({ body: 'Hello {{name}}, booking {{1}} is set.', variables: ['a'], examples: ['b'] }), /not a value/);
    refusal(draft({ body: 'Hello {{1}, thanks.', variables: [], examples: [] }), /brace/);
  });

  it('wants a name and an example for every value', () => {
    refusal(draft({ variables: ['first name'] }), /2 values/);
    refusal(draft({ examples: ['Maria', ''] }), /example for \{\{2\}\}/);
    refusal(draft({ variables: ['', 'booking reference'] }), /Name value \{\{1\}\}/);
  });

  it('refuses an unknown category, an empty body and an overlong one', () => {
    refusal(draft({ category: 'AUTHENTICATION' }), /Utility/);
    refusal(draft({ body: '   ' }), /Write the message/);
    refusal(draft({ body: `Hello ${'a'.repeat(1030)} there.`, variables: [], examples: [] }), /1024/);
  });

  it('keeps values out of the footer', () => {
    refusal(draft({ footer: 'Ref {{1}}' }), /footer/);
  });
});

describe('checking the registry against Meta', () => {
  const meta = (overrides: Partial<MetaTemplate> & { name: string }): MetaTemplate => ({
    language: 'en',
    status: 'APPROVED',
    category: 'UTILITY',
    rejectedReason: null,
    bodyText: 'Hello {{1}}, your booking {{2}} is confirmed.',
    footerText: null,
    quickReplies: 0,
    ...overrides
  });
  const row = (overrides: Record<string, unknown> & { internal_key: string }) => ({
    meta_template_name: overrides.internal_key,
    language: 'en',
    status: 'pending',
    category: 'UTILITY',
    variables: ['first name', 'booking reference'],
    body_text: 'Hello {{1}}, your booking {{2}} is confirmed.',
    quick_replies: null,
    ...overrides
  });

  it('approves a row whose message matches, on the same name and language only', () => {
    const { templates, changes } = matchRegistryWithMeta(
      [row({ internal_key: 'gf_booking_ok' }), row({ internal_key: 'gf_other_language' })],
      [
        meta({ name: 'gf_booking_ok', rejectedReason: 'NONE' }),
        // Same name, other language: says nothing about the English row.
        meta({ name: 'gf_other_language', language: 'sw', status: 'REJECTED' })
      ]
    );
    assert.deepEqual(changes, [{ internal_key: 'gf_booking_ok', status: 'approved', category: 'UTILITY' }]);
    assert.equal(templates[0].live.rejected_reason, null);
    assert.equal(templates[0].live.mismatch, null);
    assert.equal(templates[1].live.found, false);
    assert.equal(templates[1].status, 'pending', 'a row Meta does not list keeps its status');
  });

  it('accepts the copy the app stores, with the footer after the body', () => {
    const { changes } = matchRegistryWithMeta(
      [row({ internal_key: 'gf_paid', body_text: 'Hello {{1}}, your booking {{2}} is confirmed.\n\nKey2africa Safaris' })],
      [meta({ name: 'gf_paid', footerText: 'Key2africa Safaris' })]
    );
    assert.equal(changes[0].status, 'approved');
  });

  it("does not approve another app's template that shares the name", () => {
    const { templates, changes } = matchRegistryWithMeta(
      [
        // The 2026-08-28 row: no copy of the message, nothing to compare.
        row({ internal_key: 'inquiry_received', status: 'unknown', variables: [], body_text: null }),
        row({ internal_key: 'payment_request', variables: ['a', 'b', 'c', 'd'], body_text: null }),
        row({ internal_key: 'gf_wording' }),
        row({ internal_key: 'gf_buttons', quick_replies: ['I have paid'] })
      ],
      [
        meta({ name: 'inquiry_received', bodyText: 'New enquiry {{1}} from {{2}} for {{3}}.' }),
        meta({ name: 'payment_request', bodyText: 'Hi {{1}}, pay {{2}} for {{3}} by {{4}} via {{5}}.' }),
        meta({ name: 'gf_wording', bodyText: 'Hi {{1}}, booking {{2}} is on hold.' }),
        meta({ name: 'gf_buttons' })
      ]
    );
    assert.deepEqual(changes, []);
    assert.deepEqual(
      templates.map((t) => t.status),
      ['unknown', 'pending', 'pending', 'pending']
    );
    assert.match(templates[0].live.mismatch ?? '', /no copy/);
    assert.match(templates[1].live.mismatch ?? '', /5 values; the website fills in 4/);
    assert.match(templates[2].live.mismatch ?? '', /wording/);
    assert.match(templates[3].live.mismatch ?? '', /1 reply button/);
  });

  it('applies a pause or rejection whatever the shape, and keeps an approved row on a mismatch', () => {
    const { templates, changes } = matchRegistryWithMeta(
      [
        row({ internal_key: 'gf_paused', status: 'approved' }),
        row({ internal_key: 'booking_confirmed', status: 'approved', body_text: null, variables: ['name', 'ref'] })
      ],
      [
        meta({ name: 'gf_paused', status: 'PAUSED' }),
        meta({ name: 'booking_confirmed', bodyText: 'Booking {{1}} confirmed.' })
      ]
    );
    assert.deepEqual(changes, [{ internal_key: 'gf_paused', status: 'paused', category: 'UTILITY' }]);
    assert.equal(templates[1].status, 'approved');
    assert.match(templates[1].live.mismatch ?? '', /1 value; the website fills in 2/);
  });

  it("matches Makutano Connect's copy, which names its values and does not list buttons", () => {
    const { templates, changes } = matchRegistryWithMeta(
      [
        row({ internal_key: 'gf_connect_named' }),
        row({ internal_key: 'gf_connect_count', variables: ['a', 'b', 'c'] })
      ],
      [
        meta({
          name: 'gf_connect_named',
          bodyText: 'Hello {{first_name}}, your booking {{code}} is confirmed.',
          quickReplies: null,
          valueCount: 2
        }),
        meta({ name: 'gf_connect_count', quickReplies: null, valueCount: 2 })
      ]
    );
    assert.deepEqual(changes, [{ internal_key: 'gf_connect_named', status: 'approved', category: 'UTILITY' }]);
    assert.match(templates[1].live.mismatch ?? '', /2 values; the website fills in 3/);
  });

  it('carries a rejection reason through', () => {
    const { templates } = matchRegistryWithMeta(
      [row({ internal_key: 'gf_payment_request' })],
      [meta({ name: 'gf_payment_request', status: 'REJECTED', rejectedReason: 'INVALID_FORMAT' })]
    );
    assert.equal(templates[0].status, 'rejected');
    assert.equal(templates[0].live.rejected_reason, 'INVALID_FORMAT');
  });

  it('lower-cases statuses and defaults a missing one to pending', () => {
    assert.equal(registryStatus('APPROVED'), 'approved');
    assert.equal(registryStatus(undefined), 'pending');
  });

  it('lists placeholders in order of first use', () => {
    assert.deepEqual(placeholdersIn('a {{1}} b {{2}} c {{1}}'), [1, 2]);
  });
});
