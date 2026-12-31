import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createLocalServer } from './serve-local.mjs';
import { buildCatalog } from '../src/course-catalog.mjs';
import { getIntermediateReadingLesson, publicIntermediateReaders } from '../src/intermediate-reading-lessons.mjs';
import { buildRemedialBank } from '../src/remedial.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const sourceRoot = process.env.JP_STUDY_PRIVATE_TEST_ROOT;
const screenshots = process.env.AUDIT_SCREENSHOT_DIR;
const studyManifest = JSON.parse(await readFile(new URL('../data/manifest.json', import.meta.url)));
const items = (await Promise.all(studyManifest.lessons.flatMap(lesson => ['vocabulary', 'grammar'].map(async type =>
  JSON.parse(await readFile(new URL(`../${lesson[type].slice(2)}`, import.meta.url))).map(item => ({ ...item, type }))
)))).flat();
const bank = buildRemedialBank(buildCatalog(studyManifest, items), items);
const byId = new Map(bank.map(question => [question.id, question]));
const progressKey = 'jp-study-flashcard-review-progress';
const remedialKey = 'jp-study-remedial-v1';
const recentGuestKey = 'jp-study-recent-lessons-v1:guest';
const recentAccountKey = 'jp-study-recent-lessons-v1:account:browser-test-account';
const seededAccountRecent = [{ key: 'y4-intermediate-1-l12', module: 'grammar' }];
const yearCounts = [[1, 20], [2, 20], [3, 14], [4, 8]];
const seeded = {
  version: 1, cards: {
    'y1-l01-v001': { status: 'incorrect', bookmarked: true, lastReviewed: '2026-11-16T12:00:00Z' },
    'y3-i1-l01-g001': { status: 'correct', bookmarked: true, lastReviewed: '2026-11-15T12:00:00Z' },
    'legacy-reference-id': { bookmarked: true }
  }
};

const browser = await chromium.launch({
  headless: true, ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {})
});
const server = await createLocalServer({ privateRoot: sourceRoot, dialogueRoot: process.env.JP_STUDY_DIALOGUE_ROOT, port: 0 });
const base = `http://127.0.0.1:${server.address().port}`;
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
const errors = [];
const remote = [];
context.on('request', request => {
  if (/^https?:/.test(request.url()) && !request.url().startsWith(base)) remote.push(request.url());
});
await context.route('https://**/*', route => route.abort());
await context.addInitScript(({ key, progress, accountKey, accountRecent, origin }) => {
  if (window !== window.top || location.origin !== origin) return;
  if (!localStorage.getItem('course-browser-progress-seeded')) {
    localStorage.setItem(key, JSON.stringify(progress));
    localStorage.setItem(accountKey, JSON.stringify(accountRecent));
    localStorage.setItem('course-browser-progress-seeded', '1');
  }
}, { key: progressKey, progress: seeded, accountKey: recentAccountKey, accountRecent: seededAccountRecent, origin: base });
const page = await context.newPage();
page.setDefaultTimeout(12000);
page.on('pageerror', error => errors.push(error.message));
const readLocal = key => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
const route = path => page.goto(`${base}/#${path}`);
const waitRoute = path => page.waitForURL(url => url.hash === `#${path}`);
const waitForCount = (selector, count) => page.waitForFunction(
  ([selector, count]) => document.querySelectorAll(selector).length === count, [selector, count]
);
const waitForFocus = selector => page.waitForFunction(selector => document.activeElement.matches(selector), selector);
const waitForScroll = y => page.waitForFunction(y => Math.abs(window.scrollY - y) <= 2, y);
const center = locator => locator.evaluate(node => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
const tools = page.locator('#tools-dialog');
const openTools = () => page.locator('#tools-button').click();
const closeTools = async () => {
  await page.keyboard.press('Escape');
  await tools.waitFor({ state: 'hidden' });
};
const waitOfflineState = state => page.waitForFunction(state => navigator.serviceWorker.controller
  && document.querySelector('#offline-status').dataset.state === state, state);
const lessonPath = './data/course-boot.json';
const year4ReaderKeys = Array.from({ length: 8 }, (_, index) => `y4-intermediate-1-l${String(index + 5).padStart(2, '0')}`);
const publicLesson5Url = publicIntermediateReaders[0].url;
const lesson5Fixture = (() => {
  const sourcePageId = `${year4ReaderKeys[0]}-p-11`;
  const textOf = tokens => tokens.map(token => typeof token === 'string' ? token : token.text).join('');
  const studyBlocks = [7, 3, 5].map((count, index) => ({
    blockId: `sample-p${index + 1}`,
    sentences: Array.from({ length: count }, (_, number) => ({
      id: `sample-p${index + 1}-s${number + 1}`, tokens: [{ text: '試験', reading: 'しけん' }, ` ${index + 1}-${number + 1} です。`]
    }))
  }));
  const blocks = studyBlocks.map(block => ({ id: block.blockId, text: block.sentences.map(sentence => textOf(sentence.tokens)).join('') }));
  const hash = values => createHash('sha256').update(JSON.stringify(values)).digest('hex');
  const recordings = getIntermediateReadingLesson(year4ReaderKeys[0]).recording.paragraphAudio;
  return {
    payload: {
      version: 1, title: '試験用の記事', titleTokens: [{ text: '試験用', reading: 'しけんよう' }, 'の', { text: '記事', reading: 'きじ' }],
      guide: '按文章回答問題。',
      reader: { version: 1, sourcePageId, blocks },
      study: { version: 1, sourcePageId, blocks: studyBlocks },
      translations: Object.fromEntries(blocks.map((block, index) => [block.id, `第 ${index + 1} 段測試譯文。`])),
      questions: blocks.map((block, index) => ({
        prompt: `第 ${index + 1} 段是甚麼文章？`, choices: ['測試', '通知', '新聞'], answer: 0, evidence: block.id
      }))
    },
    fingerprints: [
      [recordings.textHash, hash(blocks.map(block => block.text))],
      [recordings.sentenceHash, hash(studyBlocks.flatMap(block => block.sentences.map(sentence => textOf(sentence.tokens))))]
    ]
  };
})();
const corePack = () => page.evaluate(async path => {
  for (const name of await caches.keys()) {
    if (!name.startsWith('jp-study-offline-')) continue;
    const cache = await caches.open(name);
    if (await cache.match(path)) return name;
  }
  return null;
}, lessonPath);
const privateEntries = () => page.evaluate(async () => {
  const name = 'jp-study-private-v1';
  if (!await caches.has(name)) return [];
  return (await (await caches.open(name)).keys()).map(request => request.url).sort();
});
const downloadCore = async () => {
  await openTools();
  const progressObserved = await page.evaluateHandle(() => {
    const progress = document.querySelector('#offline-progress');
    const cancel = document.querySelector('#offline-cancel');
    let seen = false;
    const observer = new MutationObserver(() => {
      if (!progress.hidden && !cancel.hidden && progress.value > 0 && progress.value <= progress.max) seen = true;
    });
    observer.observe(progress, { attributes: true });
    return () => {
      observer.disconnect();
      return seen;
    };
  });
  await tools.locator('#offline-download').click();
  await waitOfflineState('ready');
  assert.equal(await progressObserved.evaluate(stop => stop()), true, 'download exposes progress and Cancel before it completes');
  await progressObserved.dispose();
  await closeTools();
  const name = await corePack();
  assert.ok(name, 'the core pack contains lesson assets after download');
  return name;
};
const filename = async (name, target = page) => {
  if (!screenshots) return;
  await mkdir(screenshots, { recursive: true });
  await target.screenshot({ path: join(screenshots, name), animations: 'disabled' });
};

const verifyLesson5Reader = async target => {
  const reader = target.locator('#intermediate-reader-entry');
  await reader.locator('.reader-block').first().waitFor();
  assert.equal(await reader.locator('.reader-block').count(), 3);
  assert.equal(await reader.locator('.reader-sentence').count(), 15);
  await reader.locator('[data-reader-translation]').click();
  assert.equal(await reader.locator('.reader-translation:visible').count(), 3);
  await reader.locator('[data-reader-furigana]').click();
  assert.equal(await reader.locator('rt:visible').count(), 0);
  await reader.locator('[data-reader-furigana]').click();
  await reader.locator('[data-dock-speed]').selectOption('0.75');
  assert.equal(await reader.locator('audio').evaluate(a => a.playbackRate), 0.75);
  assert.equal(await reader.locator('a[href*="drive.google.com"], a[href*="docs.google.com"], a[href$=".pdf"]').count(), 0);
  await reader.locator('[data-reader-more] summary').click();
  await reader.locator('[data-jpy5-practice-mode="questions"]').click();
  await reader.locator('[data-intermediate-practice]').waitFor();
  await reader.locator('[data-reader-mode="original"]').click();
};

const verifyShortReader = async target => {
  const initialViewport = target.viewportSize();
  const reader = target.locator('#intermediate-reader-entry');
  for (const [width, height] of [[320, 568], [568, 320], [667, 375], [390, 844], [768, 1024], [1280, 900]]) {
    await target.setViewportSize({ width, height });
    await target.evaluate(() => { document.activeElement.blur(); window.scrollTo(0, 0); });
    const first = reader.locator('.reader-block > p:not(.reader-translation)').first();
    const dock = reader.locator('.intermediate-audio-dock');
    const retry = dock.locator('[data-audio-status] button');
    const inline = height < 340;
    if (inline) {
      await retry.waitFor();
      assert.equal(await dock.evaluate(el => getComputedStyle(el).position), 'static');
    }
    const text = await first.boundingBox();
    const player = await dock.boundingBox();
    const readable = Math.min(player.y, height) - text.y;
    assert.ok(readable >= (inline || height === 375 ? 58 : 100),
      `the player leaves space for the reading at ${width}×${height} (text ${text.y}, player ${player.y})`);
    assert.equal(await target.evaluate(() => document.documentElement.scrollWidth), width);
    const tabs = reader.locator('[data-intermediate-tabs] a');
    assert.equal(await tabs.count(), 5);
    assert.ok(await tabs.evaluateAll(links => links.every(link => link.getClientRects().length > 0)));
    if (width !== 320 && !inline && height !== 375) continue;
    const aids = reader.locator('[data-reader-mode-controls] button');
    assert.equal(await aids.evaluateAll(buttons => new Set(buttons.map(button => button.offsetTop)).size), 1);
    const practiceMenu = reader.locator('[data-reader-more] summary');
    await practiceMenu.press('Enter');
    await target.keyboard.press('Tab');
    assert.equal(await reader.locator('[data-jpy5-practice-mode="questions"]').evaluate(button => button === document.activeElement), true);
    await target.keyboard.press('Enter');
    await reader.locator('[data-intermediate-practice]').waitFor();
    await reader.locator('[data-reader-mode="original"]').press('Enter');
    await first.waitFor();
    const repeat = reader.locator('[data-dock-loop]');
    await repeat.press('Enter');
    assert.equal(await repeat.getAttribute('aria-pressed'), 'true');
    await repeat.press('Enter');
    assert.equal(await repeat.getAttribute('aria-pressed'), 'false');
    if (inline) {
      await target.keyboard.press('Tab');
      assert.equal(await retry.evaluate(button => button === document.activeElement), true,
        'tabbing from the inline player reaches the recording retry');
    }
    if (await retry.isVisible()) {
      assert.equal(await retry.evaluate(button => {
        const {x, y, width, height} = button.getBoundingClientRect();
        return document.elementFromPoint(x + width / 2, y + height / 2) === button;
      }), true, 'the compact player exposes the recording retry to touch');
    }
  }
  await target.setViewportSize(initialViewport);
};

const sharedReader = (target, key) => target.locator(`#intermediate-reader-entry[data-lesson-key="${key}"][data-view="reading"]`);
const sharedRoute = key => `#/lesson/${key}/reading`;
const verifyReaderNavigation = async (entry, index) => {
  const key = year4ReaderKeys[index];
  const tabs = entry.locator('[data-intermediate-tabs] a');
  assert.deepEqual(await tabs.evaluateAll(links => links.map(link => link.getAttribute('href'))),
    ['vocabulary', 'grammar', 'reading', 'listening', 'exercises'].map(module => `#/lesson/${key}/${module}`));
  assert.equal(await entry.locator('[data-intermediate-tabs] [aria-current="page"]').getAttribute('href'), sharedRoute(key));
  for (const neighbour of [year4ReaderKeys[index - 1], year4ReaderKeys[index + 1]].filter(Boolean)) {
    assert.equal(await entry.locator(`.lesson-neighbours a[href="${sharedRoute(neighbour)}"]`).count(), 1);
  }
};
const verifyCoreLifecycle = async () => {
  await waitOfflineState('online');
  const privateDownloads = await privateEntries();
  const learningKeys = [progressKey, remedialKey, recentGuestKey, recentAccountKey];
  const savedProgress = await Promise.all(learningKeys.map(readLocal));
  await downloadCore();
  assert.deepEqual(await privateEntries(), privateDownloads, 'the core download leaves private assets as they were');
  await openTools();
  await tools.locator('#offline-remove').click();
  await waitOfflineState('removed');
  assert.equal(await corePack(), null, 'removal deletes core lesson assets');
  assert.deepEqual(await privateEntries(), privateDownloads, 'removal preserves private downloads');
  assert.deepEqual(await Promise.all(learningKeys.map(readLocal)), savedProgress,
    'removal preserves bookmarks, quiz progress and recently opened lessons');
  await closeTools();
  await page.reload();
  await waitOfflineState('removed');
  await waitForCount('.course-year-card', 4);
  assert.equal(await corePack(), null, 'reload after removal keeps the app online-only');

  const name = await downloadCore();
  const manifestRemoved = await page.evaluate(async name => (await caches.open(name)).delete('./data/manifest.json'), name);
  assert.equal(manifestRemoved, true, 'test invalidates the downloaded manifest in its disposable profile');
  await context.setOffline(true);
  await page.reload();
  await waitOfflineState('incomplete');
  await openTools();
  assert.equal(await tools.locator('#offline-status').isVisible(), true, 'the offline reload reports the incomplete pack');
  await filename('tools-offline-incomplete-mobile.png');
  await closeTools();

  await context.setOffline(false);
  await page.reload();
  await waitForCount('.course-year-card', 4);
  await waitOfflineState('incomplete');
  await downloadCore();
};

try {
  const slowContext = await browser.newContext({ serviceWorkers: 'block' });
  const slowPage = await slowContext.newPage();
  let releaseReference;
  const referenceGate = new Promise(resolve => { releaseReference = resolve; });
  try {
    await slowPage.route(url => url.pathname.endsWith('/data/course-boot.json'), target => target.abort());
    await slowPage.route(url => url.pathname.endsWith('/data/year1/lesson03/reference.json'), async target => {
      await referenceGate;
      await target.continue();
    });
    await slowPage.goto(`${base}/#/lesson/y1-beginner-1-l01/reading`);
    await slowPage.locator('#unified-reading-text').waitFor({ timeout: 12000 });
    await slowPage.goto(`${base}/#/lesson/y1-beginner-1-l03/grammar?item=y1-l03-r001`);
    await slowPage.locator('[data-missing-source]').waitFor({ timeout: 12000 });
    releaseReference();
    await slowPage.locator('#source-y1-l03-r001').waitFor({ timeout: 12000 });
    await slowPage.waitForFunction(() => document.activeElement.id === 'source-y1-l03-r001');
  } finally {
    releaseReference();
    await slowContext.close();
  }
  const startupData = new Set();
  const startupCode = new Set();
  const recordStartupRequests = request => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith('/data/')) startupData.add(pathname);
    if (/\.(?:m?js|css)$/.test(pathname) && pathname !== '/sw.js') startupCode.add(pathname);
  };
  page.on('request', recordStartupRequests);
  await page.goto(base);
  await waitForCount('.course-year-card', 4);
  await route('/lesson/y1-beginner-1-l01/reading');
  await page.locator('#unified-reading-text').waitFor();
  assert.deepEqual([...startupData].sort(), ['/data/course-boot.json','/data/manifest.json'], 'the directory and first article share one public data file');
  assert.deepEqual([...startupCode].sort(), [
    '/assets/app.bundle.css', '/assets/app.bundle.js', '/assets/reader-start.css', '/assets/reader-start.js'
  ], 'initial navigation uses the application and reader startup bundles');
  page.off('request', recordStartupRequests);
  await page.evaluate(key => localStorage.removeItem(key), recentGuestKey);
  await route('/courses');
  await waitOfflineState('online');
  assert.equal(await corePack(), null, 'a fresh profile has no full core pack');
  await openTools();
  assert.equal(await tools.locator('#google-login-button').isDisabled(), true);
  assert.equal(await tools.locator('#private-tools').isVisible(), Boolean(sourceRoot));
  await filename(sourceRoot ? 'tools-with-private-mobile.png' : 'tools-public-mobile.png');
  await closeTools();
  const directory = page.locator('#courses-view');
  const yearCard = year => directory.locator(`.course-year-card[data-course-year="${year}"]`);
  const lesson = page.locator('#lesson-view');
  const year4FirstIntermediate = year4ReaderKeys[0];
  for (const [year,count] of yearCounts) {
    await yearCard(year).click();
    await directory.locator(`[data-active-year="${year}"]`).waitFor();
    await waitForCount('.y13-dir-row', count);
    assert.equal(await yearCard(year).getAttribute('aria-expanded'), 'true');
    assert.equal(await directory.locator('[data-y13-home-select] option').count(), count);
  }
  await filename('course-years-mobile.png');
  await route('/library?search=1');
  await waitForFocus('#search-input');
  const library = page.locator('#library-view');
  const cards = library.locator('.library-card');
  const search = library.locator('#search-input');
  const libraryFilter = async (key, value) => {
    const filter = library.locator(`[data-library-filter="${key}"]`);
    await filter.locator('.filter-trigger').click();
    await filter.locator(`input[value="${value}"]`).check();
    await search.click();
  };
  const jumpToSource = async card => {
    const source = card.locator('.library-source[data-library-source]');
    const id = await source.getAttribute('data-library-source');
    const target = await source.getAttribute('href');
    await center(source);
    await source.evaluate(node => node.addEventListener('click', () => {
      window.courseBrowserSourceScroll = scrollY;
    }, { once: true }));
    await source.click();
    const scroll = await page.evaluate(() => window.courseBrowserSourceScroll);
    await waitRoute(target.slice(1));
    await waitForFocus(`#source-${id}`);
    return { id, target, scroll };
  };
  await waitForCount('.library-card', 60);
  await libraryFilter('years', '1');
  await libraryFilter('types', 'grammar');
  await search.fill('です');
  await waitForCount('.library-card', 60);
  await library.locator('#library-more').click();
  const expandedCount = await cards.count();
  assert.ok(expandedCount > 60);
  const expanded = cards.nth(61);
  await expanded.locator('details > summary').first().click();
  const { id, target, scroll } = await jumpToSource(expanded);
  assert.ok(scroll > 200);
  assert.match(target, /^#\/lesson\/y1-beginner-1-l\d{2}\/grammar\?item=/);
  await page.goBack();
  await waitRoute('/library?search=1');
  await waitForCount('.library-card', expandedCount);
  await waitForFocus(`.library-source[data-library-source="${id}"]`);
  await waitForScroll(scroll);
  assert.equal(await search.inputValue(), 'です');
  assert.equal(await library.locator('[data-library-filter="years"] input[value="1"]').isChecked(), true);
  assert.equal(await library.locator('[data-library-filter="types"] input[value="grammar"]').isChecked(), true);
  assert.equal(await cards.nth(61).locator('details').first().getAttribute('open'), '');
  await page.goForward();
  await waitRoute(target.slice(1));
  await waitForFocus(`#source-${id}`);

  await page.goBack();
  await waitRoute('/library?search=1');
  await library.locator('#clear-filters').click();
  await search.fill('こそあど');
  await libraryFilter('types', 'reference');
  await waitForCount('.library-card', 1);
  const reference = await jumpToSource(cards.first());
  assert.match(reference.target, /^#\/lesson\/y1-beginner-1-l03\/grammar\?item=y1-l03-r001$/);
  await page.locator('.y13-references > details > summary').waitFor();

  await route('/lesson/y1-beginner-1-l03/grammar');
  await page.locator('.y13-references > details > summary').waitFor();
  await route('/lesson/y9-unknown/reading');
  await page.getByRole('heading', { name: '找不到這個頁面' }).waitFor();
  await page.goBack();
  await page.locator('.y13-references > details > summary').waitFor();
  await page.goForward();
  await page.getByRole('heading', { name: '找不到這個頁面' }).waitFor();

  const quiz = page.locator('#remedial-view');
  await route('/lesson/y1-beginner-1-l01/exercises');
  await page.locator('#start-lesson-exercises').click();
  await quiz.locator('#question-prompt').waitFor();
  const selected = (await readLocal(remedialKey)).session.ids;
  const first = byId.get(selected[0]);
  assert.ok(selected.every(id => byId.get(id).lessonKey === 'y1-beginner-1-l01'));
  await quiz.locator('#reveal-remedial-options').click();
  await quiz.locator(`[data-answer="${first.options.find(option => option.id !== first.answerId).id}"]`).click();
  await quiz.locator('#question-feedback-title').waitFor();
  assert.ok((await quiz.locator('.feedback-example').innerText()).includes(first.example.zh));
  await filename('course-remedial-feedback-mobile.png');
  await quiz.locator('.feedback-links a').first().click();
  await page.waitForFunction(id => document.activeElement.id === `source-${id}`, first.sourceId);
  await page.goBack();
  await quiz.locator('#question-feedback-title').waitFor();
  await page.reload();
  await quiz.locator('#question-feedback-title').waitFor();
  assert.equal((await readLocal(remedialKey)).wrong[first.id], true);
  assert.deepEqual((await readLocal(remedialKey)).session.ids, selected);
  await quiz.locator('#next-question').click();
  for (const id of selected.slice(1)) {
    await quiz.locator('#reveal-remedial-options').click();
    await quiz.locator(`[data-answer="${byId.get(id).answerId}"]`).click();
    await quiz.locator('#next-question').click();
  }
  await page.getByRole('heading', { name: '完成五題' }).waitFor();
  assert.match(await quiz.locator('.remedial-result').innerText(), /獨立答中 0 題 · 看選項後答中 4 題 · 選項答錯 1 題/);
  await quiz.locator('#start-wrong').click();
  await quiz.locator('#remedial-recall').waitFor();
  const retry = (await readLocal(remedialKey)).session;
  assert.deepEqual(new Set(retry.ids), new Set(selected));
  const retryId = retry.ids[0];
  await quiz.locator('#remedial-recall').fill(retry.choices[retryId].find(option => option.id === byId.get(retryId).answerId).text);
  await quiz.locator('#check-remedial-recall').click();
  await quiz.locator('#question-feedback-title').waitFor();
  assert.equal((await readLocal(remedialKey)).wrong[retryId], undefined);
  assert.deepEqual(await readLocal(progressKey), seeded);

  // Shared beginner directories and all 200 beginner actions are exercised in
  // test-beginner-browser. Cover the five intermediate actions at each width.
  for (const width of [320,390,430,1280]) {
    await page.setViewportSize({width, height:844});
    for (const [i,key] of studyManifest.lessons.slice(50).map(l => `y${l.schoolYear}-intermediate-1-l${String(l.lesson).padStart(2,'0')}`).entries()) {
      for (const module of ['vocabulary','grammar','reading','listening','exercises']) {
        await route(`/lesson/${key}/${module}`);
        const selector = module === 'reading' ? (i < 4 ? '#unified-reading-entry' : '#intermediate-reader-entry')
          : module === 'listening' ? '#intermediate-listening-entry'
          : i < 4 ? `#y13-study-entry[data-module="${module}"]` : `#intermediate-study-entry[data-view="${module}"]`;
        const entry = lesson.locator(`${selector}[data-lesson-key="${key}"]`);
        await entry.waitFor();
        if (i >= 4 && module === 'grammar') {
          await entry.locator('.jpy5-lesson-picker summary').click();
          const menu = entry.locator('.jpy5-lesson-menu');
          assert.ok(await menu.evaluate(el => el.scrollWidth <= el.clientWidth+1));
          await entry.locator('.jpy5-lesson-picker summary').click();
          if (width === 320) {
            await entry.locator('.jpy5-grammar-tools .jpy5-toc-trigger').click();
            await entry.locator('dialog[open]').waitFor();
            await page.keyboard.press('Escape');
          }
        }
        if (process.env.JP_STUDY_DIALOGUE_ROOT && module === 'listening') {
          const line = entry.locator('[data-line-id]').first();
          await line.waitFor();
          const peek = line.locator('[data-peek-line]');
          const initial = await peek.getAttribute('aria-pressed');
          await peek.click();
          assert.notEqual(await peek.getAttribute('aria-pressed'),initial);
          await peek.click();
          assert.ok((await entry.locator('.jpy5-scene-title').first().innerText()).trim());
          await entry.locator('[data-listen-tab="activities"]').click();
          const pane = entry.locator('[data-listen-pane="activities"]');
          assert.equal(await pane.locator('.jpy5-question-card').count(), [6,5,6,7,5,6,4,4,5,5,4,4][i]);
          if (await pane.locator('[data-reset-activities]').count()) await pane.locator('[data-reset-activities]').click();
          await pane.locator('[data-quiz-q]').first().click();
          await pane.locator('.jpy5-feedback-box').waitFor();
          await pane.locator('[data-reset-activities]').click();
          if (width === 320) {
            await pane.locator('.jpy5-toc-trigger').click();
            await pane.locator('dialog[open]').waitFor();
            await page.keyboard.press('Escape');
          }
          await entry.locator('[data-listen-more] summary').click();
          await entry.locator('[data-listen-tab="focus"]').click();
          const points = entry.locator('[data-listen-pane="focus"] .jpy5-note-pattern');
          assert.equal(await points.count(), [5,5,4,5,5,5,6,6,6,4,5,6][i]);
          assert.ok((await points.allTextContents()).every(t => t.trim() && t !== 'undefined'));
        }
        if (sourceRoot && i >= 4 && module === 'reading') {
          await entry.locator('.reader-block').first().waitFor();
          await entry.locator('[data-reader-translation]').click();
          await entry.locator('.reader-translation').first().waitFor();
          await entry.locator('[data-reader-translation]').click();
        }
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1),page.url());
      }
    }
  }

  await page.setViewportSize({width:320,height:568});
  for (const key of ['y1-beginner-1-l01', 'y2-beginner-1-l21', 'y3-intermediate-1-l01', 'y4-intermediate-1-l05']) {
    await route(`/lesson/${key}/exercises`);
    const choices = page.locator('[data-lesson-exercise-choices]');
    await choices.waitFor();
    assert.deepEqual(await choices.locator('h3').allInnerTexts(), ['先回想，再核對','選擇題']);
    assert.equal(await page.locator('.jpy5-question-prompt:visible, .study-quiz-prompt:visible').count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  }
  await filename('lesson-exercise-choices-320.png');
  const quick = page.locator('[data-lesson-choice-quick]');
  await quick.locator('summary').press('Enter');
  await quick.locator('[data-quick-count="10"]').press('Enter');
  assert.equal(await page.locator('.jpy5-question-prompt:visible').count(), 0, 'selecting a count alone does not start a quiz');
  await quick.locator('[data-quick-count="5"]').click();
  await quick.locator('[data-begin-lesson-quiz]').press('Enter');
  await waitForFocus('.jpy5-question-prompt');
  for (let n = 0; n < 5; n++) {
    await page.locator('[data-quick-stage] [data-opt-id]').first().click();
    await page.locator('[data-quick-stage] [data-next-q]').click();
  }
  await page.locator('[data-ex-tab="history"]').click();
  await page.locator('[data-history-stage] .jpy5-history-card').first().waitFor();
  assert.match(await page.locator('[data-history-stage] .jpy5-history-card').first().innerText(), /本課選擇題（5 題）/u);
  await page.locator('[data-ex-tab="practice"]').click();
  await page.locator('[data-quick-stage] [data-back-setup]').click();
  await waitForFocus('[data-quick-count="5"]');
  await page.locator('[data-ex-tab="quiz"]').click();
  await page.locator('[data-full-quiz-stage] [data-start-full-quiz]').waitFor();

  const publicContext = await browser.newContext({ viewport: { width: 393, height: 844 }, serviceWorkers: 'block' });
  const bundleGate = Promise.withResolvers();
  const publicOrigin = 'https://japanese-study.test';
  let publicReaderRequests = 0;
  try {
    await publicContext.route('**/*', async request => {
      const url = new URL(request.request().url());
      if (url.href === publicLesson5Url) {
        publicReaderRequests++;
        return request.fulfill({ json: lesson5Fixture.payload, headers: { 'Access-Control-Allow-Origin': '*' } });
      }
      if (url.origin !== publicOrigin) return request.abort();
      if (['/assets/app.bundle.js', '/assets/app.bundle.css', '/data/course-boot.json'].includes(url.pathname)) {
        await bundleGate.promise;
      }
      const response = await fetch(base + url.pathname + url.search);
      let body = Buffer.from(await response.arrayBuffer());
      if (url.pathname === '/assets/app.bundle.js') {
        let script = body.toString();
        for (const [recorded, fixture] of lesson5Fixture.fingerprints) script = script.replace(recorded, fixture);
        body = Buffer.from(script);
      }
      await request.fulfill({ status: response.status, contentType: response.headers.get('Content-Type') ?? undefined, body });
    });
    const initial = await publicContext.newPage();
    const deepLink = `${publicOrigin}/#/lesson/${year4FirstIntermediate}/reading`;
    await initial.goto(deepLink, { waitUntil: 'commit' });
    const earlyAudio = initial.locator('#intermediate-audio-entry audio');
    await earlyAudio.waitFor({ state:'attached', timeout: 8000 });
    assert.equal(await initial.locator('html').getAttribute('data-intermediate-first-paint'), 'true');
    assert.match(await earlyAudio.getAttribute('src'), /sound202406121718176293\.mp3$/);
    assert.equal(await initial.locator('.reading-practice:visible').count(), 0);
    const firstPlayer = await earlyAudio.elementHandle();
    bundleGate.resolve();
    await initial.locator('#intermediate-reading-text .reader-block').first().waitFor();
    await verifyShortReader(initial);
    await verifyLesson5Reader(initial);
    assert.equal(publicReaderRequests, 1, 'the early fetch is reused when the full reader starts');
    assert.equal(await initial.locator('html').getAttribute('data-intermediate-first-paint'), null);
    assert.equal(await firstPlayer.evaluate(audio => audio === document.querySelector('#intermediate-audio-entry audio')), true);
    await initial.reload();
    await initial.locator('#intermediate-reading-text .reader-block').first().waitFor();
    const original = sharedReader(initial, year4FirstIntermediate);
    const lesson5Player = await original.locator('audio').elementHandle();
    let previousEntry = original;
    for (const [index, key] of year4ReaderKeys.entries()) {
      const entry = sharedReader(initial, key);
      if (index) {
        await previousEntry.locator(`.lesson-neighbours a[href="${sharedRoute(key)}"]`).click();
        await entry.locator('[data-reader-sign-in]').waitFor();
        const extension = entry.locator('[data-reader-extension] [data-reading-practice="' + key + '"]');
        await extension.locator('.rp-paragraphs').waitFor();
        assert.equal(await extension.locator('.rp-paragraphs li').count(), 3);
        assert.equal(await extension.locator('audio,[data-speak-para]').count(), 0);
        await extension.locator('[data-practice-mode="translation"]').click();
        assert.equal(await extension.locator('.rp-paragraphs p[lang="ja"] + p[lang="zh-Hant"]').count(), 3);
        assert.equal(await entry.locator('.reader-body').isVisible(), false, 'account-gated text is invisible to guests');
        assert.equal(await entry.locator('[data-intermediate-practice] [data-practice-embedded]').count(), 0);
        assert.equal(await entry.locator('#intermediate-audio-entry audio').getAttribute('src'),
          getIntermediateReadingLesson(key).recording.url);
        assert.equal(await entry.locator('.reader-block').count(), 0);
        assert.equal(await entry.locator('a[href$=".pdf"], a[href*="/static/textbook/"], .reader-scan').count(), 0);
      }
      await verifyReaderNavigation(entry, index);
      previousEntry = entry;
    }
    await previousEntry.locator(`.lesson-neighbours a[href="${sharedRoute(year4ReaderKeys.at(-2))}"]`).click();
    await sharedReader(initial, year4ReaderKeys.at(-2)).locator('[data-reader-sign-in]').waitFor();
    assert.equal(await lesson5Player.evaluate(audio => audio.isConnected), false);
    for (const key of year4ReaderKeys.slice(1)) {
      await initial.goto(`${publicOrigin}/#/lesson/${key}/listening`);
      const entry = initial.locator('#intermediate-listening-entry[data-lesson-key="'+key+'"]');
      const player = entry.locator('audio');
      await player.waitFor({ state:'attached' });
      assert.equal(await player.getAttribute('src'), getIntermediateReadingLesson(key).listening.url);
      assert.equal(await player.getAttribute('preload'), 'metadata');
      await entry.locator('[data-dock-play]').waitFor();
    }
    const originalViewport = initial.viewportSize();
    for (const [width, height] of [[320, 568], [568, 320], [667, 375], [390, 844]]) {
      await initial.setViewportSize({width, height});
      await initial.goto(`${publicOrigin}/#/lesson/${year4FirstIntermediate}/reading?item=paragraph1&mode=extension`);
      const unified = initial.locator('#unified-reading-entry');
      await unified.locator('[data-reader-mode="original"]:visible').click();
      await unified.locator('.reader-block').nth(1).getByText(/すぐ隣/).waitFor();
      await unified.locator('[data-reader-mode="practice"]:visible').click();
      await unified.locator('[data-practice-mode="challenge"]').waitFor();
      assert.equal(await initial.evaluate(() => document.documentElement.scrollWidth), width);
      assert.ok(await unified.locator('[data-intermediate-tools]').evaluate(button => button.getBoundingClientRect().right <= innerWidth));
      await unified.locator('[data-practice-mode="challenge"]').click();
      assert.equal(await initial.evaluate(() => document.documentElement.scrollWidth), width);
    }
    await initial.setViewportSize(originalViewport);
  } finally {
    bundleGate.resolve();
    await publicContext.close();
  }

  await route('/courses?year=4');
  await waitForCount('.y13-dir-row',8);
  await verifyCoreLifecycle();
  await context.setOffline(true);
  await route('/library?tab=grammar');
  await page.reload();
  const lookup = page.locator('#grammar-lookup input');
  await lookup.fill('そうです');
  for (const id of ['y3-l43-g001','y3-l47-g001']) {
    await page.locator(`[data-gl-link="pair-${id}"]`).click();
    await waitForFocus('#source-'+id);
    await page.goBack();
    await waitForFocus(`[data-gl-link="pair-${id}"]`);
    assert.equal(await lookup.inputValue(),'そうです');
  }
  await waitOfflineState('offline');
  await route('/remedial');
  await quiz.locator('#question-feedback-title').waitFor();
  assert.deepEqual(await readLocal(progressKey), seeded);
  assert.deepEqual(errors, []);
  // The context aborts outside requests. Only public recordings and released
  // reader files may be requested, never account or gated content.
  for (const url of remote) assert.match(url,
    /^https:\/\/(?:ttrw\.jp\/static\/sound\/sound\d+\.mp3|japanese-study-sync-readers\.web\.app\/lesson-(?:0[1-5]|(?:0[1-9]|1[0-2])-listening)\.json)$/);
  console.log('Course browser tests passed: year directory, lesson order, library history, resume, progress, responsive layouts, offline download, removal, corruption, repair, and offline reload.');
} finally {
  await context.close();
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
