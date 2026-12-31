import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createLocalServer } from './serve-local.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({
  headless: true, ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {})
});
const server = await createLocalServer({ port: 0 });
const base = `http://127.0.0.1:${server.address().port}/`;
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
const errors = [];
await context.route('https://**/*', route => route.abort());
const page = await context.newPage();
page.on('pageerror', error => errors.push(error.message));
page.setDefaultTimeout(15000);

const query = page.locator('#discover-query');
const results = page.locator('[data-discover-list]');
const filter = page.locator('#discover-filter');
const morphologyExamples = [
  ['食べました', 'y1-l06-v001', '食べます'],
  ['行きました', 'y1-l05-v001', '行きます'],
  ['書きませんでした', 'y1-l06-v007', '書きます'],
  ['書いている', 'y1-l06-v007', '書きます'],
  ['食べたい', 'y1-l06-v001', '食べます'],
  ['食べたくない', 'y1-l06-v001', '食べます'],
  ['行ってしまった', 'y1-l05-v001', '行きます'],
  ['行っちゃった', 'y1-l05-v001', '行きます'],
  ['のんじゃわなかった', 'y1-l06-v002', '飲みます'],
  ['見せてもらった', 'y1-l14-v018', '見せます'],
  ['よんでいただきました', 'y1-l06-v006', '読みます']
];
const grammarExamples = [
  ['ようになる', 'y2-l36-g002'], ['ようになった', 'y2-l36-g002'],
  ['ちゃった', 'y3-l4-g003'], ['と言ってた', 'y2-l33-g005'],
  ['ようと思った', 'y2-l31-g003'], ['ようとする', 'y4-l5-g004'], ['ようとしている', 'y4-l5-g004'],
  ['ことにした', 'y3-l3-g002'], ['ことになった', 'y3-l3-g003'], ['と思った', 'y2-l21-g001'], ['と思いました', 'y2-l21-g001']
];

async function checkMorphology() {
  await page.goto(base + '#/courses');
  await page.locator('[data-daily-open]').waitFor();
  await filter.selectOption('vocabulary');
  for (const [term, id, title] of morphologyExamples) {
    await query.fill(term);
    const hit = results.locator(`[data-discover-result="${id}"]`);
    await hit.waitFor();
    assert.ok((await hit.textContent()).includes(title));
    assert.equal(await hit.locator('.discover-match').textContent(), '相符：詞形變化');
  }
  await query.fill('聞いた');
  for (const [id, meaning] of [['y1-l06-v005', '聽'], ['y2-l23-v001', '問[老師]']]) {
    const hit = results.locator(`[data-discover-result="${id}"]`);
    assert.equal(await hit.locator('.discover-result-meaning').textContent(), meaning);
  }
  await filter.selectOption('grammar');
  for (const [term, id] of grammarExamples) {
    await query.fill(term);
    const hit = results.locator(`[data-discover-result="${id}"]`);
    assert.equal(await hit.locator('.discover-match').textContent(), '相符：相關寫法');
  }
  await results.locator('[data-discover-result="y2-l21-g001"]').press('Enter');
  await page.waitForURL('**/#/lesson/y2-beginner-1-l21/grammar?item=y2-l21-g001');
  await page.waitForFunction(() => document.activeElement.id === 'source-y2-l21-g001');
  await page.goBack();
  await page.waitForFunction(() => document.activeElement.dataset.discoverResult === 'y2-l21-g001');
  assert.equal(await query.inputValue(), 'と思いました');
  await filter.selectOption('trail');
  await query.fill('ようとしている');
  await results.locator('[data-discover-result="decide"]').click();
  await page.locator('[data-discover-dialog]').getByRole('heading', { name: '打算、決定，還是正要行動？' }).waitFor();
  await page.keyboard.press('Escape');

  await page.goto(base + '#/library');
  const libraryQuery = page.locator('#search-input');
  const type = page.locator('[data-library-filter="types"]');
  await type.locator('.filter-trigger').click();
  await type.locator('input[value="vocabulary"]').check();
  for (const [term, id, title] of morphologyExamples) {
    await libraryQuery.fill(term);
    const hit = page.locator(`#library-grid [data-item-id="${id}"]`);
    await hit.waitFor();
    assert.ok((await hit.textContent()).includes(title));
    assert.equal(await hit.locator('.library-match').textContent(), '相符：詞形變化');
  }
  await libraryQuery.fill('聞いた');
  await page.locator('#library-grid [data-item-id="y1-l06-v005"]').waitFor();
  await page.locator('#library-grid [data-item-id="y2-l23-v001"]').waitFor();
  await page.locator('#clear-filters').click();
  await type.locator('.filter-trigger').click();
  await type.locator('input[value="grammar"]').check();
  for (const [term, id] of grammarExamples) {
    await libraryQuery.fill(term);
    const hit = page.locator(`#library-grid [data-item-id="${id}"]`);
    assert.equal(await hit.locator('.library-match').textContent(), '相符：相關寫法');
  }
  await page.locator('#clear-filters').click();
  await libraryQuery.fill('ことにした');
  await page.locator('#library-related [href="#/courses?trail=decide"]').waitFor();
  await page.locator('[data-library-source="y3-l3-g002"]').click();
  await page.waitForFunction(() => document.activeElement.id === 'source-y3-l3-g002');
  await page.goBack();
  await page.waitForFunction(() => document.activeElement.dataset.librarySource === 'y3-l3-g002');
  assert.equal(await libraryQuery.inputValue(), 'ことにした');
  await page.goto(base + '#/courses?trail=decide&question=y4-l5-g004');
  const trail = page.locator('[data-discover-dialog]');
  await trail.locator('[data-trail-reveal]').click();
  await trail.getByRole('button', { name: '始めようとした' }).click();
  await trail.getByRole('heading', { name: '答對了' }).waitFor();
  assert.equal(await trail.locator('[data-trail-source]').getAttribute('href'), '#/lesson/y4-intermediate-1-l05/grammar?item=y4-l5-g004');
  await trail.locator('[data-trail-next]').click();
  await trail.getByRole('heading', { name: '答對 1／1 題' }).waitFor();
  await trail.getByText(/正要開始時/u).waitFor();
}

async function checkMorphologyOffline() {
  const offline = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await offline.route('https://**/*', route => route.abort());
  const learner = await offline.newPage();
  try {
    await learner.goto(base + '#/courses');
    await learner.locator('#tools-button').click();
    await learner.locator('#offline-download').click();
    await learner.waitForFunction(() => navigator.serviceWorker.controller
      && document.querySelector('#offline-status').dataset.state === 'ready');
    await offline.setOffline(true);
    await learner.reload();
    await learner.locator('#discover-filter').selectOption('vocabulary');
    await learner.locator('#discover-query').fill('いっちゃった');
    await learner.locator('[data-discover-result="y1-l05-v001"]').waitFor();
    await learner.locator('#discover-filter').selectOption('grammar');
    await learner.locator('#discover-query').fill('と思った');
    await learner.locator('[data-discover-result="y2-l21-g001"]').waitFor();
    await learner.goto(base + '#/library');
    await learner.reload();
    for (const [term, id] of [['書いている', 'y1-l06-v007'], ['たべたくない', 'y1-l06-v001'], ['行ってしまった', 'y1-l05-v001']]) {
      await learner.locator('#search-input').fill(term);
      await learner.locator(`#library-grid [data-library-source="${id}"]`).waitFor();
    }
    await learner.locator('#search-input').fill('と思いました');
    const grammar = learner.locator('#library-grid [data-library-source="y2-l21-g001"]');
    await grammar.click();
    await learner.locator('#source-y2-l21-g001').waitFor();
  } finally {
    await offline.close();
  }
}


try {
  await checkMorphology();
  await checkMorphologyOffline();
  assert.deepEqual(errors, []);
  console.log('Discovery and Library morphology, source links and offline search passed.');
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
