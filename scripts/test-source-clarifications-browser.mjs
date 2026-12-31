import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { createLocalServer } from './serve-local.mjs';
import { buildCatalog } from '../src/course-catalog.mjs';
import { buildDailyMaterials } from '../src/daily-material.mjs';
import { dailyStorageKey } from '../src/daily-store.mjs';
import { buildQuestionBank, REMEDIAL_KEY } from '../src/remedial.mjs';

const {chromium} = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const {manifest, groups} = JSON.parse(await readFile(new URL('../data/course-boot.json', import.meta.url)));
const records = manifest.lessons.flatMap(lesson => ['vocabulary', 'grammar'].flatMap(type =>
  groups[lesson[type]].map(item => ({...item, type}))));
const bank = buildQuestionBank(buildCatalog(manifest, records), records);
const town = buildDailyMaterials(buildCatalog(manifest, records), records, path => groups[path]).get('y4-l12-g008');
const question = bank.find(q => q.id === 'original-example-v1-y4-l6-g004-22');
const ids = [question.id, ...bank.filter(q => q.lessonKey === question.lessonKey && q.id !== question.id)
  .slice(0, 4).map(q => q.id)];
const server = await createLocalServer({port:0});
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
const page = await browser.newPage({viewport:{width:390, height:844}, serviceWorkers:'block'});
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.setDefaultTimeout(8000);
await page.route('https://**/*', route => route.abort());
await page.addInitScript(({key, ids}) => {
  if (localStorage.getItem(key)) return;
  localStorage.setItem(key, JSON.stringify({
    version:1, wrong:{[ids[0]]:true}, session:{ids, index:0, answers:{},
      lessonKey:'y4-intermediate-1-l06', wrongOnly:true, supplementIds:[], finished:false}
  }));
}, {key:REMEDIAL_KEY, ids});
await page.addInitScript(() => {
  window.testPronunciations = [];
  window.speechSynthesis.speak = utterance => window.testPronunciations.push(utterance.text);
});

const el = selector => page.locator(selector);
const lesson = async (key, item) => {
  await page.goto(base + `#/lesson/${key}/grammar?item=${item}`);
  const card = el(`#source-${item}`);
  await card.waitFor();
  return card;
};

try {
  const wrongGloss = '我想瘦下來。怎麼辦才好呢？…可以每天游泳、慢跑之類的。';
  const correctedGloss = '似乎有不少學生覺得今天的測驗「很難」或「題目太多」等等。';
  const l06 = await lesson('y4-intermediate-1-l06', 'y4-l6-g004');
  const example = l06.locator('.jpy5-note-example').filter({hasText:'今日のテスト'});
  await example.getByText(correctedGloss, {exact:true}).waitFor();
  assert.equal(await example.locator('.source-clarification').count(), 1);
  assert.equal(await example.getByText(wrongGloss, {exact:true}).isVisible(), false);
  await example.locator('.source-clarification-original > summary').click();
  assert.equal(await example.getByText(wrongGloss, {exact:true}).isVisible(), true);
  await el('[data-toggle-ex-zh]').click();
  assert.doesNotMatch(await example.innerText(), /游泳|慢跑|測驗|校訂/);
  assert.equal(await example.getByText(wrongGloss, {exact:true}).count(), 0);
  assert.equal(await example.getByText(correctedGloss, {exact:true}).count(), 0);

  const l12 = await lesson('y4-intermediate-1-l12', 'y4-l12-g008');
  assert.equal(await l12.locator('h2').innerText(), 'どちらかといえば、～ほうだ');
  const townExample = l12.locator('.jpy5-note-example').filter({hasText:'この町は'});
  const townCorrection = '在我們國家，這個城鎮算是比較熱鬧的。';
  const townOriginal = '在我們國家，這條街還算是熱鬧的。';
  assert.equal(await townExample.getByText(townCorrection, {exact:true}).isVisible(), true);
  assert.equal(await townExample.getByText(townOriginal, {exact:true}).isVisible(), false);
  await townExample.locator('.source-clarification-original > summary').click();
  assert.equal(await townExample.getByText(townOriginal, {exact:true}).isVisible(), true);
  assert.doesNotMatch(await l12.innerText(), /App 的 pattern|不要自行改寫/);
  await l12.getByText('查看來源校訂紀錄', {exact:true}).click();
  assert.match(await l12.innerText(), /App 的 pattern[\s\S]+不要自行改寫/);
  const dialogue = l12.locator('.jpy5-note-example').filter({hasText:'食事をしながら'});
  assert.equal(await dialogue.locator('.source-clarification').count(), 1);
  await el('[data-toggle-ex-zh]').click();
  assert.match(await dialogue.innerText(), /食事をしながら/);
  assert.doesNotMatch(await dialogue.innerText(), /比較常喝|能喝/);

  const induction = el('#source-y4-l12-g007');
  const inductionLink = induction.getByRole('link', { name:'初級 II 第 47 課「～ようです」' });
  assert.equal(await inductionLink.getAttribute('href'), '#/lesson/y3-beginner-2-l47/grammar?item=y3-l47-g002');
  assert.doesNotMatch(await induction.innerText(), /中級 I』第47課/);
  await induction.locator('.source-clarification-original > summary').click();
  assert.match(await induction.innerText(), /中級 I』第47課/);
  await dialogue.locator('.source-clarification-original > summary').click();
  assert.match(await dialogue.innerText(), /食事ながら/);
  assert.doesNotMatch(await dialogue.innerText(), /比較常喝|能喝/);

  await el('[data-grammar-tab="cards"]').click();
  const flashcard = el('[data-gcard]');
  const flashcardFront = flashcard.locator('[data-gcard-front]');
  for (let i = 0; i < 10 && !(await flashcardFront.innerText()).includes('どちらかといえば'); i++) {
    await el('[data-gact="next"]').click();
  }
  assert.match(await flashcardFront.innerText(), /どちらかといえば、～ほうだ/);
  const flashcardBack = flashcard.locator('[data-gcard-back]');
  assert.equal(await flashcardBack.isVisible(), false);
  assert.equal(await flashcardBack.locator('.source-clarification').isVisible(), false);
  await flashcard.click();
  assert.equal(await flashcardBack.locator('.source-clarification').isVisible(), true);

  await page.goto(base + '#/lesson/y4-intermediate-1-l12/vocabulary?item=y4-l12-v027');
  const vocab = el('[data-vocab-card]');
  await vocab.getByText('乗り遅れる', {exact:true}).waitFor();
  assert.match(await vocab.innerText(), /動詞Ⅱ・自動詞/);
  await page.goto(base + '#/review');
  await el('#edit-deck').click();
  await el('#draft-year').selectOption('4');
  await el('#draft-lesson').selectOption('12');
  await el('#draft-type').selectOption('vocabulary');
  await el('#deck-dialog button[value="apply"]').click();
  const jump = el('#card-jump');
  await jump.fill(String(records.filter(item => item.schoolYear === 4 && item.lesson === 12 && item.type === 'vocabulary')
    .findIndex(item => item.id === 'y4-l12-v027') + 1));
  await jump.dispatchEvent('change');
  const globalFront = el('#flashcard .card-front');
  assert.equal(await globalFront.locator('h2').innerText(), '乗り遅れる');
  assert.match(await globalFront.innerText(), /動詞Ⅱ・自動詞/);
  assert.doesNotMatch(await globalFront.innerText(), /名詞 Ⅱ 自/);
  await page.goto(base + '#/library');
  await el('#search-input').fill('乗り遅れる');
  const libraryMissedTrain = el('[data-item-id="y4-l12-v027"]');
  await libraryMissedTrain.waitFor();
  assert.match(await libraryMissedTrain.innerText(), /動詞Ⅱ・自動詞/);
  assert.doesNotMatch(await libraryMissedTrain.innerText(), /名詞 Ⅱ 自/);
  await libraryMissedTrain.getByText('查看完整內容', {exact:true}).click();
  await libraryMissedTrain.locator('.source-clarification-original > summary').click();
  assert.equal(await libraryMissedTrain.getByText('名詞 Ⅱ 自', {exact:true}).isVisible(), true);
  await el('#search-input').fill('[お]仕事');
  const work = el('[data-item-id="y1-l08-v009"]');
  await work.getByRole('heading', {name:'[お]仕事', exact:true}).waitFor();
  assert.doesNotMatch(await work.innerText(), /\[お」仕事/);
  await work.getByText('查看完整內容', {exact:true}).click();
  await work.locator('.source-clarification-original > summary').click();
  assert.equal(await work.getByText('[お」仕事', {exact:true}).isVisible(), true);
  await work.getByRole('link', {name:'回原課'}).click();
  const workLesson = el('#source-y1-l08-v009');
  await workLesson.getByText('[お]仕事', {exact:true}).waitFor();
  assert.doesNotMatch(await workLesson.innerText(), /\[お」仕事/);
  await workLesson.getByText('補充', {exact:true}).click();
  await workLesson.locator('.source-clarification-original > summary').click();
  assert.equal(await workLesson.getByText('[お」仕事', {exact:true}).isVisible(), true);

  await page.goto(base + '#/library');
  await el('#search-input').fill('ちょっと郵便局まで');
  const postOffice = el('[data-item-id="y1-l11-v057"]');
  await postOffice.getByRole('heading', {name:'ちょっと郵便局まで。', exact:true}).waitFor();
  assert.equal(await postOffice.locator('.library-reading').innerText(), 'ちょっとゆうびんきょくまで。');
  assert.equal(await postOffice.locator('.library-meaning').innerText(), '我去一下郵局。');
  assert.doesNotMatch(await postOffice.innerText(), /我去一下\(郵局\)/);
  await postOffice.locator('[data-library-speak]').click();
  assert.equal(await page.evaluate(() => window.testPronunciations.at(-1)), 'ちょっとゆうびんきょくまで。');
  await postOffice.getByRole('link', {name:'回原課'}).click();
  const postOfficeLesson = el('#source-y1-l11-v057');
  await postOfficeLesson.getByText('ちょっと郵便局まで。', {exact:true}).waitFor();
  assert.equal(await postOfficeLesson.locator('.y13-vocab-meaning').innerText(), '我去一下郵局。');
  await postOfficeLesson.locator('[data-speak]').click();
  assert.equal(await page.evaluate(() => window.testPronunciations.at(-1)), 'ちょっとゆうびんきょくまで。');
  await postOfficeLesson.getByText('補充', {exact:true}).click();
  await postOfficeLesson.locator('.source-clarification-original > summary').click();
  assert.equal(await postOfficeLesson.getByText('ちょっと [郵便局] まで。', {exact:true}).isVisible(), true);
  assert.equal(await postOfficeLesson.getByText('我去一下(郵局)。', {exact:true}).isVisible(), true);
  await postOfficeLesson.locator('[data-material-review]').click();
  await globalFront.getByRole('heading', {name:'ちょっと郵便局まで。', exact:true}).waitFor();
  await globalFront.locator('[data-speak]').click();
  assert.equal(await page.evaluate(() => window.testPronunciations.at(-1)), 'ちょっとゆうびんきょくまで。');
  await el('#flashcard').press('Enter');
  await el('.card-back').getByRole('heading', {name:'我去一下郵局。', exact:true}).waitFor();

  await page.goto(base + '#/lesson/y1-beginner-1-l02/vocabulary?item=y1-l02-v046&view=list');
  const thanks = el('#source-y1-l02-v046');
  await thanks.getByText('[どうも]ありがとう[ございます]。', {exact:true}).waitFor();
  assert.doesNotMatch(await thanks.innerText(), /\[どうも」/u);
  await thanks.locator('[data-speak]').click();
  assert.equal(await page.evaluate(() => window.testPronunciations.at(-1)), 'どうもありがとうございます。');

  await page.goto(base + '#/library?tab=grammar');
  const lookup = el('#grammar-lookup input');
  await lookup.waitFor();
  await lookup.fill('はずがない／はずはない');
  const entry = el('[data-point="y4-l10-g005"]');
  await entry.locator(':scope > summary').click();
  assert.equal(await entry.locator(':scope > summary strong').innerText(), 'はずがない／はずはない');
  assert.equal(await entry.getByText('はずが/はない', {exact:true}).isVisible(), false);
  await entry.locator('.source-clarification-original > summary').first().click();
  assert.equal(await entry.getByText('はずが/はない', {exact:true}).isVisible(), true);
  assert.match(await entry.innerText(), /1週間前から/);
  await lookup.fill('測驗「很難」');
  const correctedEntry = el('[data-point="y4-l6-g004"]');
  await correctedEntry.locator(':scope > summary').click();
  await correctedEntry.getByText(correctedGloss, {exact:true}).waitFor();
  assert.equal(await correctedEntry.getByText(wrongGloss, {exact:true}).isVisible(), false);

  await page.goto(base + '#/courses');
  const discovery = el('#discover-query');
  await discovery.waitFor();
  await el('#discover-filter').selectOption('grammar');
  for (const query of ['はずが/はない', 'はずがない／はずはない']) {
    await discovery.fill(query);
    const result = el('[data-discover-result="y4-l10-g005"]');
    await result.locator('strong').getByText('はずがない／はずはない', {exact:true}).waitFor();
    assert.match(await result.locator('.discover-correction').innerText(), /AI 補充說明 · 校訂/);
  }
  await discovery.fill('測驗「很難」');
  const discoveryExample = el('[data-discover-result="y4-l6-g004"]');
  await discoveryExample.getByText(correctedGloss, {exact:true}).waitFor();
  assert.match(await discoveryExample.locator('.discover-correction').innerText(), /AI 補充說明 · 校訂/);
  assert.doesNotMatch(await discoveryExample.innerText(), /游泳|慢跑/);

  const l49 = await lesson('y3-beginner-2-l49', 'y3-l49-g002');
  const honourific = l49.locator('.y13-example').filter({hasText:'研究室にいらっしゃいますか'});
  await honourific.evaluate(element => {
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      if (parent.tagName === 'DETAILS') parent.open = true;
    }
  });
  assert.match(await honourific.innerText(), /老師在研究室嗎/);
  assert.doesNotMatch(await honourific.innerText(), /老師在研究室媽/);

  await page.goto(base + '#/remedial');
  await el('#question-prompt').waitFor();
  assert.match(await el('#question-prompt').innerText(), /今日のテスト/);
  assert.equal(await el('.question-feedback').count(), 0);
  assert.equal(await el('#remedial-view .source-clarification').count(), 0);
  assert.equal(await el('#remedial-view').getByText(wrongGloss, {exact:true}).count(), 0);
  const answer = el(`#remedial-view [data-answer="${question.answerId}"]`);
  assert.equal(await answer.innerText(), correctedGloss);
  await answer.click();
  const feedback = el('.question-feedback');
  await feedback.waitFor();
  assert.match(await feedback.locator('h3').innerText(), /看選項後答中/);
  assert.equal(await feedback.locator('.source-clarification').count(), 1);
  assert.equal(await feedback.getByText(wrongGloss, {exact:true}).isVisible(), false);
  await feedback.locator('.remedial-evidence > summary').click();
  await feedback.locator('.source-clarification-original > summary').click();
  assert.equal(await feedback.getByText(wrongGloss, {exact:true}).isVisible(), true);
  assert.deepEqual(await page.evaluate(({key, id}) => JSON.parse(localStorage.getItem(key)).session.answers[id],
    {key:REMEDIAL_KEY, id:question.id}), {answerId:'o0', correct:true, kind:'recognition'});
  await page.clock.setFixedTime(new Date('2026-12-31T14:00:00Z'));
  await page.evaluate(({key, turn}) => localStorage.setItem(key, JSON.stringify({version:1,
    session:{ id:1, day:'2026-12-31', kind:'core', turns:[turn] }})), {
    key:dailyStorageKey(null), turn:{ id:town.id, mode:'context', variant:town.examples.findIndex(example => example.ja.startsWith('この町は')) }
  });
  await page.goto(base + '#/courses');
  await el('[data-daily-open]').click();
  const daily = el('.daily-dialog');
  assert.match(await daily.locator('.daily-cue').innerText(), /この町は/);
  assert.equal(await daily.getByText(townCorrection, {exact:true}).count(), 0);
  await daily.getByRole('button', {name:'查看答案'}).click();
  await daily.getByText(townCorrection, {exact:true}).waitFor({state:'visible'});
  assert.equal(await daily.getByText(townOriginal, {exact:true}).isVisible(), false);
  await daily.locator('.source-clarification-original > summary').click();
  assert.equal(await daily.getByText(townOriginal, {exact:true}).isVisible(), true);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  assert.deepEqual(errors, []);
  console.log('Browser source clarifications passed in Year 3–4 lessons, lookup, discovery and remedial feedback.');
} finally {
  await browser.close();
  server.close();
}
