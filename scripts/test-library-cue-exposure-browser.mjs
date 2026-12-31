import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dailyStorageKey } from '../src/daily-store.mjs';
import { createLocalServer } from './serve-local.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch();
const server = await createLocalServer({ port: 0 });
const origin = `http://127.0.0.1:${server.address().port}`;
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
await context.route('https://**/*', route => route.abort());
const key = dailyStorageKey(null);
const yesterday = '2027-01-14';
const today = '2027-01-15';
const target = 'y3-l1-v038';
const secondSource = 'y1-l14-v018';
const linkedGrammar = 'y4-l5-g004';
await context.addInitScript(({ key, day, id }) => {
  if (localStorage.getItem(key)) return;
  localStorage.setItem(key, JSON.stringify({ version: 1, session: { id: 25, day, kind: 'diagnosis',
    turns: [{ id, mode: 'produce' }] } }));
}, { key, day: yesterday, id: target });
const page = await context.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.setDefaultTimeout(15000);
const freezeDay = day => page.clock.setFixedTime(new Date(`${day}T02:00:00Z`));
const read = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
const waitCue = id => page.waitForFunction(({ key, day, id }) =>
  JSON.parse(localStorage.getItem(key))?.cueExposure?.[day]?.[id]?.includes('source'), { key, day: today, id });
const daily = page.locator('.daily-dialog[open]');

try {
  await freezeDay(yesterday);
  await page.goto(origin + '/#/courses');
  await page.locator('[data-daily-open]').click();
  await daily.getByRole('button', { name: '查看答案' }).click();
  await daily.locator('[data-daily-grade="again"]').click();
  await daily.getByRole('heading', { name: '程度檢查小結' }).waitFor();
  await page.keyboard.press('Escape');

  await freezeDay(today);
  await page.goto(origin + '/#/library');
  const query = page.locator('#search-input');
  await query.fill('語調');
  const card = page.locator(`[data-item-id="${target}"]`);
  await card.getByRole('heading', { name: 'イントネーション', exact: true }).waitFor();
  await page.waitForFunction(() => !document.querySelector('.result-summary span').textContent.includes('搜尋教材全文中'));
  const summary = card.getByText('查看完整內容', { exact: true });
  await summary.scrollIntoViewIfNeeded();
  await summary.evaluate(node => { node.parentElement.open = true; });
  await card.locator('.study-vocabulary-example').waitFor();
  assert.equal((await read()).cueExposure?.[today]?.[target], undefined, 'search, scroll and restored opening do not register a source cue');
  await summary.press('Enter');
  await card.locator('.study-vocabulary-example').waitFor({ state: 'hidden' });
  assert.equal((await read()).cueExposure?.[today]?.[target], undefined, 'closing a source does not count as opening one');
  await summary.press('Enter');
  await card.locator('.study-vocabulary-example').waitFor();
  await waitCue(target);
  assert.deepEqual((await read()).cueExposure[today][target], ['source']);

  await page.goto(origin + '/#/courses');
  await page.locator('[data-daily-diagnosis-recovery]').click();
  await daily.getByText('同日已接觸 · 作答照常計入練習。').waitFor();
  await daily.locator('#daily-answer').fill('イントネーション');
  await daily.getByRole('button', { name: '查看答案' }).click();
  await daily.locator('[data-daily-grade="remembered"]').click();
  await daily.getByRole('heading', { name: '抽查錯題重練小結' }).waitFor();
  const recovery = (await read()).activity[today];
  assert.equal(recovery.relatedExposure, 1);
  assert.equal(recovery.delayedRemembered, 0);
  assert.deepEqual(recovery.recovered, []);

  await page.keyboard.press('Escape');
  const homeQuery = page.locator('#discover-query');
  await homeQuery.fill('見せてもらった');
  const homeResult = page.locator(`[data-discover-result="${secondSource}"]`);
  await homeResult.waitFor();
  assert.equal((await read()).cueExposure[today][secondSource], undefined);
  await homeResult.press('Enter');
  await page.locator(`#source-${secondSource}`).waitFor();
  await waitCue(secondSource);
  await page.goBack();
  await page.waitForFunction(id => document.activeElement.dataset.discoverResult === id, secondSource);
  assert.equal(await homeQuery.inputValue(), '見せてもらった');
  await page.goto(origin + '/#/library');
  await query.fill('ようとしている');
  const librarySource = page.locator(`[data-library-source="${linkedGrammar}"]`);
  await librarySource.waitFor();
  assert.equal((await read()).cueExposure[today][linkedGrammar], undefined);
  await librarySource.press('Enter');
  await page.locator(`#source-${linkedGrammar}`).waitFor();
  await waitCue(linkedGrammar);
  await page.goBack();
  await page.waitForFunction(id => document.activeElement.dataset.librarySource === id, linkedGrammar);
  assert.equal(await query.inputValue(), 'ようとしている');
  assert.deepEqual(errors, []);
  console.log('Intentional Library expansion and Discovery source links tracked without granting delayed recall credit.');
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
