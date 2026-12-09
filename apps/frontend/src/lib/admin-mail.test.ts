import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  BLOCKED_FILES,
  errorCode,
  forwardSubject,
  frameDocument,
  isNotSetUp,
  maybeSent,
  presetFor,
  PRESETS,
  replySubject,
  signatureBlock,
  splitQuoted,
  usernameWarning
} from './admin/mail';

describe('mail presets', () => {
  it('starts with DreamHost, on SSL/TLS for both servers', () => {
    const first = PRESETS[0];
    assert.equal(first.key, 'dreamhost');
    assert.deepEqual(
      [first.imap_host, first.imap_port, first.imap_security, first.smtp_host, first.smtp_port, first.smtp_security],
      ['imap.dreamhost.com', 993, 'tls', 'smtp.dreamhost.com', 465, 'tls']
    );
  });

  it('recognises the preset from saved settings, and anything else as custom', () => {
    const dh = { imap_host: 'imap.dreamhost.com', imap_port: 993, imap_security: 'tls', smtp_host: 'smtp.dreamhost.com', smtp_port: 465, smtp_security: 'tls' } as const;
    assert.equal(presetFor(dh), 'dreamhost');
    assert.equal(presetFor({ ...dh, smtp_port: 587, smtp_security: 'starttls' }), 'custom');
    assert.equal(presetFor({ ...dh, imap_host: 'mail.example.com' }), 'custom');
  });
});

describe('username warning', () => {
  it('warns about a display name typed as the username', () => {
    assert.match(usernameWarning('Key2africa Safaris', true) ?? '', /spaces/);
    assert.match(usernameWarning('info', true) ?? '', /full email address/);
    assert.equal(usernameWarning('info@key2africasafaris.com', true), null);
    assert.equal(usernameWarning('info', false), null);
    assert.equal(usernameWarning('', true), null);
  });
});

describe('the message frame', () => {
  it('allows no scripts or connections, and web pictures only when asked', () => {
    const held = frameDocument('<p>Hi</p>', false);
    assert.match(held, /default-src 'none'/);
    assert.match(held, /img-src data:;/);
    assert.doesNotMatch(held, /script-src/);
    assert.match(frameDocument('<p>Hi</p>', true), /img-src data: https: http:;/);
  });
});

describe('text helpers', () => {
  it('folds the quoted part of a reply', () => {
    const r = splitQuoted('Thanks, see you then.\n\nOn Mon, 3 Nov 2026, Anna wrote:\n> Shall we meet?\n> Anna');
    assert.equal(r.body, 'Thanks, see you then.');
    assert.match(r.quoted, /^On Mon/);
    assert.deepEqual(splitQuoted('No quote here'), { body: 'No quote here', quoted: '' });
  });

  it('prefixes subjects once', () => {
    assert.equal(replySubject('Re: Serengeti dates'), 'Re: Serengeti dates');
    assert.equal(replySubject('Serengeti dates'), 'Re: Serengeti dates');
    assert.equal(forwardSubject('Re: Fwd: Serengeti dates'), 'Fwd: Serengeti dates');
  });

  it('puts the signature under a standard delimiter, and nothing without one', () => {
    assert.equal(signatureBlock('Kind regards\nKey2africa'), '\n\n-- \nKind regards\nKey2africa');
    assert.equal(signatureBlock('  '), '');
  });
});

describe('sending and errors', () => {
  it('asks before resending a message that may have gone', () => {
    assert.equal(maybeSent('The connection broke: it may or may not have been delivered, check the Sent folder'), true);
    assert.equal(maybeSent('Mailbox refused the recipient'), false);
    assert.equal(maybeSent(null), false);
  });

  it('refuses programs and scripts as attachments', () => {
    assert.equal(BLOCKED_FILES.test('setup.EXE'), true);
    assert.equal(BLOCKED_FILES.test('itinerary.pdf'), false);
  });

  it('treats a missing mail API (404/503) as "not set up", and reads error codes', () => {
    assert.equal(isNotSetUp({ status: 404 }), true);
    assert.equal(isNotSetUp({ status: 503 }), true);
    assert.equal(isNotSetUp({ status: 500 }), false);
    assert.equal(errorCode({ errors: [{ code: 'open_lead_exists', reference: 'K2A-1' }] }), 'open_lead_exists');
    assert.equal(errorCode({ errors: [] }), null);
  });
});
