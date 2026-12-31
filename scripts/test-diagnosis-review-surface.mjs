import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { createLocalServer } from './serve-local.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const server = await createLocalServer({ port: 0 });
const address = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({
  headless: true,
  ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {})
});
const screenshotDir = process.env.AUDIT_SCREENSHOT_DIR;
if (screenshotDir) await mkdir(screenshotDir, { recursive: true });

const screenshot = (page, name) => screenshotDir && page.screenshot({ path: resolve(screenshotDir, `${name}.png`) });

async function firstScreen(link) {
  assert.ok(await link.evaluate(node => {
    const rect = node.getBoundingClientRect();
    const nav = document.querySelector('.primary-nav');
    const bottom = getComputedStyle(nav).position === 'fixed' ? nav.getBoundingClientRect().top : innerHeight;
    return rect.top >= 0 && rect.bottom <= bottom && node.contains(document.elementFromPoint(rect.left + 10, rect.top + 10));
  }), 'the diagnosis recovery action fits on the first review screen');
}

try {
  const context = await browser.newContext({ viewport: { width: 390, height: 667 }, serviceWorkers: 'block' });
  await context.route('https://**/*', route => route.abort());
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date('2027-01-14T02:00:00Z'));
  await page.goto(`${address}/#/courses`);
  await page.locator('[data-daily-diagnose]').click();
  const modal = page.locator('.daily-dialog[open]');
  await modal.locator('[name="year"]').selectOption('4');
  await modal.getByRole('button', { name: '開始抽查' }).click();
  for (const grade of ['remembered', 'again', 'again', 'again']) {
    await modal.getByRole('button', { name: '查看答案' }).click();
    await modal.locator(`[data-daily-grade="${grade}"]`).click();
  }
  await modal.getByRole('heading', { name: '程度檢查小結' }).waitFor();
  await page.keyboard.press('Escape');

  await page.locator('[data-view="review"]').click();
  const link = page.locator('#review-diagnosis-recovery');
  await link.waitFor();
  assert.match(await link.innerText(), /程度檢查錯題\s+3 項待重練/);
  assert.match(await page.locator('[data-review-filter="incorrect"]').innerText(), /本卡組答錯.*0/s);
  assert.equal(await page.locator('.card-front h2').textContent(), 'わたし');
  assert.equal(await page.locator('#card-jump').isEnabled(), true);
  await firstScreen(link);
  await screenshot(page, 'review-diagnosis-recovery-390');
  await page.setViewportSize({ width: 1280, height: 800 });
  await firstScreen(link);
  await screenshot(page, 'review-diagnosis-recovery-1280');
  await page.setViewportSize({ width: 390, height: 667 });

  await link.click();
  await page.waitForURL('**/#/courses?daily=diagnosis-recovery');
  await modal.getByRole('button', { name: '查看答案' }).waitFor();
  await page.keyboard.press('Escape');
  await page.waitForURL('**/#/review');
  await page.waitForFunction(() => document.activeElement.id === 'review-diagnosis-recovery');
  assert.match(await link.innerText(), /繼續重練/);

  await page.locator('#review-view [data-sub-view="remedial"]').click();
  const remedial = page.locator('.remedial-recovery-list');
  await remedial.waitFor();
  assert.equal(await remedial.locator('li').count(), 3);
  assert.equal(await remedial.getByRole('link').count(), 1);
  for (const row of await remedial.locator('li').all()) {
    assert.ok((await row.locator('b').innerText()).length > 0);
    assert.match(await row.locator('small').innerText(), /第 4 學年.*第 \d+ 課/);
    assert.doesNotMatch(await row.innerText(), /[\p{Script=Hiragana}\p{Script=Katakana}]/u);
  }
  assert.match(await page.locator('.remedial-start').innerText(), /五題補弱錯題 0 題/);
  await screenshot(page, 'remedial-diagnosis-recovery-390');
  await page.locator('#start-quick').click();
  await page.locator('#question-prompt').waitFor();
  assert.equal(await page.locator('[data-remedial-recovery]').count(), 0);

  await page.goto(`${address}/#/lesson/y4-intermediate-1-l05/exercises`);
  await page.locator('#start-lesson-exercises').click();
  await page.locator('#question-prompt').waitFor();
  assert.match(await page.locator('.remedial-card').innerText(), /中級 I.*第 5 課/);
  assert.equal(await page.locator('[data-remedial-recovery]').count(), 0);
  await screenshot(page, 'remedial-lesson-no-recovery-390');
  for (let index = 0; index < 5; index++) {
    await page.locator('#reveal-remedial-options').click();
    await page.locator('[data-answer]').first().click();
    await page.locator('#next-question').click();
  }
  await page.locator('.remedial-result').waitFor();
  assert.equal(await page.locator('[data-remedial-recovery]').count(), 0, 'the completed lesson drill still excludes unrelated diagnosis recovery');

  await page.locator('[data-view="review"]').click();
  await link.click();
  for (let index = 0; index < 3; index++) {
    await modal.getByRole('button', { name: '查看答案' }).click();
    await modal.locator('[data-daily-grade="remembered"]').click();
  }
  await modal.getByRole('button', { name: '返回溫習' }).click();
  await page.waitForURL('**/#/review');
  await page.waitForFunction(() => document.activeElement.matches('#review-view [data-sub-view="review"]'));
  assert.equal(await link.count(), 0, 'completing the recovery hides the immediate action');
  await context.close();
  console.log('A real three-miss diagnosis is actionable on mobile and desktop review and stays out of active remedial drills.');
} finally {
  await browser.close();
  server.close();
}
