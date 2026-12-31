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
const trail = page.locator('[data-discover-dialog]');
const focus = () => page.evaluate(() => document.activeElement.getAttribute('data-discover-result')
  || document.activeElement.getAttribute('data-trail-source') || document.activeElement.id);
const fit = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const choose = async answer => {
  await trail.locator('[data-trail-reveal]').click();
  await trail.locator(`[data-trail-choice="${answer}"]`).click();
};

async function checkEarlyHome(mode) {
  const early = await context.newPage();
  let release;
  const waitForBoot = new Promise(resolve => { release = resolve; });
  await early.route('**/course-boot.json*', async route => { await waitForBoot; await route.continue(); });
  try {
    await early.goto(base + '#/courses');
    const field = early.locator('#discover-query');
    await field.waitFor();
    const all = early.locator('[data-trail-open="index"]').first();
    if (mode === 'input') {
      await field.evaluate(input => {
        input.focus();
        input.value = 'チズ';
        input.setSelectionRange(0, 1);
        input.dataset.earlyInput = 'retained';
        input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
        input.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }));
      });
    } else await all.click();
    release();
    await early.locator('[data-daily-open]').waitFor();
    if (mode === 'input') {
      assert.deepEqual(await field.evaluate(input => [input.dataset.earlyInput, document.activeElement === input,
        input.selectionStart, input.selectionEnd]), ['retained', true, 0, 1]);
      assert.equal(await early.locator('[data-discover-results]').isVisible(), false);
      await field.evaluate(input => input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'チズ' })));
      await early.locator('[data-discover-result="y4-intermediate-1-l05"]').waitFor();
    } else {
      await early.locator('[data-discover-dialog]').waitFor();
      await early.keyboard.press('Escape');
      await early.locator('[data-discover-dialog]').waitFor({ state: 'hidden' });
      assert.equal(await all.evaluate(button => button === document.activeElement), true);
    }
  } finally {
    release();
    await early.close();
  }
}

async function checkDailyPreparation() {
  const pending = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await pending.route('https://**/*', route => route.abort());
  await pending.addInitScript(() => {
    const browserYield = globalThis.scheduler?.yield?.bind(globalThis.scheduler);
    let release;
    let waiting = true;
    const gate = new Promise(resolve => { release = resolve; });
    Object.defineProperty(globalThis, 'scheduler', { value: {
      yield: () => waiting ? gate : browserYield?.() ?? new Promise(resolve => setTimeout(resolve, 0))
    } });
    globalThis.releaseDailyPreparation = () => { waiting = false; release(); };
  });
  try {
    await pending.goto(base + '#/courses');
    await pending.locator('[data-daily] .daily-home .journey-loading').waitFor();
    await pending.locator('#discover-query').fill('地図');
    const id = 'y1-l14-v027';
    const result = pending.locator(`[data-discover-result="${id}"]`);
    const queue = pending.locator(`[data-discover-queue="${id}"]`);
    await result.waitFor();
    assert.equal(await queue.count(), 0, 'search works while daily queue controls are loading');
    await result.focus();
    await pending.evaluate(id => {
      window.dispatchEvent(new CustomEvent('jp-study-daily-flashcard-grade', {
        detail: { id, status: 'incorrect', lastReviewed: new Date().toISOString() }
      }));
      globalThis.releaseDailyPreparation();
    }, id);
    await queue.waitFor();
    assert(await result.evaluate(node => node === document.activeElement), 'revealing queue controls preserves search focus');
    await pending.waitForFunction(id => JSON.parse(localStorage.getItem('jp-study-daily-v1:guest'))?.flash[id]?.status
      === 'incorrect', id);

    const notice = pending.locator('[data-discover-queue-status]');
    const filter = pending.locator('#discover-filter');
    await queue.click();
    await pending.waitForFunction(() =>
      document.querySelector('[data-discover-queue-status]').textContent.includes('已排入練習'));
    await filter.selectOption('reference');
    assert.equal(await notice.textContent(), '', 'changing the result filter clears the last announcement');
    await filter.selectOption('all');
    await pending.evaluate(async () => {
      let locked;
      const taken = new Promise(resolve => { locked = resolve; });
      void navigator.locks.request('jp-study-daily-v1:guest', async () => {
        const release = new Promise(resolve => { globalThis.releaseQueueWrite = resolve; });
        locked();
        await release;
      });
      await taken;
    });
    await queue.click();
    await pending.locator('#discover-query').fill('xyxvxxnotacourse');
    await pending.evaluate(() => globalThis.releaseQueueWrite());
    await pending.waitForFunction(id => !JSON.parse(localStorage.getItem('jp-study-daily-v1:guest'))?.queued[id], id);
    assert.equal(await notice.textContent(), '', 'a queue write that finishes after editing the search stays silent');
  } finally {
    await pending.close();
  }
}

try {
  await checkEarlyHome('input');
  await checkEarlyHome('modal');
  await checkDailyPreparation();
  await page.goto(base + '#/courses');
  await page.locator('[data-daily-open]').waitFor();
  await query.fill('チズ');
  await results.locator('[data-discover-result="y4-intermediate-1-l05"]').waitFor();
  await filter.selectOption('vocabulary');
  const mapWord = results.locator('[data-discover-result="y1-l14-v027"]');
  await mapWord.waitFor();
  await query.focus();
  await page.keyboard.press('ArrowDown');
  assert.equal(await focus(), 'y1-l14-v027');
  await page.keyboard.press('Enter');
  await page.waitForURL('**/#/lesson/y1-beginner-1-l14/vocabulary?item=y1-l14-v027');
  await page.locator('[id="source-y1-l14-v027"]').waitFor();
  await page.goBack();
  await mapWord.waitFor();
  assert.equal(await query.inputValue(), 'チズ');
  assert.equal(await filter.inputValue(), 'vocabulary');
  await page.waitForFunction(() => document.activeElement.dataset.discoverResult === 'y1-l14-v027');
  await page.keyboard.press('ArrowUp');
  assert.equal(await focus(), 'discover-query');

  await page.locator('[data-discover-clear]').click();
  await filter.selectOption('all');
  await query.evaluate(input => {
    input.dispatchEvent(new CompositionEvent('compositionstart'));
    input.value = 'た';
    input.dispatchEvent(new InputEvent('input', { isComposing: true, bubbles: true }));
  });
  assert.equal(await page.locator('[data-discover-results]').isVisible(), false);
  await query.evaluate(input => {
    input.value = 'たら';
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'たら' }));
  });
  const tara = results.locator('[data-discover-result="tara"]');
  await tara.waitFor();
  await tara.click();
  await trail.waitFor();
  assert.match(await trail.locator('#discover-dialog-title').innerText(), /たら/);
  assert.equal(await trail.locator('[data-trail-feedback]').count(), 0);
  assert.equal(await trail.locator('[data-trail-choice]').count(), 0);
  assert.equal(await trail.locator('.discover-comparison').count(), 0);
  await choose(0);
  assert.match(await trail.locator('[data-trail-feedback]').innerText(), /線索/);
  await trail.locator('[data-trail-next]').click();
  await choose(0);
  assert.match(await trail.locator('[data-trail-feedback]').innerText(), /答對/);
  await trail.locator('[data-trail-next]').click();
  await choose(1);
  const source = trail.locator('[data-trail-source="y4-l11-g002"]');
  await source.click();
  await page.waitForURL('**/#/lesson/y4-intermediate-1-l11/grammar?item=y4-l11-g002');
  await page.goBack();
  await source.waitFor();
  await page.waitForFunction(() => document.activeElement.dataset.trailSource === 'y4-l11-g002');
  await trail.locator('[data-trail-next]').click();
  assert.equal(await trail.locator('.discover-complete').innerText(), '答對 2／3 題');
  const comparison = trail.locator('.discover-comparison');
  assert.deepEqual(await comparison.locator('strong').allInnerTexts(), ['待ちましょう', 'いました', 'たら？']);
  assert.deepEqual(await comparison.locator('li > span').allInnerTexts(), ['假設', '發現', '提議']);
  const missed = comparison.locator('[data-outcome="wrong"]');
  assert.equal(await missed.locator('strong').innerText(), '待ちましょう');
  assert.equal(await missed.locator('small').innerText(), '答錯');
  const recap = trail.locator('.discover-recap-details');
  assert.equal(await recap.locator('.discover-recap').isVisible(), false);
  assert.ok(await trail.locator('[data-trail-retry]').evaluate(button => {
    const bounds = button.getBoundingClientRect();
    return bounds.top >= 0 && bounds.bottom <= innerHeight;
  }), 'retry is visible above the fold');
  await recap.locator('summary').click();
  const recapSource = recap.locator('[data-trail-source="y2-l25-g001"]');
  await recapSource.click();
  await page.waitForURL('**/grammar?item=y2-l25-g001');
  await page.goBack();
  await recapSource.waitFor();
  await page.waitForFunction(() => document.activeElement.dataset.trailSource === 'y2-l25-g001');
  await trail.locator('[data-trail-transfer]').click();
  assert.equal(await trail.getByText('參考說法', { exact: true }).count(), 0);
  await trail.locator('[data-trail-model]').click();
  await trail.getByText('紙を貼って、値段を書き直したら？', { exact: true }).waitFor();
  await trail.locator('[data-trail-summary]').click();
  await trail.locator('[data-trail-retry]').click();
  assert.match(await trail.locator('[data-trail-focus]').innerText(), /1／1/);
  await choose(1);
  await trail.locator('[data-trail-next]').click();
  await trail.locator('[data-trail-restart]').click();
  assert.match(await trail.locator('[data-trail-focus]').innerText(), /1／3/);
  await page.keyboard.press('Escape');
  await trail.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.activeElement.dataset.discoverResult === 'tara');
  assert.equal(await page.locator('[data-trail-due]').isVisible(), false);
  await page.evaluate(() => {
    const key = 'jp-study-contrast-review-v1:guest';
    const state = JSON.parse(localStorage.getItem(key));
    state.tara['y2-l25-g001'] = '2000-01-01';
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.reload();
  await page.locator('[data-trail-due-open="tara"]').click();
  assert.match(await trail.locator('[data-trail-focus]').innerText(), /1／1/);
  await choose(1);
  await page.keyboard.press('Escape');
  await page.locator('[data-trail-due]').waitFor({ state: 'hidden' });

  await page.goto(base + '#/library?tab=grammar');
  const grammarQuery = page.locator('#grammar-lookup input');
  await grammarQuery.fill('そうです');
  const link = page.locator('.gl-list > .gl-discover-trails a[href="#/courses?trail=sou"]');
  await link.waitFor();
  await link.click();
  await trail.waitFor();
  assert.match(await trail.locator('#discover-dialog-title').innerText(), /そうです/);
  await page.keyboard.press('Escape');
  await page.waitForURL('**/#/library?tab=grammar');
  await trail.waitFor({ state: 'hidden' });
  await link.waitFor();
  assert.equal(await grammarQuery.inputValue(), 'そうです');
  await page.waitForFunction(() => document.activeElement.dataset.glLink?.endsWith('-sou'));

  await page.goto(base + '#/courses?trail=kuru');
  await trail.getByRole('heading', { name: /てくる/ }).waitFor();
  await page.evaluate(() => {
    const previous = document.querySelector('[data-discover-dialog]');
    previous.close();
    location.hash = '/courses?trail=counterfactual';
    // Deliver the earlier dialog's close after the URL changes and before the
    // new route mounts, so the late event cannot dismiss the next trail.
    previous.dispatchEvent(new Event('close'));
  });
  await trail.getByRole('heading', { name: '如果當時知道，就好了' }).waitFor({ timeout: 5000 });

  await page.goto(base + '#/courses');
  await query.fill('たら');
  const homeFirstGrammar = results.locator('[data-discover-result^="y"][href*="/grammar"]').first();
  await homeFirstGrammar.waitFor();
  const firstGrammarId = await homeFirstGrammar.getAttribute('data-discover-result');
  assert.match(await homeFirstGrammar.textContent(), /相符：/);
  const queueId = 'y1-l14-v027';
  await query.fill('地図');
  await results.locator(`[data-discover-queue="${queueId}"]`).click();
  await page.waitForFunction(id => JSON.parse(localStorage.getItem('jp-study-daily-v1:guest'))?.queued[id], queueId);
  await page.waitForFunction(() => document.querySelector('#review-queue b').textContent === '1 題');
  await page.goto(base + '#/review');
  const queueLink = page.getByRole('link', { name: '已排 1 題，查看練習清單' });
  await queueLink.waitFor();
  const flashActivity = page.locator('#today-flashcards');
  assert.equal(await flashActivity.locator('dl').isVisible(), false);
  await flashActivity.locator('summary').press('Space');
  assert.deepEqual(await flashActivity.locator('dt').allInnerTexts(), ['已答', '換下一張']);
  assert.equal(await flashActivity.locator('dl').isVisible(), true);
  assert.ok(await flashActivity.locator('.today-flashcards-panel').evaluate(panel => {
    const bounds = panel.getBoundingClientRect();
    return bounds.left >= 0 && bounds.right <= innerWidth;
  }), 'the activity panel fits within the mobile header width');
  await page.keyboard.press('Escape');
  assert.equal(await flashActivity.locator('dl').isVisible(), false);
  assert.equal(await page.locator('#card-jump').inputValue(), '');
  assert.equal(await page.locator('.card-topline').getByText(/\d+\s*[/／]\s*\d+/).count(), 0);
  await page.goto(base + '#/remedial');
  await flashActivity.waitFor({ state: 'hidden' });
  await page.goto(base + '#/review');
  await queueLink.waitFor();
  await queueLink.click();
  await page.waitForURL('**/#/courses?daily=queue');
  await page.locator(`[data-daily-unqueue="${queueId}"]`).waitFor();
  await page.goBack();
  await queueLink.waitFor();
  const tab = await context.newPage();
  try {
    await tab.goto(base + '#/review');
    await tab.evaluate(() => localStorage.removeItem('jp-study-daily-v1:guest'));
    await page.getByRole('link', { name: '已排 0 題，查看練習清單' }).waitFor();
  } finally {
    await tab.close();
  }

  await page.goto(base + '#/library');
  const libraryQuery = page.locator('#search-input');
  const libraryCards = page.locator('#library-grid .library-card');
  await libraryCards.first().waitFor();
  const beforeComposition = await page.locator('#result-count').textContent();
  await libraryQuery.evaluate(input => {
    input.dispatchEvent(new CompositionEvent('compositionstart'));
    input.value = 'た';
    input.dispatchEvent(new InputEvent('input', { isComposing: true, bubbles: true }));
  });
  assert.equal(await page.locator('#result-count').textContent(), beforeComposition);
  await libraryQuery.evaluate(input => {
    input.value = 'たら';
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'たら' }));
  });
  const firstLibrarySource = libraryCards.first().locator('[data-library-source]');
  assert.equal(await firstLibrarySource.getAttribute('data-library-source'), firstGrammarId);
  assert.match(await libraryCards.first().locator('.library-match').textContent(), /名稱或讀音|相關寫法/);
  const libraryTrail = page.locator('#library-related [href="#/courses?trail=tara"]');
  await libraryTrail.waitFor();
  assert.ok(await page.locator('#library-related a[href^="#/lesson/"]').count() > 0);
  await libraryTrail.click();
  await trail.getByRole('heading', { name: /たら/ }).waitFor();
  await page.goBack();
  await page.waitForFunction(() => document.activeElement.dataset.librarySource === 'tara');
  assert.equal(await libraryQuery.inputValue(), 'たら');
  await firstLibrarySource.click();
  await page.waitForURL(`**/grammar?item=${firstGrammarId}`);
  await page.goBack();
  await page.waitForFunction(id => document.activeElement.dataset.librarySource === id, firstGrammarId);
  await page.locator('[data-library-filter="years"] .filter-trigger').click();
  await page.locator('[data-library-filter="years"] input[value="4"]').check();
  assert.ok((await libraryCards.evaluateAll(cards => cards.map(card => card.dataset.itemId))).every(id => id.startsWith('y4-')));
  assert.equal(await page.locator('#library-related [href="#/courses?trail=tara"]').count(), 0);
  await page.locator('#clear-filters').click();
  await libraryQuery.fill('似乎有不少學生');
  const example = libraryCards.filter({ has: page.locator('.library-match-example', { hasText: '似乎有不少學生' }) });
  await example.first().waitFor();
  assert.match(await example.first().locator('.library-match').textContent(), /例句/);

  await page.setViewportSize({ width: 320, height: 568 });
  for (const [phrase, id, closeWithKeyboard] of [['聽講', 'sou', false], ['たら', 'tara', true]]) {
    await libraryQuery.fill(phrase);
    await libraryQuery.blur();
    const trigger = page.locator(`#library-related [data-library-source="${id}"]`);
    const libraryUrl = page.url();
    const trailUrl = await trigger.evaluate(link => link.href);
    // A secondary matching trail can be inside the related-results disclosure.
    await trigger.evaluate(link => {
      const disclosure = link.closest('details');
      if (disclosure) disclosure.open = true;
      link.scrollIntoView({ block: 'center' });
      link.addEventListener('click', () => { window.libraryTrailScroll = scrollY; }, { once: true });
    });
    await trigger.click();
    const scroll = await page.evaluate(() => window.libraryTrailScroll);
    assert.ok(scroll > 0);
    await trail.waitFor();
    if (closeWithKeyboard) await page.keyboard.press('Escape');
    else await trail.locator('[data-trail-close]').click();
    await page.waitForURL('**/#/library');
    await page.waitForFunction(target => document.activeElement.dataset.librarySource === target, id);
    await page.waitForFunction(y => Math.abs(scrollY-y) < 3, scroll);
    assert.equal(await libraryQuery.inputValue(), phrase);
    await page.goForward();
    await page.waitForURL(trailUrl);
    await page.waitForFunction(() =>
      document.querySelector('[data-discover-dialog][open] #discover-dialog-title') === document.activeElement);
    await page.goBack();
    await page.waitForURL(libraryUrl);
    await page.waitForFunction(target => document.activeElement.dataset.librarySource === target, id);
    await page.waitForFunction(y => Math.abs(scrollY-y) < 3, scroll);
    assert.equal(await libraryQuery.inputValue(), phrase);
  }

  for (const theme of ['light', 'dark']) {
    const direct = await context.newPage();
    await direct.setViewportSize({width:320,height:568});
    const directTrail = direct.locator('[data-discover-dialog]');
    await direct.goto(base + '#/courses?trail=sou');
    await direct.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
    await directTrail.locator('[data-trail-reveal]').press('Enter');
    assert.equal(await directTrail.locator('[data-trail-choice="0"]').evaluate(el => el === document.activeElement), true);
    await direct.keyboard.press('Enter');
    const feedback = directTrail.locator('[data-trail-feedback]');
    await feedback.waitFor();
    assert.equal(await feedback.evaluate(el => el === document.activeElement), true);
    assert.equal(await directTrail.locator('#discover-answer-feedback').innerText(), '你選了「消える」。正確答案是「消え」。');
    for (const badge of await directTrail.locator('[data-correct] small, [data-wrong] small').all()) {
      assert(await badge.evaluate(el => {
        const button = el.closest('button');
        const luma = css => css.match(/\d+/g).slice(0, 3).map(Number).map(n => n / 255)
          .map(n => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4)
          .reduce((l, n, i) => l + n * [.2126, .7152, .0722][i], 0);
        const foreground = luma(getComputedStyle(el).color), background = luma(getComputedStyle(button).backgroundColor);
        return getComputedStyle(button).opacity === '1'
          && (Math.max(foreground, background) + .05)/(Math.min(foreground, background) + .05) >= 4.5;
      }), `${theme} answer badge is fully opaque and readable`);
    }
    await directTrail.locator('[data-trail-next]').click();
    await directTrail.locator('[data-trail-reveal]').click();
    await directTrail.locator('[data-trail-choice="0"]').click();
    assert.equal(await directTrail.locator('#discover-answer-feedback').innerText(), '你選了「終わる」，答對了。');
    await directTrail.locator('[data-trail-next]').click();
    await directTrail.locator('.discover-recap-details summary').click();
    assert.deepEqual(await directTrail.locator('.discover-recap .discover-answer-feedback').allInnerTexts(), [
      '你選了「消える」。正確答案是「消え」。', '你選了「終わる」，答對了。'
    ]);
    await direct.keyboard.press('Escape');
    await directTrail.waitFor({state:'hidden'});
    assert.equal(new URL(direct.url()).hash, '#/courses?trail=sou', 'a direct link closes on Courses');
    await direct.close();
  }

  await page.goto(base + '#/courses');
  await query.fill('xyxvxxnotacourse');
  await page.getByRole('status').getByText('找不到相符項目。', { exact: false }).waitFor();
  for (const width of [340, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    assert.ok(await fit(), `document overflow at ${width}px`);
  }
  await page.setViewportSize({ width: 340, height: 700 });
  await page.evaluate(() => document.documentElement.dataset.theme = 'dark');
  const allTrails = page.getByRole('button', { name: /^全部 \d+ 組/ });
  await allTrails.evaluate(button => button.scrollIntoView({block:'end'}));
  assert(await allTrails.evaluate(button => {
    const box = button.getBoundingClientRect();
    return box.bottom < document.querySelector('.primary-nav').getBoundingClientRect().top;
  }), 'all trails link can scroll clear of the fixed mobile navigation');
  await allTrails.click();
  await trail.waitFor();
  assert.equal(await trail.locator('.discover-trail-card').count(), 19);
  assert.ok(await trail.evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth + 1));
  await trail.locator('[data-trail-open="opportunity-effort"]').click();
  await trail.locator('[data-trail-reveal]').click();
  await trail.locator('[data-trail-choice="0"]').click();
  assert.equal(await trail.locator('[data-trail-source="y4-l7-v049"]').getAttribute('href'), '#/lesson/y4-intermediate-1-l07/vocabulary?item=y4-l7-v049');
  await trail.locator('[data-trail-next]').click();
  await trail.locator('[data-trail-reveal]').click();
  await trail.locator('[data-trail-choice="1"]').click();
  assert.equal(await trail.locator('[data-trail-source="y3-l3-v036"]').getAttribute('href'), '#/lesson/y3-intermediate-1-l03/vocabulary?item=y3-l3-v036');
  await trail.locator('[data-trail-next]').click();
  await trail.locator('[data-trail-transfer]').click();
  await trail.locator('[data-trail-model]').click();
  assert.match(await trail.locator('.discover-transfer-answer [lang="ja"]').innerText(), /わざわざ.*せっかく/u);
  await trail.locator('[data-trail-summary]').click();
  await trail.locator('[data-trail-open="index"]').click();
  await trail.locator('[data-trail-open="permission"]').click();
  assert.ok(await trail.evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth + 1));

  await page.goto(base + '#/library');
  await page.locator('#search-input').fill('～歳');
  const ageCard = page.locator('.library-card[data-item-id="y1-l01-v015"]');
  await ageCard.locator('.library-details > summary').click();
  await ageCard.locator('.study-vocabulary-example p[lang="ja"]').waitFor();
  assert.match(await ageCard.locator('.study-vocabulary-example p[lang="zh-HK"]').textContent(), /十五歲/);
  await ageCard.locator('[data-library-source]').click();
  const beginnerWord = page.locator('#source-y1-l01-v015');
  await beginnerWord.locator('summary').click();
  await beginnerWord.locator('.study-vocabulary-example p[lang="ja"]').waitFor();
  await beginnerWord.getByRole('button', {name:'溫習',exact:true}).click();
  const studyCard = page.locator('#flashcard');
  await page.locator('#review-view.active').waitFor();
  assert.equal(await studyCard.getByText('AI 補充例句').isVisible(), false);
  await studyCard.press('Enter');
  const backSample = studyCard.locator('.study-vocabulary-example');
  await backSample.locator('summary').press('Enter');
  await backSample.locator('[lang="ja"]').waitFor();
  assert.equal(await studyCard.locator('.card-back').getAttribute('aria-hidden'), 'false');

  await page.goto(base + '#/lesson/y4-intermediate-1-l05/vocabulary?item=y4-l5-v004');
  await page.getByRole('button', {name:'詞表與搜尋',exact:true}).click();
  const yearFourExample = page.locator('#source-y4-l5-v004 .study-vocabulary-example');
  await yearFourExample.locator('summary').click();
  await yearFourExample.locator('p[lang="ja"]').waitFor();
  assert.match(await yearFourExample.locator('p[lang="zh-HK"]').textContent(), /螢幕/);
  assert.deepEqual(errors, []);
  console.log('Discovery browser checks passed for shared Home and Library ranking, match reasons, filters, queue count, IME, keyboard, source jumps, history, contrast practice, grammar lookup, dark mode, and 340–1440px.');
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
