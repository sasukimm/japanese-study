import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { createLocalServer } from './serve-local.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const server = await createLocalServer({ port: 0 });
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({
  headless: true,
  ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {})
});
const screenshotDir = process.env.AUDIT_SCREENSHOT_DIR;
if (screenshotDir) await mkdir(screenshotDir, { recursive: true });

async function screenshot(page, name) {
  if (screenshotDir) await page.screenshot({ path: resolve(screenshotDir, `${name}.png`) });
}

async function assertCardVisible(page) {
  const card = page.locator('.card-front h2');
  await card.waitFor();
  const measurements = await card.evaluate(node => {
    const rect = node.getBoundingClientRect();
    const nav = document.querySelector('.primary-nav');
    const dock = document.querySelector('#answer-actions');
    const fixedTop = el => getComputedStyle(el).position === 'fixed' ? el.getBoundingClientRect().top : innerHeight;
    const unobstructed = node.closest('#flashcard').contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    return {
      text: node.textContent,
      top: rect.top,
      bottom: rect.bottom,
      cardBottom: node.closest('#flashcard').getBoundingClientRect().bottom,
      available: Math.min(innerHeight, fixedTop(nav), fixedTop(dock)),
      unobstructed,
      overflow: document.documentElement.scrollWidth - innerWidth
    };
  });
  assert.equal(measurements.text, 'わたし');
  assert.ok(measurements.top >= 0 && measurements.bottom <= measurements.available, JSON.stringify(measurements));
  assert.ok(measurements.unobstructed && measurements.overflow <= 1, JSON.stringify(measurements));
  if (page.viewportSize().width === 320) assert.ok(measurements.cardBottom <= measurements.available, JSON.stringify(measurements));
}

async function assertCompactHeader(page) {
  const bounds = await page.locator('.topbar').evaluate(header => {
    const brand = header.querySelector('.journey-mobile-brand b');
    const actions = header.querySelector('.top-actions');
    return {
      brandRight: brand.getBoundingClientRect().right,
      actionLeft: actions.getBoundingClientRect().left,
      textFits: brand.scrollWidth <= brand.clientWidth + 1,
      actionsRight: actions.getBoundingClientRect().right
    };
  });
  assert.ok(bounds.textFits && bounds.brandRight < bounds.actionLeft && bounds.actionsRight <= 320, JSON.stringify(bounds));
}

async function assertReviewKeyboard(page) {
  const card = page.locator('#flashcard');
  const front = card.locator('.card-front');
  const position = page.locator('#card-position');
  const firstPosition = await position.textContent();

  await card.focus();
  for (const key of ['Space', 'Enter']) {
    await page.keyboard.press(key);
    assert.equal(await front.getAttribute('aria-hidden'), 'true', `${key} reveals the focused card once`);
    await page.keyboard.press(key);
    assert.equal(await front.getAttribute('aria-hidden'), 'false', `${key} returns to the question once`);
  }
  await page.keyboard.press('Control+ArrowRight');
  assert.equal(await position.textContent(), firstPosition, 'modified arrows do not change the deck position');
  await page.keyboard.press('ArrowRight');
  assert.match(await position.textContent(), /^第 2／/);
  await page.keyboard.press('ArrowLeft');
  assert.equal(await position.textContent(), firstPosition);

  await page.locator('#next-button').focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await position.textContent(), firstPosition, 'focused native buttons do not use the card navigation shortcut');
  await page.keyboard.press('Space');
  assert.match(await position.textContent(), /^第 2／/, 'Space activates the focused next button once');
  assert.equal(await front.getAttribute('aria-hidden'), 'false');
}

async function assertRevealedGrading(page) {
  const card = page.locator('#flashcard');
  await card.focus();
  await page.keyboard.press('Enter');
  const answer = card.locator('.card-back .back-main');
  await answer.waitFor();
  const view = await answer.evaluate(node => {
    const answerBox = node.getBoundingClientRect();
    const grading = document.querySelector('#answer-actions').getBoundingClientRect();
    const nav = document.querySelector('.primary-nav').getBoundingClientRect();
    return { answerTop: answerBox.top, answerBottom: answerBox.bottom, gradingTop: grading.top,
      gradingBottom: grading.bottom, navTop: nav.top };
  });
  assert.ok(view.answerTop >= 0 && view.answerBottom <= view.gradingTop && view.gradingBottom <= view.navTop,
    `answer and grading share an unobstructed viewport: ${JSON.stringify(view)}`);
  assert.equal(await card.evaluate(node => node === document.activeElement), true);
  await screenshot(page, `review-revealed-${page.viewportSize().width}`);
  await page.keyboard.press('Enter');
  await assertCardVisible(page);
}

async function assertDesktopReviewControls(page) {
  const controls = page.locator('#answer-actions');
  const aboveFold = () => controls.evaluate(el => {
    const rect = el.getBoundingClientRect();
    return {top:rect.top,bottom:rect.bottom,available:innerHeight,scroll:scrollY};
  });
  for (const face of ['front', 'back']) {
    const bounds = await aboveFold();
    const clearance = bounds.available < 800 ? 8 : 20;
    assert.ok(bounds.scroll === 0 && bounds.top >= 0 && bounds.bottom <= bounds.available - clearance,
      `${face} grading buttons remain comfortably above the fold: ${JSON.stringify(bounds)}`);
    if (face === 'front') await page.locator('#flashcard').press('Enter');
  }
  const {width,height} = page.viewportSize();
  await screenshot(page, `review-desktop-graded-${width}x${height}`);
  await page.locator('#flashcard').press('Enter');
}

async function assertDesktopSupplementaryExample(page) {
  const card = page.locator('#flashcard');
  const back = card.locator('.card-back');
  const summary = back.locator('.study-vocabulary-example > summary');
  await card.press('Enter');
  await page.waitForFunction(() => {
    const face = document.querySelector('.card-back');
    const cta = face.querySelector('#view-study').getBoundingClientRect();
    const area = face.getBoundingClientRect();
    return cta.top >= area.top && cta.bottom <= area.bottom;
  }, undefined, { timeout: 4000 });
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  assert.equal(await summary.evaluate(node => node === document.activeElement), true);
  const geometry = () => back.evaluate(node => ({
    pageScroll: scrollY,
    cardScroll: node.scrollTop,
    gradeBottom: document.querySelector('#answer-actions').getBoundingClientRect().bottom
  }));
  const before = await geometry();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => {
    const face = document.querySelector('.card-back');
    const area = face.getBoundingClientRect();
    const example = face.querySelector('.study-vocabulary-example[open]');
    return example && [...example.querySelectorAll('summary, p'), face.querySelector('#view-study')].every(el => {
      const rect = el.getBoundingClientRect();
      return rect.top >= area.top && rect.bottom <= area.bottom;
    });
  }, undefined, { timeout: 4000 });
  const after = await geometry();
  assert.ok(after.cardScroll > before.cardScroll, 'expansion scrolls inside the card');
  assert.equal(after.pageScroll, before.pageScroll, 'expansion leaves the page scroll alone');
  assert.equal(after.gradeBottom, before.gradeBottom, 'the grading row stays put');
  assert.equal(await summary.evaluate(node => node === document.activeElement), true);
  const {width,height} = page.viewportSize();
  await screenshot(page, `review-laptop-example-${width}x${height}`);
  await page.keyboard.press('Tab');
  assert.equal(await back.locator('#view-study').evaluate(node => node === document.activeElement), true);
  await card.press('Enter');
}

async function assertLongAnswerGrading(page) {
  await page.evaluate(() => {
    localStorage.setItem('jp-study-deck-year', '1');
    localStorage.setItem('jp-study-deck-lesson', '14');
    localStorage.setItem('jp-study-deck-type', 'grammar');
    localStorage.setItem('jp-study-card-order-mode', 'sequential');
  });
  await page.reload();
  await page.locator('.card-front h2').waitFor();
  const position = page.locator('#card-jump');
  await position.fill('2');
  await position.press('Tab');
  await page.locator('#flashcard').focus();
  await page.keyboard.press('Enter');
  const shortcut = page.getByRole('button', { name: '跳至評分' });
  await shortcut.focus();
  await page.keyboard.press('Enter');
  const grade = page.locator('#mark-incorrect-button');
  assert.ok(await grade.evaluate(node => {
    const rect = node.getBoundingClientRect();
    const navTop = document.querySelector('.primary-nav').getBoundingClientRect().top;
    return node === document.activeElement && rect.top >= 0 && rect.bottom <= navTop;
  }), 'the long answer shortcut moves keyboard focus to visible grading buttons');
}

async function assertSupplementaryExample(page) {
  await page.evaluate(() => {
    localStorage.setItem('jp-study-deck-year', '1');
    localStorage.setItem('jp-study-deck-lesson', '1');
    localStorage.setItem('jp-study-deck-type', 'vocabulary');
    localStorage.setItem('jp-study-card-order-mode', 'sequential');
  });
  await page.reload();
  await page.locator('.card-front h2').waitFor();
  const jump = page.locator('#card-jump');
  await jump.fill('15');
  await jump.press('Tab');
  const card = page.locator('#flashcard');
  await card.focus();
  const questionScroll = await page.evaluate(() => scrollY);
  await card.press('Enter');
  const example = card.locator('.study-vocabulary-example');
  await example.locator('summary').press('Enter');
  const translation = example.locator('[lang="zh-HK"]');
  await translation.waitFor();
  await page.waitForFunction(() => {
    const actions = document.querySelector('#answer-actions').getBoundingClientRect();
    const nav = document.querySelector('.primary-nav').getBoundingClientRect();
    return actions.top >= 0 && actions.bottom <= nav.top;
  }, undefined, { timeout: 3000 });
  assert.ok(await translation.evaluate(node => {
    const rect = node.getBoundingClientRect();
    const nav = document.querySelector('.primary-nav').getBoundingClientRect();
    const grading = document.querySelector('#answer-actions');
    return rect.top >= 0 && rect.bottom <= nav.top && getComputedStyle(grading).position === 'static' &&
      document.elementFromPoint(rect.left + 10, rect.top + 5) === node;
  }), 'the expanded example is readable above the navigation without a grading overlay');
  await screenshot(page, `review-expanded-example-${page.viewportSize().width}`);
  const mark = page.locator('#mark-correct-button');
  await mark.click();
  await page.waitForFunction(() => document.querySelector('#mark-correct-button')?.getAttribute('aria-pressed') === 'true');
  await card.press('Enter');
  assert.equal(await card.locator('.card-front').getAttribute('aria-hidden'), 'false');
  assert.equal(await page.evaluate(() => scrollY), questionScroll);
}

async function assertDailyDraft(page, text) {
  const dialog = page.locator('.daily-dialog');
  await dialog.locator('#daily-answer').fill(text);
  await dialog.getByRole('button', { name: '查看答案' }).click();
  const answer = dialog.locator('[data-daily-draft] p');
  await answer.waitFor();
  assert.equal(await dialog.evaluate(el => getComputedStyle(document.body).overflowY === 'hidden' &&
    getComputedStyle(el).overflowY === 'hidden' && getComputedStyle(el.querySelector('.daily-dialog-content')).overflowY === 'auto'), true);
  assert.equal(await answer.textContent(), text);
  assert.equal(await page.evaluate(draft => Object.values(localStorage).some(value => value.includes(draft)), text), false,
    'typed answers never enter saved study history');
}

async function contrast(locator, pseudo) {
  return locator.evaluate((node, pseudo) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d');
    const luminance = () => {
      const [r, g, b] = [...context.getImageData(0, 0, 1, 1).data].slice(0, 3)
        .map(channel => channel / 255)
        .map(channel => channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4);
      return r * .2126 + g * .7152 + b * .0722;
    };
    const paint = color => {
      if (!CSS.supports('color', color)) throw new Error(`No computed color for ${pseudo || node.tagName}: ${JSON.stringify(color)}`);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
    };
    const backgrounds = [];
    for (let ancestor = node; ancestor; ancestor = ancestor.parentElement) {
      backgrounds.push(getComputedStyle(ancestor).backgroundColor);
    }
    paint('white');
    backgrounds.reverse().forEach(paint);
    const background = luminance();
    const foreground = getComputedStyle(node, pseudo);
    if (pseudo) context.globalAlpha = Number(foreground.opacity);
    paint(foreground.color);
    const values = [luminance(), background].sort((a, b) => b - a);
    return (values[0] + .05) / (values[1] + .05);
  }, pseudo);
}

async function openContext(viewport, colorScheme) {
  const context = await browser.newContext({ viewport, colorScheme, serviceWorkers: 'block' });
  await context.route('https://**/*', route => route.abort());
  return context;
}

try {
  for (const [width, height] of [[320, 568], [375, 667], [390, 844], [820, 1040], [1280, 800], [1366, 768], [1400, 900], [1440, 900]]) {
    const context = await openContext({ width, height }, 'light');
    if (width === 320 || width >= 781) await context.addInitScript(width => {
      localStorage.setItem('jp-study-daily-v1:guest', JSON.stringify({ version: 1,
        activity: { '2026-12-31': {first:6,retries:2,delayed:0,delayedRemembered:0,weekLater:0,weekRemembered:0,lessons:[],evidenceLessons:[],recovered:[]} },
        queued: { 'y1-l14-v027': '2027-01-01' }
      }));
      if (width >= 781) localStorage.setItem('jp-study-recent-lessons-v1:guest', JSON.stringify([{key:'y2-beginner-1-l25',module:'grammar'}]));
    }, width);
    const page = await context.newPage();
    if (width === 320 || width >= 781) await page.clock.setFixedTime(new Date('2026-12-31T15:00:00Z'));
    await page.goto(`${origin}/#/review`);
    if (width === 320 || width >= 781) await page.locator('#review-study').getByText('8 次作答').waitFor();
    await assertCardVisible(page);
    if (width === 320) {
      await assertCompactHeader(page);
      assert.ok(await page.locator('#review-study small').evaluate(n => n.scrollWidth <= n.clientWidth && parseFloat(getComputedStyle(n).fontSize) >= 12));
    }
    if (width >= 781) await assertDesktopReviewControls(page);
    if (width === 1280 || width === 1366) await assertDesktopSupplementaryExample(page);
    await screenshot(page, `review-${width}x${height}`);
    await page.locator('[data-view="courses"]').click();
    await page.locator('.daily-home-title').waitFor();
    if (width === 320) {
      await assertCompactHeader(page);
      await page.locator('[data-view="library"]').click();
      await page.locator('#search-input').waitFor();
      await assertCompactHeader(page);
    }
    await page.locator('[data-view="review"]').click();
    await assertCardVisible(page);
    if (height <= 667) await assertRevealedGrading(page);
    if (width <= 390) {
      await page.locator('#edit-deck').click();
      await page.locator('#draft-order').selectOption('random');
      await page.locator('#deck-dialog [value="cancel"]').click();
      assert.equal(await page.locator('#session-type').textContent(), '循序溫習');
      await page.locator('#edit-deck').click();
      await page.locator('#draft-order').selectOption('random');
      await page.locator('#deck-dialog [value="apply"]').click();
      await page.waitForFunction(() => document.querySelector('#session-type').textContent === '隨機溫習');
      await page.locator('#next-button').click();
      assert.match(await page.locator('#card-position').textContent(), /^第 2／/);
    }
    if (width === 320 || width === 1440) {
      await page.reload();
      await page.locator('.card-front h2').waitFor();
      await assertReviewKeyboard(page);
    }
    if (width === 320) await assertLongAnswerGrading(page);
    if (width === 390) await assertSupplementaryExample(page);
    await context.close();
  }

  const context = await openContext({ width: 375, height: 667 }, 'dark');
  await context.addInitScript(() => {
    if (localStorage.getItem('journey-test-seeded')) return;
    localStorage.setItem('journey-test-seeded', '1');
    localStorage.setItem('jp-study-recent-lessons-v1:guest', JSON.stringify([{ key: 'y2-beginner-1-l25', module: 'grammar' }]));
    localStorage.setItem('jp-study-recent-lessons-v1:account:other', JSON.stringify([{ key: 'y4-intermediate-1-l05', module: 'reading' }]));
  });
  const page = await context.newPage();
  await page.goto(`${origin}/#/review`);
  await assertCardVisible(page);
  const recent = page.locator('#review-recent-lesson');
  assert.match(await recent.getAttribute('aria-label'), /第 2 學年/);
  for (const selector of ['#mark-incorrect-button', '#bookmark-button', '#mark-correct-button']) {
    const button = page.locator(selector);
    assert.ok(await contrast(button.locator('small')) >= 4.5, selector);
    await button.click();
    const selectedLabel = page.locator(`${selector}[aria-pressed="true"] small`);
    await selectedLabel.waitFor();
    assert.ok(await contrast(selectedLabel) >= 4.5, `${selector} selected`);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await screenshot(page, 'review-dark-375x667');
  await recent.click();
  assert.match(await page.locator('#deck-summary').textContent(), /第 2 學年.*第 25 課/);
  assert.equal(await page.evaluate(() => localStorage.getItem('jp-study-deck-year')), '1');
  await page.setViewportSize({ width: 820, height: 1050 });
  assert.equal(await page.evaluate(() => localStorage.getItem('jp-study-deck-year')), '1');
  await recent.click();
  await assertCardVisible(page);
  await recent.click();
  await page.reload();
  await assertCardVisible(page);

  await page.goto(`${origin}/#/library?tab=grammar`);
  const lookup = page.locator('#grammar-lookup input[type=search]:placeholder-shown');
  await lookup.waitFor();
  await page.waitForFunction(() => {
    const input = document.querySelector('#grammar-lookup input:placeholder-shown');
    return input?.getClientRects().length && CSS.supports('color', getComputedStyle(input, '::placeholder').color);
  });
  assert.ok(await contrast(lookup, '::placeholder') >= 4.5, 'dark grammar search placeholder');
  await page.setViewportSize({ width: 390, height: 844 });
  await screenshot(page, 'grammar-lookup-dark-390');
  await page.goto(`${origin}/#/lesson/y4-intermediate-1-l05/grammar`);
  const firstNote = page.locator('.jpy5-note-card').first();
  await firstNote.waitFor();
  assert.ok(await firstNote.evaluate(node => node.getBoundingClientRect().top) < 265, 'intermediate notes start below one compact toolbar');
  for (const selector of ['.jpy5-toc-trigger', '[data-toggle-ex-zh]', '.grammar-notes-toggle']) {
    await page.locator(selector).first().waitFor({ state: 'visible' });
  }
  await screenshot(page, 'intermediate-grammar-dark-390');
  await context.close();

  const dailyContext = await openContext({ width: 375, height: 667 }, 'light');
  const learner = await dailyContext.newPage();
  await learner.clock.setFixedTime(new Date('2026-12-31T15:00:00Z'));
  await learner.goto(`${origin}/#/courses`);
  await learner.locator('[data-daily-open]').click();
  await assertDailyDraft(learner, 'ここだけの解答だよ');
  await screenshot(learner, 'daily-gap-typed-375');
  await learner.keyboard.press('Escape');
  await learner.locator('[data-daily-open]').click();
  await learner.locator('#daily-feedback-title').waitFor();
  assert.equal(await learner.locator('[data-daily-draft] p').innerText(), 'ここだけの解答だよ', 'closing leaves this ungraded answer available');
  await learner.keyboard.press('Escape');
  await learner.locator('[data-daily-diagnose]').click();
  await learner.locator('.daily-dialog [name="year"]').selectOption('4');
  await learner.locator('.daily-dialog [name="focus"]').selectOption('reading');
  await learner.getByRole('button', { name: '開始抽查' }).click();
  const readingMode = learner.locator('.daily-dialog .daily-mode');
  await readingMode.waitFor();
  assert.match(await readingMode.textContent(), /讀音/);
  assert.equal(await learner.evaluate(() => JSON.stringify(sessionStorage).includes('ここだけの解答だよ')), false,
    'starting a new round clears the old draft');
  await assertDailyDraft(learner, 'かこ');
  await screenshot(learner, 'daily-reading-typed-375');
  await learner.reload();
  await learner.locator('[data-daily-diagnose]').click();
  await learner.getByRole('button', { name: '繼續抽查' }).click();
  await learner.locator('#daily-feedback-title').waitFor();
  assert.equal(await learner.locator('[data-daily-draft] p').innerText(), 'かこ', 'reload restores the current ungraded answer');
  await learner.getByRole('button', { name: '清除暫存作答' }).click();
  assert.equal(await learner.locator('[data-daily-draft]').count(), 0);
  assert.equal(await learner.evaluate(() => JSON.stringify(sessionStorage).includes('かこ')), false);
  await dailyContext.close();
  console.log('Journey layout, short-screen grading, review keyboard controls, daily drafts, recent lesson scope, and dark contrast passed.');
} finally {
  await browser.close();
  server.close();
}
