import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createLocalServer } from './serve-local.mjs';
import { REMEDIAL_KEY } from '../src/remedial.mjs';
import { remedialStorageKey } from '../src/remedial-storage.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const server = await createLocalServer({ port:0 });
const loopback = `http://127.0.0.1:${server.address().port}`;
const origin = 'https://remedial-browser.test';
const browser = await chromium.launch({ headless:true });
const context = await browser.newContext({ serviceWorkers:'block', viewport:{ width:320, height:730 } });
const mockModules = {
  'firebase-app.js': 'export const getApps = () => []; export const initializeApp = () => ({});',
  'firebase-auth.js': `export const getAuth = () => ({}); export const browserLocalPersistence = {};
    export const setPersistence = async () => {}; export const onAuthStateChanged = (_, change) => {
      window.testRemedialAccount = uid => change(uid ? { uid } : null);
    };`,
  'firebase-firestore.js': `export const getFirestore = () => ({}); export const collection = (_, ...path) => path;
    export const getDocs = async () => ({ docs:[] });`
};
await context.route('**/*', async route => {
  const url = new URL(route.request().url());
  if (url.origin === origin) {
    const response = await fetch(loopback + url.pathname + url.search);
    return route.fulfill({ status:response.status, contentType:response.headers.get('Content-Type') ?? undefined,
      body:Buffer.from(await response.arrayBuffer()) });
  }
  const module = url.hostname === 'www.gstatic.com' && mockModules[url.pathname.split('/').at(-1)];
  return module ? route.fulfill({ body:module, contentType:'application/javascript',
    headers:{ 'Access-Control-Allow-Origin':'*' } }) : route.abort();
});
await context.addInitScript(() => {
  for (const uid of ['A', 'B']) localStorage.setItem(`jp-study-sync-migration-${uid}`, 'merged');
  window.remedialEvents = [];
  window.addEventListener('jp-study-daily-remedial-grade', event => window.remedialEvents.push(event.detail));
});
const errors = [];
const open = async route => {
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin + route);
  await page.waitForFunction(() => typeof window.testRemedialAccount === 'function');
  return page;
};
const read = (page, key) => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
const visible = (page, selector) => page.locator(selector).waitFor();
const login = (page, uid) => page.evaluate(uid => window.testRemedialAccount(uid), uid);
const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const nextReachable = page => page.locator('#next-question').evaluate(button => {
  const { left, top, width, height, bottom } = button.getBoundingClientRect();
  return top >= 0 && bottom <= innerHeight && button.contains(document.elementFromPoint(left + width / 2, top + height / 2));
});
const start = '#start-lesson-exercises';
const reveal = '#reveal-remedial-options';
const answer = '[data-answer="o0"]';
const lesson = '/#/lesson/y4-intermediate-1-l12/exercises';

try {
  const first = await open(lesson);
  await first.locator(start).click();
  await visible(first, reveal);
  assert.equal(await first.locator('[data-answer]').count(), 0);
  assert.equal(await first.locator('#question-prompt').getAttribute('lang'), 'ja');
  assert.ok(await fits(first));
  await first.setViewportSize({width:390,height:844});
  const inputLayout = await first.locator('#remedial-recall').evaluate(input => ({
    font: getComputedStyle(input).fontSize,
    width: input.getBoundingClientRect().width,
    formWidth: input.form.getBoundingClientRect().width
  }));
  assert.equal(inputLayout.font, '16px');
  assert.equal(inputLayout.width, inputLayout.formWidth);
  let guest = await read(first, REMEDIAL_KEY);
  assert.equal(guest.session.mode, 'practice');
  assert.equal(guest.session.ids.filter(id => id.includes('-g')).length, 4);

  await first.locator('#remedial-recall').fill('自分の答え');
  await first.locator(reveal).click();
  await visible(first, answer);
  const shown = await first.locator('[data-answer]').allTextContents();
  await first.reload();
  await visible(first, answer);
  assert.deepEqual(await first.locator('[data-answer]').allTextContents(), shown);
  await first.locator(answer).click();
  await visible(first, '#question-feedback-title');
  assert.match(await first.locator('#question-feedback-title').innerText(), /看選項後答中/);
  assert.match(await first.locator('.question-feedback').innerText(), /你看選項前的答案：自分の答え/);
  const recognition = first.locator('.remedial-recognized');
  assert.ok(await nextReachable(first), 'next action is directly reachable after a recognized answer');
  assert.equal(await first.locator('.question-options').count(), 0);
  assert.equal(await recognition.locator('.feedback-example').isVisible(), false);
  await recognition.locator('.remedial-evidence > summary').click();
  assert.match(await recognition.innerText(), /用同一個句型說一句/);
  assert.deepEqual(await first.evaluate(() => window.remedialEvents.map(event => event.correct)), [false]);
  await first.locator('#remedial-compare').click();
  await first.getByText('已記下你的自評：原先的答案意思相同。').waitFor();
  assert.ok(await fits(first));
  guest = await read(first, REMEDIAL_KEY);
  assert.equal(guest.wrong[guest.session.ids[0]], true);

  const second = await open('/#/remedial');
  await visible(second, '#question-feedback-title');
  await login(first, 'A');
  await visible(first, '#start-quick');
  await first.goto(origin + lesson);
  await first.locator('[data-lesson-choice-quick] > summary').click();
  await first.locator('#start-lesson-original').click();
  await visible(first, answer);
  const keyA = remedialStorageKey('A');
  assert.equal((await read(first, keyA)).session.mode, 'original');
  assert.equal(await first.locator(reveal).count(), 0);
  assert.deepEqual(await read(second, REMEDIAL_KEY), guest);
  await first.goBack();
  await first.waitForFunction(() => document.activeElement.id === 'start-lesson-original');
  assert.equal(await first.locator('[data-lesson-choice-quick]').getAttribute('open'), '');
  await first.goForward();
  await visible(first, answer);

  await login(second, 'B');
  await visible(second, '#start-quick');
  assert.equal(await read(second, remedialStorageKey('B')), null);
  await login(second, 'A');
  await visible(second, answer);
  const heldForSecond = await second.locator(answer).elementHandle();
  await first.locator(answer).click();
  await visible(first, '#next-question');
  await first.locator('#next-question').click();
  await visible(second, answer);
  await heldForSecond.evaluate(button => button.click());
  const a = await read(first, keyA);
  assert.equal(a.session.index, 1);
  assert.deepEqual(Object.keys(a.session.answers), a.session.ids.slice(0, 1));

  await login(first, null);
  await visible(first, '#question-feedback-title');
  assert.match(await first.locator('.question-feedback').innerText(), /自分の答え/);
  assert.deepEqual(await read(first, REMEDIAL_KEY), guest);
  await first.locator('#next-question').click();
  await visible(first, '#remedial-recall');
  const nextId = guest.session.ids[1];
  await first.locator('#remedial-recall').fill(guest.session.choices[nextId].find(option => option.id === 'o0').text);
  await first.locator('#check-remedial-recall').click();
  await visible(first, '#question-feedback-title');
  assert.match(await first.locator('#question-feedback-title').innerText(), /獨立答中/);
  const feedback = first.locator('.remedial-recalled');
  const evidence = feedback.getByText('查看完整例句及教材來源', { exact:true });
  const quote = feedback.locator('.feedback-example');
  assert.equal(await feedback.getByText('參考寫法：', { exact:false }).count(), 0, 'the matched answer is not repeated');
  assert.equal(await quote.isVisible(), false);
  assert.ok(await nextReachable(first), 'next action is directly reachable after an independent answer');
  await evidence.click();
  await quote.waitFor();
  assert.equal(await feedback.locator('.feedback-links a').first().isVisible(), true);
  assert.equal(await first.locator('.question-options').count(), 0);
  assert.deepEqual(await first.evaluate(() => window.remedialEvents.map(event => event.correct)), [false, true]);
  assert.ok(await fits(first));
  const flightId = 'context-v1-y4-l5-g005';
  await first.evaluate(({ key, flightId }) => localStorage.setItem(key, JSON.stringify({ version: 1, session: {
    ids: [flightId, ...[1, 2, 3, 4].map(n => `context-v1-y4-l5-g00${n}`)], mode: 'practice',
    index: 0, attempts: {}, choices: {}, answers: {}, lessonKey: 'y4-intermediate-1-l05'
  } })), { key: REMEDIAL_KEY, flightId });
  await first.goto(origin + '/#/remedial');
  await first.reload();
  await first.locator('#question-prompt + p').filter({ hasText: /兩個助詞.*目的地.*「の」/u }).waitFor();
  assert.match(await first.locator('#question-prompt + p').innerText(), /兩個助詞.*目的地.*「の」/u);
  await first.locator('#remedial-recall').fill('行きの');
  await first.locator('#check-remedial-recall').click();
  await first.getByText('意思相符、未用指定形式', { exact: true }).waitFor();
  assert.equal((await read(first, REMEDIAL_KEY)).session.answers[flightId], undefined);
  await first.locator(answer).click();
  await visible(first, '#question-feedback-title');
  assert.match(await first.locator('#question-feedback-title').innerText(), /看選項後答中.*への/u);
  assert.match(await first.locator('.question-feedback').innerText(), /意思相符.*香港行きの便/su);
  const flightResult = await read(first, REMEDIAL_KEY);
  assert.equal(flightResult.session.attempts[flightId], '行きの');
  assert.equal(flightResult.session.answers[flightId].kind, 'recognition');
  assert.equal(flightResult.wrong[flightId], true);
  assert.deepEqual(errors, []);
  console.log('Remedial browser passed: mobile active recall, reload, contrast and transfer, original Year 4 deck, two accounts, and guest resumption.');
} finally {
  await context.close();
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
