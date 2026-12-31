import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { normaliseListening } from '../src/intermediate-listening.mjs';
import { listeningReplayRanges } from '../src/listening-replay-ranges.mjs';
import { listeningReviewKey, readListeningReview, updateListeningReview, validListeningReview, weeklyListeningReview } from '../src/listening-review-store.mjs';
import { applyStudyRestore, exportStudyBackup, previewStudyRestore } from '../src/study-backup.mjs';
import { createLocalServer } from './serve-local.mjs';

const memory = () => {
  const records = new Map();
  return {
    get length() { return records.size; },
    key:index => [...records.keys()][index] ?? null,
    getItem:key => records.get(key) ?? null,
    setItem:(key, value) => records.set(key, value),
    removeItem:key => records.delete(key)
  };
};
const lesson = 'y4-intermediate-1-l05';
const device = memory();
const now = () => Date.UTC(2026,11,31);
const updated = (account, options) => updateListeningReview(() => device, account, lesson, 'q1', false, { now, ...options });
assert.equal(await updated('first', {isCurrent:() => false}), false);
assert.equal(await updated('first', {retry:true}), false, 'retry cannot create an original attempt');
assert.equal(await updated('first'), true);
assert.equal(await updated('first', {retry:true}), true);
assert.equal(readListeningReview(() => device, 'first')[lesson].questions.q1, 'retry-missed');
assert.deepEqual(readListeningReview(() => device, 'second'), {});
assert.deepEqual(readListeningReview(() => device, null), {});
const activityOn = (date, lastRetry) => ({ updated:Date.parse(date), lastRetry, questions:{ q1:'missed' } });
assert.deepEqual(weeklyListeningReview({
  recent:activityOn('2026-12-24T16:00:00Z'),
  earlier:activityOn('2026-12-24T15:59:59Z'),
  future:activityOn('2026-12-31T16:00:00Z'),
  retried:activityOn('2026-12-31T15:59:59Z', Date.parse('2026-12-28T19:00:00Z')),
  olderRetry:activityOn('2026-12-29T19:00:00Z', Date.parse('2026-12-24T15:59:59Z'))
}, '2026-12-31'), {visited:3, retried:1});
assert.deepEqual(weeklyListeningReview(readListeningReview(() => device, 'first'), '2026-12-31'), {visited:1, retried:1});

const exportText = exportStudyBackup(device, 'first');
const unpacked = JSON.parse(exportText);
const restored = memory();
assert.equal(await applyStudyRestore(restored, previewStudyRestore(restored, 'first', exportText), () => 'first'), true);
assert.deepEqual(readListeningReview(() => restored, 'first'), readListeningReview(() => device, 'first'));
const oldAttempt = structuredClone(unpacked.records.listeningReview);
delete oldAttempt.lessons[lesson].lastRetry;
assert.equal(validListeningReview(oldAttempt), true);
assert.deepEqual(weeklyListeningReview(oldAttempt.lessons, '2026-12-31'), {visited:1, retried:0});
assert.throws(() => previewStudyRestore(device, 'second', exportText), {code:'scope'});
const invalid = structuredClone(unpacked);
invalid.records.listeningReview.lessons[lesson].questions.q1 = { answer:'private text' };
assert.equal(validListeningReview(invalid.records.listeningReview), false);
assert.throws(() => previewStudyRestore(device, 'first', JSON.stringify(invalid)), {code:'data'});
delete unpacked.records.listeningReview;
assert.equal(await applyStudyRestore(restored, previewStudyRestore(restored, 'first', JSON.stringify(unpacked)), () => 'first'), false);
assert.equal(readListeningReview(() => restored, 'first')[lesson].questions.q1, 'retry-missed', 'older backup preserves existing listening record');

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const privateRoot = process.env.JP_STUDY_PRIVATE_TEST_ROOT ||
  (process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'JapaneseStudy', 'private'));
const server = await createLocalServer({privateRoot, dialogueRoot:process.env.JP_STUDY_DIALOGUE_ROOT, port:0});
const base = `http://127.0.0.1:${server.address().port}/`;
const home = `${base}#/courses`;
const listening = key => `${base}#/lesson/${key}/listening`;
const browser = await chromium.launch({headless:true, ...(process.env.PLAYWRIGHT_CHANNEL ? {channel:process.env.PLAYWRIGHT_CHANNEL} : {})});
const context = await browser.newContext({viewport:{width:320,height:720}, serviceWorkers:'block'});
await context.route('https://**/*', route => route.abort());
// A silent local fixture verifies playback wiring without replaying or fetching the recording.
const silence = Buffer.alloc(44 + 2_880_000);
silence.write('RIFF');
silence.writeUInt32LE(silence.length - 8, 4);
silence.write('WAVEfmt ', 8);
silence.writeUInt32LE(16, 16);
silence.writeUInt16LE(1, 20);
silence.writeUInt16LE(1, 22);
silence.writeUInt32LE(8000, 24);
silence.writeUInt32LE(16000, 28);
silence.writeUInt16LE(2, 32);
silence.writeUInt16LE(16, 34);
silence.write('data', 36);
silence.writeUInt32LE(silence.length - 44, 40);
await context.route('**/__local/asset/*', route => {
  if (route.request().resourceType() !== 'media') return route.continue();
  const range = /^bytes=(\d+)-(\d*)$/.exec(route.request().headers().range || '');
  if (!range) return route.fulfill({ contentType:'audio/wav', body:silence });
  const start = Number(range[1]);
  const end = range[2] ? Math.min(Number(range[2]), silence.length - 1) : silence.length - 1;
  return route.fulfill({ status:206, contentType:'audio/wav', body:silence.subarray(start, end + 1),
    headers:{ 'Accept-Ranges':'bytes', 'Content-Range':`bytes ${start}-${end}/${silence.length}` } });
});
const page = await context.newPage();
await page.clock.setFixedTime(new Date('2026-12-31T15:00:00Z'));
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.setDefaultTimeout(10000);
const activity = page.locator('[data-listen-pane="activities"]');
const attempt = page.locator('[data-listen-pane="retry"]');
const choice = attempt.locator('[data-listening-retry-choice]');
const summary = page.locator('[data-listening-reviews]');
const feedback = attempt.locator('[data-listening-retry-feedback]');
const storageKey = listeningReviewKey(null);
const local = key => page.evaluate(key => localStorage.getItem(key), key);

async function fixture(key) {
  const response = await fetch(`${base}__local/dialogue/${key}.json`);
  assert.equal(response.status, 200, `Authorised local listening is required for ${key}`);
  const data = normaliseListening(await response.json());
  return { data, questions:data.part2.sections.flatMap(section => section.questions) };
}

try {
  for (let n = 1; n <= 12; n++) {
    const key = `y${n < 5 ? 3 : 4}-intermediate-1-l${String(n).padStart(2, '0')}`;
    const { data, questions } = await fixture(key);
    for (const question of questions) {
      const ranges = listeningReplayRanges(key, data, question);
      assert.equal(ranges.length > 0, !(n === 4 && question.id === 'q5'), `${key} ${question.id}`);
      for (const range of ranges) {
        assert.ok(data.scenes.some(scene => scene.lines.some(line => line.start === range.start)
          && scene.lines.some(line => line.end === range.end)), 'replay uses boundaries from the same original scene');
        assert.ok(range.end > range.start && range.end <= data.duration);
      }
      assert.deepEqual(listeningReplayRanges(key, { ...data, trackLabel:'unverified' }, question), []);
      assert.deepEqual(listeningReplayRanges(key, { ...data, scenes:[] }, question), []);
    }
  }
  const { data, questions } = await fixture(lesson);
  await page.goto(`${listening(lesson)}?mode=activities`);
  for (const question of questions) {
    const wrong = question.options.findIndex((_, option) => option !== question.answer);
    await activity.locator(`[data-quiz-q="${question.id}"][data-quiz-opt="${wrong}"]`).press('Enter');
  }
  const replay = activity.locator('[data-listening-review-link]');
  await replay.getByText(`重聽 ${questions.length} 題錯題`).waitFor();
  const legacyAnswers = `jp-study-listening-answers-v1:${lesson}`;
  const legacyOrder = `jp-study-listening-option-order-v1:${lesson}`;
  const [oldAnswers, oldOrder] = await Promise.all([local(legacyAnswers), local(legacyOrder)]);
  assert.equal(Object.keys(JSON.parse(oldAnswers)).length, questions.length);

  await page.goto(home);
  await summary.getByRole('heading', {name:'課堂聽力紀錄'}).waitFor();
  assert.match(await summary.innerText(), /第 4 學年.*第 5 課.*どう行ったらいいでしょうか/su);
  assert.match(await summary.innerText(), new RegExp(`課本活動已答 ${questions.length} 題，答對 0 題，${questions.length} 題待重聽`, 'u'));
  assert.match(await summary.innerText(), /近 7 日聽力重訪 1 課/u);
  assert.doesNotMatch(await summary.innerText(), /其中 .* 課重聽重答/u);
  assert.equal(await summary.locator('[data-listening-home-retry]').count(), 1);
  await summary.locator('[data-listening-home-retry]').press('Enter');
  await attempt.locator('[data-listening-retry-play]').waitFor();
  assert.equal(await activity.isVisible(), false);
  assert.equal(await page.locator('[data-listening-dialogue]').isVisible(), false);
  assert.equal(await page.locator('[data-listening-dialogue] [data-line-id]').count(), 0);
  assert.equal(await choice.count(), 0);
  assert.equal(await feedback.count(), 0);
  assert.equal(await attempt.locator('[data-listening-retry-transcript]').count(), 0);
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({width,height:720});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `retry layout at ${width}px`);
  }
  await attempt.locator('[data-listening-retry-play]').press('Enter');
  await page.waitForFunction(() => {
    const audio = document.querySelector('#intermediate-listening-audio-dock audio');
    return audio && !audio.paused && audio.readyState >= 2;
  });

  for (const [index, question] of questions.entries()) {
    assert.match(await attempt.innerText(), new RegExp(`第 ${index + 1}／${questions.length} 題`, 'u'));
    assert.equal(await attempt.locator('.jpy5-question-prompt').textContent(), question.prompt);
    if (index < 2) {
      const [range] = listeningReplayRanges(lesson, data, question);
      await attempt.locator('[data-listening-retry-range="0"]').press('Enter');
      await page.waitForFunction(({ start, end }) => {
        const audio = document.querySelector('#intermediate-listening-audio-dock audio');
        return !audio.paused && !audio.muted && !audio.seeking && audio.currentTime >= start && audio.currentTime < end;
      }, range);
      assert.match(await page.locator('[data-dock-label]').innerText(), /重聽片段/u);
      await page.locator('#intermediate-listening-audio-dock audio').evaluate((audio, end) => { audio.currentTime = end - .1; }, range.end);
      await page.waitForFunction(() => document.querySelector('#intermediate-listening-audio-dock audio').paused);
      assert.equal(await choice.count(), 0);
    }
    await attempt.locator('[data-listening-retry-retold]').press('Enter');
    assert.equal(await feedback.count(), 0);
    assert.deepEqual(new Set(await choice.allTextContents()), new Set(question.options));
    const selected = index === 0 ? question.options.findIndex((_, option) => option !== question.answer) : question.answer;
    await attempt.locator(`[data-listening-retry-choice="${selected}"]`).press('Enter');
    await feedback.waitFor();
    assert.match(await feedback.innerText(), index === 0 ? /仍待重聽/u : /答對了/u);
    const transcript = attempt.locator('[data-listening-retry-transcript]');
    assert.equal(await transcript.innerHTML(), '');
    if (index === 0) {
      await attempt.getByText('查看完整會話原文').press('Enter');
      await transcript.locator('[lang="ja"]').first().waitFor();
    }
    await attempt.locator('[data-listening-retry-next]').press('Enter');
  }
  assert.match(await attempt.innerText(), /本課仍有 1 題待重聽/u);
  assert.equal(await local(legacyAnswers), oldAnswers);
  assert.equal(await local(legacyOrder), oldOrder);
  const saved = JSON.parse(await local(storageKey)).lessons[lesson].questions;
  assert.deepEqual(Object.values(saved), ['retry-missed', ...questions.slice(1).map(() => 'retried')]);

  await page.goto(home);
  await summary.getByText(/重聽後答對 4 題，1 題待重聽/u).waitFor();
  await summary.getByText('近 7 日聽力重訪 1 課，其中 1 課重聽重答').waitFor();
  const earlier = 'y3-intermediate-1-l01';
  const first = (await fixture(earlier)).questions[0];
  await page.goto(`${listening(earlier)}?mode=activities`);
  await activity.locator(`[data-quiz-q="${first.id}"][data-quiz-opt="${(first.answer + 1) % first.options.length}"]`).press('Enter');
  await activity.locator('[data-listening-review-link]').getByText('重聽 1 題錯題').waitFor();
  await page.goto(home);
  await summary.getByRole('link', {name:/第 3 學年.*第 1 課.*開始重聽/u}).waitFor();
  await summary.getByText('近 7 日聽力重訪 2 課，其中 1 課重聽重答').waitFor();

  await page.goto(`${base}#/courses?daily=history`);
  const history = page.locator('.daily-dialog');
  await history.getByText('作答與回想統計', {exact:true}).click();
  const weekly = history.getByText('近 7 日聽力重訪', {exact:true});
  await weekly.waitFor();
  assert.match(await weekly.locator('..').locator('dd').innerText(), /2 課.*1 課重聽重答/u);

  await page.goto(`${base}#/review`);
  const review = page.locator('[data-review-listening-record] details');
  const reviewSummary = review.locator('summary');
  await reviewSummary.waitFor();
  assert.match(await reviewSummary.textContent(), /課堂聽力紀錄 · 2 題待重聽/u);
  assert.equal(await review.locator('li').first().isVisible(), false);
  await reviewSummary.press('Enter');
  assert.equal(await review.getByRole('link', {name:/第 4 學年.*開始重聽/u}).isVisible(), true);
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({width,height:720});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `review layout at ${width}px`);
  }

  const noRange = 'y3-intermediate-1-l04';
  const confirmation = (await fixture(noRange)).questions.find(question => question.id === 'q5');
  await page.goto(`${listening(noRange)}?mode=activities`);
  await activity.locator(`[data-quiz-q="${confirmation.id}"][data-quiz-opt="${(confirmation.answer + 1) % confirmation.options.length}"]`).press('Enter');
  await activity.locator('[data-listening-review-link]').getByText('重聽 1 題錯題').click();
  await attempt.locator('[data-listening-retry-play]').waitFor();
  assert.equal(await attempt.locator('[data-listening-retry-range]').count(), 0);
  assert.equal(await choice.count(), 0);

  const blocked = await context.newPage();
  blocked.setDefaultTimeout(10000);
  await blocked.route(`**/__local/dialogue/${lesson}.json`, route => route.abort());
  await blocked.route('**/__local/asset/*', route => route.abort());
  await blocked.goto(`${listening(lesson)}?mode=retry`);
  await blocked.locator('[data-listening-retry-retold]').waitFor();
  await blocked.evaluate(() => caches.delete('jp-study-private-v1'));
  await blocked.reload();
  await blocked.getByText('暫時未能載入本課活動。重聽紀錄仍會保留。').waitFor();
  assert.equal(await blocked.locator('[data-listening-retry-choice]').count(), 0);
  assert.equal((await blocked.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKey)).lessons[lesson].questions[questions[0].id], 'retry-missed');
  await blocked.unroute(`**/__local/dialogue/${lesson}.json`);
  await blocked.unroute('**/__local/asset/*');
  await blocked.getByRole('button', {name:'重新載入課本活動'}).press('Enter');
  await blocked.locator('[data-listening-retry-retold]').waitFor();
  assert.deepEqual(errors, []);
  console.log('Listening review passed for Year 4 and Year 3 lessons, weekly counts, replay ranges, blind retrial, offline recovery, device scoping and backup.');
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
