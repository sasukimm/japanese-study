import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { contrastStorageKey, readContrastTransferQueue } from '../src/discover-review.mjs';
import { exportStudyBackup, parseStudyBackup } from '../src/study-backup.mjs';
import { createLocalServer } from './serve-local.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch();
const server = await createLocalServer({ port: 0 });
const root = `http://127.0.0.1:${server.address().port}`;
const context = await browser.newContext({ viewport: { width: 320, height: 568 } });
await context.route('https://**/*', route => route.abort());
const page = await context.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.setDefaultTimeout(12000);
const date = new Date('2027-01-15T01:00:00Z');
await page.clock.setFixedTime(date);
const trail = page.locator('[data-discover-dialog][open]');
const contrastKey = contrastStorageKey(null);
const read = () => page.evaluate(key => localStorage.getItem(key), contrastKey);

try {
  await page.goto(root + '/#/courses?trail=tara&question=y4-l11-g002');
  await trail.locator('[data-trail-reveal]').click();
  await trail.locator('[data-trail-choice="1"]').click();
  await trail.locator('[data-trail-next]').click();
  await trail.locator('[data-trail-transfer]').click();
  await trail.getByText(/手作市集快開門/u).waitFor();
  assert.doesNotMatch(await trail.innerText(), /咖啡店|圖書館/u);
  const written = 'この紙を貼ったら？';
  await trail.locator('[data-trail-draft]').fill(written);
  await trail.locator('[data-trail-model]').click();
  await trail.getByText(written, { exact: true }).waitFor();
  const rating = id => trail.locator(`[data-trail-rate="${id}"]`);
  assert.equal(await rating('done').isDisabled(), true);
  assert.equal(await rating('refine').isDisabled(), true);
  await trail.locator('[data-trail-check="1"]').check();
  assert.equal(await rating('refine').isEnabled(), true);
  await rating('refine').click();
  await trail.getByText(/已安排另一個情境重練/u).waitFor();
  assert.equal(await page.evaluate(text => [...Object.values(localStorage), ...Object.values(sessionStorage)]
    .some(value => value.includes(text)), written), false, 'written response stays in the current page');
  await page.reload();
  await trail.getByText(/已安排另一個情境重練/u).waitFor();
  await trail.locator('[data-trail-transfer-next]').click();
  await trail.getByText(/你在單車店/u).waitFor();
  await trail.locator('[data-trail-model-missing]').click();
  assert.equal(await trail.locator('[data-trail-check="0"]').isDisabled(), true);
  assert.equal(await rating('done').isDisabled(), true);
  await rating('again').click();
  await trail.getByText(/說不出或意思未到.*已安排另一個情境重練/u).waitFor();

  const pending = await read();
  const values = JSON.parse(pending);
  assert.deepEqual(values.tara, { 'transfer-proposal-2': '2027-01-16', 'transfer-condition-2': '2027-01-16' });
  assert.deepEqual(values.activity['2027-01-15'].tara, ['y4-l11-g002']);
  const storage = { length: 1, key: index => index === 0 ? contrastKey : null,
    getItem: key => key === contrastKey ? pending : null };
  const options = { getStorage: () => storage };
  const queue = readContrastTransferQueue(null, options);
  assert.deepEqual(queue.map(row => row.label), ['たら · 提議', 'たら · 假設']);
  assert.deepEqual(readContrastTransferQueue('other-account', options), []);
  assert.deepEqual(parseStudyBackup(exportStudyBackup(storage, null, date), null).records.contrast, values);

  await page.keyboard.press('Escape');
  const followUp = page.locator(`[data-trail-due] [href="${queue[0].href}"]`);
  await followUp.click();
  await trail.getByText(/你和表弟在碼頭/u).waitFor();
  assert.equal(await trail.getByText(/たら · 提議/u).count(), 0);
  await trail.locator('[data-trail-model]').click();
  await trail.getByText(/たら · 提議/u).waitFor();
  await trail.locator('[data-trail-check="0"]').check();
  await trail.locator('[data-trail-check="1"]').check();
  await trail.locator('[data-trail-check="2"]').check();
  assert.equal(await rating('done').isEnabled(), true);
  await rating('done').press('Enter');
  await trail.getByRole('status').getByText('自評做到').waitFor();
  assert.ok(await trail.evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth + 1));
  assert.deepEqual(JSON.parse(await read()).tara, { 'transfer-condition-2': '2027-01-16' });
  await page.keyboard.press('Escape');
  await page.waitForURL(url => url.hash === '#/courses?trail=tara&question=y4-l11-g002');
  assert.deepEqual(errors, []);
  console.log('Tara production check, distinct follow-up, reviewed state, privacy and v3 backup passed.');
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
