import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createLocalServer } from './serve-local.mjs';
import { dailyStorageKey } from '../src/daily-store.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const server = await createLocalServer({ port: 0 });
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}) });
const guestKey = dailyStorageKey(null);
const progressKey = 'jp-study-flashcard-review-progress';
const flashId = 'y2-l26-v028';
const remedialKey = 'jp-study-remedial-v1';
const started = new Date('2026-12-31T15:00:00Z');
const stamp = '2026-12-30T16:00:00Z';
const correctedId = 'y1-l01-v001';
const seed = { version: 1, cards: {
  [flashId]: { status: 'incorrect', lastReviewed: stamp },
  [correctedId]: { status: 'incorrect', lastReviewed: stamp },
  'y1-l01-v002': { bookmarked: true, lastReviewed: stamp }
} };

const open = page => page.locator('[data-daily-open]');
const dialog = page => page.locator('.daily-dialog');
const read = (page, key = guestKey) => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
const focusIs = (page, selector) => page.waitForFunction(selector => document.activeElement.matches(selector), selector);
const requestErrors = [];

async function waitTurn(page) {
  await dialog(page).locator('[data-daily-answer]').waitFor({ state: 'visible' });
  await dialog(page).locator('h2').waitFor({ state: 'visible' });
}

async function completeTurn(page, grade = 'remembered') {
  await waitTurn(page);
  await dialog(page).getByRole('button', { name: '查看答案' }).click();
  await dialog(page).locator(`[data-daily-grade="${grade}"]`).click();
}

try {
  const context = await browser.newContext({ viewport: { width: 320, height: 720 } });
  await context.route('https://**/*', route => route.abort());
  await context.addInitScript(({ key, seed, remedialKey, correctedId, stamp }) => {
    if (localStorage.getItem('daily-browser-seeded')) return;
    localStorage.setItem(key, JSON.stringify(seed));
    localStorage.setItem(remedialKey, JSON.stringify({ version: 1, correctedCards: { [correctedId]: stamp } }));
    localStorage.setItem('daily-browser-seeded', '1');
  }, { key: progressKey, seed, remedialKey, correctedId, stamp });
  const page = await context.newPage();
  page.on('pageerror', error => requestErrors.push(error.message));
  await page.clock.setFixedTime(started);
  await page.goto(`${base}/#/courses`);
  await open(page).waitFor();
  assert.equal(await page.locator('[data-daily-weak]').innerText(), '1 項待加練');
  await page.locator('[data-daily-weak]').click();
  await dialog(page).getByRole('heading', { name: '加練項目' }).waitFor();
  assert.equal(await dialog(page).locator('.daily-followup a').count(), 1);
  assert.match(await dialog(page).locator('.daily-followup a').getAttribute('href'), new RegExp(flashId));
  await page.keyboard.press('Escape');
  await focusIs(page, '[data-daily-weak]');

  await open(page).click();
  await waitTurn(page);
  await focusIs(page, '#daily-dialog-title');
  assert.equal(await dialog(page).locator('.daily-feedback').count(), 0, 'answer is not in the unrevealed dialog');
  assert.equal((await read(page)).session.turns[0].id, flashId);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
  await dialog(page).locator('#daily-answer').fill('けいきがわるい');
  await dialog(page).locator('#daily-answer').press('Enter');
  await focusIs(page, '#daily-feedback-title');
  assert.match(await dialog(page).locator('.daily-check').innerText(), /未能自動核對/u);
  for (const viewport of [{ width: 360, height: 640 }, { width: 375, height: 667 }]) {
    await page.setViewportSize(viewport);
    for (const selector of ['[data-daily-grade="again"]', '[data-daily-grade="remembered"]']) {
      const bounds = await dialog(page).locator(selector).boundingBox();
      assert(bounds.y >= 0 && bounds.y + bounds.height <= viewport.height, 'grade actions remain on screen');
    }
  }

  await page.reload();
  await open(page).waitFor();
  assert.match(await open(page).innerText(), /繼續練習/u);
  await open(page).click();
  await dialog(page).getByRole('heading', { name: '參考答案' }).waitFor();
  await focusIs(page, '#daily-feedback-title');
  assert.equal(JSON.stringify(await read(page)).includes('けいきがわるい'), false, 'free text stays out of saved study history');
  assert.equal(await dialog(page).locator('[data-daily-draft] p').innerText(), 'けいきがわるい');
  await dialog(page).getByRole('link', { name: '查看原課' }).click();
  await page.waitForURL(new RegExp(`item=${flashId}$`));
  await page.locator(`#source-${flashId}`).waitFor();
  await page.goBack();
  await dialog(page).locator('[data-daily-draft] p').waitFor();
  assert.equal(await dialog(page).locator('[data-daily-draft] p').innerText(), 'けいきがわるい');
  await dialog(page).getByRole('button', { name: '要再練' }).click();
  for (let index = 0; index < 5; index++) {
    await waitTurn(page);
    assert.notEqual(await dialog(page).locator('.daily-cue').innerText(), '不舒服');
    await completeTurn(page);
  }
  await waitTurn(page);
  assert.match(await dialog(page).locator('.daily-progress').innerText(), /加練/u);
  assert.equal(await dialog(page).locator('.daily-cue').innerText(), '不舒服');
  await dialog(page).locator('#daily-answer').fill('きぶんがわるい');
  await dialog(page).getByRole('button', { name: '查看答案' }).click();
  assert.match(await dialog(page).locator('.daily-check').innerText(), /與可核對的答案吻合/u);
  await dialog(page).getByRole('button', { name: '想起了' }).click();
  await dialog(page).getByRole('heading', { name: '今日練習完成' }).waitFor();
  assert.deepEqual(await dialog(page).locator('.daily-results dd').allInnerTexts(), ['0', '5', '0', '1']);
  assert.match(await dialog(page).locator('.daily-round-outcomes li').first().innerText(), /首次 · 未想起 → 加練 · 同日已接觸 · 輸入吻合（只計練習）/u);
  assert.equal((await read(page)).days['2026-12-31'].outcomes[0].relatedExposure, undefined);
  assert.equal((await read(page)).days['2026-12-31'].outcomes[0].retryExposed, true);
  assert.deepEqual((await read(page)).days['2026-12-31'].followUps, [flashId]);
  assert.deepEqual(await read(page, progressKey), seed, 'legacy flashcards were read without changing them');

  await dialog(page).locator('#daily-extra-year').selectOption('4');
  await dialog(page).locator('select[name="size"]').selectOption('12');
  assert.match(await dialog(page).locator('[data-daily-extra-forecast]').innerText(), /本輪 12 題/u);
  await dialog(page).getByRole('button', { name: '開始額外練習' }).click();
  for (let index = 0; index < 12; index++) {
    await waitTurn(page);
    assert.match(await dialog(page).locator('.daily-lesson').innerText(), /第 4 學年/u);
    await completeTurn(page);
  }
  await dialog(page).getByRole('heading', { name: '額外練習小結' }).waitFor();
  assert.match(await dialog(page).locator('.daily-extra p').first().innerText(), /額外完成 1 輪，共 12 題/u);
  assert.equal((await read(page)).days['2026-12-31'].total, 6);
  assert.equal((await read(page)).extras['2026-12-31'].total, 12);
  await page.keyboard.press('Escape');
  await focusIs(page, '[data-daily-open]');

  await page.clock.setFixedTime(new Date('2026-12-31T16:00:01Z'));
  await page.reload();
  await open(page).waitFor();
  await page.setViewportSize({ width: 1280, height: 850 });
  await open(page).click();
  await waitTurn(page);
  assert.equal((await read(page)).session.turns[0].id, flashId, 'recovered item is tested after a delay');
  await page.keyboard.press('Escape');
  await page.goto(`${base}/#/courses?year=4`);
  await page.locator('.journey-directory-heading').waitFor();
  assert.equal(await open(page).count(), 0);
  await context.close();

  const extended = await browser.newContext({ viewport: { width: 375, height: 667 } });
  await extended.route('https://**/*', route => route.abort());
  const learner = await extended.newPage();
  learner.on('pageerror', error => requestErrors.push(error.message));
  await learner.clock.setFixedTime(started);
  await learner.goto(`${base}/#/courses`);
  await open(learner).waitFor();
  await open(learner).click();
  await waitTurn(learner);
  const partial = (await read(learner)).session.id;
  await learner.keyboard.press('Escape');
  await learner.locator('[data-daily-diagnose]').click();
  await dialog(learner).locator('select[name="year"]').selectOption('4');
  await dialog(learner).locator('select[name="focus"]').selectOption('grammar');
  await dialog(learner).getByRole('button', { name: '開始抽查' }).click();
  for (let index = 0; index < 4; index++) {
    await waitTurn(learner);
    assert.match(await dialog(learner).locator('.daily-lesson').innerText(), /第 4 學年/u);
    await completeTurn(learner, index === 0 ? 'again' : 'remembered');
  }
  await dialog(learner).getByRole('heading', { name: '程度檢查小結' }).waitFor();
  assert.equal((await read(learner)).parked.id, partial);
  assert.equal((await read(learner)).days['2026-12-31'], undefined);
  assert.equal(await dialog(learner).locator('.daily-round-outcomes li').count(), 4);
  assert.deepEqual(await dialog(learner).locator('.daily-results dd').allInnerTexts(), ['3', '1']);
  await dialog(learner).getByRole('button', { name: '前往今日練習' }).click();
  await waitTurn(learner);
  assert.equal((await read(learner)).session.id, partial);
  await completeTurn(learner, 'again');
  for (let index = 0; index < 5; index++) await completeTurn(learner);
  await waitTurn(learner);
  assert.match(await dialog(learner).locator('.daily-progress').innerText(), /加練/u);

  await learner.clock.setFixedTime(new Date('2027-01-15T03:00:00Z'));
  await learner.reload();
  await open(learner).waitFor();
  assert.match(await open(learner).innerText(), /繼續上次練習/u);
  await open(learner).click();
  await completeTurn(learner);
  await dialog(learner).getByRole('heading', { name: '12 月 31 日 練習小結' }).waitFor();
  const acrossDays = await read(learner);
  assert.equal(acrossDays.days['2027-01-15'], undefined);
  assert.equal(acrossDays.activity['2027-01-15'].first, 0);
  assert.equal(acrossDays.activity['2027-01-15'].retries, 1);
  await learner.keyboard.press('Escape');
  await learner.locator('[data-daily-history]').click();
  assert.match(await dialog(learner).locator('.daily-study-today').innerText(), /加練 1 次/u);
  await dialog(learner).getByText('作答與回想統計').click();
  assert.deepEqual(await dialog(learner).locator('.daily-history dd').allInnerTexts(), ['1 課', '0 課', '暫無記錄', '暫無記錄']);
  await dialog(learner).getByText('重訪這週練過的課堂').click();
  assert.match(await dialog(learner).locator('.daily-history-detail a').first().getAttribute('href'), /^#\/lesson\//u);
  await learner.keyboard.press('Escape');

  await learner.evaluate(() => {
    const detail = { account: 'other-account', sourceId: 'y3-l43-g001', correct: false, at: Date.now() };
    window.dispatchEvent(new CustomEvent('jp-study-daily-trail-grade', { detail }));
    window.dispatchEvent(new CustomEvent('jp-study-daily-trail-grade', { detail: { ...detail, account: null, sourceId: 'y3-l47-g001' } }));
  });
  await learner.waitForFunction(key => Object.values(JSON.parse(localStorage.getItem(key))?.signals || {}).some(row => row.sourceId === 'y3-l47-g001'), guestKey);
  const learnerSignals = Object.values((await read(learner)).signals);
  assert(!learnerSignals.some(row => row.sourceId === 'y3-l43-g001'));
  assert.equal(learnerSignals.find(row => row.sourceId === 'y3-l47-g001').due, '2027-01-16');

  await open(learner).click();
  await waitTurn(learner);
  await dialog(learner).getByRole('button', { name: '查看答案' }).click();
  await dialog(learner).locator('[data-daily-grade="remembered"]').waitFor();
  // Simulate another tab updating storage before the browser delivers a
  // storage notification. The old control must not grade the new turn.
  await learner.evaluate(key => {
    const stored = JSON.parse(localStorage.getItem(key));
    stored.session.turns[0].result = 'remembered';
    stored.session.turns[1].reveal = 'blank';
    localStorage.setItem(key, JSON.stringify(stored));
    document.querySelector('[data-daily-grade="remembered"]').click();
  }, guestKey);
  await dialog(learner).locator('.daily-progress[aria-label^="本輪第 2 題"]').waitFor();
  assert.equal((await read(learner)).session.turns[1].result, undefined);
  await extended.close();

  const skillsContext = await browser.newContext({ viewport: { width: 390, height: 640 } });
  await skillsContext.route('https://**/*', route => route.abort());
  const skillsPage = await skillsContext.newPage();
  skillsPage.on('pageerror', error => requestErrors.push(error.message));
  await skillsPage.clock.setFixedTime(started);
  await skillsPage.goto(`${base}/#/courses?daily=queue`);
  await dialog(skillsPage).getByRole('heading', { name: '練習清單' }).waitFor();
  await skillsPage.keyboard.press('Escape');
  assert.equal(new URL(skillsPage.url()).hash, '#/courses?daily=queue', 'direct links do not jump back when dismissed');
  await skillsPage.locator('[data-daily-strategy]').click();
  await dialog(skillsPage).locator('[data-daily-strategy-choice="breadth"][aria-pressed="true"]').waitFor();
  const options = await Promise.all((await dialog(skillsPage).locator('[data-daily-strategy-choice]').all()).map(button => button.boundingBox()));
  assert(options[0] && options[1] && options[0].x === options[1].x && options[0].y + options[0].height <= options[1].y);
  assert.equal(await dialog(skillsPage).locator('[data-daily-strategy-choice][aria-pressed="true"] svg').count(), 1);
  await dialog(skillsPage).getByRole('button', { name: /均衡練習/u }).click();
  await dialog(skillsPage).locator('[data-daily-strategy-choice="balanced"][aria-pressed="true"]').waitFor();
  await dialog(skillsPage).getByRole('button', { name: /探索更多課堂/u }).click();
  await dialog(skillsPage).locator('[data-daily-strategy-choice="breadth"][aria-pressed="true"]').waitFor();
  assert.equal((await read(skillsPage)).strategy, 'breadth');
  await skillsPage.keyboard.press('Escape');

  await open(skillsPage).click();
  await waitTurn(skillsPage);
  const gapId = (await read(skillsPage)).session.turns[0].id;
  assert.equal(gapId, 'y1-l01-g003');
  await dialog(skillsPage).locator('#daily-answer').fill('です');
  await dialog(skillsPage).getByRole('button', { name: '查看答案' }).click();
  await dialog(skillsPage).locator('.daily-mistake').waitFor();
  assert.equal(await dialog(skillsPage).locator('[data-daily-grade="remembered"]').count(), 0);
  await dialog(skillsPage).getByRole('button', { name: '安排再練' }).click();
  for (let index = 0; index < 5; index++) await completeTurn(skillsPage);
  await completeTurn(skillsPage, 'again');
  await dialog(skillsPage).getByRole('heading', { name: '今日練習完成' }).waitFor();
  await skillsPage.clock.setFixedTime(new Date('2027-01-01T05:00:00Z'));
  await skillsPage.reload();
  // This route opens the queue on arrival; close it to open weak-item practice.
  await dialog(skillsPage).getByRole('heading', { name: '練習清單' }).waitFor();
  await skillsPage.keyboard.press('Escape');
  await skillsPage.locator('[data-daily-weak]').click();
  await dialog(skillsPage).locator(`[data-daily-focus="skill:${gapId}:gap"]`).click();
  await waitTurn(skillsPage);
  assert.equal((await read(skillsPage)).session.kind, 'focus');
  await completeTurn(skillsPage);
  await dialog(skillsPage).getByRole('heading', { name: '弱項重練小結' }).waitFor();
  const focused = await read(skillsPage);
  assert.equal(focused.days['2027-01-01'], undefined, 'one-item practice does not finish the daily six');
  assert.equal(focused.cards[gapId].skills.gap.weak, false);
  assert.equal(focused.activity['2027-01-01'].evidenceLessons.length, 1);
  await skillsPage.keyboard.press('Escape');
  await skillsPage.locator('[data-daily-history]').click();
  assert.equal(await dialog(skillsPage).locator('.daily-coverage-list li').count(), 4);
  await dialog(skillsPage).getByText('作答與回想統計').click();
  await dialog(skillsPage).locator('[data-daily-history-reading]').click();
  await waitTurn(skillsPage);
  assert((await read(skillsPage)).session.turns.every(turn => turn.mode === 'reading'));
  const paused = (await read(skillsPage)).session;
  const elective = ['y1-l14-v027', 'y1-l05-v050', 'y1-l11-v041'].find(id => !paused.turns.some(turn => turn.id === id));
  await skillsPage.evaluate(([key, id]) => {
    const stored = JSON.parse(localStorage.getItem(key));
    stored.queued[id] = '2027-01-02';
    localStorage.setItem(key, JSON.stringify(stored));
  }, [guestKey, elective]);
  await skillsPage.reload();
  await dialog(skillsPage).locator(`[data-daily-queue-practise="${elective}"]`).click();
  await waitTurn(skillsPage);
  assert.equal((await read(skillsPage)).parked.id, paused.id);
  // Both the single-item exercise and its parent survive reload.
  await skillsPage.reload();
  await dialog(skillsPage).locator(`[data-daily-queue-practise="${elective}"]`).click();
  await completeTurn(skillsPage, 'again');
  await dialog(skillsPage).getByRole('heading', { name: '單項練習小結' }).waitFor();
  await dialog(skillsPage).getByRole('button', { name: '返回練習清單' }).click();
  assert.match(await dialog(skillsPage).locator('.daily-followup li').innerText(), /1 月 2 日 起安排/u);
  await skillsPage.keyboard.press('Escape');
  await open(skillsPage).click();
  await waitTurn(skillsPage);
  assert.deepEqual((await read(skillsPage)).session, paused);
  await skillsPage.keyboard.press('Escape');
  await skillsPage.evaluate(([key, id]) => {
    const stored = JSON.parse(localStorage.getItem(key));
    const skill = { ...stored.cards[id].skills.gap, weak: true, lapses: 4, lastDay: '2026-12-31', due: '2027-01-01' };
    stored.cards[id] = { ...skill, skills: { gap: skill } };
    stored.session = null;
    stored.parked = null;
    localStorage.setItem(key, JSON.stringify(stored));
  }, [guestKey, gapId]);
  await skillsPage.reload();
  await dialog(skillsPage).getByRole('heading', { name: '練習清單' }).waitFor();
  await skillsPage.keyboard.press('Escape');
  await skillsPage.locator('[data-daily-weak]').click();
  await dialog(skillsPage).locator(`[data-daily-focus="skill:${gapId}:gap"]`).click();
  assert.equal(await dialog(skillsPage).locator('.daily-model').count(), 0);
  await dialog(skillsPage).getByRole('button', { name: '給我一點提示' }).click();
  const model = dialog(skillsPage).locator('.daily-model');
  await model.waitFor();
  await model.locator('summary').click();
  assert.match(await model.innerText(), /じゃありません/u);
  await completeTurn(skillsPage);
  await dialog(skillsPage).getByRole('heading', { name: '弱項重練小結' }).waitFor();
  const learntWithHelp = await read(skillsPage);
  assert.equal(learntWithHelp.cards[gapId].skills.gap.weak, true);
  assert.equal(learntWithHelp.session.turns[0].hinted, true);
  assert.equal(learntWithHelp.activity['2027-01-01'].delayedRemembered, focused.activity['2027-01-01'].delayedRemembered);
  await skillsContext.close();

  const discoveryContext = await browser.newContext({ viewport: { width: 390, height: 720 } });
  await discoveryContext.route('https://**/*', route => route.abort());
  const discovery = await discoveryContext.newPage();
  discovery.on('pageerror', error => requestErrors.push(error.message));
  await discovery.clock.setFixedTime(started);
  const trail = discovery.locator('[data-discover-dialog]');
  const play = async (id, answers) => {
    await discovery.goto(`${base}/#/courses?trail=${id}`);
    for (const answer of answers) {
      await trail.locator('[data-trail-reveal]').click();
      await trail.locator(`[data-trail-choice="${answer}"]`).click();
      await trail.locator('[data-trail-next]').click();
    }
  };
  await play('kuru', [0, 0, 0]);
  await discovery.waitForFunction(key => Object.values(JSON.parse(localStorage.getItem(key))?.signals || {})
    .filter(row => row.sourceId === 'y4-l11-g001').length === 2, guestKey);
  const contrastSignals = Object.values((await read(discovery)).signals).filter(row => row.sourceId === 'y4-l11-g001');
  assert(contrastSignals.some(row => !row.correct) && contrastSignals.some(row => row.correct));
  assert.notEqual(contrastSignals[0].questionId, contrastSignals[1].questionId);
  await discovery.keyboard.press('Escape');
  await play('tara', [0, 0, 1]);
  await discovery.keyboard.press('Escape');
  await play('counterfactual', [0, 1]);
  await discovery.keyboard.press('Escape');
  await play('tara', [1, 0, 1]);
  await discovery.keyboard.press('Escape');
  const conditionals = Object.values((await read(discovery)).signals).filter(row => row.sourceId === 'y2-l25-g001');
  assert.equal(conditionals.find(row => row.trailId === 'tara').correct, false, 'same-day success keeps the delayed review');
  assert.equal(conditionals.find(row => row.trailId === 'counterfactual').correct, true);
  await discovery.setViewportSize({ width: 320, height: 568 });
  await discovery.goto(`${base}/#/courses`);
  await discovery.locator('[data-daily-diagnose]').getByText('四題抽查 · 生字和文法').waitFor();
  await discovery.locator('.daily-next-step').getByText('先練甚麼').waitFor();
  await discovery.locator('[data-daily-history]').click();
  assert.match(await dialog(discovery).locator('.daily-study-today').innerText(), /句型辨析 8 題/u);
  assert.doesNotMatch(await dialog(discovery).locator('.daily-study-today').innerText(), /今日還未作答/u);
  const tara = dialog(discovery).locator('a[data-daily-history-trail][href*="trail=tara"]');
  assert.equal(await tara.getAttribute('href'), '#/courses?trail=tara&question=y2-l25-g001');
  assert.match(await tara.locator('xpath=ancestor::li[1]').innerText(), /幾位朋友出門前商量碰頭地點/u);
  await tara.click();
  assert.match(await trail.locator('.discover-step').innerText(), /第 1／1 題/u);
  await discovery.keyboard.press('Escape');
  await dialog(discovery).getByRole('heading', { name: '練習記錄' }).waitFor();
  await discovery.keyboard.press('Escape');
  await discovery.locator('#discover-query').fill('地図');
  const selected = 'y1-l14-v027';
  await discovery.locator(`[data-discover-queue="${selected}"]`).click();
  await discovery.waitForFunction(() => document.querySelector('[data-discover-queue-status]')?.textContent.includes('已排入練習'));
  assert.equal((await read(discovery)).queued[selected], '2027-01-01');
  await discovery.locator('[data-daily-history]').click();
  await dialog(discovery).locator(`[data-daily-unqueue="${selected}"]`).click();
  await dialog(discovery).locator(`[data-daily-unqueue="${selected}"]`).waitFor({ state: 'detached' });
  await discovery.keyboard.press('Escape');
  const control = discovery.locator(`[data-discover-queue="${selected}"]`);
  assert.equal(await control.getAttribute('aria-pressed'), 'false', 'history removal must refresh the search button in place');
  assert.equal(await control.innerText(), '排入練習');
  assert.equal(await discovery.locator('[data-discover-queue-status]').innerText(), '');
  await control.click();
  await discovery.waitForFunction(([key, id]) => JSON.parse(localStorage.getItem(key))?.queued?.[id] === '2027-01-01', [guestKey, selected]);
  const otherTab = await discoveryContext.newPage();
  await otherTab.clock.setFixedTime(started);
  await otherTab.goto(`${base}/#/courses`);
  await otherTab.locator('#discover-query').fill('地図');
  const otherControl = otherTab.locator(`[data-discover-queue="${selected}"]`);
  assert.equal(await otherControl.getAttribute('aria-pressed'), 'true');
  await otherControl.click();
  await discovery.waitForFunction(id => document.querySelector(`[data-discover-queue="${id}"]`)?.getAttribute('aria-pressed') === 'false', selected);
  await otherTab.close();
  await control.click();
  await discovery.waitForFunction(([key, id]) => JSON.parse(localStorage.getItem(key))?.queued?.[id] === '2027-01-01', [guestKey, selected]);
  await discovery.clock.setFixedTime(new Date('2027-01-01T01:00:00Z'));
  await discovery.reload();
  await discovery.locator('[data-trail-due-open="kuru"]').waitFor();
  await discovery.locator('[data-trail-due-open="tara"]').waitFor();
  await discovery.locator('.daily-contrast-due').getByText('辨認 2 題', { exact: true }).waitFor();
  await discovery.locator('#discover-query').fill('地図');
  assert.equal(await control.getAttribute('aria-pressed'), 'true');
  await open(discovery).click();
  await waitTurn(discovery);
  const combined = (await read(discovery)).session.turns;
  assert(combined.some(turn => turn.id === selected));
  const kuru = combined.find(turn => turn.id === 'y4-l11-g001');
  assert(kuru.signalKey.startsWith('trail:kuru:') && kuru.mode === 'apply');
  assert.equal(kuru.variant ?? 0, 0, 'past-to-present should not be retested with a forward-looking example');
  assert(combined.some(turn => turn.id === 'y2-l25-g001' && turn.signalKey.startsWith('trail:tara:')));
  for (let index = 0; index <= combined.findIndex(turn => turn.id === selected); index++) await completeTurn(discovery);
  await discovery.waitForFunction(id => document.querySelector(`[data-discover-queue="${id}"]`)?.getAttribute('aria-pressed') === 'false', selected);
  assert.equal((await read(discovery)).queued[selected], undefined, 'grading consumes the scheduled item and refreshes search');
  await discoveryContext.close();

  const reviewContext = await browser.newContext({ viewport: { width: 320, height: 568 } });
  await reviewContext.route('https://**/*', route => route.abort());
  await reviewContext.addInitScript(key => {
    if (!localStorage.getItem(key)) {
      localStorage.setItem(key, JSON.stringify({ version: 1, queued: { 'y1-l14-v027': '2027-01-01' } }));
    }
  }, guestKey);
  const review = await reviewContext.newPage();
  review.on('pageerror', error => requestErrors.push(error.message));
  await review.clock.setFixedTime(started);
  await review.goto(`${base}/#/review`);
  await review.locator('#flashcard h2').first().waitFor();
  const reviewCard = await review.locator('#flashcard h2').first().innerText();
  const queueLink = review.locator('#review-queue');
  assert.equal(await queueLink.getAttribute('aria-label'), '已排 1 題，查看練習清單');
  await queueLink.focus();
  const reviewScroll = await review.evaluate(() => window.scrollY);
  await review.keyboard.press('Enter');
  await dialog(review).getByRole('heading', { name: '練習清單' }).waitFor();
  assert.equal(await dialog(review).getByText('地図', { exact: true }).count(), 0, 'the queue leaves the answer out until asked');
  const itemBounds = await dialog(review).locator('.daily-followup li').first().boundingBox();
  assert(itemBounds && itemBounds.y >= 0 && itemBounds.y + itemBounds.height <= 568, 'the queued item is visible without scrolling');
  await review.keyboard.press('Escape');
  await review.waitForURL(`${base}/#/review`);
  await focusIs(review, '#review-queue');
  assert.equal(await review.locator('#flashcard h2').first().innerText(), reviewCard);
  assert.equal(await review.evaluate(() => window.scrollY), reviewScroll);

  const batchIds = ['y1-l14-v027', 'y1-l01-g003', 'y1-l05-v050', 'y1-l11-v041', 'y2-l26-v028', 'y3-l47-g001'];
  await review.evaluate(([key, ids]) => {
    const older = { weak: true, streak: 0, lapses: 4, mode: 'gap', last: Date.now(), lastDay: '2026-12-30', due: '2027-01-05' };
    localStorage.setItem(key, JSON.stringify({ version: 1,
      queued: Object.fromEntries(ids.map((id, index) => [id, `2027-01-0${index + 1}`])),
      cards: { [ids[1]]: { ...older, skills: { gap: older } } },
      session: { id: 1234, day: '2026-12-31', kind: 'core', turns: [{ id: 'y3-l43-g001', mode: 'gap', retry: false }] }
    }));
  }, [guestKey, batchIds]);
  await queueLink.click();
  await dialog(review).getByRole('button', { name: /連練清單/u }).click();
  await waitTurn(review);
  assert.deepEqual((await read(review)).session.turns.map(turn => turn.id), batchIds.slice(0, 4));
  await completeTurn(review);
  await review.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.session?.turns[0]?.result === 'remembered', guestKey);
  await review.reload();
  await dialog(review).getByRole('button', { name: '繼續清單練習' }).click();
  await waitTurn(review);
  assert.equal((await read(review)).session.turns.find(turn => !turn.result).id, batchIds[1]);
  await dialog(review).locator('[data-daily-hint]').click();
  await dialog(review).locator('.daily-model').waitFor();
  await completeTurn(review);
  for (let index = 0; index < 2; index++) await completeTurn(review, 'again');
  await dialog(review).getByRole('heading', { name: '連練清單小結' }).waitFor();
  const summary = await dialog(review).locator('.daily-early-summary').innerText();
  assert.match(summary, /無提示想起的題目中，1 題來自提早練習/u);
  assert.match(summary, /沿用原定重溫日期.*與隔日重答分開記錄/u);
  assert.deepEqual(await dialog(review).locator('.daily-results dt').allInnerTexts(), ['輸入吻合', '自評想起', '提示後想起', '未想起']);
  assert.deepEqual(await dialog(review).locator('.daily-results dd').allInnerTexts(), ['0', '1', '1', '2']);
  assert.match(await dialog(review).innerText(), /本輪作答 4 題 · 提早練習 4 題/u);
  assert.match(await dialog(review).locator('.daily-round-outcomes li').first().innerText(), /提早練習 · 自行評核想起.*1 月 1 日 起重溫/su);
  assert.equal(await dialog(review).locator('.daily-followup li').count(), 4, 'source and next date stay in the same result row');
  await dialog(review).getByRole('button', { name: '返回練習清單' }).click();
  assert.match(await dialog(review).locator('.daily-followup li').nth(0).innerText(), /1 月 1 日 起安排.*提早無提示答對/su);
  assert.match(await dialog(review).locator('.daily-followup li').nth(1).innerText(), /1 月 2 日 起安排.*用提示後答對/su);
  const batchState = await read(review);
  assert.equal(batchState.days['2026-12-31'], undefined);
  assert.equal(batchState.activity['2026-12-31'].delayedRemembered, 0);
  assert.equal(batchState.cards[batchIds[1]].skills.gap.due, '2027-01-05');
  await dialog(review).getByRole('button', { name: '連練清單（最多 2 題）' }).click();
  await waitTurn(review);
  assert.deepEqual((await read(review)).session.turns.map(turn => turn.id), batchIds.slice(4));
  await completeTurn(review);
  await completeTurn(review, 'again');
  await dialog(review).getByRole('button', { name: '返回練習清單' }).click();
  assert.equal(await dialog(review).locator('[data-daily-queue-batch]').count(), 0);
  assert.deepEqual((await read(review)).queued, batchState.queued, 'both batches retain their original dates');
  await review.keyboard.press('Escape');
  await review.waitForURL(`${base}/#/review`);
  await focusIs(review, '#review-queue');
  await review.goto(`${base}/#/courses`);
  await open(review).click();
  await waitTurn(review);
  assert.equal((await read(review)).session.id, 1234);

  const mapId = batchIds[0];
  await review.clock.setFixedTime(new Date('2027-01-14T02:00:00Z'));
  await review.evaluate(([key, id]) => {
    const reading = { weak: true, missed: true, streak: 0, lapses: 5, mode: 'reading',
      last: Date.parse('2027-01-08T02:00:00Z'), lastDay: '2027-01-08', due: '2027-01-15' };
    localStorage.setItem(key, JSON.stringify({ version: 1, strategy: 'breadth', queued: { [id]: '2027-01-15' },
      cards: { [id]: { ...reading, skills: { reading } } } }));
  }, [guestKey, mapId]);
  await review.goto(`${base}/#/courses?daily=queue`);
  await review.reload();
  await dialog(review).locator(`[data-daily-queue-practise="${mapId}"]`).click();
  await waitTurn(review);
  await dialog(review).getByRole('button', { name: '查看答案' }).click();
  await focusIs(review, '#daily-feedback-title');
  const shown = await read(review);
  assert.equal(shown.exposure[mapId].reading, '2027-01-14');
  assert.equal(shown.cards[mapId].skills.reading.lastDay, '2027-01-08');
  assert.equal(shown.cards[mapId].skills.reading.due, '2027-01-15');
  await dialog(review).locator('[data-daily-grade="again"]').click();
  await dialog(review).getByRole('button', { name: '返回練習清單' }).waitFor();
  await review.clock.setFixedTime(new Date('2027-01-15T02:00:00Z'));
  await review.reload();
  await dialog(review).locator(`[data-daily-queue-practise="${mapId}"]`).click();
  await waitTurn(review);
  await dialog(review).locator('#daily-answer').fill('ちず');
  await dialog(review).locator('#daily-answer').press('Enter');
  await dialog(review).locator('[data-daily-grade="remembered"]').click();
  await dialog(review).getByRole('button', { name: '返回練習清單' }).waitFor();
  const delayed = (await read(review)).activity['2027-01-15'];
  assert.equal(delayed.delayedRemembered, 1);
  assert.equal(delayed.weekRemembered, 0);
  assert.deepEqual(delayed.recovered, [{ id: mapId, mode: 'reading', variant: 0, days: 1, previousDay: '2027-01-08', method: 'exact' }]);
  await review.goto(`${base}/#/courses`);
  await review.locator('[data-daily-history]').click();
  await dialog(review).getByText('作答與回想統計').click();
  assert.match(await dialog(review).innerText(), /相隔至少 7 日後無提示重答\s*暫無記錄/u);
  assert.match(await dialog(review).innerText(), /讀出日文漢字\s*1 月 15 日 · 相隔 1 日/u);
  await dialog(review).getByRole('heading', { name: '累計正式作答範圍' }).waitFor();
  await review.keyboard.press('Escape');
  await review.evaluate(key => {
    const stored = JSON.parse(localStorage.getItem(key));
    Object.assign(stored.activity['2027-01-15'], { first: 6, retries: 2, retryAttempts: 2 });
    stored.cards['y1-l14-v027'].skills.reading.due = '2027-01-16';
    localStorage.setItem(key, JSON.stringify(stored));
  }, guestKey);
  await review.goto(`${base}/#/review`);
  await review.locator('#review-study').getByText('8 次作答').waitFor();
  await review.locator('#review-study').getByText('練習 6 · 加練 2').waitFor();
  assert.match(await review.locator('#review-study').getAttribute('aria-label'), /正常練習 6 題，加練 2 次/u);
  await review.locator('#review-tomorrow').getByText('1 項').waitFor();
  await review.locator('#review-tomorrow').click();
  await dialog(review).getByRole('heading', { name: '明日重溫' }).waitFor();
  await dialog(review).getByText('地図', { exact: true }).waitFor();
  assert.equal(await dialog(review).getByText('ちず', { exact: true }).count(), 0);
  await review.keyboard.press('Escape');
  await focusIs(review, '#review-tomorrow');
  assert.equal(await review.locator('#flashcard h2').first().innerText(), reviewCard);
  await review.evaluate(key => {
    const stored = JSON.parse(localStorage.getItem(key));
    stored.activity['2027-01-15'].remedial = Object.fromEntries(Array.from({ length: 5 }, (_, index) => [`question-${index}`, 'y1-l14-v027']));
    localStorage.setItem(key, JSON.stringify(stored));
    localStorage.setItem('jp-study-contrast-review-v1:guest', JSON.stringify({ activity: { '2027-01-15':
      { tara: ['y2-l25-g001', 'y4-l11-g002'] } } }));
  }, guestKey);
  await review.reload();
  await review.locator('#review-study').getByText('15 項作答').waitFor();
  await review.locator('#review-study').getByText('每日 8 次 · 辨析 2 題 · 補弱 5 題').waitFor();
  await review.clock.setFixedTime(new Date('2027-01-16T02:00:00Z'));
  await review.reload();
  await review.locator('#review-tomorrow').getByText('今日待重溫').waitFor();
  await review.locator('#review-tomorrow').click();
  await dialog(review).getByRole('heading', { name: '今日待重溫' }).waitFor();
  await dialog(review).getByRole('button', { name: '重練一題' }).click();
  await waitTurn(review);
  assert.equal((await read(review)).session.turns[0].id, mapId);
  await reviewContext.close();

  // Public-origin fixture provides two account identities through Firebase's
  // auth boundary, without making requests to either Firebase or Google.
  const publicContext = await browser.newContext({ serviceWorkers: 'block' });
  const origin = 'https://jp-daily.test';
  const accountA = 'daily-a';
  const accountB = 'daily-b';
  const scopes = [accountA, accountB];
  await publicContext.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) {
      const response = await fetch(base + url.pathname + url.search);
      return route.fulfill({ status: response.status, contentType: response.headers.get('Content-Type') ?? undefined,
        body: Buffer.from(await response.arrayBuffer()) });
    }
    if (url.hostname !== 'www.gstatic.com') return route.abort();
    const firebase = {
      'firebase-app.js': `export const getApps = () => []; export const initializeApp = () => ({});`,
      'firebase-auth.js': `export const getAuth = () => ({}); export const browserLocalPersistence = {};
        export const setPersistence = async () => {}; export const onAuthStateChanged = (_, change) => { window.changeDailyAccount = uid => change(uid ? { uid } : null); };`,
      'firebase-firestore.js': `export const getFirestore = () => ({}); export const collection = (_, ...path) => path;
        export const getDocs = async () => ({ docs: [] }); export const doc = (_, ...path) => path;
        export const serverTimestamp = () => new Date();
        export const runTransaction = async (_, update) => update({ get: async () => ({ exists: () => false }), set() {} });`
    }[url.pathname.split('/').at(-1)];
    return route.fulfill({ contentType: 'application/javascript', body: firebase, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await publicContext.addInitScript(({ guestKey, progressKey, scopes, seed }) => {
    const empty = { version: 1, cards: {} };
    localStorage.setItem('jp-study-progress-owner', JSON.stringify(scopes[0]));
    localStorage.setItem('jp-study-guest-review-progress', JSON.stringify(empty));
    localStorage.setItem(progressKey, JSON.stringify(seed));
    localStorage.setItem(guestKey, JSON.stringify({ version: 1, days: { '2026-12-31': { total: 6, recovered: 0, firstPass: 6 } } }));
    for (const uid of scopes) {
      localStorage.setItem(`jp-study-sync-migration-${uid}`, 'cloud');
      localStorage.setItem(`jp-study-sync-account-${uid}`, JSON.stringify({ progress: empty, pending: [] }));
    }
  }, { guestKey, progressKey, scopes, seed });
  const accountPage = await publicContext.newPage();
  accountPage.on('pageerror', error => requestErrors.push(error.message));
  await accountPage.clock.setFixedTime(started);
  await accountPage.goto(`${origin}/#/courses`);
  await accountPage.waitForFunction(() => typeof window.changeDailyAccount === 'function');
  assert.match(await open(accountPage).innerText(), /查看今日小結/u);
  assert.equal(await accountPage.locator('[data-daily-weak]').count(), 0, 'restoring account data is hidden from the guest scope');
  await accountPage.evaluate(uid => window.changeDailyAccount(uid), accountB);
  assert.match(await open(accountPage).innerText(), /開始今日練習/u);
  await open(accountPage).click();
  await waitTurn(accountPage);
  const firstAccountRound = (await read(accountPage, dailyStorageKey(accountB))).session;
  await completeTurn(accountPage);
  await accountPage.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.session?.turns[0].result === 'remembered', dailyStorageKey(accountB));
  await accountPage.evaluate(uid => window.changeDailyAccount(uid), accountA);
  assert.equal(await dialog(accountPage).isVisible(), false);
  assert.match(await open(accountPage).innerText(), /開始今日練習/u);
  assert.equal(await read(accountPage, dailyStorageKey(accountA)), null);
  await accountPage.evaluate(uid => window.changeDailyAccount(uid), accountB);
  assert.match(await open(accountPage).innerText(), /繼續練習/u);
  await open(accountPage).click();
  await waitTurn(accountPage);
  const resumed = (await read(accountPage, dailyStorageKey(accountB))).session;
  assert.equal(resumed.id, firstAccountRound.id);
  assert.equal(resumed.turns[0].result, 'remembered');
  await accountPage.evaluate(() => window.changeDailyAccount(null));
  assert.equal(await dialog(accountPage).isVisible(), false);
  assert.match(await open(accountPage).innerText(), /查看今日小結/u);
  await accountPage.evaluate(key => {
    const state = JSON.parse(localStorage.getItem(key));
    const id = 'y3-l1-v038';
    state.diagnosis = { day: '2026-12-31', outcomes: [{ id, mode: 'produce', first: 'miss' }] };
    state.cards = { [id]: { due: '2027-01-01', last: Date.now(), lastDay: '2026-12-31', mode: 'produce', weak: true, streak: 0 } };
    localStorage.setItem(key, JSON.stringify(state));
  }, guestKey);
  await accountPage.goto(`${origin}/#/remedial`);
  await accountPage.locator('#remedial-diagnosis-recovery').waitFor();
  await accountPage.evaluate(uid => window.changeDailyAccount(uid), accountA);
  await accountPage.locator('#remedial-diagnosis-recovery').waitFor({ state: 'detached' });
  assert.equal(await accountPage.getByText('イントネーション').count(), 0);
  await publicContext.close();
  assert.deepEqual(requestErrors, []);
  console.log('Daily browser checks passed at 320 px and desktop, including feedback resume, source links, delayed retry, extra rounds, Hong Kong day changes and account transitions.');
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
