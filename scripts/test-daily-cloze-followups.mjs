import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { clozeTransfers } from '../src/daily-context-exercises.mjs';
import { clozeFollowups } from '../src/daily-cloze-followups.mjs';
import { dailyStorageKey } from '../src/daily-store.mjs';
import { createLocalServer } from './serve-local.mjs';

assert.equal(Object.keys(clozeTransfers).length, 27);
assert.deepEqual(Object.keys(clozeFollowups).sort(), Object.keys(clozeTransfers).sort());
for (const [id, [ja, ...criteria]] of Object.entries(clozeFollowups)) {
  assert.match(ja, /[\p{Script=Hiragana}\p{Script=Katakana}]/u, id);
  assert.ok(criteria.length >= 2 && criteria.every(criterion => criterion.trim()), id);
}

const id = 'y3-l43-g001';
const key = dailyStorageKey(null);
const now = new Date('2026-12-31T15:00:00Z');
const day = '2026-12-31';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const server = await createLocalServer({port:0});
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await chromium.launch({headless:true, ...(process.env.PLAYWRIGHT_CHANNEL ? {channel:process.env.PLAYWRIGHT_CHANNEL} : {})});
  const context = await browser.newContext({viewport:{width:375,height:780}, serviceWorkers:'block'});
  await context.route('https://**/*', route => route.abort());
  await context.addInitScript(({key, day, id}) => {
    localStorage.setItem(key, JSON.stringify({version:1, session:{id:1, day, kind:'core', turns:[{id,mode:'gap',variant:0}]}}));
  }, {key, day, id});
  const page = await context.newPage();
  await page.clock.setFixedTime(now);
  await page.goto(`${origin}/#/courses`);
  await page.locator('[data-daily-open]').click();
  const dialog = page.locator('.daily-dialog');
  const form = dialog.locator('[data-daily-answer]');
  await form.waitFor();
  assert.equal(await dialog.locator('[data-daily-transfer-model]').count(), 0);
  assert.equal(await dialog.getByText('換個情境試講', {exact:false}).count(), 0);
  await form.locator('#daily-answer').fill('降り');
  await form.locator('button[type="submit"]').click();
  const transfer = dialog.locator('details').filter({has:page.getByText(/^換個情境試講/)});
  await transfer.locator(':scope > summary').waitFor();
  const [ja, ...checks] = clozeFollowups[id];
  const model = dialog.locator('[data-daily-transfer-model]');
  assert.equal(await model.isVisible(), false);
  await transfer.locator(':scope > summary').click();
  assert.ok(await transfer.getByText(clozeTransfers[id], {exact:true}).isVisible());
  assert.equal(await model.getByText(ja, {exact:true}).isVisible(), false);
  await model.locator(':scope > summary').click();
  assert.ok(await model.getByText(ja, {exact:true}).isVisible());
  assert.ok(await model.getByText('App 補充示範', {exact:true}).isVisible());
  for (const criterion of checks) assert.ok(await model.getByText(criterion, {exact:true}).isVisible());
  assert.ok(await model.getByText('可以用其他自然說法，按要點自行核對。', {exact:true}).isVisible());
  await context.close();

  for (const [item, cue, wrong, explanation, handoff] of [
    ['y3-l43-g001', '荷物が棚から＿＿そうです。', '落ちる', /親眼.*落ちます/u, /ろうそくの火/u],
    ['y3-l47-g001', '駅の案内によると、明日から終電が早く＿＿そうです。', 'なり', /轉述告示.*なる/u, /校内放送/u]
  ]) {
    const later = await browser.newContext({viewport:{width:390,height:780}, serviceWorkers:'block'});
    await later.route('https://**/*', route => route.abort());
    await later.addInitScript(({key, day, id}) => {
      if (localStorage.getItem(key)) return;
      const session = {id:2, day, kind:'core', turns:[{id, mode:'gap', variant:1}]};
      localStorage.setItem(key, JSON.stringify({version:1, session}));
    }, {key, day, id:item});
    const nextPage = await later.newPage();
    await nextPage.clock.setFixedTime(now);
    await nextPage.goto(`${origin}/#/courses`);
    await nextPage.locator('[data-daily-open]').click();
    const review = nextPage.locator('.daily-dialog');
    assert.equal(await review.locator('.daily-cue').innerText(), cue);
    await review.locator('#daily-answer').fill(wrong);
    await review.locator('[data-daily-answer] button[type="submit"]').click();
    assert.match(await review.locator('.daily-mistake').innerText(), explanation);
    assert.equal(await review.locator('[data-daily-grade="remembered"]').count(), 0);
    const link = review.locator('[data-daily-history-trail][href*="trail=sou"]');
    await link.click();
    const contrast = nextPage.locator('[data-discover-dialog]');
    await contrast.waitFor();
    await contrast.locator('[data-trail-reveal]').click();
    assert.match(await contrast.innerText(), handoff);
    await nextPage.goBack();
    await review.locator('.daily-mistake').waitFor();
    assert.equal(await review.locator('.daily-cue').innerText(), cue);
    await later.close();
  }
  const changed = await browser.newContext({viewport:{width:390,height:780}, serviceWorkers:'block'});
  await changed.route('https://**/*', route => route.abort());
  await changed.addInitScript(({key, day}) => {
    if (localStorage.getItem(key)) return;
    const session = {id:3, day, kind:'core', turns:[{id:'y1-l15-g002',mode:'gap',variant:1},{id:'y2-l26-v028',mode:'produce'}]};
    localStorage.setItem(key, JSON.stringify({version:1,session}));
  }, {key, day});
  const changedPage = await changed.newPage();
  await changedPage.clock.setFixedTime(now);
  await changedPage.goto(`${origin}/#/courses`);
  await changedPage.locator('[data-daily-open]').click();
  const changedDialog = changedPage.locator('.daily-dialog');
  assert.equal(await changedDialog.locator('.daily-cue').innerText(), 'この椅子を＿＿もいいです。');
  const submit = async value => {
    await changedDialog.locator('#daily-answer').fill(value);
    await changedDialog.locator('[data-daily-answer] button[type="submit"]').click();
  };
  await submit('つかいて');
  assert.match(await changedDialog.locator('.daily-mistake').innerText(), /使う.*「う」換成「って」/u);
  assert.match(await changedDialog.locator('[data-daily-form-practice]').getAttribute('href'), /verb=y1-l14-v005&form=te/u);
  await changedDialog.locator('[data-daily-grade="again"]').click();
  await submit('具合が悪い');
  await changedDialog.locator('[data-daily-grade="remembered"]').waitFor();
  assert.match(await changedDialog.locator('.daily-feedback').innerText(), /気分が悪い／具合が悪い.*噁心.*身體狀況/su);
  await changed.close();
  console.log('All 27 cloze follow-ups have original models. The そうです transfer model stays concealed, and both later clozes use variant-specific error feedback and contrast handoffs.');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
