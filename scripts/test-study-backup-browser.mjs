import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { createLocalServer } from './serve-local.mjs';
import { dailyStorageKey } from '../src/daily-store.mjs';
import { remedialStorageKey } from '../src/remedial-storage.mjs';
import { speakingStorageKey } from '../src/listening-speaking-store.mjs';
import { accountProgressKey, GUEST_PROGRESS_KEY, REVIEW_STORAGE_KEY } from '../src/progress-storage.mjs';
import { lessonWorkbookStorageKey } from '../src/lesson-workbook-storage.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const server = process.env.STUDY_BACKUP_TEST_URL ? null : await createLocalServer({ port: 0 });
const base = process.env.STUDY_BACKUP_TEST_URL || `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true });
const mobile = { viewport: { width: 320, height: 680 }, isMobile: true, deviceScaleFactor: 2, hasTouch: true,
  serviceWorkers: 'block', acceptDownloads: true };
const guest = dailyStorageKey(null);
const contrast = 'jp-study-contrast-review-v1:guest';
const remedial = remedialStorageKey(null);
const recent = 'jp-study-recent-lessons-v1:guest';
const lesson = 'y1-beginner-1-l01';
const reading = `jp-study-reading-practice-v1:guest:${lesson}:reading:exam`;
const queued = 'y1-l14-v027';
const day = '2026-12-31';
const prior = { version: 1, completed: 49 };
const other = dailyStorageKey('other');
const seen = 'jp-study-today';
const graded = 'jp-study-today-graded';
const speaking = speakingStorageKey(null);
const speakingRecord = {version:1, lessons:{'y4-intermediate-1-l05':{due:'2027-01-01', missed:['turns']}}};
const priorFlash = { version: 1, cards: { 'y1-l01-v003': { status: 'correct' } } };
const workbookLesson = 'y4-intermediate-1-l12';
const vocabularyBook = `${workbookLesson}:vocabulary`;
const grammarBook = `${workbookLesson}:grammar`;
const workbookKey = lessonWorkbookStorageKey(null);
const check = (page, name) => page.locator(`[data-study-backup="${name}"]`);
const read = (page, key) => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
const write = (page, key, value) => page.evaluate(({ key, value }) => localStorage.setItem(key, JSON.stringify(value)), { key, value });
const choose = (page, data) => check(page, 'file').setInputFiles({
  name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(data)
});
const openTools = async page => {
  await page.locator('[aria-controls="tools-dialog"]:visible').first().click();
  await page.locator('#tools-dialog').waitFor();
};
const closeModal = async (page, selector) => {
  await page.keyboard.press('Escape');
  await page.locator(selector).waitFor({ state: 'hidden' });
};
const download = async (page, name) => {
  const [result] = await Promise.all([page.waitForEvent('download', { timeout: 6000 }), check(page, name).click()]);
  assert.match(result.suggestedFilename(), /^japanese-study-[a-z-]+\d{4}-\d{2}-\d{2}\.json$/u);
  return readFile(await result.path(), 'utf8');
};

try {
  const context = await browser.newContext(mobile);
  await context.route('https://**/*', route => route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-12-31T05:00:08.000Z'));
  await page.goto(`${base}/#/review`);
  await page.locator('#flashcard').click();
  await page.locator('#bookmark-button').click();
  await page.waitForFunction(() => document.querySelector('#bookmark-button').getAttribute('aria-pressed') === 'true');
  await page.locator('#mark-incorrect-button').click();
  await page.waitForFunction(() => document.querySelector('#mark-incorrect-button').getAttribute('aria-pressed') === 'true');
  await page.locator('#next-button').click();
  await page.waitForFunction(({ seen, graded, day }) => JSON.parse(localStorage.getItem(seen))?.[day] === 1
    && JSON.parse(localStorage.getItem(graded))?.[day]?.length === 1, { seen, graded, day });
  await page.goto(`${base}/#/lesson/${workbookLesson}/vocabulary`);
  await page.locator('[data-card-front]').getByText('演奏会', { exact:true }).waitFor();
  const peer = await context.newPage();
  peer.setDefaultTimeout(12_000);
  await peer.goto(`${base}/#/lesson/${workbookLesson}/vocabulary`);
  for (let index = 0; index < 3; index++) await peer.locator('[data-act="next"]').click();
  const captureCard = (page, selector) => page.locator(selector).evaluate(card => ({
    front: card.querySelector('[data-card-front], [data-gcard-front]').textContent,
    back: card.querySelector('[data-card-back], [data-gcard-back]').textContent,
    expanded: card.getAttribute('aria-expanded'),
    focused: card === document.activeElement,
    scroll: scrollY
  }));
  await peer.locator('[data-vocab-card]').click();
  await peer.locator('[data-vocab-card]').focus();
  const vocabInProgress = await captureCard(peer, '[data-vocab-card]');
  assert.equal(vocabInProgress.expanded, 'true');
  assert.equal(vocabInProgress.focused, true);
  await peer.locator('[data-card-kicker]').getByText(/^4\s*\/\s*78/u).waitFor();
  await page.locator('[data-act="star"]').click();
  await page.locator('[data-act="wrong"]').click();
  await page.locator('[data-act="right"]').click();
  await peer.locator('[data-vocab-stats]').getByText(/2\s*\/\s*78.*50%/u).waitFor();
  await peer.locator('[data-card-kicker]').getByText(/^4\s*\/\s*78/u).waitFor();
  assert.deepEqual(await captureCard(peer, '[data-vocab-card]'), vocabInProgress);
  assert.equal((await read(page, guest))?.queued?.['y4-l12-v001'], undefined);
  const queue = page.locator('[data-workbook-queue]');
  await queue.getByText('將 1 張答錯卡加入練習清單').waitFor();
  await queue.click();
  await page.getByText('已將 1 張卡加入清單，可在今日練習查看。').waitFor();
  assert.equal((await read(page, guest)).queued['y4-l12-v001'], '2027-01-01');
  assert.equal(await queue.getAttribute('aria-disabled'), 'true');
  assert.equal((await read(page, workbookKey))[vocabularyBook].status['y4-l12-v001'], 'wrong');
  assert.equal((await read(page, GUEST_PROGRESS_KEY)).cards['y4-l12-v001'], undefined);
  await page.locator('[data-vocab-stats]').getByText(/2\s*\/\s*78.*50%/u).waitFor();
  await page.goto(`${base}/#/lesson/${workbookLesson}/grammar`);
  await page.locator('[data-grammar-tab="cards"]').click();
  await peer.goto(`${base}/#/lesson/${workbookLesson}/grammar`);
  await peer.locator('[data-grammar-tab="cards"]').click();
  await peer.locator('[data-gact="next"]').click();
  await peer.locator('[data-gcard]').click();
  await peer.locator('[data-gcard]').focus();
  const grammarInProgress = await captureCard(peer, '[data-gcard]');
  assert.equal(grammarInProgress.expanded, 'true');
  await page.locator('[data-gact="star"]').click();
  await page.locator('[data-gact="wrong"]').click();
  await page.waitForFunction(({ key, grammarBook }) => {
    const book = JSON.parse(localStorage.getItem(key))?.[grammarBook];
    return book?.stars.length === 1 && Object.values(book.status)[0] === 'wrong';
  }, { key: workbookKey, grammarBook });
  await peer.locator('[data-gcard-stats]').getByText(/已完成 1\s*\//u).waitFor();
  assert.deepEqual(await captureCard(peer, '[data-gcard]'), grammarInProgress);
  await peer.goto(`${base}/#/lesson/y4-intermediate-1-l07/vocabulary`);
  const sourceDisclosure = peer.locator('.study-vocabulary-source');
  await sourceDisclosure.waitFor({ state:'attached' });
  assert.equal(await sourceDisclosure.isVisible(), false);
  assert.equal(await peer.locator('[data-vocab-card] .study-source-original').count(), 0);
  await peer.locator('[data-vocab-card]').click();
  await sourceDisclosure.getByText('來源：第 7 課學校詞彙表', { exact:false }).waitFor();
  assert.equal(await sourceDisclosure.getByText('japanese_vocab_lv2_ch7.pdf.pdf', { exact:true }).isVisible(), false);
  await sourceDisclosure.getByText('查看原始檔名', { exact:true }).click();
  await sourceDisclosure.getByText('japanese_vocab_lv2_ch7.pdf.pdf', { exact:true }).waitFor();
  assert.equal(await peer.locator('[data-vocab-card]').getAttribute('aria-expanded'), 'true');
  await peer.close();
  await page.goto(`${base}/#/courses`);
  await write(page, other, { private: 'other-account' });
  await write(page, speaking, speakingRecord);
  await write(page, guest, { version: 1, strategy: 'breadth', queued: { [queued]: day },
    session: { id: 1, day, turns: [
      { id: 'y1-l01-g003', retry: false, mode: 'gap' },
      { id: 'y4-l12-g007', retry: false, mode: 'apply' },
      { id: 'y1-l06-v025', retry: false, mode: 'produce' },
      { id: 'y1-l06-v009', retry: false, mode: 'produce' },
      { id: 'y4-l11-g009', retry: false, mode: 'apply' },
      { id: 'y3-l1-v006', retry: false, mode: 'reading' }
    ], finished: null },
    parked: { id: 2, day, kind: 'extra', finished: null, turns: [
      { id: 'y2-l26-v028', mode: 'reading', retry: false, result: 'remembered' },
      { id: 'y3-l47-g001', mode: 'apply', retry: false }
    ] } });
  await page.locator('[data-daily-open]').click();
  let modal = page.locator('.daily-dialog');
  await modal.locator('#daily-answer').fill('ではない');
  await modal.getByRole('button', { name: '查看答案' }).click();
  await modal.locator('[data-daily-grade="again"]').click();
  await modal.locator('[data-daily-hint]').click();
  await page.waitForFunction(key => {
    const session = JSON.parse(localStorage.getItem(key)).session;
    return session.turns[0].result === 'again' && session.turns[1].hinted;
  }, guest);
  const draftText = '復元前の下書き';
  await modal.locator('#daily-answer').fill(draftText);
  await closeModal(page, '.daily-dialog');

  await page.locator('#discover-query').fill('たら');
  await page.locator('[data-discover-result="tara"]').click();
  modal = page.locator('.discover-dialog');
  await modal.locator('[data-trail-reveal]').click();
  await modal.locator('[data-trail-choice="0"]').click();
  await page.waitForFunction(key => Boolean(localStorage.getItem(key)), contrast);
  await closeModal(page, '.discover-dialog');

  await page.goto(`${base}/#/lesson/y4-intermediate-1-l12/exercises`);
  await page.locator('#start-lesson-exercises').click();
  await page.locator('#remedial-recall').fill('自分の答え');
  await page.locator('#reveal-remedial-options').click();
  await page.locator('[data-answer="o0"]').click();
  await page.locator('#question-feedback-title').waitFor();

  await page.goto(`${base}/#/lesson/${lesson}/grammar`);
  await page.waitForFunction(({ key, lesson }) => JSON.parse(localStorage.getItem(key))?.[0]?.key === lesson, { key: recent, lesson });
  await page.goto(`${base}/#/lesson/${lesson}/reading?mode=extension`);
  await page.locator('[data-reader-mode="practice"]').click();
  await page.locator('[data-practice-mode="exam"]').click();
  await page.getByRole('button', { name: '開始模擬考試' }).click();
  await page.locator('.rp-assessment input[type=radio]').first().check();
  await page.getByRole('button', { name: '確定答案' }).click();
  await page.waitForFunction(key => Object.keys(JSON.parse(localStorage.getItem(key))?.answers || {}).length === 1, reading);
  await page.goto(`${base}/#/courses`);
  await openTools(page);
  assert.equal(await check(page, 'scope').textContent(), '目前範圍：訪客');
  const source = await download(page, 'export');
  assert.equal(source.includes(draftText), false, 'the portable export omits the ungraded draft');
  assert.equal(await page.evaluate(text => JSON.stringify(sessionStorage).includes(text), draftText), true);
  const file = JSON.parse(source);
  const exported = file.records;
  assert.equal(file.version, 3);
  assert.equal(exported.workbooks[vocabularyBook].stars.length, 1);
  assert.deepEqual(Object.values(exported.workbooks[vocabularyBook].status), ['wrong', 'right']);
  assert.equal(exported.workbooks[grammarBook].stars.length, 1);
  assert.deepEqual(Object.values(exported.workbooks[grammarBook].status), ['wrong']);
  const [gradedCard] = exported.flashGraded[day];
  assert.equal(exported.flashcards.cards[gradedCard].status, 'incorrect');
  assert.equal(exported.flashcards.cards[gradedCard].bookmarked, true);
  assert.equal(exported.flashViewed[day], 1);
  assert.equal(exported.daily.queued[queued], day);
  assert.equal(exported.daily.session.turns[0].reveal, 'mistake');
  assert.equal(exported.daily.session.turns[1].hinted, true);
  assert.ok(exported.contrast.tara['y2-l25-g001']);
  assert.equal(Object.values(exported.remedial.session.attempts)[0], '自分の答え');
  assert.equal(exported.recent[0].key, lesson);
  assert.equal(Object.keys(exported[`${lesson}:reading:exam`].answers).length, 1);
  assert.deepEqual(exported.speaking, speakingRecord);
  assert.equal(source.includes('other-account'), false);

  await write(page, remedial, prior);
  await write(page, GUEST_PROGRESS_KEY, priorFlash);
  await write(page, REVIEW_STORAGE_KEY, priorFlash);
  await write(page, seen, { [day]: 9 });
  await write(page, graded, { [day]: ['y1-l01-v003'] });
  await write(page, speaking, {version:1, lessons:{}});
  await choose(page, '{');
  assert.equal(await check(page, 'preview').isVisible(), false);
  await page.getByText('未能讀取檔案中的 JSON。').waitFor();
  await choose(page, source);
  await check(page, 'preview').waitFor();
  assert.deepEqual(await read(page, remedial), prior, 'preview does not write');
  const summary = name => check(page, 'counts').locator('li').filter({has:page.getByText(name, {exact:true})})
    .locator('span:last-child').innerText();
  assert.match(await summary('今日練習'), /進行中：今日練習，已作答 1／6 題.*已暫停：額外練習，已作答 1／2 題/u);
  assert.match(await summary('句型辨析'), /^還原後：1 題待重溫(?:、1 筆作答紀錄)?$/u);
  assert.match(await summary('五題補弱'), /已作答 1／5 題/u);
  assert.match(await summary('閱讀及聆聽練習'), /1 組進行中，合共已作答 1／\d+ 題/u);
  assert.match(await summary('訪客跨課閃卡'), /1 張答錯、1 張收藏.*1 次瀏覽.*1 筆每日作答紀錄/u);
  assert.equal(await summary('口說重練'), '還原後：1 課待重練');
  assert.match(await summary('課內生字卡及文法記憶卡'), /2 個卡組、1 張答對、2 張答錯、2 張收藏/u);
  const modalLayout = await check(page, 'confirm').evaluate(button => {
    button.scrollIntoView();
    const rect = button.getBoundingClientRect();
    return { visible: button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)),
      minHeight: rect.height, overflows: button.closest('dialog').scrollWidth > innerWidth };
  });
  assert.deepEqual({ visible: modalLayout.visible, overflows: modalLayout.overflows }, { visible: true, overflows: false });
  assert.ok(modalLayout.minHeight >= 44);
  await check(page, 'cancel').click();
  assert.deepEqual(await read(page, remedial), prior);
  assert.deepEqual(await read(page, GUEST_PROGRESS_KEY), priorFlash);
  assert.deepEqual(await read(page, REVIEW_STORAGE_KEY), priorFlash);
  assert.deepEqual(await read(page, seen), { [day]: 9 });

  await choose(page, source);
  await check(page, 'preview').waitFor();
  await write(page, guest, { version: 1 });
  await check(page, 'confirm').click();
  await page.getByText('帳戶範圍或本機紀錄已變更。請重新選擇檔案並確認。').waitFor();
  assert.deepEqual(await read(page, remedial), prior);

  await choose(page, source);
  await page.evaluate(key => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException('quota', 'QuotaExceededError');
      return write.call(this, name, value);
    };
    window.resetBackupWrite = () => { Storage.prototype.setItem = write; };
  }, remedial);
  await check(page, 'confirm').click();
  await page.getByText('還原時無法寫入。本機紀錄已回復至還原前的狀態。').waitFor();
  assert.deepEqual(await read(page, guest), { version: 1 });
  assert.deepEqual(await read(page, remedial), prior);
  await page.evaluate(() => window.resetBackupWrite());

  const broken = '{"version":1,"session": ';
  await page.evaluate(({ key, broken }) => localStorage.setItem(key, broken), { key: guest, broken });
  await choose(page, source);
  await check(page, 'damaged').waitFor();
  assert.equal(await check(page, 'confirm').isEnabled(), false);
  assert.equal(await page.evaluate(key => localStorage.getItem(key), guest), broken);
  assert.equal(await check(page, 'damaged-file').isVisible(), false);
  await check(page, 'confirm-damaged').check();
  await check(page, 'confirm').click();
  await page.getByText('已還原本機紀錄。關閉工具後會重新載入頁面。').waitFor();
  assert.equal(await page.evaluate(text => JSON.stringify(sessionStorage).includes(text), draftText), false,
    'restoration clears the same-tab draft before reload');
  for (const [key, name] of [[guest, 'daily'], [contrast, 'contrast'], [remedial, 'remedial'],
    [recent, 'recent'], [reading, `${lesson}:reading:exam`], [speaking, 'speaking'],
    [GUEST_PROGRESS_KEY, 'flashcards'], [REVIEW_STORAGE_KEY, 'flashcards'], [seen, 'flashViewed'], [graded, 'flashGraded']]) {
    assert.deepEqual(await read(page, key), exported[name], name);
  }
  assert.deepEqual(await read(page, other), { private: 'other-account' });
  const previous = JSON.parse(await download(page, 'previous')).records;
  assert.deepEqual(previous.remedial, prior);
  assert.deepEqual(previous.flashcards, priorFlash);
  const damaged = JSON.parse(await download(page, 'damaged-file'));
  assert.equal(damaged.format, 'japanese-study-damaged-device-records');
  assert.equal(damaged.records.daily, broken);
  assert.equal(JSON.stringify(damaged).includes('other-account'), false);
  await Promise.all([page.waitForEvent('load'), page.locator('#close-tools').click()]);
  await page.locator('[data-daily-open]').waitFor();
  await page.locator('[data-daily-open]').click();
  await page.locator('.daily-dialog .daily-progress').getByText(/2\s*\/\s*6/u).waitFor();
  await closeModal(page, '.daily-dialog');
  await page.goto(`${base}/#/review`);
  await page.waitForFunction(() => document.querySelector('#mark-incorrect-button')?.getAttribute('aria-pressed') === 'true'
    && document.querySelector('#bookmark-button')?.getAttribute('aria-pressed') === 'true');
  await openTools(page);
  await choose(page, JSON.stringify({ ...file, version: 1, records: { remedial: prior } }));
  await check(page, 'confirm').click();
  await page.getByText('已還原本機紀錄。關閉工具後會重新載入頁面。').waitFor();
  assert.deepEqual(await read(page, GUEST_PROGRESS_KEY), exported.flashcards);
  assert.deepEqual(await read(page, guest), exported.daily);
  assert.deepEqual(await read(page, reading), exported[`${lesson}:reading:exam`]);
  assert.deepEqual(await read(page, workbookKey), exported.workbooks);
  assert.deepEqual(errors, []);
  await context.close();

  const fresh = await browser.newContext(mobile);
  await fresh.route('https://**/*', route => route.abort());
  const freshPage = await fresh.newPage();
  await freshPage.goto(`${base}/#/courses`);
  await openTools(freshPage);
  await choose(freshPage, source);
  await check(freshPage, 'confirm').click();
  await freshPage.getByText('已還原本機紀錄。關閉工具後會重新載入頁面。').waitFor();
  await Promise.all([freshPage.waitForEvent('load'), freshPage.locator('#close-tools').click()]);
  await freshPage.goto(`${base}/#/lesson/${workbookLesson}/vocabulary`);
  await freshPage.locator('[data-vocab-stats]').getByText(/2\s*\/\s*78.*50%/u).waitFor();
  assert.equal(await freshPage.locator('[data-act="star"]').getAttribute('aria-pressed'), 'true');
  await freshPage.goto(`${base}/#/lesson/${workbookLesson}/grammar`);
  await freshPage.locator('[data-grammar-tab="cards"]').click();
  await freshPage.locator('[data-gcard-stats]').getByText(/已完成 1\s*\//u).waitFor();
  assert.equal(await freshPage.locator('[data-gact="star"]').getAttribute('aria-pressed'), 'true');
  const oldLesson = 'y4-intermediate-1-l11';
  const oldKey = `jp-study-vocab-wb-v2:${oldLesson}`;
  const legacyRaw = '  {"status":{"y4-l11-v001":"right"},"stars":["y4-l11-v001"],"listQuery":"selected text"}  ';
  await freshPage.evaluate(({ oldKey, legacyRaw }) => localStorage.setItem(oldKey, legacyRaw), { oldKey, legacyRaw });
  await freshPage.goto(`${base}/#/lesson/${oldLesson}/vocabulary`);
  await freshPage.getByText('查看舊版共用紀錄').click();
  await freshPage.locator('.lesson-workbook-legacy li').getByText('答對、已收藏').waitFor();
  assert.equal(Object.hasOwn(await read(freshPage, workbookKey), `${oldLesson}:vocabulary`), false);
  await freshPage.getByRole('button', { name:'複製到訪客的本課閃卡' }).click();
  await freshPage.getByText('已複製到訪客閃卡。舊版紀錄仍保存在此瀏覽器。').waitFor();
  assert.equal(await freshPage.evaluate(key => localStorage.getItem(key), oldKey), legacyRaw);
  assert.equal((await read(freshPage, workbookKey))[`${oldLesson}:vocabulary`].status['y4-l11-v001'], 'right');
  await fresh.close();

  const accounts = await browser.newContext(mobile);
  const origin = 'https://backup-fixture.test';
  const modules = {
    'firebase-app.js': 'export const getApps = () => []; export const initializeApp = () => ({});',
    'firebase-auth.js': `export const getAuth = () => ({}); export const browserLocalPersistence = {};
      export const setPersistence = async () => {};
      export const onAuthStateChanged = (_, callback) => {
        window.backupTestSignIn = uid => callback(uid ? { uid } : null);
        window.backupTestSignIn('alpha');
      };`,
    'firebase-firestore.js': `export const getFirestore = () => ({}); export const collection = (_, ...path) => path;
      export const getDocs = async () => ({ docs:[] });`
  };
  await accounts.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) {
      const response = await fetch(base + url.pathname + url.search);
      return route.fulfill({ status: response.status, contentType: response.headers.get('Content-Type') ?? undefined,
        body: Buffer.from(await response.arrayBuffer()) });
    }
    const module = url.hostname === 'www.gstatic.com' && modules[url.pathname.split('/').at(-1)];
    return module ? route.fulfill({ body: module, contentType: 'application/javascript',
      headers: { 'Access-Control-Allow-Origin': '*' } }) : route.abort();
  });
  const fixture = await accounts.newPage();
  fixture.setDefaultTimeout(12_000);
  const alphaWorkbook = lessonWorkbookStorageKey('alpha');
  const betaWorkbook = lessonWorkbookStorageKey('beta');
  const betaBook = { [vocabularyBook]: { status:{ 'y4-l12-v001':'wrong' }, stars:[] } };
  await fixture.addInitScript(({ guest, alpha, beta, workbookKey, guestBooks, betaWorkbook, betaBook, legacyKey }) => {
    localStorage.setItem(guest, '{"version":1,"completed":11}');
    localStorage.setItem(alpha, '{"version":1,"completed":21}');
    localStorage.setItem(beta, '{"version":1,"completed":31}');
    localStorage.setItem(workbookKey, JSON.stringify(guestBooks));
    localStorage.setItem(betaWorkbook, JSON.stringify(betaBook));
    localStorage.setItem(legacyKey, '{"status":{"y4-l12-v001":"wrong"},"stars":["y4-l12-v001"]}');
    for (const uid of ['alpha', 'beta']) localStorage.setItem(`jp-study-sync-migration-${uid}`, 'cloud');
  }, { guest: remedial, alpha: remedialStorageKey('alpha'), beta: remedialStorageKey('beta'),
    workbookKey, guestBooks: exported.workbooks, betaWorkbook, betaBook, legacyKey:`jp-study-vocab-wb-v2:${workbookLesson}` });
  await fixture.goto(`${origin}/#/lesson/${workbookLesson}/vocabulary`);
  await fixture.waitForFunction(() => typeof window.backupTestSignIn === 'function');
  await fixture.locator('[data-vocab-stats]').getByText(/0\s*\/\s*78/u).waitFor();
  assert.equal(await fixture.getByText('查看舊版共用紀錄').count(), 0);
  await fixture.locator('[data-act="star"]').click();
  await fixture.locator('[data-act="right"]').click();
  await fixture.waitForFunction(({ key, book }) => {
    const stored = JSON.parse(localStorage.getItem(key))?.[book];
    return stored?.status['y4-l12-v001'] === 'right' && stored.stars.includes('y4-l12-v001');
  }, { key:alphaWorkbook, book:vocabularyBook });
  const alphaBooks = await read(fixture, alphaWorkbook);
  await fixture.evaluate(key => {
    let held;
    window.heldWorkbook = new Promise(resolve => { held = resolve; });
    void navigator.locks.request(key, () => new Promise(resolve => {
      window.releaseWorkbook = resolve;
      held();
    }));
  }, alphaWorkbook);
  await fixture.evaluate(() => window.heldWorkbook);
  await fixture.locator('[data-act="wrong"]').click();
  await fixture.evaluate(() => window.backupTestSignIn('beta'));
  await fixture.locator('[data-vocab-stats]').getByText(/1\s*\/\s*78.*0%/u).waitFor();
  assert.equal(await fixture.getByText('查看舊版共用紀錄').count(), 0);
  await fixture.evaluate(() => window.backupTestSignIn('alpha'));
  await fixture.locator('[data-vocab-stats]').getByText(/1\s*\/\s*78.*100%/u).waitFor();
  await fixture.evaluate(async key => {
    window.releaseWorkbook();
    await navigator.locks.request(key, () => {});
  }, alphaWorkbook);
  assert.deepEqual(await read(fixture, alphaWorkbook), alphaBooks, 'blocked write from an earlier account session must be dropped');
  assert.deepEqual(await read(fixture, betaWorkbook), betaBook);
  assert.deepEqual(await read(fixture, workbookKey), exported.workbooks);
  await fixture.locator('[data-act="wrong"]').click();
  await fixture.locator('[data-workbook-queue]').getByText('將 1 張答錯卡加入練習清單').waitFor();
  await fixture.waitForFunction(({ key, book }) =>
    Object.values(JSON.parse(localStorage.getItem(key))?.[book]?.status || {}).includes('wrong'),
    { key:alphaWorkbook, book:vocabularyBook });
  const alphaUpdatedBooks = await read(fixture, alphaWorkbook);
  const alphaMissed = Object.keys(alphaUpdatedBooks[vocabularyBook].status)
    .find(id => alphaUpdatedBooks[vocabularyBook].status[id] === 'wrong');
  const alphaDaily = dailyStorageKey('alpha');
  await fixture.evaluate(key => {
    let held;
    window.heldQueue = new Promise(resolve => { held = resolve; });
    void navigator.locks.request(key, () => new Promise(resolve => {
      window.releaseQueue = resolve;
      held();
    }));
  }, alphaDaily);
  await fixture.evaluate(() => window.heldQueue);
  await fixture.locator('[data-workbook-queue]').click();
  await fixture.waitForFunction(key =>
    navigator.locks.query().then(info => info.pending.some(lock => lock.name === key)), alphaDaily);
  await fixture.evaluate(async () => {
    await window.backupTestSignIn('beta');
    await window.backupTestSignIn('alpha');
  });
  await fixture.evaluate(async key => {
    window.releaseQueue();
    await navigator.locks.request(key, () => {});
  }, alphaDaily);
  assert.equal((await read(fixture, alphaDaily))?.queued?.[alphaMissed], undefined, 'a queued action from an obsolete account session must be dropped');
  await fixture.locator('[data-workbook-queue]').click();
  await fixture.getByText('已將 1 張卡加入清單，可在今日練習查看。').waitFor();
  assert.ok((await read(fixture, alphaDaily)).queued[alphaMissed]);
  assert.equal((await read(fixture, dailyStorageKey('beta')))?.queued?.[alphaMissed], undefined);
  assert.equal((await read(fixture, guest))?.queued?.[alphaMissed], undefined);
  await fixture.goto(`${origin}/#/courses`);
  await openTools(fixture);
  await fixture.getByText('目前範圍：已登入帳戶').waitFor();
  const alpha = await download(fixture, 'export');
  assert.equal(JSON.parse(alpha).scope, 'alpha');
  assert.equal(JSON.parse(alpha).records.remedial.completed, 21);
  assert.equal(JSON.parse(alpha).records.flashcards, undefined);
  assert.deepEqual(JSON.parse(alpha).records.workbooks, alphaUpdatedBooks);
  const syncedAlpha = await read(fixture, accountProgressKey('alpha'));
  assert.ok(syncedAlpha);
  await choose(fixture, source);
  await fixture.getByText('備份屬於另一個帳戶或訪客。請切換至原本的帳戶範圍。').waitFor();
  assert.deepEqual(await read(fixture, accountProgressKey('alpha')), syncedAlpha);
  await choose(fixture, alpha);
  await check(fixture, 'preview').waitFor();
  await fixture.evaluate(() => window.backupTestSignIn('beta'));
  await check(fixture, 'preview').waitFor({ state: 'hidden' });
  await choose(fixture, alpha);
  await fixture.getByText('備份屬於另一個帳戶或訪客。請切換至原本的帳戶範圍。').waitFor();
  assert.equal((await read(fixture, remedialStorageKey('beta'))).completed, 31);
  assert.equal((await read(fixture, remedial)).completed, 11);
  await fixture.evaluate(() => window.backupTestSignIn(null));
  await fixture.getByText('目前範圍：訪客').waitFor();
  assert.equal(JSON.parse(await download(fixture, 'export')).records.remedial.completed, 11);
  await accounts.close();
  console.log('Mobile backup preserves daily, contrast, remedial, recent and reading practice records. Writes roll back on failure, and account switching invalidates previews.');
} finally {
  await browser.close();
  if (server) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}
