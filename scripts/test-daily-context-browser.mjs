import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createLocalServer } from './serve-local.mjs';
import { dailyStorageKey } from '../src/daily-store.mjs';
import { isIntermediateReaderRoute } from '../src/intermediate-reading-lessons.mjs';
import { parseCourseRoute } from '../src/course-catalog.mjs';
import { readingDisplay } from '../src/reading-corrections.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const server = await createLocalServer({ port: 0 });
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}) });
const cases = [
  { key: 'y1-beginner-1-l04', number: 2 },
  { key: 'y3-intermediate-1-l02', number: 2 },
  { key: 'y4-intermediate-1-l06', number: 2 }
];
const day = '2026-12-31';
const time = new Date('2026-12-31T15:00:00Z');
const scopedId = 'daily-context-test';
const link = ({ key, number }) => `#/lesson/${key}/reading?item=paragraph${number}&mode=extension`;
const errors = [];

async function checkParagraph(page, entry) {
  const { key, number } = entry;
  const reading = readingDisplay(JSON.parse(await readFile(new URL(`../data/reading/${key}.json`, import.meta.url))));
  const passage = page.locator(`[data-block-id="paragraph${number}"]`);
  await passage.waitFor();
  await page.waitForFunction(target => document.activeElement.dataset.blockId === target, `paragraph${number}`);
  await passage.getByRole('button', { name: `顯示或隱藏第 ${number} 段繁中翻譯` }).click();
  assert.equal(await passage.locator('.reader-translation').innerText(), reading.paragraphs[number - 1].zh);
  assert.equal(await page.locator('[data-reading-origin]').innerText(),
    reading.correction ? 'App 原創延伸閱讀 · 已校訂' : 'App 原創延伸閱讀');
  assert.equal(await page.locator('#intermediate-reader-entry').count(), 0);
  assert.equal(await page.locator('.private-source-actions a').count(), 0);
}

async function watch(page) {
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.setFixedTime(time);
}

try {
  const local = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const requests = [];
  await local.route('https://**/*', route => route.abort());
  const key = cases[2].key;
  // A private edition exists in the local fixture. Source links should stay on
  // the authored reading and never request the fixture's PDF, text or audio.
  await local.route('**/__local/catalog.json', route => route.fulfill({ json: { lessons: {
    [key]: { reading: { assetId: 'fixture-book', pages: [{ readerId: 'fixture-reader' }], audioId: 'fixture-audio' } }
  } } }));
  await local.addInitScript(({ key, day }) => {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, JSON.stringify({
      version: 1, session: { id: 1, day, turns: [{ id: 'y4-l6-v024', mode: 'produce', retry: false }], finished: null }
    }));
  }, { key: dailyStorageKey(null), day });
  const page = await local.newPage();
  await watch(page);
  page.on('request', request => requests.push(request.url()));
  await page.goto(`${base}/#/courses`);
  await page.locator('[data-daily-open]').click();
  const dialog = page.locator('.daily-dialog');
  assert.equal(await dialog.getByRole('link', { name: '查看例句出處' }).count(), 0);
  await dialog.getByRole('button', { name: '查看答案' }).click();
  const source = dialog.getByRole('link', { name: '查看例句出處' });
  assert.equal(await source.getAttribute('href'), link(cases[2]));
  await source.click();
  await checkParagraph(page, cases[2]);
  assert(requests.every(url => !url.includes('/__local/asset/fixture-')), 'extension navigation does not request private local media');
  await page.goBack();
  await dialog.getByRole('heading', { name: '參考答案' }).waitFor();
  assert.equal(await source.getAttribute('href'), link(cases[2]), 'browser back restores the current daily cue');
  await page.keyboard.press('Escape');

  await page.locator('#tools-button').click();
  await page.locator('#offline-download').click();
  await page.waitForFunction(() => document.querySelector('#offline-status').dataset.state === 'ready');
  await local.setOffline(true);
  for (const entry of cases) {
    await page.goto(`${base}/${link(entry)}`);
    await page.reload();
    await checkParagraph(page, entry);
  }
  await local.close();

  const publicContext = await browser.newContext({ serviceWorkers: 'block' });
  const origin = 'https://daily-example.test';
  const readerRequests = [];
  await publicContext.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) {
      const response = await fetch(base + url.pathname + url.search);
      return route.fulfill({
        status: response.status, contentType: response.headers.get('Content-Type') ?? undefined,
        body: Buffer.from(await response.arrayBuffer())
      });
    }
    if (url.hostname !== 'www.gstatic.com') {
      if (!url.hostname.endsWith('goatcounter.com')) readerRequests.push(url.pathname);
      return route.abort();
    }
    const firebase = {
      'firebase-app.js': 'export const getApps = () => []; export const initializeApp = () => ({});',
      'firebase-auth.js': `export const getAuth = () => ({}); export const browserLocalPersistence = {};
        export const setPersistence = async () => {};
        export const onAuthStateChanged = (_, callback) => { window.testSignIn = uid => callback({ uid, displayName: 'Daily context test' }); };`,
      'firebase-firestore.js': `export const getFirestore = () => ({}); export const collection = (_, ...path) => path;
        export const getDocs = async () => ({ docs: [] });
        export const doc = (_, ...path) => path;
        export const getDoc = async (...args) => { window.testReaderRequests.push(args); throw new Error('Unexpected reader request'); };`
    }[url.pathname.split('/').at(-1)];
    return route.fulfill({ contentType: 'application/javascript', body: firebase, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await publicContext.addInitScript(uid => {
    window.testReaderRequests = [];
    localStorage.setItem(`jp-study-sync-migration-${uid}`, 'cloud');
  }, scopedId);
  const publicPage = await publicContext.newPage();
  await watch(publicPage);
  await publicPage.goto(`${origin}/${link(cases[2])}`);
  await checkParagraph(publicPage, cases[2]);
  await publicPage.waitForFunction(() => typeof window.testSignIn === 'function');
  await publicPage.evaluate(uid => window.testSignIn(uid), scopedId);
  await publicPage.waitForFunction(() => document.querySelector('#account-name').textContent === 'Daily context test');
  assert.deepEqual(await publicPage.evaluate(() => window.testReaderRequests), []);
  assert.deepEqual(readerRequests, []);
  assert(isIntermediateReaderRoute(parseCourseRoute(`#/lesson/${key}/reading`)), 'ordinary reading still uses its original access route');
  await publicContext.close();
  const drafts = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
  await drafts.route('https://**/*', route => route.abort());
  await drafts.addInitScript(({ key, day }) => {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, JSON.stringify({
      version: 1, session: { id: 2, day, turns: [
        { id: 'y4-l12-g007', mode: 'apply', variant: 2, retry: false },
        { id: 'y4-l11-v049', mode: 'produce', retry: false },
        { id: 'y1-l08-v048', mode: 'reading', retry: false },
        { id: 'y3-l48-v019', mode: 'reading', variant: 1, retry: false },
        { id: 'y2-l40-v037', mode: 'reading', variant: 2, retry: false }
      ], finished: null }
    }));
  }, { key: dailyStorageKey(null), day });
  const draftPage = await drafts.newPage();
  await watch(draftPage);
  await draftPage.goto(`${base}/#/courses`);
  await draftPage.locator('[data-daily-open]').click();
  const draftDialog = draftPage.locator('.daily-dialog');
  assert.equal(await draftDialog.locator('.daily-mode').innerText(), '日文回譯');
  assert.equal(await draftDialog.locator('.daily-cue-context').count(), 0);
  assert.equal(await draftDialog.getByText('課堂主題').count(), 0);
  const draftText = '資料は届いたらしいです。<draft>';
  await draftDialog.locator('#daily-answer').fill(draftText);
  await draftDialog.getByRole('button', { name: '查看答案' }).click();
  assert.equal(await draftDialog.locator('[data-daily-draft] p').innerText(), draftText);
  assert.match(await draftDialog.locator('.daily-answer-text').innerText(), /資料が届いたようです/u);
  assert.equal(await draftDialog.getByText('課堂主題').count(), 1);
  assert.equal(await draftDialog.getByText('學校教材解說').count(), 0);
  assert.equal(await draftDialog.getByText('換個情境試講').count(), 0);
  assert.equal(await draftPage.evaluate(() => JSON.stringify(localStorage).includes('<draft>')), false);
  await draftPage.keyboard.press('Escape');
  await draftDialog.waitFor({ state: 'hidden' });
  await draftPage.locator('[data-daily-open]').click();
  await draftDialog.getByRole('heading', { name: '參考說法' }).waitFor();
  assert.equal(await draftDialog.locator('[data-daily-draft] p').innerText(), draftText);
  await draftDialog.getByRole('link', { name: '查看原課', exact: true }).click();
  await draftPage.waitForFunction(() => location.hash.startsWith('#/lesson/'));
  await draftPage.goBack();
  await draftDialog.locator('[data-daily-draft] p').waitFor();
  assert.equal(await draftDialog.locator('[data-daily-draft] p').innerText(), draftText, 'source Back restores the same feedback and draft');
  const copied = await draftPage.evaluate(() => Object.entries(sessionStorage));
  const otherTab = await drafts.newPage();
  await otherTab.addInitScript(entries => {
    for (const [key, value] of entries) sessionStorage.setItem(key, value);
  }, copied);
  await watch(otherTab);
  await otherTab.goto(`${base}/#/courses`);
  await otherTab.locator('[data-daily-open]').click();
  await otherTab.locator('#daily-feedback-title').waitFor();
  assert.equal(await otherTab.locator('[data-daily-draft]').count(), 0, 'a tab with copied sessionStorage does not inherit the draft');
  await otherTab.close();
  const portable = await draftPage.evaluate(async () => {
    const { exportStudyBackup } = await import('/src/study-backup.mjs');
    return exportStudyBackup(localStorage);
  });
  assert(!portable.includes('<draft>'), 'portable history omits the draft');
  await draftDialog.locator('[data-daily-grade="remembered"]').click();
  await draftDialog.getByText('日文應用', { exact: true }).waitFor();
  assert.equal(await draftPage.evaluate(() => JSON.stringify(sessionStorage).includes('<draft>')), false, 'grading removes the draft');
  assert.equal(await draftDialog.locator('.daily-mode').innerText(), '日文應用');
  const phraseDraft = 'バスで行くっていうのはどうですか。';
  await draftDialog.locator('#daily-answer').fill(phraseDraft);
  await draftDialog.getByRole('button', { name: '查看答案' }).click();
  assert.equal(await draftDialog.locator('[data-daily-draft] p').innerText(), phraseDraft);
  assert.match(await draftDialog.locator('.daily-check').innerText(), /可有不同說法/u);
  assert.match(await draftDialog.locator('[data-daily-speak]').getAttribute('data-daily-speak'), /先に博物館へ行く/u);
  assert.equal(await draftDialog.locator('.daily-example').count(), 0, 'a reference example is rendered once');
  assert.equal(await draftPage.evaluate(() => JSON.stringify(localStorage).includes('バスで行く')), false);
  await draftDialog.locator('[data-daily-grade="remembered"]').click();
  await draftDialog.locator('[data-daily-answer]').waitFor();
  assert.equal(await draftDialog.locator('.daily-mode').innerText(), '日文應用', 'a stored frame-reading turn is still answerable');
  await draftDialog.locator('#daily-answer').fill('雨が降っていますが、出かけます。');
  await draftDialog.getByRole('button', { name: '查看答案' }).click();
  await draftDialog.getByRole('heading', { name: '參考說法' }).waitFor();
  assert.match(await draftDialog.locator('.daily-check').innerText(), /可有不同說法/u);
  assert.equal(await draftDialog.locator('.daily-answer-text').innerText(), 'この部屋は小さいですが、明るいです。');
  assert.equal(await draftDialog.locator('[data-daily-speak]').getAttribute('data-daily-speak'), 'この部屋は小さいですが、明るいです。');
  await draftDialog.locator('[data-daily-grade="remembered"]').click();
  await draftDialog.locator('.daily-cue').getByText('三パーセント').waitFor();
  assert.equal(await draftDialog.locator('.daily-cue-context').innerText(), '百分之三');
  await draftDialog.locator('#daily-answer').fill('さんぱーせんと');
  await draftDialog.getByRole('button', { name: '查看答案' }).click();
  assert.equal(await draftDialog.locator('.daily-answer-text').innerText(), 'さんぱーせんと');
  assert.equal(await draftDialog.locator('.daily-example').count(), 0);
  assert.equal(await draftDialog.getByText('百分之一').count(), 0);
  await draftDialog.locator('[data-daily-grade="remembered"]').click();
  await draftDialog.locator('.daily-cue').getByText('六杯').waitFor();
  await draftDialog.locator('#daily-answer').fill('ろっぱい');
  await draftDialog.getByRole('button', { name: '查看答案' }).click();
  assert.equal(await draftDialog.locator('.daily-answer-text').innerText(), 'ろっぱい');
  assert.equal(await draftDialog.locator('[data-daily-speak]').getAttribute('data-daily-speak'), 'ろっぱい');
  assert.equal(await draftDialog.locator('.daily-example').count(), 0);
  assert.equal(await draftDialog.getByText('一杯').count(), 0);
  await drafts.close();

  const lexical = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
  await lexical.route('https://**/*', route => route.abort());
  await lexical.addInitScript(({ key, day }) => {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, JSON.stringify({
      version: 1, session: { id: 3, day, turns: [
        { id: 'y1-l17-v026', mode: 'reading', retry: false },
        { id: 'y3-l1-v006', mode: 'reading', retry: false }
      ], finished: null }
    }));
  }, { key: dailyStorageKey(null), day });
  const lexicalPage = await lexical.newPage();
  await watch(lexicalPage);
  await lexicalPage.goto(`${base}/#/courses`);
  await lexicalPage.locator('[data-daily-open]').click();
  const lexicalDialog = lexicalPage.locator('.daily-dialog');
  await lexicalDialog.locator('.daily-cue').getByText('２、３日').waitFor();
  await lexicalDialog.locator('#daily-answer').fill('にさんにち');
  await lexicalDialog.getByRole('button', { name: '查看答案' }).click();
  assert.match(await lexicalDialog.locator('.daily-check').innerText(), /吻合/u);
  assert.equal(await lexicalDialog.locator('[data-daily-speak]').getAttribute('data-daily-speak'), 'にさんにち');
  await lexicalDialog.locator('[data-daily-grade="remembered"]').click();
  await lexicalDialog.locator('.daily-cue').getByText('父親', { exact: true }).waitFor();
  assert.equal(await lexicalDialog.getByText('母親', { exact: true }).count(), 0);
  await lexicalDialog.locator('#daily-answer').fill('ははおや');
  await lexicalDialog.getByRole('button', { name: '查看答案' }).click();
  assert.equal(await lexicalDialog.locator('.daily-answer-text').innerText(), 'ちちおや');
  assert.equal(await lexicalDialog.locator('[data-daily-speak]').getAttribute('data-daily-speak'), 'ちちおや');
  assert.equal(await lexicalDialog.locator('[data-daily-grade="remembered"]').count(), 0);
  assert.match(await lexicalDialog.locator('.daily-mistake').innerText(), /「母親」の|「母親」的讀音/u);
  await lexical.close();

  const trust = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 620 } });
  await trust.route('https://**/*', route => route.abort());
  await trust.addInitScript(({ key, day }) => {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, JSON.stringify({
      version: 1, session: { id: 4, kind: 'diagnosis', day, turns: [
        { id: 'y4-l7-g006', mode: 'apply' },
        { id: 'y4-l12-g007', mode: 'apply' },
        { id: 'y1-l01-g003', mode: 'gap' },
        { id: 'y1-l06-v025', mode: 'produce' },
        { id: 'y1-l06-v009', mode: 'produce' },
        { id: 'y4-l11-g009', mode: 'apply' }
      ], finished: null }
    }));
  }, { key: dailyStorageKey(null), day });
  const trustPage = await trust.newPage();
  await watch(trustPage);
  await trustPage.goto(`${base}/#/courses`);
  await trustPage.locator('[data-daily-open]').click();
  const trustDialog = trustPage.locator('.daily-dialog');
  const answerInput = trustDialog.locator('#daily-answer');
  const typed = trustDialog.locator('[data-daily-draft] p');
  const accepted = trustDialog.locator('[data-daily-grade="remembered"]');
  const again = trustDialog.locator('[data-daily-grade="again"]');
  const submit = async text => {
    await answerInput.fill(text);
    await trustDialog.getByRole('button', { name: '查看答案' }).click();
    assert.equal(await typed.innerText(), text);
  };
  await answerInput.waitFor();
  assert.match(await trustDialog.locator('.daily-question').innerText(), /自言自語/u);
  assert.equal(await trustDialog.getByText('…かな（終助詞）', { exact: true }).count(), 0);
  await submit('行っています');
  assert.match(await trustDialog.locator('.daily-mistake').innerText(), /未找到.*「かな」/u);
  assert.equal(await accepted.count(), 0);
  const trustStorageKey = dailyStorageKey(null);
  const saved = () => trustPage.evaluate(key => localStorage.getItem(key), trustStorageKey);
  assert(!String(await saved()).includes('行っています'));
  await trustPage.reload();
  await trustPage.locator('[data-daily-open]').click();
  await trustDialog.locator('.daily-mistake').waitFor();
  assert.equal(await accepted.count(), 0, 'missing form remains a retry after reload');
  assert.equal(await typed.innerText(), '行っています', 'the missing-form draft is still available to compare');
  await again.click();

  const draftBeforeHint = '電気が消えているね。隣の部屋は留守みたいだね。';
  await answerInput.fill(draftBeforeHint);
  assert.equal(await trustDialog.getByText('…みたいです（推量）', { exact: true }).count(), 0);
  await trustDialog.getByRole('button', { name: '顯示指定句型' }).click();
  await trustDialog.locator('.daily-hint').getByText('…みたいです（推量）', { exact: true }).waitFor();
  assert.equal(await answerInput.inputValue(), draftBeforeHint, 'asking for a hint preserves the draft');
  await submit(draftBeforeHint);
  assert.match(await trustDialog.locator('.daily-feedback').innerText(), /提示後作答.*與參考例句吻合/su);
  await accepted.click();

  await trustDialog.getByRole('button', { name: '給我一點提示' }).click();
  assert.match(await trustDialog.locator('.daily-hint').innerText(), /身分名詞/u);
  assert.doesNotMatch(await trustDialog.locator('.daily-hint').innerText(), /じゃありません|ではありません|じゃないです/u);
  await submit('ではない');
  assert.match(await trustDialog.locator('.daily-mistake').innerText(), /「ではない」是否定/u);
  assert.equal(await accepted.count(), 0);
  await again.click();

  await submit('牛乳');
  assert.match(await trustDialog.locator('.daily-check').innerText(), /與可核對的答案吻合/u);
  await accepted.click();
  await submit('写真を撮る');
  assert.match(await trustDialog.locator('.daily-check').innerText(), /未能自動核對/u);
  await trustDialog.getByRole('button', { name: '自評相符' }).click();
  await submit('プレゼントだったら、この本なんかどうかな。');
  assert.match(await trustDialog.locator('.daily-check').innerText(), /請按下方問題自行核對/u);
  await trustDialog.getByRole('button', { name: '自評相符' }).click();

  await trustDialog.getByRole('heading', { name: '程度檢查小結' }).waitFor();
  assert.deepEqual(await trustDialog.locator('.daily-results dd').allInnerTexts(), ['1', '2', '1', '2']);
  assert.match(await trustDialog.locator('.daily-round-outcomes').innerText(), /提示後輸入吻合.*無提示輸入吻合.*自行評核想起/su);
  assert.equal(JSON.parse(await saved()).cards['y4-l12-g007'].skills.apply.lastUnaided, undefined);
  await trust.close();

  const recasts = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 620 } });
  await recasts.route('https://**/*', route => route.abort());
  await recasts.addInitScript(({ key, day }) => {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, JSON.stringify({
      version: 1, session: { id: 5, kind: 'diagnosis', day, turns: [
        { id: 'y4-l7-g006', mode: 'apply' }, { id: 'y4-l9-g001', mode: 'apply' },
        { id: 'y4-l10-g007', mode: 'apply' }, { id: 'y1-l01-g003', mode: 'gap', retry: false, variant: 1 }
      ], finished: null }
    }));
  }, { key: dailyStorageKey(null), day });
  const recastPage = await recasts.newPage();
  await watch(recastPage);
  await recastPage.goto(`${base}/#/courses`);
  await recastPage.locator('[data-daily-open]').click();
  const lessonCheck = recastPage.locator('.daily-dialog');
  const reveal = async value => {
    await lessonCheck.locator('#daily-answer').fill(value);
    await lessonCheck.getByRole('button', { name: '查看答案' }).click();
  };
  const recastAnswer = lessonCheck.locator('#daily-recast-answer');
  const checkRewrite = lessonCheck.getByRole('button', { name: '核對改寫' });
  const save = lessonCheck.getByRole('button', { name: '記錄改寫' });
  const snapshot = () => recastPage.evaluate(key => localStorage.getItem(key), dailyStorageKey(null));
  assert.match(await lessonCheck.locator('.daily-form label').innerText(), /指定句型/u);
  assert.equal(await lessonCheck.getByText('…かな（終助詞）', { exact: true }).count(), 0);
  await reveal('明日、雨が降るかしら。');
  assert.match(await lessonCheck.locator('.daily-feedback').innerText(), /另一種自然說法.*かしら.*自然.*かな/su);
  assert.match(await lessonCheck.locator('.daily-grade').innerText(), /意思相符、未用指定句型/u);
  assert.equal(await lessonCheck.locator('[data-daily-grade="remembered"]').count(), 0);
  await recastAnswer.fill('学校へ行くかな。');
  await checkRewrite.click();
  await lessonCheck.getByText('未能核對這次改寫。', { exact: false }).waitFor();
  assert.equal(await recastAnswer.inputValue(), '学校へ行くかな。');
  assert.equal(await save.count(), 0);
  await recastAnswer.fill('明日は雨になるのかなあ？');
  await checkRewrite.click();
  await save.waitFor();
  assert.equal(await lessonCheck.locator('[data-daily-draft] p').innerText(), '明日、雨が降るかしら。');
  assert.equal(await lessonCheck.locator('[data-daily-recast-draft] p').innerText(), '明日は雨になるのかなあ？');
  const beforeReload = await snapshot();
  assert(!beforeReload.includes('かしら') && !beforeReload.includes('雨になる'));
  assert.equal(JSON.parse(beforeReload).session.turns[0].recast, true);
  assert.equal(JSON.parse(beforeReload).session.turns[0].hinted, true);
  await recastPage.reload();
  await recastPage.locator('[data-daily-open]').click();
  await save.waitFor();
  assert.equal(await lessonCheck.locator('[data-daily-draft] p').innerText(), '明日、雨が降るかしら。');
  assert.equal(await lessonCheck.locator('[data-daily-recast-draft] p').innerText(), '明日は雨になるのかなあ？');
  await save.click();
  for (const expected of [/問在讀甚麼/u, /連續跑五分鐘/u]) {
    await reveal('行っています');
    assert.match(await lessonCheck.locator('.daily-mistake').innerText(), expected);
    assert.equal(await lessonCheck.locator('[data-daily-grade="remembered"]').count(), 0);
    await lessonCheck.locator('[data-daily-grade="again"]').click();
  }
  await lessonCheck.locator('.daily-question').filter({ hasText: /醫院.*義工.*護士/u }).waitFor();
  assert.match(await lessonCheck.locator('.daily-question').innerText(), /醫院.*義工.*護士/u);
  assert.equal(await lessonCheck.locator('.daily-cue').innerText(), 'わたしは看護師＿＿。');
  await reveal('ではありません');
  assert.match(await lessonCheck.locator('.daily-check').innerText(), /與可核對的答案吻合/u);
  await lessonCheck.getByText('換個情境試講', { exact: true }).click();
  assert.match(await lessonCheck.locator('.daily-transfer').innerText(), /社區中心.*家長/u);
  await lessonCheck.locator('[data-daily-grade="remembered"]').click();
  await lessonCheck.getByRole('heading', { name: '程度檢查小結' }).waitFor();
  const gradedRecast = JSON.parse(await snapshot());
  assert.equal(gradedRecast.cards['y4-l7-g006'].skills.apply.lastUnaided, undefined);
  assert.equal(gradedRecast.cards['y4-l7-g006'].skills.apply.weak, true);
  assert.deepEqual(await lessonCheck.locator('.daily-results dd').allInnerTexts(), ['1', '1', '2']);
  assert.match(await lessonCheck.locator('.daily-round-outcomes').innerText(), /看過參考後改寫吻合/u);
  await recasts.close();

  const formChecks = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 690 } });
  await formChecks.route('https://**/*', route => route.abort());
  await formChecks.addInitScript(({ key, day }) => {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, JSON.stringify({ version: 1, session: { day, id: 22, kind: 'diagnosis', turns: [
      { id: 'y2-l35-g005', mode: 'apply' }, { id: 'y4-l5-g006', mode: 'apply' },
      { id: 'y1-l01-g003', mode: 'gap' }, { id: 'y3-l1-v038', mode: 'produce' },
      { id: 'y4-l7-v049', mode: 'produce' }, { id: 'y2-l25-g001', mode: 'gap' },
      { id: 'y4-l9-g001', mode: 'apply' }, { id: 'y4-l5-g006', mode: 'apply', variant: 2, retry: true },
      { id: 'y4-l5-g001', mode: 'apply', variant: 3 }, { id: 'y3-l1-v038', mode: 'produce', variant: 1, retry: true },
      { id: 'y4-l6-g001', mode: 'apply', variant: 3 }, { id: 'y4-l7-g003', mode: 'apply', variant: 5 }
    ] } }));
  }, { key: dailyStorageKey(null), day });
  const formPage = await formChecks.newPage();
  await watch(formPage);
  await formPage.goto(`${base}/#/courses`);
  await formPage.locator('[data-daily-open]').click();
  const formDialog = formPage.locator('.daily-dialog');
  const formAnswer = async text => {
    await formDialog.locator('#daily-answer').fill(text);
    await formDialog.getByRole('button', { name: '查看答案' }).click();
  };
  const formRewrite = async text => {
    await formDialog.locator('#daily-recast-answer').fill(text);
    await formDialog.getByRole('button', { name: '核對改寫' }).click();
  };
  const skiPositive = 'スキーに行くつもりですが、おすすめの場所はありますか。';
  await formAnswer(skiPositive);
  assert.match(await formDialog.locator('.daily-feedback').innerText(), /另一種自然說法.*ありませんか/su);
  assert.equal(await formDialog.locator('[data-daily-grade="remembered"]').count(), 0);
  await formRewrite(skiPositive);
  await formDialog.getByText(/未能核對這次改寫/).waitFor();
  await formRewrite('スキーに行くつもりですが、おすすめの場所はありませんか。');
  await formDialog.getByRole('button', { name: '記錄改寫' }).click();

  await formAnswer('鈴木さんはいい先生にならないと思います。');
  assert.match(await formDialog.locator('.daily-mistake').innerText(), /ならない.*肯定的「なる」/u);
  assert.equal(await formDialog.locator('[data-daily-grade="remembered"]').count(), 0);
  await formRewrite('鈴木さんはいい先生になるだろうと思います。');
  await formDialog.getByRole('button', { name: '記錄改寫' }).click();

  await formAnswer('ではありませんでした');
  assert.match(await formDialog.locator('.daily-mistake').innerText(), /過去.*現在/u);
  await formDialog.locator('[data-daily-grade="again"]').click();
  await formAnswer('いんとねーしょん');
  assert.match(await formDialog.locator('.daily-mistake').innerText(), /讀音吻合.*片假名/u);
  assert.equal(await formDialog.locator('[data-daily-grade="remembered"]').count(), 0);
  await formDialog.locator('[data-daily-grade="again"]').click();

  await formAnswer('せっかく');
  assert.match(await formDialog.locator('.daily-example').innerText(), /博物館に寄っていかない/u);
  const regret = formDialog.locator('details').filter({ has: formPage.getByText('機會落空時', { exact: true }) });
  assert.equal(await regret.getByText(/美術館は休館日/).isVisible(), false);
  await regret.locator('summary').click();
  assert.equal(await regret.getByText(/美術館は休館日/).isVisible(), true);
  await formDialog.locator('[data-daily-grade="remembered"]').click();

  assert.doesNotMatch(await formDialog.locator('.daily-question').innerText(), /た形|「ら」/u);
  await formDialog.getByRole('button', { name: '給我一點提示' }).click();
  await formDialog.getByText('這題會記為提示後作答。', { exact: true }).waitFor();
  assert.match(await formDialog.innerText(), /變成過去普通形.*提示後作答/su);
  await formAnswer('ふったら');
  assert.match((await formDialog.locator('.daily-check').allInnerTexts()).join(' '), /提示後作答/u);
  await formDialog.locator('[data-daily-grade="remembered"]').click();

  await formAnswer('先生は何をお読みしていますか。');
  assert.match(await formDialog.locator('.daily-mistake').innerText(), /謙讓形式「お読みする」.*老師.*「お読みです」.*「お読みになっています」/u);
  assert.equal(await formDialog.locator('[data-daily-grade="remembered"]').count(), 0);
  const roleSwap = formDialog.getByText('先生の論文を拝読しました。', { exact: true });
  assert.equal(await roleSwap.isVisible(), false);
  await formDialog.getByText('查看延伸例句', { exact: true }).click();
  assert.equal(await roleSwap.isVisible(), true);
  assert.match(await formDialog.innerText(), /換個角色試講.*お読みになる.*お読みする.*謙讓/su);
  assert.equal(await formDialog.getByText('先生はどなたをお待ちですか。', { exact: true }).isVisible(), true);
  assert.equal(await formDialog.getByText('こちらで先生をお待ちしています。', { exact: true }).isVisible(), true);
  await formRewrite('先生は今何をお読みですか。');
  await formDialog.getByRole('button', { name: '記錄改寫' }).click();

  await formDialog.locator('.daily-question').filter({ hasText: /亞洲經濟的前景/u }).waitFor();
  await formAnswer('アジアの経済はこれからもっと発展しないでしょう。');
  assert.match(await formDialog.locator('.daily-mistake').innerText(), /發展.*反轉.*肯定/u);
  assert.equal(await formDialog.locator('[data-daily-grade="remembered"]').count(), 0);
  await formRewrite('アジアの経済はこれからもっと発展するだろう。');
  await formDialog.getByRole('button', { name: '記錄改寫' }).click();

  await formDialog.locator('.daily-question').filter({ hasText: /第二句.*同一本小說/u }).waitFor();
  await formAnswer('イギリスの人気小説が日本語に翻訳されました。それが今年日本でベストセラーになりました。');
  assert.match(await formDialog.locator('.daily-criteria').innerText(), /第二句.*指示詞.*同一本小說/u);
  await formDialog.locator('[data-daily-grade="remembered"]').click();

  await formDialog.locator('.daily-cue').filter({ hasText: /提問時句尾升高/u }).waitFor();
  await formAnswer('イントネーション');
  assert.match(await formDialog.locator('.daily-example').innerText(), /文末のイントネーションが上がります/u);
  await formDialog.locator('[data-daily-grade="remembered"]').click();

  await formDialog.locator('.daily-question').filter({ hasText: /田中昨天.*今天會休息/u }).waitFor();
  await formAnswer('今日は休まないって');
  assert.match(await formDialog.locator('.daily-mistake').innerText(), /休まない.*反轉.*休む/u);
  assert.equal(await formDialog.locator('[data-daily-grade="remembered"]').count(), 0);
  await formRewrite('今日は休むって。');
  await formDialog.getByRole('button', { name: '記錄改寫' }).click();

  await formDialog.locator('.daily-cue').filter({ hasText: /米勒先生唱得那麼好/u }).waitFor();
  await formAnswer('ミラーさんがあんなに歌が上手だとは知りませんでした。');
  assert.match(await formDialog.locator('.daily-grade #daily-grade-checkpoint').innerText(), /核對原答.*意外.*唱得那麼好/u);
  await formDialog.getByRole('button', { name: '自評相符' }).click();
  await formDialog.getByRole('heading', { name: '程度檢查小結' }).waitFor();
  const recorded = JSON.parse(await formPage.evaluate(key => localStorage.getItem(key), dailyStorageKey(null)));
  for (const id of ['y2-l35-g005', 'y4-l5-g006', 'y4-l9-g001', 'y4-l6-g001']) {
    assert.equal(recorded.cards[id].skills.apply.lastUnaided, undefined);
    assert.equal(recorded.session.turns.find(turn => turn.id === id).recast, true);
  }
  await formChecks.close();

  const choiceContext = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 360, height: 680 } });
  await choiceContext.route('https://**/*', route => route.abort());
  await choiceContext.addInitScript(({ key, day }) => {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, JSON.stringify({ version: 1, session: { day, id: 26, kind: 'diagnosis', turns: [
      { id: 'y4-l7-g006', mode: 'apply' }, { id: 'y4-l7-g006', mode: 'apply', retry: true },
      { id: 'y4-l8-g002', mode: 'apply' }
    ] } }));
  }, { key: dailyStorageKey(null), day });
  const choicePage = await choiceContext.newPage();
  await watch(choicePage);
  await choicePage.goto(`${base}/#/courses`);
  await choicePage.locator('[data-daily-open]').click();
  const choiceDialog = choicePage.locator('.daily-dialog');
  for (const [draft, explanation] of [
    ['昨日は雨が降ったかな。', /時間改變.*明天/u], ['明日は雪が降るかな。', /天氣現象.*下雨/u]
  ]) {
    await choiceDialog.locator('#daily-answer').fill(draft);
    await choiceDialog.getByRole('button', { name: '查看答案' }).click();
    assert.match(await choiceDialog.locator('.daily-mistake').innerText(), explanation);
    assert.equal(await choiceDialog.locator('[data-daily-grade="remembered"], [data-daily-meaning-only]').count(), 0);
    await choiceDialog.getByRole('button', { name: '安排再練' }).click();
  }
  await choiceDialog.getByRole('button', { name: '查看答案' }).click();
  await choiceDialog.locator('[data-daily-meaning-only]').click();
  await choiceDialog.getByRole('heading', { name: '程度檢查小結' }).waitFor();
  assert.match(await choiceDialog.locator('.daily-results').innerText(), /意思相符、句型待重練/u);
  const savedMeaning = JSON.parse(await choicePage.evaluate(key => localStorage.getItem(key), dailyStorageKey(null)));
  assert.equal(savedMeaning.diagnosis.outcomes.find(row => row.id === 'y4-l8-g002').first, 'meaningOnly');
  assert.equal(savedMeaning.cards['y4-l8-g002'].skills.apply.weak, true);
  assert.equal(savedMeaning.cards['y4-l8-g002'].skills.apply.lastUnaided, undefined);
  await choiceContext.close();

  for (const [wishDraft, wishReason, runningDraft, runningReason, extend] of [
    ['大地震が起きますように。', /希望地震發生.*希望不要發生/u, '5分間走り続けないでください。', /別繼續跑/u, false],
    ['地震が起きても被害がありませんように。', /沒有造成損害.*本身不要發生/u, '十分間走り続けてください。', /保留五分鐘/u, false],
    ['台風が来ませんように。', /颱風.*大地震/u, '５分間歩き続けてください。', /步行.*連續跑五分鐘/u, true]
  ]) {
    const meaning = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 620 } });
    await meaning.route('https://**/*', route => route.abort());
    await meaning.addInitScript(({ key, day, extend }) => {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, JSON.stringify({ version: 1, session: { id: 6, kind: 'diagnosis', day, turns: [
        { id: 'y4-l12-g009', mode: 'apply', variant: 1 }, { id: 'y4-l10-g007', mode: 'apply' },
        { id: 'y3-l3-g003', mode: 'apply', variant: 3 }, ...(extend ? [
          { id: 'y4-l9-g001', mode: 'apply' }, { id: 'y4-l7-g006', mode: 'apply' }
        ] : [])
      ], finished: null } }));
    }, { key: dailyStorageKey(null), day, extend });
    const meaningPage = await meaning.newPage();
    await watch(meaningPage);
    await meaningPage.goto(`${base}/#/courses`);
    await meaningPage.locator('[data-daily-open]').click();
    const questions = meaningPage.locator('.daily-dialog');
    const submitDraft = async value => {
      await questions.locator('#daily-answer').fill(value);
      await questions.getByRole('button', { name: '查看答案' }).click();
      assert.equal(await questions.locator('[data-daily-draft] p').innerText(), value);
    };
    await questions.getByText('希望不要發生大地震。', { exact: true }).waitFor();
    await submitDraft(wishDraft);
    assert.match(await questions.locator('.daily-mistake').innerText(), wishReason);
    assert.equal(await questions.locator('[data-daily-grade="remembered"], [data-daily-meaning-only]').count(), 0);
    await questions.locator('[data-daily-grade="again"]').click();
    await questions.getByText('請連續跑5分鐘。', { exact: true }).waitFor();
    await submitDraft(runningDraft);
    assert.match(await questions.locator('.daily-mistake').innerText(), runningReason);
    assert.equal(await questions.locator('[data-daily-grade="remembered"], [data-daily-meaning-only]').count(), 0);
    await questions.locator('[data-daily-grade="again"]').click();

    await questions.getByText('考試於明天上午9時開始。', { exact: true }).waitFor();
    assert.equal(await questions.getByText('換個情境試講', { exact: true }).count(), 0);
    await submitDraft('試験は明日の朝九時に始まります。');
    await questions.getByRole('button', { name: '自評相符' }).waitFor();
    assert.match(await questions.locator('.daily-feedback').innerText(), /你是試場職員.*ことになっています.*明天上午九點/u);
    const stretch = questions.getByText('查看延伸例句', { exact: true });
    await stretch.click();
    assert.equal(await questions.getByText('試験は明日の午前九時に始まることになっています。', { exact: true }).isVisible(), true);
    assert.equal(await questions.getByText('AI 補充例句', { exact: true }).isVisible(), true);
    if (extend) {
      await questions.getByRole('button', { name: '自評相符' }).click();
      await submitDraft('先生は何をお書きですか。');
      assert.match(await questions.locator('.daily-mistake').innerText(), /書く.*寫.*読む/u);
      assert.equal(await questions.locator('[data-daily-grade="remembered"], [data-daily-meaning-only]').count(), 0);
      await questions.getByRole('button', { name: '安排再練' }).click();
      await submitDraft('明日、雨が降るのかな。');
      await questions.getByText('你輸入的說法與參考例句吻合。', { exact: true }).waitFor();
      await questions.locator('[data-daily-grade="remembered"]').click();
      await questions.getByRole('heading', { name: '程度檢查小結' }).waitFor();
      const saved = JSON.parse(await meaningPage.evaluate(key => localStorage.getItem(key), dailyStorageKey(null)));
      assert.equal(saved.diagnosis.outcomes.find(row => row.id === 'y4-l7-g006').first, 'exact');
    }
    await meaning.close();
  }

  const fullSentence = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 680 } });
  await fullSentence.route('https://**/*', route => route.abort());
  await fullSentence.addInitScript(({ key, day }) => {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, JSON.stringify({ version: 1, session: { id: 27, kind: 'diagnosis', day, turns: [
      { id: 'y1-l01-g003', mode: 'gap' }, { id: 'y1-l01-g003', mode: 'gap', retry: true },
      { id: 'y4-l9-g001', mode: 'apply' }
    ] } }));
  }, { key: dailyStorageKey(null), day });
  const sentencePage = await fullSentence.newPage();
  await watch(sentencePage);
  await sentencePage.goto(`${base}/#/courses`);
  await sentencePage.locator('[data-daily-open]').click();
  const sentenceDialog = sentencePage.locator('.daily-dialog');
  const submitSentence = async draft => {
    await sentenceDialog.locator('#daily-answer').fill(draft);
    await sentenceDialog.getByRole('button', { name: '查看答案' }).click();
    assert.equal(await sentenceDialog.locator('[data-daily-draft] p').innerText(), draft);
  };
  await submitSentence('わたしは教師です。');
  assert.match(await sentenceDialog.locator('.daily-mistake').innerText(), /「です」.*肯定.*否認/u);
  assert.equal(await sentenceDialog.locator('[data-daily-grade="remembered"]').count(), 0);
  await sentenceDialog.getByRole('button', { name: '安排再練' }).click();
  await submitSentence('私は教師ではありません。');
  await sentenceDialog.locator('[data-daily-grade="remembered"]').click();
  await submitSentence('です');
  assert.match(await sentenceDialog.locator('.daily-mistake').innerText(), /未說出閱讀.*問題.*完整/u);
  assert.equal(await sentenceDialog.locator('[data-daily-grade="remembered"], [data-daily-meaning-only]').count(), 0);
  await sentenceDialog.locator('#daily-recast-answer').fill('先生、何をお読みですか。');
  await sentenceDialog.getByRole('button', { name: '核對改寫' }).click();
  await sentenceDialog.getByRole('button', { name: '記錄改寫' }).click();
  await sentenceDialog.getByRole('heading', { name: '程度檢查小結' }).waitFor();
  await fullSentence.close();

  assert.deepEqual(errors, []);
  console.log('Daily context links passed for beginner and intermediate, guest, simulated signed-in, local private mode, back navigation, and offline reload.');
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
