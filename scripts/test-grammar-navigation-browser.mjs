import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { lessonKey, materialUrl } from '../src/course-catalog.mjs';
import { courseGrammarLinksHtml, courseGrammarNoteHtml } from '../src/grammar-study-links.mjs';
import { createLocalServer } from './serve-local.mjs';

const manifest = JSON.parse(await readFile(new URL('../data/manifest.json', import.meta.url)));
const records = (await Promise.all(manifest.lessons.map(async lesson => {
  const items = JSON.parse(await readFile(new URL(`../${lesson.grammar.slice(2)}`, import.meta.url)));
  return items.map(item => ({ ...item, type: 'grammar', lessonKey: lessonKey(lesson) }));
}))).flat();
const destinations = new Set(records.map(materialUrl));
for (const item of records) {
  const notes = Array.isArray(item.notes) ? item.notes : [item.notes];
  const links = courseGrammarLinksHtml(item) + notes.filter(note => typeof note === 'string')
    .map(note => courseGrammarNoteHtml(item, note)).join('');
  for (const [, href] of links.matchAll(/href="(#\/lesson\/[^\"]+)"/g)) {
    assert.ok(destinations.has(href), `${item.id} links to missing ${href}`);
  }
}

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const screenshots = process.env.AUDIT_SCREENSHOT_DIR;
const browser = await chromium.launch();
const server = await createLocalServer({ port: 0 });
const origin = `http://127.0.0.1:${server.address().port}`;
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
await context.route('https://**/*', route => route.abort());
const page = await context.newPage();
page.setDefaultTimeout(12000);
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const anchorId = 'source-y4-l9-g006';
const grammarRoute = '#/lesson/y4-intermediate-1-l09/grammar?item=y4-l9-g006';
const waitFocus = selector => page.waitForFunction(selector => document.activeElement.matches(selector), selector);
const waitScroll = scroll => page.waitForFunction(y => Math.abs(scrollY - y) <= 2, scroll);
const waitRoute = hash => page.waitForURL(url => url.hash === hash);
const snapshot = async name => {
  if (!screenshots) return;
  await mkdir(screenshots, { recursive: true });
  await page.screenshot({ path: join(screenshots, name) });
};

async function waitAnchored() {
  await waitFocus(`#${anchorId}`);
  await page.waitForFunction(id => {
    const card = document.getElementById(id);
    const tools = document.querySelector('.jpy5-grammar-tools');
    const stick = getComputedStyle(tools).position === 'sticky' ? Math.max(0, tools.getBoundingClientRect().bottom) : 0;
    const title = card.querySelector('h2');
    const active = document.querySelector(`.jpy5-dir-link[href="#${id}"][aria-current="location"]`);
    return card.getBoundingClientRect().top >= stick && card.getBoundingClientRect().top <= stick + 25
      && title.getBoundingClientRect().bottom < innerHeight / 2 && Boolean(active);
  }, anchorId);
}

async function followAndReturn(link, target) {
  await link.evaluate(node => {
    node.scrollIntoView({ block: 'center', behavior: 'instant' });
    node.addEventListener('click', () => {
      window.grammarClickPosition = { scroll: scrollY, top: node.getBoundingClientRect().top };
    }, { once: true });
  });
  const href = await link.getAttribute('href');
  await link.focus();
  await page.keyboard.press('Enter');
  await waitRoute(href);
  const start = await page.evaluate(() => window.grammarClickPosition);
  assert.ok(start.scroll > 0);
  await waitFocus(target);
  await page.goBack();
  await link.waitFor();
  await page.waitForFunction(href => document.activeElement.getAttribute('href') === href, href);
  await page.waitForFunction(top => Math.abs(document.activeElement.getBoundingClientRect().top - top) <= 3, start.top);
}

try {
  await page.goto(origin + '/#/library');
  const search = page.locator('#search-input');
  await search.fill('たら');
  await search.blur();
  const year = page.locator('[data-library-filter="years"]');
  await year.locator('.filter-trigger').click();
  await year.locator('input[value="4"]').check();
  await search.click();
  await search.blur();
  const result = page.locator('[data-library-source="y4-l9-g006"]');
  await result.click();
  await waitRoute(grammarRoute);
  await waitAnchored();
  await snapshot('grammar-direct-390.png');
  await page.goBack();
  await waitFocus('[data-library-source="y4-l9-g006"]');
  assert.equal(await search.inputValue(), 'たら');
  await page.goForward();
  await waitRoute(grammarRoute);

  for (const [width, height] of [[390, 844], [820, 1180], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await page.goto(`${origin}/?viewport=${width}${grammarRoute}`);
    await waitAnchored();
    const top = await page.locator(`#${anchorId} h2`).evaluate(title => Math.round(title.getBoundingClientRect().top));
    console.log(`${width}x${height}: targeted heading at ${top}px, directory selects 06`);
    await snapshot(`grammar-anchor-${width}.png`);
  }

  await page.setViewportSize({ width: 820, height: 1180 });
  await waitAnchored();
  await page.setViewportSize({ width: 390, height: 844 });
  await waitAnchored();
  const directory = page.locator('.jpy5-toc-sheet');
  await page.getByRole('button', { name: '目錄', exact: true }).click();
  await directory.locator(`[href="#${anchorId}"][aria-current="location"]`).waitFor();
  await directory.locator('[href="#source-y4-l9-g005"]').focus();
  await page.keyboard.press('Enter');
  await waitFocus('#source-y4-l9-g005');
  await directory.waitFor({ state: 'hidden' });

  const source = page.locator(`#${anchorId}`);
  assert.match(await source.textContent(), /10時になったら、出かけましょう。/);
  assert.match(await source.textContent(), /ボタンを押せば、窓が開きます。/);
  await followAndReturn(source.getByRole('link', { name: /第 25 課 · ～たら（事情發生後）/ }), '#source-y2-l25-g002');
  await followAndReturn(source.getByRole('link', { name: /第 35 課 · ～ば（條件）/ }), '#source-y2-l35-g002');

  await page.goto(origin + '/#/lesson/y3-beginner-2-l47/grammar?item=y3-l47-g002');
  const inference = page.locator('#source-y3-l47-g002');
  await followAndReturn(inference.getByRole('link', { name: /第 43 課 · ～そうです（樣態）/ }), '#source-y3-l43-g001');
  await page.goto(origin + '/#/lesson/y1-beginner-1-l10/grammar?item=y1-l10-g004');
  await followAndReturn(page.locator('#source-y1-l10-g004').getByRole('link', { name: /第 6 課 · 場所＋で/ }), '#source-y1-l06-g005');

  await page.goto(origin + '/#/lesson/y3-beginner-2-l43/grammar?item=y3-l43-g001');
  const trail = page.locator('#source-y3-l43-g001 [data-lesson-grammar-trail][href*="trail=sou"]');
  await trail.evaluate(node => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const trailScroll = await page.evaluate(() => scrollY);
  await trail.focus();
  await page.keyboard.press('Enter');
  await waitRoute('#/courses?trail=sou&question=y3-l43-g001');
  const dialog = page.locator('[data-discover-dialog]');
  await dialog.getByRole('heading', { name: /看見還是聽說/ }).waitFor();
  assert.match(await dialog.textContent(), /蠟燭的火焰在搖晃/u);
  assert.match(await dialog.textContent(), /第 1／1 題/);
  await snapshot('grammar-sou-trail-390.png');
  await page.goBack();
  await waitFocus('#source-y3-l43-g001 [data-lesson-grammar-trail][href*="trail=sou"]');
  await waitScroll(trailScroll);
  await page.goForward();
  await dialog.waitFor();
  await page.keyboard.press('Escape');
  await waitFocus('#source-y3-l43-g001 [data-lesson-grammar-trail][href*="trail=sou"]');
  await waitScroll(trailScroll);
  assert.deepEqual(errors, []);
  console.log('Grammar deep links, lesson references and trail return navigation verified.');
} finally {
  await browser.close();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}
