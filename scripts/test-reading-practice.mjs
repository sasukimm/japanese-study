import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { readingChallenge } from '../src/reading-challenges.mjs';
import { readingDisplay } from '../src/reading-corrections.mjs';
import { readingExamQuestion } from '../src/reading-exam.mjs';
import { validateReadingPractice } from '../src/reading-practice.mjs';
import { createLocalServer } from './serve-local.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const practice = {
  key: 'test-reading',
  title: '山の朝',
  titleTokens: [{ text: '山', reading: 'やま' }, 'の', { text: '朝', reading: 'あさ' }],
  guide: '留意第幾段提到天氣。<em>測試</em>',
  paragraphs: [
    { ja: '朝、山に行きました。', zh: '早上去了山上。', tokens: [{ text: '朝', reading: 'あさ' }, '、', { text: '山', reading: 'やま' }, 'に行きました。'] },
    { ja: '雨が降りました。', zh: '下雨了。', tokens: [{ text: '雨', reading: 'あめ' }, 'が降りました。'] }
  ],
  questions: [
    { prompt: '主角去了哪裏？', choices: ['山上', '車站', '碼頭'], answer: 0, evidence: 0 },
    { prompt: '天氣怎樣？', choices: ['晴天', '有霧', '下雨'], answer: 2, evidence: 1 },
    { prompt: '主角何時出門？', choices: ['晚上', '早上', '中午'], answer: 1, evidence: 0 }
  ]
};
assert.equal(validateReadingPractice(practice, practice.key), practice);
assert.equal(validateReadingPractice(practice, 'incorrect-lesson'), null);
for (const alter of [
  copy => { copy.paragraphs.pop(); },
  copy => { copy.titleTokens[0].text = '川'; },
  copy => { copy.paragraphs[0].tokens[0].reading = 'アサ'; },
  copy => { copy.questions[0].choices = ['山上', '山上', '車站']; },
  copy => { copy.questions[0].answer = 3; },
  copy => { copy.questions[0].evidence = 2; }
]) {
  const copy = structuredClone(practice);
  alter(copy);
  assert.equal(validateReadingPractice(copy, practice.key), null);
}
const { manifest, groups } = JSON.parse(await readFile(new URL('../data/course-boot.json', import.meta.url), 'utf8'));
const originals = manifest.lessons.map(lesson => groups[lesson.reading]);
const challenges = originals.filter(data => readingChallenge(data));
assert.equal(originals.length, 62);
assert.equal(originals.reduce((count, data) => count + data.questions.length, 0), 186);
const examIds = new Set();
for (const data of originals) {
  const exam = readingExamQuestion(data);
  assert.ok(exam, `missing or mistargeted exam item: ${data.key}`);
  assert.ok(!examIds.has(exam.id), exam.id);
  examIds.add(exam.id);
  assert.ok(!data.questions.some(question => question.prompt === exam.prompt), exam.id);
  assert.ok(exam.rationale.trim() && exam.citations.length > 0, exam.id);
  assert.equal(validateReadingPractice({...data, questions:[...data.questions, exam]}, data.key)?.questions.length, 4, exam.id);
}
const examFor = key => readingExamQuestion(originals.find(data => data.key === key));
assert.ok(examFor('y1-beginner-1-l05').citations.some(([, excerpt]) => excerpt.includes('わたしたちは電車で横浜へ行きます。')));
assert.ok(examFor('y1-beginner-1-l08').citations.some(([, excerpt]) => excerpt.includes('そして、あまり高くないです。')));
const hike = examFor('y2-beginner-2-l39');
assert.match(hike.choices[hike.answer], /上山途中遇到倒樹，於是折返，沒有登頂/);
assert.match(examFor('y3-beginner-2-l41').rationale, /祖母寄來的明信片上畫着舊橋/);
assert.equal(challenges.length, 8);
for (const data of challenges) {
  const { model, evidence } = readingChallenge(data);
  assert.match(model, /[\p{Script=Hiragana}\p{Script=Katakana}]/u);
  assert.ok(new Set(evidence.map(([index]) => index)).size >= 2, data.key);
}
const l12 = challenges.find(data => data.key === 'y4-intermediate-1-l12');
const l05 = challenges.find(data => data.key === 'y4-intermediate-1-l05');
const l06 = challenges.find(data => data.key === 'y4-intermediate-1-l06');
const l05Display = readingDisplay(l05);
const l06Display = readingDisplay(l06);
for (const [source, display] of [[l05, l05Display], [l06, l06Display]]) {
  assert.ok(validateReadingPractice(display, source.key), 'the revised ruby reconstructs all text');
  assert.equal(display.questions, source.questions);
  assert.equal(display.paragraphs[0], source.paragraphs[0]);
  assert.equal(display.paragraphs[2], source.paragraphs[2]);
  assert.equal(display.correction.ja.original, source.paragraphs[1].ja);
}
assert.match(l05Display.paragraphs[1].ja, /すぐ隣に焼き鳥屋の赤い看板/);
assert.match(l05Display.paragraphs[1].zh, /旁邊有烤雞串店/);
assert.match(l06Display.paragraphs[1].ja, /^受付の人が/);
assert.equal(l06Display.title, '友人と五分間の練習');

const server = await createLocalServer({ port: 0 });
const browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}) });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.on('pageerror', error => { throw error; });
  const url = `http://127.0.0.1:${server.address().port}/reading-practice-test`;
  await page.route(url, route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><html lang="zh-HK"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/src/reading-practice.css"><main class="course-view"></main></html>'
  }));
  await page.goto(url);
  const mount = (options, data = practice, random) => page.evaluate(async ({ data, options, random }) => {
    const { renderReadingPractice } = await import('/src/reading-practice.mjs');
    window.practice?.dispose();
    window.practiceSpeech = [];
    const originalRandom = Math.random;
    if (random !== undefined) Math.random = () => random;
    try {
      window.practice = renderReadingPractice(document.querySelector('main'), data, {
        vocabulary: [{ kanji: '山', kana: 'やま', meaningZh: '山' }],
        speak: text => {
          window.practiceSpeech.push(text);
          return () => window.practiceSpeech.push('stop');
        },
        ...options
      });
    } finally {
      Math.random = originalRandom;
    }
  }, { data, options, random });
  const mode = name => page.locator(`[data-practice-mode="${name}"]`).click();
  const action = name => page.locator(`[data-practice-action="${name}"]`).click();
  const check = answer => page.getByRole('radio', { name: answer, exact: true }).check();
  const confirm = () => page.getByRole('button', { name: '確定答案' }).click();
  const questionId = question => JSON.stringify(question.id ? ['exam-only', 'id', question.id]
    : ['questions', 'source', question.prompt, question.evidence]);
  const choiceTexts = () => page.locator('.rp-choice span').allTextContents();
  const storageKey = (key, mode, account = 'guest') => `jp-study-reading-practice-v1:${account}:${key}:reading:${mode}`;
  const readStorage = key => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);

  await mount();
  assert.equal(await page.locator('.rp-guide em').count(), 0);
  assert(await page.locator('rt').first().isVisible());
  await page.getByLabel('顯示平假名').uncheck();
  assert(!(await page.locator('rt').first().isVisible()));
  await mode('translation');
  assert(await page.getByText('下雨了。', { exact: true }).isVisible());
  await mode('vocabulary');
  await page.locator('.rp-flashcard').focus();
  await page.keyboard.press('Space');
  assert(await page.locator('.rp-flashcard').getByText('やま').isVisible());

  await mode('questions');
  await check('車站');
  await confirm();
  assert.match(await page.locator('.rp-feedback').innerText(), /答錯了 · 山上[\s\S]+依據 · 第 1 段/);
  await action('next');
  await mount({ mode: 'questions', accountId: 'account-a' });
  assert(await page.getByText('主角去了哪裏？', { exact: true }).isVisible());
  const legacyExam = {steps:practice.questions.map(questionId), answers:{}, current:questionId(practice.questions[0]), complete:false};
  await page.evaluate(({key, session}) => localStorage.setItem(key, JSON.stringify(session)),
    {key:storageKey(practice.key, 'exam'), session:legacyExam});
  await mount({ mode: 'exam' });
  assert(await page.getByText('主角去了哪裏？', { exact: true }).isVisible());
  assert.deepEqual(await choiceTexts(), practice.questions[0].choices);
  await check('碼頭');
  await confirm();
  assert.equal(await page.locator('.rp-feedback').count(), 0);
  await mount({ mode: 'exam' });
  assert(await page.getByText('天氣怎樣？', { exact: true }).isVisible());
  assert.deepEqual(await choiceTexts(), practice.questions[1].choices);
  await check('下雨');
  await confirm();
  await check('早上');
  await page.getByRole('button', { name: '交卷' }).click();
  assert.match(await page.locator('.rp-score').innerText(), /2\s*\/\s*3/);
  await action('wrong');
  await check('山上');
  await confirm();
  await action('next');
  assert(await page.getByRole('button', { name: '再練未答對的題目' }).isDisabled());
  const reordered = structuredClone(practice);
  reordered.questions.reverse();
  await mount({ mode: 'questions' }, reordered);
  assert(await page.getByText('天氣怎樣？', { exact: true }).isVisible());

  await mount({ listening: true });
  assert.equal(await page.locator('[data-practice-paragraph]').count(), 0);
  assert.equal(await page.locator('rt').count(), 0);
  await page.getByLabel('朗讀段落').selectOption('1');
  await action('play');
  assert.deepEqual(await page.evaluate(() => window.practiceSpeech), ['雨が降りました。']);
  await mode('evidence');
  assert.deepEqual(await page.evaluate(() => window.practiceSpeech), ['雨が降りました。', 'stop']);
  const pageEvidencePrompt = await page.locator('legend').innerText();
  const activeEvidence = practice.questions.find(question => question.prompt === pageEvidencePrompt);
  const correctEvidence = `第 ${activeEvidence.evidence + 1} 段`;
  await check(correctEvidence);
  await action('transcript');
  assert(await page.getByRole('radio', { name: correctEvidence }).isChecked());
  assert.equal(await page.locator('[data-practice-paragraph]').count(), 2);
  await action('transcript');
  await confirm();
  assert.match(await page.locator('.rp-feedback').innerText(), new RegExp(`答對了 · ${correctEvidence}`));
  assert.equal(await page.locator('.rp-feedback blockquote').count(), 0);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

  const official = structuredClone(practice);
  official.key = 'y4-intermediate-1-l05';
  for (const [index, question] of official.questions.entries()) question.id = `textbook-reading-${index + 1}`;
  for (const [index, paragraph] of official.paragraphs.entries()) paragraph.id = `sample-p${index + 1}`;

  // An earlier standalone official exercise and the integrated reader share IDs and storage.
  await mount({ official: true, mode: 'questions' }, official);
  await check('車站');
  await confirm();
  await mount({ official: true, embedded: true, mode: 'questions' }, official);
  assert(await page.locator('.rp-feedback').isVisible());
  const modeGroup = page.getByRole('group', { name: '閱讀練習模式' });
  const modeButtons = modeGroup.getByRole('button');
  const activeMode = modeGroup.getByRole('button', { pressed: true });
  assert.deepEqual(await modeButtons.allTextContents(), ['閱讀問題', '原文找答案', '單字練習', '模擬考試', '錯題重溫']);
  assert.equal(await activeMode.innerText(), '閱讀問題');
  assert(await modeGroup.evaluate(group => group.scrollWidth > group.clientWidth));
  assert.equal(await modeButtons.evaluateAll(buttons => new Set(buttons.map(button => button.getBoundingClientRect().top)).size), 1);
  const activeModeInView = () => activeMode.evaluate(button => {
    const pill = button.getBoundingClientRect();
    const row = button.parentElement.getBoundingClientRect();
    return pill.left >= row.left - 1 && pill.right <= row.right + 1;
  });
  await action('show-source');
  assert.equal(await page.locator(':focus').innerText(), '原文');
  await page.locator('.rp-source-end button').click();
  assert.equal(await page.locator(':focus').innerText(), '閱讀問題');
  await action('next');
  assert(await page.getByText('天氣怎樣？', { exact: true }).isVisible());
  await page.setViewportSize({ width: 1100, height: 900 });
  const source = await page.locator('.rp-source').boundingBox();
  const question = await page.locator('.rp-question').boundingBox();
  assert(source && question && source.y === question.y && source.x + source.width < question.x);

  await page.setViewportSize({ width: 393, height: 852 });
  await page.evaluate(() => {
    document.body.style.paddingBlock = '150px 100vh';
    window.scrollTo(0, 75);
    window.practice.openMode('wrong');
  });
  assert.equal(await activeMode.innerText(), '錯題重溫');
  assert(await activeModeInView());
  assert.equal(await page.evaluate(() => window.scrollY), 75);
  await activeMode.focus();
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.locator(':focus').innerText(), '模擬考試');
  await page.keyboard.press('Space');
  assert.equal(await activeMode.innerText(), '模擬考試');
  assert.equal(await page.locator(':focus').innerText(), '模擬考試');
  assert.equal(await page.evaluate(() => window.scrollY), 75);
  await page.evaluate(() => {
    document.body.style.paddingBlock = '';
    window.practice.openMode('evidence');
  });
  assert.equal(await activeMode.innerText(), '原文找答案');
  assert(await activeModeInView());
  const passages = page.locator('.rp-evidence-option');
  assert.deepEqual(await passages.locator('[lang="ja"]').evaluateAll(nodes => nodes.map(node => {
    const paragraph = node.cloneNode(true);
    paragraph.querySelectorAll('rt').forEach(reading => reading.remove());
    return paragraph.textContent;
  })), official.paragraphs.map(paragraph => paragraph.ja));
  assert.equal(await page.locator('.rp-source [data-correct], .rp-source [data-selected], .rp-source [lang="zh-Hant"]').count(), 0);
  await passages.nth(1).click();
  assert.equal(await passages.nth(1).getAttribute('data-incorrect'), '');
  assert.equal(await passages.first().getAttribute('data-correct'), '');
  assert.match(await page.locator('.rp-feedback').innerText(), /答錯了 · 第 1 段[\s\S]+山上/);
  await action('show-evidence');
  assert.equal(await page.locator(':focus').getAttribute('data-practice-answer-option'), '0');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

  await mount({ official: true, embedded: true, mode: 'evidence' }, official);
  assert(await page.locator('.rp-feedback').isVisible());
  await page.evaluate(() => window.practice.openMode('wrong'));
  assert(await page.getByText('主角去了哪裏？', { exact: true }).isVisible());
  await mount({ official: true, embedded: true, mode: 'wrong', accountId: 'account-a' }, official);
  assert.equal(await activeMode.innerText(), '錯題重溫');
  assert(await activeModeInView());
  assert(await page.getByText('暫時未有錯題。', { exact: false }).isVisible());
  await page.evaluate(() => {
    const lesson = document.querySelector('main');
    lesson.hidden = true;
    window.practice.openMode('questions');
    lesson.hidden = false;
  });
  await page.waitForFunction(() => document.querySelector('.rp-modes').scrollLeft === 0);
  assert(await activeModeInView());

  await page.evaluate(() => {
    window.practice.openMode('vocabulary');
    window.practice.setVocabulary([{ kanji: '朝', kana: 'あさ', meaningZh: '早上' }]);
    window.practice.setFurigana(false);
  });
  assert(await page.locator('.rp-flashcard').getByText('朝', { exact: true }).isVisible());
  assert(!(await page.locator('.rp-source rt').first().isVisible()));

  const evidenceId = question => JSON.stringify(['evidence', 'source', question.prompt, question.evidence]);
  const originalOrder = practice.questions.map(evidenceId);
  const extensionSession = account => `jp-study-reading-practice-v1:account:${account}:${practice.key}:reading:evidence`;
  const getSession = account => page.evaluate(key => JSON.parse(localStorage.getItem(key)), extensionSession(account));
  await mount({ mode: 'evidence', accountId: 'fresh-a' }, practice, 0);
  const shuffled = await getSession('fresh-a');
  assert.notDeepEqual(shuffled.steps, originalOrder);
  assert.deepEqual([...shuffled.steps].sort(), [...originalOrder].sort());
  await mount({ mode: 'evidence', accountId: 'fresh-a' }, practice, 0.999);
  assert.deepEqual(await getSession('fresh-a'), shuffled, 'an unanswered session keeps its question order');
  await mount({ mode: 'evidence', accountId: 'fresh-b' }, practice, 0.999);
  assert.deepEqual((await getSession('fresh-b')).steps, originalOrder);

  const legacy = { steps: originalOrder, answers: { [originalOrder[0]]: JSON.stringify([practice.paragraphs[1].ja, 0]) }, current: originalOrder[1], complete: false };
  await page.evaluate(({ key, legacy }) => localStorage.setItem(key, JSON.stringify(legacy)), { key: extensionSession('legacy'), legacy });
  await mount({ mode: 'evidence', accountId: 'legacy' }, practice, 0);
  assert.equal(await page.locator('legend').innerText(), practice.questions[1].prompt);
  assert.deepEqual(await getSession('legacy'), legacy);

  const crossingId = evidenceId(l05.questions[1]);
  const crossingAnswer = JSON.stringify([l05.paragraphs[1].ja, 0]);
  const crossingKey = `jp-study-reading-practice-v1:guest:${l05.key}:reading:evidence`;
  await page.evaluate(({key, id, answer}) => localStorage.setItem(key, JSON.stringify({
    steps:[id], answers:{[id]:answer}, current:id, complete:false
  })), {key:crossingKey, id:crossingId, answer:crossingAnswer});
  await mount({ mode: 'evidence' }, l05);
  assert.match(await page.locator('.rp-feedback').innerText(), /答對了 · 第 2 段/);
  assert.doesNotMatch(await page.locator('.rp-feedback').innerText(), /反対側/);
  await mode('original');
  assert.equal(await page.getByText('App 原創內容 · 校訂', {exact:true}).isVisible(), true);
  assert.equal(await page.locator('.source-clarification-original p').first().isVisible(), false);
  await page.getByText('查看修訂前的 App 內容', {exact:true}).click();
  assert.match(await page.locator('.source-clarification-original').innerText(), /反対側/);
  await mount({ listening: true }, l06);
  await page.getByLabel('朗讀段落').selectOption('1');
  await action('play');
  assert.deepEqual(await page.evaluate(() => window.practiceSpeech), [l06Display.paragraphs[1].ja]);

  await mount({ mode: 'evidence' }, l12);
  assert.match(await page.locator('.rp-guide').innerText(), /等候安排/);
  assert.doesNotMatch(await page.locator('.rp-guide').innerText(), /延誤/);
  await mode('challenge');
  assert.equal(await page.getByText('App 原創練習', { exact: true }).count(), 1);
  const draft = page.getByRole('textbox', { name: /用日文寫一至兩句/ });
  await draft.fill('雨で廊下がぬれた。');
  await mode('original');
  await mode('challenge');
  assert.equal(await draft.inputValue(), '雨で廊下がぬれた。');
  assert.equal(await page.locator('[data-challenge-feedback]').count(), 0);
  await page.getByRole('button', { name: '查看參考說法' }).click();
  assert.equal(await page.locator(':focus').innerText(), '參考說法與核對要點');
  assert.deepEqual(await page.locator('[data-challenge-feedback] figcaption').allTextContents(), ['依據 · 第 2 段', '依據 · 第 3 段']);
  assert.equal(await page.locator('[data-challenge-feedback] blockquote').count(), 2);
  await action('retry-challenge');
  assert.equal(await draft.inputValue(), '');
  assert.equal(await page.locator(':focus').getAttribute('data-challenge-draft'), '');

  await mount({ mode: 'challenge', listening: true }, l12);
  assert.equal(await page.locator('[data-practice-paragraph]').count(), 0);
  await draft.fill('別室で待ってもらった。');
  await page.getByLabel('朗讀段落').selectOption('2');
  await action('play');
  assert.deepEqual(await page.evaluate(() => window.practiceSpeech), [l12.paragraphs[2].ja]);
  await action('transcript');
  assert.equal(await draft.inputValue(), '別室で待ってもらった。');
  assert.equal(await page.locator('[data-practice-paragraph]').count(), 3);
  await action('transcript');
  await page.getByRole('button', { name: '查看參考說法' }).click();
  assert.equal(await page.locator('[data-challenge-feedback] blockquote').count(), 0);
  await action('transcript');
  assert.equal(await page.locator('[data-challenge-feedback] blockquote').count(), 2);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

  const exam = readingExamQuestion(l05);
  const examQuestions = [...l05.questions, exam];
  const byId = new Map(examQuestions.map(question => [questionId(question), question]));
  const oldExamSteps = l05.questions.map(questionId);
  const oldExamKey = storageKey(l05.key, 'exam', 'account:exam-before-upgrade');
  const oldExamSession = {
    steps:oldExamSteps, answers:{[oldExamSteps[0]]:l05.questions[0].choices[l05.questions[0].answer]},
    current:oldExamSteps[1], complete:false
  };
  await page.evaluate(({key, session}) => localStorage.setItem(key, JSON.stringify(session)),
    {key:oldExamKey, session:oldExamSession});
  await mount({mode:'exam', accountId:'exam-before-upgrade'}, l05, 0);
  assert.match(await page.locator('.rp-question').innerText(), /共 3 題/);
  assert.equal(await page.locator('legend').innerText(), l05.questions[1].prompt);
  assert.deepEqual(await choiceTexts(), l05.questions[1].choices);
  assert.deepEqual(await readStorage(oldExamKey), oldExamSession);
  const examKey = storageKey(l05.key, 'exam', 'account:exam-check');
  const mistakesKey = storageKey(l05.key, 'mistakes', 'account:exam-check');
  await mount({mode:'exam', accountId:'exam-check'}, l05);
  assert.match(await page.locator('.rp-workspace').innerText(), /共 4 題，交卷後查看答案/);
  await page.evaluate(() => {
    const previous = Math.random;
    const samples = [0, 0, 0, 0, 0, 0.999, 0, 0.999, 0.999, 0.999, 0];
    try {
      Math.random = () => samples.shift() ?? 0;
      document.querySelector('[data-practice-action="restart"]').click();
    } finally {
      Math.random = previous;
    }
  });
  const order = await readStorage(examKey);
  assert.notDeepEqual(order.steps, [...byId.keys()]);
  assert.deepEqual([...order.steps].sort(), [...byId.keys()].sort());
  const correctPositions = [];
  for (const [id, values] of Object.entries(order.choiceOrder)) {
    const question = byId.get(id);
    assert.deepEqual([...values].sort(), [...question.choices].sort());
    correctPositions.push(values.indexOf(question.choices[question.answer]));
  }
  assert.equal(new Set(Object.values(order.choiceOrder).map((values, index) =>
    values.map(value => examQuestions[index].choices.indexOf(value)).join(','))).size, 3, 'choices permute independently');
  assert.ok(new Set(correctPositions.slice(0, 3)).size < 3, 'the old three questions no longer force one correct answer in each position');
  await page.reload();
  await mount({mode:'exam', accountId:'exam-check'}, l05, 0.999);
  assert.deepEqual(await readStorage(examKey), order);
  for (const [index, id] of order.steps.entries()) {
    const question = byId.get(id);
    assert.equal(await page.locator('legend').innerText(), question.prompt);
    assert.deepEqual(await choiceTexts(), order.choiceOrder[id]);
    assert.equal(await page.locator('.rp-feedback, .rp-results, .rp-evidence, [data-correct]').count(), 0);
    const answer = question.choices[question === exam ? 1 : question.answer];
    const radio = page.getByRole('radio', {name:answer, exact:true});
    await radio.focus();
    await page.keyboard.press('Space');
    assert.ok(await radio.isChecked());
    assert.equal(await readStorage(mistakesKey), null, 'marks update at submission');
    const last = index + 1 === order.steps.length;
    await page.getByRole('button', {name:last ? '交卷' : '確定答案'}).focus();
    await page.keyboard.press('Enter');
    assert.equal((await readStorage(examKey)).answers[id], answer);
    if (!last) assert.equal(await page.locator(':focus').innerText(), '模擬考試');
  }
  assert.match(await page.locator('.rp-score').innerText(), /3\s*\/\s*4/);
  const result = page.locator('.rp-results details').filter({hasText:exam.prompt});
  await result.locator('summary').click();
  assert.ok(await result.getByText(exam.rationale, {exact:true}).isVisible());
  assert.deepEqual(await result.locator('blockquote').allTextContents(), exam.citations.map(([, excerpt]) => excerpt));
  assert.deepEqual(await readStorage(mistakesKey), [questionId(exam)]);
  await action('wrong');
  assert.equal(await page.locator('legend').innerText(), exam.prompt);
  await check(exam.choices[exam.answer]);
  await confirm();
  assert.match(await page.locator('.rp-feedback').innerText(), /答對了/);
  assert.deepEqual(await readStorage(mistakesKey), []);
  await mount({mode:'questions', accountId:'exam-check'}, l05);
  assert.match(await page.locator('.rp-question').innerText(), /共 3 題/);
  console.log('Reading and listening passed, including 62 exam additions, persisted shuffles, legacy resume, keyboard submission and exam-only wrong-item review.');
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
