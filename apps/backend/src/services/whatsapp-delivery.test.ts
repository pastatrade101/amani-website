import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deliveryPatch } from './whatsapp-delivery';

/**
 * One set of rules for what a delivery report does to a stored message, used
 * by both the direct-from-Meta path and the Makutano Connect path.
 */

const at = new Date('2026-12-07T10:00:00.000Z');

describe('deliveryPatch', () => {
  it('moves a message forward and stamps the matching column', () => {
    const patch = deliveryPatch('accepted', 'delivered', at);
    assert.equal(patch?.status, 'delivered');
    assert.equal(patch?.delivered_at, at.toISOString());
    assert.equal('error_code' in (patch ?? {}), false);
  });

  it('never moves a message backwards', () => {
    assert.equal(deliveryPatch('read', 'sent', at), null);
    assert.equal(deliveryPatch('delivered', 'sent', at), null);
  });

  it('applies the same status again (a harmless re-stamp)', () => {
    assert.equal(deliveryPatch('delivered', 'delivered', at)?.status, 'delivered');
  });

  it('always applies a failure, with its reason, even after a happier status', () => {
    const patch = deliveryPatch('read', 'failed', at, { code: '131047', message: 'Re-engagement message' });
    assert.equal(patch?.status, 'failed');
    assert.equal(patch?.failed_at, at.toISOString());
    assert.equal(patch?.error_code, '131047');
    assert.equal(patch?.error_message, 'Re-engagement message');
  });

  it('ignores a status it does not know rather than writing it', () => {
    assert.equal(deliveryPatch('accepted', 'deleted', at), null);
  });

  it('stamps now when the report carries an unreadable time', () => {
    const patch = deliveryPatch('accepted', 'sent', new Date('nonsense'));
    assert.ok(typeof patch?.sent_at === 'string' && !Number.isNaN(Date.parse(String(patch?.sent_at))));
  });
});
