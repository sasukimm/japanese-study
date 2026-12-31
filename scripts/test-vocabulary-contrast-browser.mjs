import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createLocalServer } from './serve-local.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({
  headless: true, ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {})
});
const server = await createLocalServer({ port: 0 });
const base = `http://127.0.0.1:${server.address().port}/`;
const context = await browser.newContext({ viewport:{ width:320, height:650 }, serviceWorkers:'block' });
await context.route('https://**/*', route => route.abort());
const page = await context.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.setDefaultTimeout(10000);

const card = page.locator('[data-vocab-card]');
const supplement = page.locator('.vocab-card-contrast');
const link = supplement.locator('[data-vocabulary-contrast-link]');
const trail = page.locator('[data-discover-dialog]');
const title = trail.locator('#discover-dialog-title');
const records = [
  ['y4-intermediate-1-l07', 'y4-l7-v049', 'せっかく', '特意', /難得的機會/u, /展覧会を見ていきませんか/u],
  ['y3-intermediate-1-l03', 'y3-l3-v036', 'わざわざ', '特意', /特地花工夫/u, /届けてくださって/u],
  ['y3-intermediate-1-l03', 'y3-l3-v050', 'わざわざ～ていただいたのに、……。',
    '特意讓您……，沒想到……。表達辜負了對方的好意而抱歉的心情。', /未能如願/u, /お会いできず、申し訳ありません/u]
];

try {
  for (const [lesson, id, word, gloss, explanation, example] of records) {
    const source = `${base}#/lesson/${lesson}/vocabulary?item=${id}`;
    const y4 = lesson.startsWith('y4');
    const front = card.locator(y4 ? '.jpy5-card-front-main' : '.y13-card-word');
    const meaning = card.locator(y4 ? '.jpy5-card-back-zh' : '.y13-card-meaning');
    await page.goto(source);
    if (!y4) await page.locator('[data-vocab-view="cards"]').click();
    await card.waitFor();
    assert.equal(await front.textContent(), word);
    if (y4) assert.match(await card.locator('[data-card-kicker]').textContent(), /^50 \/ /u);
    assert.equal(await supplement.count(), 0, 'supplement is absent before answering');
    assert.equal(await meaning.isVisible(), false);
    await card.press('Space');
    await supplement.waitFor();
    assert.equal(await meaning.textContent(), gloss);
    assert.match(await supplement.textContent(), explanation);
    assert.match(await supplement.locator('[lang="ja"]').textContent(), example);
    assert.equal(await link.getAttribute('href'), '#/courses?trail=opportunity-effort');
    assert.equal(await card.locator('[data-vocabulary-contrast-link]').count(), 0);
    assert.equal(await link.evaluate(anchor => anchor.closest('button, [role="button"]')), null);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));

    for (const closeWithBack of [false, true]) {
      await link.press('Enter');
      await trail.waitFor();
      assert.match(await title.textContent(), /せっかく.*わざわざ/u);
      if (closeWithBack) await page.goBack();
      else await trail.locator('[data-trail-close]').click();
      await page.waitForURL(source);
      await trail.waitFor({ state:'hidden' });
      await link.waitFor();
      assert.equal(await front.textContent(), word);
      assert.equal(await meaning.textContent(), gloss);
      await page.waitForFunction(item => document.activeElement.dataset.vocabularyContrastLink === item, id);
    }
    await card.press('Space');
    assert.equal(await supplement.count(), 0, 'hiding the answer also hides its supplement');
  }

  for (const [id, searchText, savedExample] of [
    ['y3-l3-v036', 'わざわざ', /重い資料をわざわざ届けてくれて/u],
    ['y3-l3-v050', '', /お会いできず申し訳ありませんでした/u]
  ]) {
    const source = `${base}#/lesson/y3-intermediate-1-l03/vocabulary${searchText ? '' : `?item=${id}`}`;
    await page.goto(source);
    const list = page.locator('[data-vocab-view="list"]');
    await list.click();
    const search = page.locator('[data-vocab-search]');
    if (searchText) await search.fill(searchText);
    const row = page.locator(`#source-${id}`);
    const disclosure = row.locator('details.y13-vocab-more');
    const rowSupplement = disclosure.locator('.vocab-card-contrast');
    const rowLink = rowSupplement.locator('[data-vocabulary-contrast-link]');
    assert.equal(await rowLink.isVisible(), false);
    await disclosure.locator('summary').press('Enter');
    await rowLink.waitFor();
    assert.match(await rowSupplement.textContent(), /せっかく.*わざわざ|わざわざ.*せっかく/su);
    assert.equal(await rowSupplement.locator('[lang="ja"]').count(), 0);
    const originalExample = disclosure.locator('.study-vocabulary-example [lang="ja"]');
    assert.equal(await originalExample.count(), 1);
    assert.match(await originalExample.textContent(), savedExample);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));

    for (const closeWithBack of [false, true]) {
      await rowLink.press('Enter');
      await trail.waitFor();
      assert.match(await title.textContent(), /せっかく.*わざわざ/u);
      if (closeWithBack) await page.goBack();
      else await trail.locator('[data-trail-close]').click();
      await page.waitForURL(source);
      await trail.waitFor({ state:'hidden' });
      await rowLink.waitFor();
      assert.equal(await list.getAttribute('aria-selected'), 'true');
      assert.equal(await card.count(), 0);
      assert.ok(await disclosure.evaluate(details => details.open));
      assert.equal(await page.locator('details.y13-vocab-more[open]').count(), 1);
      assert.equal(await search.inputValue(), searchText);
      await page.waitForFunction(item =>
        document.activeElement.closest(`#source-${item} details[open]`) &&
        document.activeElement.dataset.vocabularyContrastLink === item, id);
    }
  }
  assert.deepEqual(errors, []);
  console.log('Vocabulary contrast browser passed for three cards and two vocabulary list rows, including keyboard, trail close, Back, focus and 320px layout.');
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
