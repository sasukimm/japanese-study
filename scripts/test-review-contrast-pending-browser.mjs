import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createLocalServer } from './serve-local.mjs';
import { contrastStorageKey } from '../src/discover-review.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const server = await createLocalServer({ port: 0 });
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();

try {
  const context = await browser.newContext({ viewport: { width: 390, height: 667 }, serviceWorkers: 'block' });
  await context.route('https://**/*', route => route.abort());
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date('2027-01-15T02:00:00Z'));
  await page.goto(`${origin}/#/courses?trail=tara`);
  const trail = page.locator('[data-discover-dialog][open]');
  for (const answer of [0, 0, 0]) {
    await trail.locator('[data-trail-reveal]').click();
    await trail.locator(`[data-trail-choice="${answer}"]`).click();
    await trail.locator('[data-trail-next]').click();
  }
  await trail.getByText('答對 1／3 題').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('[data-view="review"]').click();
  const banner = page.locator('#review-recovery .review-contrast-pending');
  const next = banner.locator('.review-recovery-link');
  await next.waitFor();
  assert.match(await next.innerText(), /たら.*明日重練 2 題.*先練 1 題/s);
  assert.doesNotMatch(await next.innerText(), /假設|提議|待ちましょう/);
  assert.equal(await banner.locator('details').evaluate(el => el.open), false);
  assert.equal(await banner.locator('.review-contrast-scope').isVisible(), false);
  await next.click();
  await trail.getByText('第 1／1 題').waitFor();
  await page.keyboard.press('Escape');
  await page.waitForURL('**/#/review');
  await page.waitForFunction(() => document.activeElement.matches('.review-contrast-pending .review-recovery-link'));
  await banner.getByText('其他 1 題', { exact: true }).click();
  const scope = banner.locator('.review-contrast-scope');
  await scope.waitFor();
  for (const skill of ['假設', '發現', '提議']) assert.ok((await scope.innerText()).includes(skill));
  await banner.locator('[href$="question=y4-l11-g002"]').click();
  await trail.getByText('第 1／1 題').waitFor();
  await page.keyboard.press('Escape');
  await page.waitForURL('**/#/review');
  await page.waitForFunction(() => document.activeElement.matches('[data-review-trail-link][href$="question=y4-l11-g002"]'));
  await page.evaluate(key => {
    const record = JSON.parse(localStorage.getItem(key));
    record.tara['transfer-proposal-2'] = '2027-01-16';
    localStorage.setItem(key, JSON.stringify(record));
    window.dispatchEvent(new CustomEvent('jp-study-contrast-transfer-changed', { detail: { account: null } }));
  }, contrastStorageKey(null));
  const transferDisclosure = banner.getByText('其他 2 項', { exact: true });
  await transferDisclosure.waitFor();
  if (!await banner.locator('details').evaluate(el => el.open)) await transferDisclosure.click();
  await banner.locator('[href$="transfer=proposal"]').click();
  await trail.locator('[data-trail-draft]').waitFor();
  await page.keyboard.press('Escape');
  await page.waitForURL('**/#/review');
  await page.locator('#review-view [data-sub-view="remedial"]').click();
  await page.locator('#remedial-view .review-contrast-pending').waitFor();
  await page.locator('#start-quick').click();
  await page.locator('#question-prompt').waitFor();
  assert.equal(await page.locator('#remedial-view .review-contrast-pending').count(), 0);
  console.log('Missed recognition, pending transfer, scoped review return, and active drill exclusion passed.');
} finally {
  await browser.close();
  server.close();
}
