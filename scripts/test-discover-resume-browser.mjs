import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createLocalServer } from './serve-local.mjs';
import { contrastStorageKey } from '../src/discover-review.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch();
const server = await createLocalServer({ port: 0 });
const root = `http://127.0.0.1:${server.address().port}`;
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
await context.route('https://**/*', route => route.abort());
await context.addInitScript(() => {
  window.discoveryGrades = 0;
  window.addEventListener('jp-study-daily-trail-grade', () => window.discoveryGrades++);
});
const date = new Date('2027-01-15T01:00:00Z');
const resumeKey = 'jp-study-discovery-resume-v1';
const page = await context.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.setDefaultTimeout(15000);
await page.clock.setFixedTime(date);
const query = page.locator('#discover-query');
const filter = page.locator('#discover-filter');
const dialog = page.locator('[data-discover-dialog][open]');
const waitValue = value => page.waitForFunction(value => document.querySelector('#discover-query')?.value === value, value);
const focus = (attribute, id) => page.waitForFunction(([attribute, id]) =>
  document.activeElement.getAttribute(attribute) === id, [attribute, id]);
const contrastHistory = () => page.evaluate(key => localStorage.getItem(key), contrastStorageKey(null));
const choose = async index => {
  const reveal = dialog.locator('[data-trail-reveal]');
  if (await reveal.isVisible()) await reveal.click();
  await dialog.locator(`[data-trail-choice="${index}"]`).click();
};

try {
  await page.goto(root + '/#/courses');
  await query.fill('たら');
  await filter.selectOption('grammar');
  const card = page.locator('[data-discover-result="y2-l25-g001"]');
  await card.focus();
  await page.reload();
  await waitValue('たら');
  assert.equal(await filter.inputValue(), 'grammar');
  await focus('data-discover-result', 'y2-l25-g001');
  const pointer = await page.evaluate(() => history.state.jpDiscovery);
  assert.deepEqual(Object.keys(pointer).sort(), ['id', 'url']);
  await page.keyboard.press('Enter');
  await page.locator('#source-y2-l25-g001').waitFor();
  await page.reload();
  await page.locator('#source-y2-l25-g001').waitFor();
  await page.goBack();
  await focus('data-discover-result', 'y2-l25-g001');
  assert.equal(await query.inputValue(), 'たら');

  await filter.selectOption('trail');
  await page.locator('[data-discover-result="tara"]').click();
  await choose(0);
  await dialog.getByRole('heading', { name: '再看看句子的線索' }).waitFor();
  const checked = await contrastHistory();
  const saved = JSON.parse(checked);
  assert.ok(saved.tara['y2-l25-g001']);
  await page.reload();
  await dialog.getByRole('heading', { name: '再看看句子的線索' }).waitFor();
  assert.equal(await dialog.locator('[data-trail-choice="0"]').isDisabled(), true);
  assert.equal(await contrastHistory(), checked);
  assert.equal(await page.evaluate(() => window.discoveryGrades), 0);
  await dialog.locator('[data-trail-source="y2-l25-g001"]').press('Enter');
  await page.locator('#source-y2-l25-g001').waitFor();
  await page.reload();
  await page.goBack();
  await focus('data-trail-source', 'y2-l25-g001');
  await dialog.locator('[data-trail-next]').click();
  await dialog.locator('[data-trail-reveal]').click();
  await page.reload();
  await dialog.getByText('第 2／3 題').waitFor();
  assert.equal(await dialog.locator('[data-trail-choice="0"]').isEnabled(), true);
  await choose(0);
  await dialog.locator('[data-trail-next]').click();
  await choose(1);
  await dialog.locator('[data-trail-next]').click();
  await dialog.getByRole('heading', { name: '答對 2／3 題' }).waitFor();
  await dialog.locator('[data-trail-transfer]').click();
  await dialog.locator('[data-trail-model]').click();
  await page.reload();
  await dialog.getByRole('heading', { name: '參考說法' }).waitFor();
  await dialog.locator('[data-trail-summary]').click();
  await dialog.getByRole('heading', { name: '答對 2／3 題' }).waitFor();
  assert.equal(await dialog.locator('[data-outcome="wrong"]').count(), 1);
  await dialog.locator('[data-trail-retry]').click();
  await page.reload();
  await dialog.getByText('第 1／1 題').waitFor();
  assert.equal(await dialog.getByText(/即時重練/).isVisible(), true);
  assert.equal(await dialog.locator('[data-trail-reveal]').isVisible(), true);
  await page.keyboard.press('Escape');
  await focus('data-discover-result', 'tara');
  assert.equal(await query.inputValue(), 'たら');

  const fresh = await context.newPage();
  await fresh.goto(root + '/#/courses');
  assert.equal(await fresh.locator('#discover-query').inputValue(), '');
  await fresh.close();
  await page.locator('.discover-search [data-discover-reset]').click();
  assert.equal(await page.evaluate(key => sessionStorage.getItem(key), resumeKey), null);
  await page.reload();
  await waitValue('');
  assert.ok(JSON.parse(await contrastHistory()).tara['y2-l25-g001'], 'clearing temporary state keeps study records');

  await query.fill('たら');
  await page.clock.setFixedTime(new Date(date.valueOf() + 2 * 60 * 60 * 1000 + 1));
  await page.reload();
  await waitValue('');
  assert.equal(await page.evaluate(key => sessionStorage.getItem(key), resumeKey), null);

  await page.goto(root + '/#/library');
  const libraryQuery = page.locator('#search-input');
  await libraryQuery.fill('たら');
  const related = page.locator('#library-related [data-library-source="tara"]');
  await related.click();
  await page.waitForURL(url => url.hash === '#/courses?trail=tara');
  await dialog.locator('[data-trail-reveal]').waitFor();
  await choose(1);
  await page.reload();
  await dialog.getByRole('heading', { name: '答對了' }).waitFor();
  await page.keyboard.press('Escape');
  await page.waitForURL(url => url.hash === '#/library');
  await focus('data-library-source', 'tara');
  assert.equal(await libraryQuery.inputValue(), 'たら');

  const isolated = await context.newPage();
  // Mount the real module with a controlled, local identity provider so account
  // changes and delayed startup can be exercised without a remote account.
  await isolated.route('**/discovery-scope-test', route => route.fulfill({ contentType: 'text/html', body: `
    <main data-discover></main><script type="module">
    import { createDiscovery } from '/src/discover.mjs';
    let account, ready = false;
    const discovery = createDiscovery({ getAccountId: () => account, isScopeReady: () => ready,
      getLessons: () => [], getRecords: () => ({ items: [], references: [] }) });
    discovery.mountDiscovery(document.querySelector('main'));
    window.changeDiscoveryScope = next => {
      account = next;
      ready = true;
      window.dispatchEvent(new Event('jp-study-account-changed'));
    };
    </script>` }));
  await isolated.goto(root + '/discovery-scope-test#/courses');
  await isolated.waitForFunction(() => window.changeDiscoveryScope);
  await isolated.evaluate(() => window.changeDiscoveryScope('test-account'));
  const privateQuery = isolated.locator('#discover-query');
  await privateQuery.fill('たら');
  await isolated.reload();
  await isolated.waitForFunction(() => window.changeDiscoveryScope);
  assert.equal(await privateQuery.inputValue(), '', 'a settled account is required before reading a saved query');
  await isolated.evaluate(() => window.changeDiscoveryScope('test-account'));
  assert.equal(await privateQuery.inputValue(), 'たら');
  await isolated.evaluate(() => window.changeDiscoveryScope(undefined));
  assert.equal(await privateQuery.inputValue(), '');
  assert.equal(await isolated.evaluate(key => sessionStorage.getItem(key), resumeKey), null);
  await isolated.evaluate(() => window.changeDiscoveryScope('test-account'));
  assert.equal(await privateQuery.inputValue(), '');
  assert.deepEqual(errors, []);
  console.log('Discovery search, recap and missed-round reloads, Back, expiry, reset and account isolation passed.');
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
