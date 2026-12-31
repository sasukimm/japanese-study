import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createLocalServer } from './serve-local.mjs';

const playwright = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const engine = process.env.PLAYWRIGHT_ENGINE || 'chromium';
const server = await createLocalServer({ port: 0 });
let browser;

try {
  browser = await playwright[engine].launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 750 } });
  await page.route('https://**/*', route => route.abort());
  await page.goto(`http://127.0.0.1:${server.address().port}/#/review`);
  const next = page.locator('#review-tomorrow');
  await next.getByText('0 項', { exact: true }).waitFor();
  await page.locator('#flashcard h2').first().waitFor();
  const card = await page.locator('#flashcard h2').first().innerText();
  await page.locator('#flashcard').click();
  await page.locator('#mark-incorrect-button').click();
  await next.getByText('今日待重溫').waitFor();
  assert.equal(await next.getAttribute('href'), '#/courses?daily=due');
  await next.getByText('1 項', { exact: true }).waitFor();
  assert.equal(await page.locator('#flashcard h2').first().innerText(), card);
  await page.locator('#mark-correct-button').click();
  await next.getByText('明日起重溫').waitFor();
  assert.equal(await next.getAttribute('href'), '#/courses?daily=next');
  await next.getByText('0 項', { exact: true }).waitFor();
  assert.equal(await page.locator('#flashcard h2').first().innerText(), card);
  console.log(`Live Review due-count updates passed in ${engine}.`);
} finally {
  await browser?.close();
  server.close();
}
