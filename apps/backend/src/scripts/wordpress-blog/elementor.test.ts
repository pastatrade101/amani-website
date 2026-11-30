import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanElementorArticle, excerptFrom, tidyTitle } from './elementor';

const widget = (type: string, inner: string, id = Math.random().toString(36).slice(2, 8)) =>
  `<div class="elementor-element elementor-widget" data-id="${id}" data-element_type="widget" data-widget_type="${type}.default"><div class="elementor-widget-container">${inner}</div></div>`;
const column = (id: string, ...widgets: string[]) => `<div class="elementor-column" data-id="${id}" data-element_type="column">${widgets.join('')}</div>`;
const keep = (href: string) => (href.includes('old.example/serengeti') ? '/destinations/serengeti-national-park' : href.includes('old.example') ? null : href);

test('the article is kept; the banner, author box, tour cards and buttons are not', () => {
  const html =
    column('banner', widget('heading', '<h1>Another article’s title</h1>')) +
    column(
      'article',
      widget('text-editor', '<h2>Why the Serengeti?</h2><p>Herds <strong>move</strong> with the rain.<img src="x.jpg"></p><p>&nbsp;</p>'),
      widget('heading', '<h6>Best months</h6>'),
      widget('text-editor', '<p>See the <a href="https://www.old.example/serengeti-national-park/">park</a>, <a href="https://www.old.example/gone/">this</a> and <a href="https://maps.example/x">a map</a>.</p><ul><li>June</li><li> </li><li>July</li></ul>'),
      widget('button', '<a href="/quote">Request Free Quote</a>')
    ) +
    column('author', widget('heading', '<h2>About the author</h2>'), widget('heading', '<h3>Amani Mahewa</h3>'), widget('text-editor', '<p>Contact us. We are always here to help</p>')) +
    column('cards', widget('heading', '<h6>Migration safari</h6>'), widget('heading', '<h6>Starting From</h6>'), widget('heading', '<h6>$1,650</h6>'));
  const result = cleanElementorArticle(html, 'Why the Serengeti?', keep);
  assert.equal(
    result.html,
    [
      '<p>Herds <strong>move</strong> with the rain.</p>',
      '<h2>Best months</h2>',
      '<p>See the <a href="/destinations/serengeti-national-park">park</a>, this and <a href="https://maps.example/x">a map</a>.</p>',
      '<ul><li>June</li><li>July</li></ul>'
    ].join('\n')
  );
  assert.equal(result.headings, 1);
  assert.ok(result.dropped.includes('banner: Another article’s title'));
  assert.ok(result.dropped.some((line) => line.startsWith('repeated title')));
});

test('an h3 block right under an h2 block keeps the outline; a styled h3 elsewhere is a section', () => {
  const html = column(
    'a',
    widget('text-editor', '<p>Intro.</p>'),
    widget('heading', '<h2>Travel tips</h2>'),
    widget('heading', '<h3>Start early</h3>'),
    widget('text-editor', '<p>Fewer people.</p>'),
    widget('heading', '<h3>What to pack</h3>'),
    widget('text-editor', '<p>A rain jacket.</p>'),
    widget('heading', '<h2>Food</h2>'),
    widget('text-editor', '<p>Lunch.</p>'),
    widget('heading', '<h3>Prices</h3>'),
    widget('text-editor', '<p>Ask us.</p>')
  );
  const { html: out } = cleanElementorArticle(html, 'Materuni', keep);
  assert.match(out, /<h2>Travel tips<\/h2>\n<h3>Start early<\/h3>\n<p>Fewer people.<\/p>\n<h3>What to pack<\/h3>/);
  assert.match(out, /<h2>Food<\/h2>\n<p>Lunch.<\/p>\n<h2>Prices<\/h2>/);
});

test('FAQ accordions become questions and answers; empty sections and forms go', () => {
  const faq = `<div class="eael-adv-accordion"><div class="eael-accordion-list"><div class="eael-accordion-tab-title"><span>When is best?</span></div><div class="eael-accordion-content"><p>July.</p></div></div><div class="eael-accordion-list"><div class="eael-accordion-tab-title">Empty?</div><div class="eael-accordion-content"> </div></div></div>`;
  const html = column(
    'a',
    widget('text-editor', '<p>Intro.</p>'),
    widget('heading', '<h2>Nothing here</h2>'),
    widget('heading', '<h2>Frequently asked questions</h2>'),
    widget('eael-adv-accordion', faq),
    widget('form', '<form><input name="x"><textarea>hi</textarea></form>')
  );
  const result = cleanElementorArticle(html, 'x', keep);
  assert.equal(result.html, '<p>Intro.</p>\n<h2>Frequently asked questions</h2>\n<h3>When is best?</h3>\n<p>July.</p>');
  assert.ok(result.dropped.includes('empty section: Nothing here'));
});

test('a long article in the same column as a page block keeps its text', () => {
  const long = 'Words '.repeat(80);
  const html = column('one', widget('text-editor', `<p>${long}</p>`), widget('heading', '<h2>Discover more</h2>'), widget('heading', '<h3>kilimanjaro trek</h3>'));
  assert.equal(cleanElementorArticle(html, 'x', keep).html, `<p>${long.trim()}</p>`);
});

test('titles and excerpts read cleanly', () => {
  assert.equal(tidyTitle(' mount Kilimanjaro tour package '), 'Mount Kilimanjaro tour package');
  assert.equal(tidyTitle('🧭 The Heartbeat of Africa &#8211; Why Serengeti'), 'The Heartbeat of Africa – Why Serengeti');
  assert.equal(excerptFrom('<p>Short one.</p><p>Second.</p>'), 'Short one.');
  const long = `<p>${'Tanzania has parks, '.repeat(15)}and more.</p>`;
  const excerpt = excerptFrom(long);
  assert.ok(excerpt.length <= 201 && excerpt.endsWith('…'), excerpt);
});

test('an article written with h3 sections gets h2 sections', () => {
  const html = column('a', widget('text-editor', '<p>Intro.</p><h3>Why go</h3><p>Wildlife.</p><h4>Detail</h4><p>More.</p><h3>When</h3><p>July.</p>'));
  assert.equal(cleanElementorArticle(html, 'x', keep).html, '<p>Intro.</p>\n<h2>Why go</h2>\n<p>Wildlife.</p>\n<h3>Detail</h3>\n<p>More.</p>\n<h2>When</h2>\n<p>July.</p>');
});

test('a flat copy of an old page ends where the page blocks start; headings start with a capital', () => {
  const html = '<h3>why go</h3><p>Coffee and waterfalls.</p><ul><li>From $70 per person.</li></ul><p><img src="a.jpg"><br><a role="button">Request Free Quote</a><br>LOCATED IN TANZANIA</p><p>Contact us.</p>';
  const result = cleanElementorArticle(html, 'Materuni', keep);
  assert.equal(result.html, '<h2>Why go</h2>\n<p>Coffee and waterfalls.</p>\n<ul><li>From $70 per person.</li></ul>');
  assert.equal(result.image, null); // a relative src is not a usable photo
});

test('emoji icons leave headings, text and titles; section titles from the post-grid plugin are headings', () => {
  const sectionTitle = (text: string) =>
    widget('tpg-section-title', `<div class="tpg-header-wrapper"><span class="tpg-widget-heading-line"></span><h2 class="tpg-widget-heading"><span>${text}</span></h2></div>`);
  const html = column(
    'article',
    widget('text-editor', '<p>✨ Herds move with the rain ©.</p><h3>🐘 Meet the Maasai</h3><p>Villages near the park.</p>'),
    sectionTitle('🏞️ Popular Safari Routes'),
    widget('text-editor', '<h5>1️⃣ Three days</h5><p>Fly in.</p><h5>Seven days</h5><p>Drive.</p><p>🌿</p>')
  );
  assert.equal(
    cleanElementorArticle(html, 'Serengeti', keep).html,
    [
      '<p>Herds move with the rain ©.</p>',
      '<h2>Meet the Maasai</h2>',
      '<p>Villages near the park.</p>',
      '<h2>Popular Safari Routes</h2>',
      '<h3>1 Three days</h3>',
      '<p>Fly in.</p>',
      '<h3>Seven days</h3>',
      '<p>Drive.</p>'
    ].join('\n')
  );
  assert.equal(tidyTitle('🧭 The Heartbeat of Africa – Why Serengeti is So Special\u200b&nbsp;'), 'The Heartbeat of Africa – Why Serengeti is So Special');
});

test('headings never go deeper than h3, the editor’s smallest', () => {
  const html = column('article', widget('text-editor', '<h2>Routes</h2><p>a</p><h3>North</h3><p>b</p><h4>Arusha</h4><p>c</p>'));
  assert.equal(cleanElementorArticle(html, 'x', keep).html, '<h2>Routes</h2>\n<p>a</p>\n<h3>North</h3>\n<p>b</p>\n<h3>Arusha</h3>\n<p>c</p>');
});
