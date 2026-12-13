import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isTrustedSsrRead } from './ssr-read';

const KEY = 'k'.repeat(40);
const req = (method: string, sent?: string) => ({ method, get: (name: string) => (name === 'x-ssr-key' ? sent : undefined) });

describe('trusted SSR reads', () => {
  it('accepts a GET or HEAD carrying the shared key', () => {
    assert.equal(isTrustedSsrRead(req('GET', KEY), KEY), true);
    assert.equal(isTrustedSsrRead(req('HEAD', KEY), KEY), true);
  });
  it('refuses writes, wrong or missing keys, and an unset key', () => {
    assert.equal(isTrustedSsrRead(req('POST', KEY), KEY), false);
    assert.equal(isTrustedSsrRead(req('GET', 'x'.repeat(40)), KEY), false);
    assert.equal(isTrustedSsrRead(req('GET', 'short'), KEY), false);
    assert.equal(isTrustedSsrRead(req('GET'), KEY), false);
    assert.equal(isTrustedSsrRead(req('GET', ''), ''), false);
  });
});
