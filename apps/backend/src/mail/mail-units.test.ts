import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { describe, it } from 'node:test';
import { missingFolderMessage } from './actions';
import { checkHostName, checkPort, isPrivateAddress, MailHostError, publicHostResolver } from './hosts';
import { baseSubject, bodyParts, forwardSubject, messageKey, replyReferences, replySubject } from './mime';
import { MAIL_PUSH_CAP, planMailPushes, type NewMail } from './push';
import { htmlToText, renderEmailHtml, sanitizeEmailHtml } from './sanitize';
import { mailKeysFrom, MailSecretError, needsReseal, openSecret, sealSecret } from './secrets';

/*
 * The parts of the mail module that need no database: password sealing, the
 * server-name checks that stop the CMS form reaching internal machines, HTML
 * sanitising, the header rules replies and threading rely on, and the shape
 * of "new email" pushes. Ported from Zamunda's test/mail-units.test.ts.
 */

const key = () => randomBytes(32).toString('base64');

describe('mail passwords at rest', () => {
  const keys = mailKeysFrom({ MAIL_SECRET_KEY: key() })!;
  const account = '6f1c2b52-1d1a-4b7e-9b51-1b2f7b6c0a01';

  it('seals with AES-256-GCM and opens again; the stored text never contains the password', () => {
    const sealed = sealSecret(keys, account, { password: 'app-pass word 1!' });
    assert.ok(sealed.startsWith('v1.'));
    assert.ok(!sealed.includes('app-pass'));
    assert.equal(sealed.split('.').length, 5);
    assert.deepEqual(openSecret(keys, account, sealed), { password: 'app-pass word 1!' });
    // A fresh IV each time.
    assert.notEqual(sealSecret(keys, account, { password: 'x' }), sealSecret(keys, account, { password: 'x' }));
  });

  it('is bound to its account: a sealed password copied to another account does not open', () => {
    const sealed = sealSecret(keys, account, { password: 'secret' });
    assert.throws(() => openSecret(keys, '00000000-0000-4000-8000-000000000000', sealed), MailSecretError);
  });

  it('refuses tampered text and a wrong key', () => {
    const sealed = sealSecret(keys, account, { password: 'secret' });
    const parts = sealed.split('.');
    const ct = Buffer.from(parts[4]!, 'base64url');
    ct[0] = ct[0]! ^ 1;
    parts[4] = ct.toString('base64url');
    assert.throws(() => openSecret(keys, account, parts.join('.')), MailSecretError);
    const other = mailKeysFrom({ MAIL_SECRET_KEY: key() })!;
    assert.throws(() => openSecret(other, account, sealed), /key this server does not have/);
  });

  it('opens with the previous key after a key change, and says it needs sealing again', () => {
    const oldKey = key();
    const before = mailKeysFrom({ MAIL_SECRET_KEY: oldKey })!;
    const sealed = sealSecret(before, account, { password: 'secret' });
    const after = mailKeysFrom({ MAIL_SECRET_KEY: key(), MAIL_SECRET_KEY_PREVIOUS: oldKey })!;
    assert.equal(openSecret(after, account, sealed).password, 'secret');
    assert.equal(needsReseal(after, sealed), true);
    assert.equal(needsReseal(after, sealSecret(after, account, { password: 'secret' })), false);
  });

  it('has no keys without MAIL_SECRET_KEY', () => {
    assert.equal(mailKeysFrom({}), null);
  });
});

describe('mail server names (SSRF)', () => {
  it('accepts public names and refuses IP literals, private names and odd ports', () => {
    assert.equal(checkHostName(' IMAP.DreamHost.com. '), 'imap.dreamhost.com');
    for (const bad of ['127.0.0.1', '[::1]', '10.0.0.2', 'localhost', 'mail.localhost', 'nas.local', 'db.internal', 'printer.lan', 'nodot', 'a..b', 'mail.example.123']) {
      assert.throws(() => checkHostName(bad), MailHostError, bad);
    }
    assert.equal(checkPort(993), 993);
    assert.equal(checkPort(465), 465);
    assert.equal(checkPort(587), 587);
    assert.equal(checkPort(2525), 2525);
    assert.throws(() => checkPort(22), /not a mail port/);
    assert.throws(() => checkPort(80), MailHostError);
    assert.throws(() => checkPort(70000), MailHostError);
  });

  it('knows private, reserved and mapped addresses', () => {
    for (const a of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '::1', 'fe80::1', 'fd00::1', '::ffff:10.0.0.1', 'not-an-ip']) {
      assert.equal(isPrivateAddress(a), true, a);
    }
    for (const a of ['93.184.216.34', '2606:4700::1', '::ffff:93.184.216.34']) assert.equal(isPrivateAddress(a), false, a);
  });

  it('refuses a name that resolves to any private or internal address', async () => {
    const answer = (addrs: { address: string; family: number }[]) => publicHostResolver(async () => addrs);
    await assert.rejects(answer([{ address: '10.1.2.3', family: 4 }])('mail.example.com'), /private or internal/);
    await assert.rejects(answer([{ address: '169.254.169.254', family: 4 }])('mail.example.com'), /private or internal/);
    await assert.rejects(answer([{ address: '93.184.216.34', family: 4 }, { address: '::1', family: 6 }])('mail.example.com'), /private or internal/);
    await assert.rejects(answer([])('mail.example.com'), /no address/);
    await assert.rejects(
      publicHostResolver(async () => {
        throw new Error('ENOTFOUND');
      })('mail.example.com'),
      /not found/,
    );
    // IPv4 first; the name is kept for the certificate check.
    assert.deepEqual(await answer([{ address: '2606:4700::1', family: 6 }, { address: '93.184.216.34', family: 4 }])('Mail.Example.com'), {
      host: 'mail.example.com',
      address: '93.184.216.34',
      family: 4,
    });
  });
});

describe('email HTML', () => {
  it('drops scripts, event handlers, forms, frames and javascript: links', () => {
    const out = sanitizeEmailHtml(
      '<p onclick="steal()">Hi</p><script>alert(1)</script><iframe src="https://x.test"></iframe><form action="https://x.test"><input name="p"></form>' +
        '<a href="javascript:alert(1)">bad</a><a href="https://example.test/ok">ok</a><object data="x"></object><style>body{}</style><svg onload="x()"></svg>',
    );
    assert.doesNotMatch(out, /script|onclick|iframe|<form|<input|javascript:|<object|<style|<svg|onload/i);
    assert.ok(out.includes('<p>Hi</p>'));
    assert.match(out, /<a href="https:\/\/example.test\/ok" target="_blank" rel="noopener noreferrer nofollow">ok<\/a>/);
  });

  it('parks remote images and strips url() and expression() from styles', () => {
    const stored = sanitizeEmailHtml(
      '<img src="https://tracker.test/p.gif" width="1"><div style="color:#123456;background:url(https://tracker.test/bg.png);width:expression(alert(1))">x</div>',
    );
    assert.doesNotMatch(stored, /\ssrc="https:/);
    assert.ok(stored.includes('data-zm-src="https://tracker.test/p.gif"'));
    assert.doesNotMatch(stored, /url\(|expression/);
    assert.ok(stored.includes('color:#123456'));

    const off = renderEmailHtml(stored, { remoteImages: false });
    assert.equal(off.remoteImages, 1);
    assert.doesNotMatch(off.html, /\ssrc="https:/);
    const on = renderEmailHtml(stored, { remoteImages: true });
    assert.ok(on.html.includes('src="https://tracker.test/p.gif"'));
  });

  it('fills cid: pictures from stored bytes, and never lets a data: URI script through', () => {
    const stored = sanitizeEmailHtml('<img src="cid:logo@zm"><img src="data:text/html;base64,PHNjcmlwdD4=">');
    assert.ok(stored.includes('data-zm-cid="logo@zm"'));
    const out = renderEmailHtml(stored, { remoteImages: false, inline: new Map([['logo@zm', 'data:image/png;base64,iVBORw0KGgo=']]) });
    assert.ok(out.html.includes('src="data:image/png;base64,iVBORw0KGgo="'));
    assert.ok(!out.html.includes('text/html'));
  });

  it('turns HTML into readable text for snippets, search and quotes', () => {
    assert.equal(htmlToText('<p>Hello&nbsp;there</p><p>Line<br>two &amp; more</p><script>x()</script><style>p{}</style>'), 'Hello there\nLine\ntwo & more');
  });
});

describe('mail headers', () => {
  it('uses the Message-ID as the key, and a stable hash for mail without one', () => {
    const base = {
      from: [{ name: '', address: 'a@example.test' }],
      to: [{ name: '', address: 'b@example.test' }],
      date: new Date('2026-11-01T10:00:00Z'),
      internalDate: null,
      subject: 'Hi',
      size: 100,
    };
    assert.deepEqual(messageKey({ ...base, messageId: 'abc@example.test' }), { key: 'abc@example.test', synthetic: false });
    const a = messageKey({ ...base, messageId: null });
    assert.equal(a.synthetic, true);
    assert.deepEqual(messageKey({ ...base, messageId: null }), a);
    assert.notEqual(messageKey({ ...base, messageId: null, subject: 'Other' }).key, a.key);
  });

  it('builds reply References from the parent chain, keeping the root when cut to 20', () => {
    assert.deepEqual(replyReferences({ rfcMessageId: 'p@x', referencesIds: [], inReplyTo: null }), ['p@x']);
    assert.deepEqual(replyReferences({ rfcMessageId: 'p@x', referencesIds: [], inReplyTo: 'q@x' }), ['q@x', 'p@x']);
    const long = Array.from({ length: 30 }, (_, i) => `m${i}@x`);
    const refs = replyReferences({ rfcMessageId: 'p@x', referencesIds: long, inReplyTo: 'm29@x' });
    assert.equal(refs.length, 20);
    assert.equal(refs[0], 'm0@x');
    assert.equal(refs.at(-1), 'p@x');
  });

  it('prefixes subjects once and strips prefixes only for display', () => {
    assert.equal(replySubject('Safari'), 'Re: Safari');
    assert.equal(replySubject('RE: Safari'), 'RE: Safari');
    assert.equal(forwardSubject('Re: Safari'), 'Fwd: Safari');
    assert.equal(forwardSubject('Fwd: Safari'), 'Fwd: Safari');
    assert.equal(baseSubject('Re: Fwd: AW: Safari'), 'Safari');
  });

  it('tells the text and HTML bodies from attachments', () => {
    const p = (part: string, contentType: string, extra: object = {}) => ({ part, contentType, filename: null, size: 10, contentId: null, disposition: null, ...extra });
    const r = bodyParts([
      p('1', 'text/plain'),
      p('2', 'text/html'),
      p('3', 'application/pdf', { filename: 'quote.pdf', disposition: 'attachment' }),
      p('4', 'image/png', { contentId: 'logo' }),
      p('5', 'text/plain', { filename: 'notes.txt' }),
    ]);
    assert.equal(r.text?.part, '1');
    assert.equal(r.html?.part, '2');
    assert.deepEqual(r.attachments.map((a) => a.part), ['3', '4', '5']);
  });
});

describe('new-email pushes', () => {
  const account = { id: 'acc-1', emailAddress: 'info@key2africasafaris.com' };
  const mail = (n: number): NewMail[] =>
    Array.from({ length: n }, (_, i) => ({ messageId: `m${i}`, threadId: `t${i}`, fromName: i ? `  Guest   ${i} ` : null, fromAddress: `g${i}@example.test`, subject: i === 1 ? '' : `Trip ${i}` }));

  it('sends one push per email up to the cap: the sender and the subject, never the text', () => {
    const plan = planMailPushes(account, mail(MAIL_PUSH_CAP));
    assert.equal(plan.length, MAIL_PUSH_CAP);
    assert.deepEqual(plan[0], {
      push: { topic: 'mail', title: 'g0@example.test', body: 'Trip 0', target: { type: 'mail_thread', id: 't0' }, tag: 'mail-thread-t0' },
      key: 'amani-push-mail-m0',
    });
    assert.equal(plan[1]!.push.title, 'Guest 1');
    assert.equal(plan[1]!.push.body, '(no subject)');
  });

  it('above the cap sends one "N new emails" push that opens the mailbox', () => {
    const plan = planMailPushes(account, mail(MAIL_PUSH_CAP + 2));
    assert.deepEqual(plan, [
      {
        push: { topic: 'mail', title: '7 new emails', body: account.emailAddress, target: { type: 'mail_inbox', id: 'acc-1' }, tag: 'mail-inbox-acc-1' },
        key: 'amani-push-mail-batch-m6-7',
      },
    ]);
  });

  it('sends nothing for no new mail', () => {
    assert.deepEqual(planMailPushes(account, []), []);
  });
});

describe('a missing special folder', () => {
  it('names the folder without an article, for every special use', () => {
    assert.equal(missingFolderMessage('archive'), 'This mailbox has no Archive folder. Create one in webmail, then try again.');
    assert.equal(missingFolderMessage('junk'), 'This mailbox has no Spam (Junk) folder. Create one in webmail, then try again.');
    for (const use of ['inbox', 'sent', 'drafts', 'archive', 'junk', 'trash', 'all', 'flagged'] as const) {
      assert.match(missingFolderMessage(use), /^This mailbox has no [A-Z][\w ()]+ folder\. /, use);
    }
  });
});
