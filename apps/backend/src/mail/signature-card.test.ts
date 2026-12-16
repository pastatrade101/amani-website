import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { composeHtml, SignatureCard, signatureCardText, signatureHtml, whatsappNumber } from './signature-card';

const card = SignatureCard.parse({
  name: 'Amani Mahewa',
  role: 'Managing Director · Key2Africa Safaris',
  logoUrl: 'https://media.example.com/logo.png',
  websiteUrl: 'https://www.key2africasafaris.com',
  whatsappUrl: 'https://wa.me/255743900014',
  reviewsUrl: 'https://www.tripadvisor.com/x',
  planUrl: 'https://www.key2africasafaris.com/plan-my-trip',
  packagesUrl: 'https://www.key2africasafaris.com/tours',
  countries: 'Tanzania • Kenya',
  bannerText: 'Now planning 2027/28 Great Migration Safaris',
  bannerLinkText: 'Ask us',
  bannerUrl: 'https://wa.me/255743900014',
  officeAddress: 'House 01, Miami Road, Sanawari\nArusha 23101, Tanzania',
  directionsUrl: 'https://www.google.com/maps/search/?api=1&query=Sanawari',
  instagramUrl: 'https://www.instagram.com/key2africasafaris/',
  facebookUrl: 'https://www.facebook.com/key2africasafaris/',
});
const ASSETS = 'https://www.key2africasafaris.com';

describe('designed signature', () => {
  it('builds the card with its links, icons and every section', () => {
    const html = signatureHtml(card, ASSETS);
    for (const part of ['Amani Mahewa', 'key2africasafaris.com', 'Chat on WhatsApp', 'Read our reviews', 'START PLANNING', 'Plan a Safari', 'View Packages', 'Tanzania • Kenya', 'Great Migration', 'OUR OFFICE', 'Arusha 23101', 'Get directions', 'CONNECT WITH US'])
      assert.ok(html.includes(part), part);
    assert.ok(html.includes(`${ASSETS}/email/sig-globe.png`));
    assert.ok(html.includes('query=Sanawari'.replace('&', '&amp;')));
    assert.ok(!/<script|<style|class=/i.test(html));
  });
  it('escapes what is typed and leaves out empty sections', () => {
    const html = signatureHtml(SignatureCard.parse({ name: '<b>"Amani"</b>', officeAddress: '' }), ASSETS);
    assert.ok(html.includes('&lt;b&gt;&quot;Amani&quot;&lt;/b&gt;'));
    for (const part of ['START PLANNING', 'OUR OFFICE', 'CONNECT WITH US', '<img']) assert.ok(!html.includes(part), part);
  });
  it('refuses links that are not http(s)', () => {
    assert.equal(SignatureCard.safeParse({ name: 'A', websiteUrl: 'javascript:alert(1)' }).success, false);
    assert.equal(SignatureCard.safeParse({ name: 'A', planUrl: 'https://x.test/"onmouseover=1' }).success, false);
  });
  it('has a short plain-text twin', () => {
    assert.equal(signatureCardText(card), 'Amani Mahewa\nManaging Director · Key2Africa Safaris\nkey2africasafaris.com · WhatsApp +255 743 900 014\nHouse 01, Miami Road, Sanawari, Arusha 23101, Tanzania');
    assert.equal(whatsappNumber('https://wa.me/255743900014?text=hi'), '+255 743 900 014');
  });
  it('puts the card where the composer left the plain signature, with the quote after it', () => {
    const sig = signatureCardText(card);
    const body = `Hello Jane,\n\nThanks.\n\n-- \n${sig}\n\nOn Mon, Jane wrote:\n> hi`;
    const html = composeHtml(body, sig, card, ASSETS);
    assert.ok(html.indexOf('Thanks.') < html.indexOf('START PLANNING'));
    assert.ok(html.indexOf('START PLANNING') < html.indexOf('Jane wrote'));
    assert.ok(!html.includes('-- <br>'));
  });
  it('sends an edited or removed signature as typed', () => {
    const sig = signatureCardText(card);
    assert.ok(!composeHtml(`Hi\n\n-- \n${sig.replace('Amani', 'A.')}`, sig, card, ASSETS).includes('START PLANNING'));
    assert.ok(!composeHtml('Hi there', sig, card, ASSETS).includes('START PLANNING'));
    assert.ok(!composeHtml(`Hi\n\n-- \n${sig}`, sig, null, ASSETS).includes('START PLANNING'));
  });
});
