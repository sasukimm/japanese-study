import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildCatalog } from '../src/course-catalog.mjs';
import { buildQuestionBank, buildRemedialBank, confirmRemedialComparison, normalizeRemedial, REMEDIAL_KEY, revealRemedialChoices,
  sessionQuestion, startSession, submitAnswer, submitRecall, validQuestion } from '../src/remedial.mjs';
import { createRemedialStore, remedialStorageKey } from '../src/remedial-storage.mjs';
import { clarifiedSourceExample, questionPromptText } from '../src/source-clarifications.mjs';
import { matchesDailyAnswer } from '../src/daily-material.mjs';
import { matchesStudyAnswer, matchesStudyBlanks, normalizeTyped, politeNounNegatives } from '../src/study-answers.mjs';

const { manifest, groups } = JSON.parse(await readFile(new URL('../data/course-boot.json', import.meta.url), 'utf8'));
const items = manifest.lessons.flatMap(lesson => ['vocabulary', 'grammar', 'reference'].flatMap(type =>
  (groups[lesson[type]] || []).map(item => ({ ...item, type }))));
const catalog = buildCatalog(manifest, items);
const legacy = buildQuestionBank(catalog, items);
const snapshot = JSON.stringify(legacy);
const bank = buildRemedialBank(catalog, items, legacy);
const byId = new Map(bank.map(question => [question.id, question]));
const contextual = bank.filter(question => question.exerciseType === 'context-cloze');
const allContexts = bank.filter(question => question.exerciseType);
const yearFour = catalog.filter(lesson => lesson.schoolYear === 4);
assert.deepEqual(new Set(contextual.filter(question => question.schoolYear === 4).map(question => question.sourceId)),
  new Set(items.filter(item => item.type === 'grammar' && item.id.startsWith('y4-')).map(item => item.id)));
assert.equal(byId.size, bank.length);
for (const question of contextual) {
  assert.ok(validQuestion(question), question.id);
  assert.ok(question.options.every(option => [1, question.sentence.split('（　）').length - 1].includes(option.text.split('／').length)),
    question.id);
  assert.equal(question.options.length, 3, question.id);
  assert.doesNotMatch(question.example.ja, /undefined|食事ながら|どちらかというば/, question.id);
  assert.ok(question.explanationZh.length >= 25, question.id);
}
const earlier = catalog.filter(lesson => lesson.schoolYear < 4);
for (const lesson of earlier) {
  const available = contextual.filter(question => question.lessonKey === lesson.key);
  assert.ok(available.length >= 2, lesson.key);
  assert.ok(available.every(question => question.transfer?.length), lesson.key);
  const state = startSession(null, bank, { mode:'practice', lessonKey:lesson.key, random:() => 0.4 });
  const selected = state.session.ids.map(id => byId.get(id));
  assert.ok(selected.filter(question => question.exerciseType === 'context-cloze').length >= 2, lesson.key);
  assert.ok(selected.some(question => question.module === 'vocabulary'), lesson.key);
}
for (const lesson of yearFour) {
  let state;
  const seen = new Set();
  for (let i = 0; i < 3; i++) {
    state = startSession(state, bank, { mode:'practice', lessonKey:lesson.key, random:() => 0.4 });
    const questions = state.session.ids.map(id => byId.get(id));
    assert.equal(questions.filter(question => question.exerciseType === 'context-cloze').length, 4, lesson.key);
    assert.equal(questions.filter(question => question.module === 'vocabulary').length, 1, lesson.key);
    for (const question of questions) seen.add(question.id);
  }
  const available = contextual.filter(question => question.lessonKey === lesson.key).length;
  assert.equal([...seen].filter(id => byId.get(id).exerciseType === 'context-cloze').length, Math.min(8, available), lesson.key);
}

const quick = startSession(null, bank, { mode:'practice', random:() => 0.3 });
const quickQuestions = quick.session.ids.map(id => byId.get(id));
assert.deepEqual(new Set(quickQuestions.map(question => question.schoolYear)), new Set([1, 2, 3, 4]));
assert.equal(new Set(quickQuestions.filter(question => question.exerciseType === 'context-cloze')
  .map(question => question.schoolYear)).size, 4);
assert.deepEqual(submitAnswer(quick, bank, 'o0'), quick, 'choices must be revealed before grading');
let state = revealRemedialChoices(quick, '自分の答え');
const firstId = state.session.ids[0];
assert.equal(state.session.attempts[firstId], '自分の答え');
state = submitAnswer(state, bank, 'o0');
assert.deepEqual(normalizeRemedial(JSON.parse(JSON.stringify(state))), state);
assert.deepEqual(JSON.parse(JSON.stringify(sessionQuestion(byId.get(firstId), state.session).options)), state.session.choices[firstId]);

const minusChoices = question => question?.options.filter(option => option.id !== question.answerId).map(option => option.text).sort().join('|');
const retry = (question, random) => startSession({ version:1, wrong:{ [question.id]:true } },
  bank, { mode:'practice', lessonKey:question.lessonKey, wrongOnly:true, random });
assert.equal(matchesDailyAnswer, matchesStudyAnswer);
assert.equal(allContexts.length, 194);
const yearFourWithKanji = allContexts.filter(question => question.schoolYear === 4
  && /\p{Script=Han}/u.test(question.options.find(option => option.id === question.answerId).text));
assert.equal(yearFourWithKanji.length, 40);
for (const question of allContexts) {
  const correct = question.options.find(option => option.id === question.answerId);
  const writtenForms = [correct.text, ...(question.acceptedRecall ?? [])];
  if (/\p{Script=Han}/u.test(correct.text)) {
    assert.ok(writtenForms.some(form => /^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u.test(form)),
      `${question.id} must accept a complete kana spelling`);
  }
  const visible = [question.sentence, question.cue].map(normalizeTyped);
  for (const word of writtenForms.map(normalizeTyped).filter(word => word.length >= 2)) {
    assert.ok(visible.every(text => !text.includes(word)), `${question.id} leaks ${word}`);
  }
  const state = retry(question, () => 0.4);
  for (const form of writtenForms) {
    assert.equal(submitRecall(state, bank, form).session.answers[question.id]?.kind, 'recall',
      `${question.id} should accept ${form}`);
  }
  for (const distractor of question.options.filter(option => option.id !== question.answerId)) {
    assert.equal(submitRecall(state, bank, distractor.text).session.answers[question.id], undefined,
      `${question.id} must distinguish ${distractor.text}`);
  }
}
const comparison = byId.get('context-v1-y4-l11-g003');
const comparisonState = retry(comparison, () => 0.4);
for (const attempt of ['より／のほうが', 'より のほうが', 'より、のほうが', 'より, の方が', 'ヨリ\nノホウガ', 'より；の方が']) {
  assert.equal(submitRecall(comparisonState, bank, attempt).session.answers[comparison.id]?.kind, 'recall', attempt);
}
for (const nearMiss of ['より', 'のほうが より', 'より のほうは', 'より のほうが の']) {
  assert.equal(submitRecall(comparisonState, bank, nearMiss).session.answers[comparison.id], undefined, nearMiss);
}
assert.ok(matchesStudyBlanks('とか、とか', ['とか'], 2));
assert.ok(matchesStudyBlanks('とか', ['とか'], 2));
assert.ok(!matchesStudyBlanks('とか、と', ['とか'], 2));
const repeated = byId.get('context-v1-y2-l28-g003');
const repeatedState = retry(repeated, () => 0.4);
assert.equal(repeated.blankCount, 2);
assert.doesNotMatch(repeated.sentence, /安いし/);
assert.equal(submitRecall(repeatedState, bank, 'し、し').session.answers[repeated.id]?.kind, 'recall');
assert.equal(submitRecall(repeatedState, bank, 'し、のに').session.answers[repeated.id], undefined);
const suggestion = byId.get('context-v1-y4-l11-g002');
const suggestionState = retry(suggestion, () => 0.4);
assert.match(items.find(item => item.id === suggestion.sourceId).pattern, /たら［どう］/);
for (const form of ['たら', 'たらどう？']) {
  assert.equal(submitRecall(suggestionState, bank, form).session.answers[suggestion.id]?.kind, 'recall', form);
}
assert.equal(submitRecall(suggestionState, bank, 'たから').session.answers[suggestion.id], undefined);
for (const [id, forbidden] of [
  ['y4-l10-g003', '結果'], ['y4-l11-v004', '方言'], ['y4-l12-v002', '報告書']
]) {
  assert.ok(!byId.get(`context-v1-${id}`).cue.includes(forbidden), `Chinese cue leaks ${forbidden}`);
}
assert.ok(!matchesStudyAnswer('我吃飯時會喝酒嗎', ['你吃飯時會喝酒嗎？']));
assert.ok(!matchesStudyAnswer('つくはずがなかった', ['着くはずだった', 'つくはずだった']));
assert.ok(!matchesStudyAnswer('できた', ['できる']));
assert.ok(matchesStudyAnswer('ﾌｸﾛｳ！', ['ふくろう']));
const polite = byId.get('context-v1-y1-l01-g003');
for (const form of politeNounNegatives) {
  assert.ok(matchesDailyAnswer(form, politeNounNegatives));
  assert.equal(submitRecall(retry(polite, () => 0.4), bank, form).session.answers[polite.id]?.kind, 'recall');
}
assert.equal(submitRecall(retry(polite, () => 0.4), bank, 'じゃない').session.answers[polite.id], undefined);
const variants = new Set();
const translations = legacy.filter(question => question.schoolYear === 4 && question.id.startsWith('original-example-'));
assert.equal(translations.length, 221);
for (const question of translations) {
  const state = retry(question, () => 0.4);
  const effective = sessionQuestion(question, state.session);
  assert.equal(state.session.ids[0], question.id, question.id);
  assert.ok(validQuestion(effective), question.id);
  variants.add(minusChoices(effective));
}
assert.ok(variants.size > 180, `distractor sets for 221 Year 4 translations: ${variants.size}`);
const decoyTarget = translations.find(question => question.lessonKey === 'y4-intermediate-1-l05');
const attempts = Array.from({ length: 40 }, (_, i) => {
  let x = i + 1;
  const random = () => ((x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  return sessionQuestion(decoyTarget, retry(decoyTarget, random).session);
});
assert.ok(new Set(attempts.map(minusChoices)).size > 4, 'retry distractors rotate between new sessions');
assert.equal(new Set(attempts.map(q => q.options.findIndex(o => o.id === q.answerId))).size, 4);

for (const [id, prompt, meaning] of [
  ['original-example-v1-y4-l6-g004-22', /今日のテスト/, /學生覺得今天的測驗/],
  ['original-example-v1-y4-l12-g008-30', /食事をしながら/, /比較常喝/]
]) {
  const question = byId.get(id);
  const state = retry(question, () => 0.4);
  const effective = sessionQuestion(question, state.session);
  const answer = effective.options.find(option => option.id === effective.answerId);
  assert.match(questionPromptText(effective), prompt);
  assert.match(answer.text, meaning);
  assert.match(clarifiedSourceExample(question.exampleSourceId, question.example).zh, meaning);
  assert.doesNotMatch(effective.options.map(option => option.text).join(''), /游泳|慢跑|能喝/);
  assert.ok(effective.contrastZh);
  assert.equal(submitAnswer(revealRemedialChoices(state), bank, answer.id).wrong[id], true);
  assert.equal(submitRecall(state, bank, answer.text).wrong[id], undefined);
}
const original = startSession(null, bank, { mode:'original', lessonKey:yearFour[0].key, random:() => 0.4 });
assert.ok(original.session.ids.every(id => legacy.includes(byId.get(id))));
assert.ok(submitAnswer(original, bank, 'o0').session.answers[original.session.ids[0]]?.correct);
assert.ok(startSession({ version:1, wrong:{ [contextual[0].id]:true } }, bank,
  { mode:'original', wrongOnly:true }).session.ids.every(id => legacy.includes(byId.get(id))));
assert.equal(JSON.stringify(legacy), snapshot);

const windowCloze = byId.get('context-v1-y4-l12-g004');
const pending = retry(windowCloze, () => 0.4);
const reviewCards = { [windowCloze.sourceId]:{ status:'incorrect', lastReviewed:'stamp' } };
const attempted = submitRecall(pending, bank, 'わかりません', reviewCards);
const assisted = submitAnswer(attempted, bank, 'o0', reviewCards);
assert.equal(assisted.session.answers[windowCloze.id].kind, 'recognition');
assert.equal(assisted.wrong[windowCloze.id], true);
assert.equal(assisted.correctedCards[windowCloze.sourceId], undefined);
const compared = confirmRemedialComparison(assisted);
assert.equal(compared.session.answers[windowCloze.id].selfChecked, true);
assert.equal(compared.wrong[windowCloze.id], true);
assert.equal(compared.correctedCards[windowCloze.sourceId], undefined);
const retried = startSession(compared, bank, { mode:'practice', lessonKey:windowCloze.lessonKey, wrongOnly:true, reviewCards });
assert.equal(retried.session.ids[0], windowCloze.id);
const recalled = submitRecall(retried, bank, 'っぱなし。', reviewCards);
assert.equal(recalled.session.answers[windowCloze.id].kind, 'recall');
assert.equal(recalled.wrong[windowCloze.id], undefined);
assert.equal(recalled.correctedCards[windowCloze.sourceId], 'stamp');
const selfReportedUnknown = submitRecall(pending, bank, '');
assert.equal(submitAnswer(selfReportedUnknown, bank, 'o0').session.answers[windowCloze.id].kind, 'recognition');
const aliasQ = byId.get('context-v1-y1-l02-g006');
assert.equal(submitRecall(retry(aliasQ, () => 0.3), bank, '誰の').session.answers[aliasQ.id].kind, 'recall');
const pronounQ = byId.get('original-example-v1-y4-l12-g008-30');
const pronounRetry = retry(pronounQ, () => 0.4);
const rightGloss = pronounRetry.session.choices[pronounQ.id].find(option => option.id === 'o0').text;
const wrongPronoun = submitRecall(pronounRetry, bank, rightGloss.replace('你', '我'));
assert.equal(wrongPronoun.session.answers[pronounQ.id], undefined);
assert.equal(submitAnswer(wrongPronoun, bank, 'o0').wrong[pronounQ.id], true);

const memory = new Map();
const storage = () => ({ getItem: key => memory.get(key), setItem: (key, data) => memory.set(key, data) });
const locks = { request: (_, write) => write() };
let account;
const left = createRemedialStore(() => account, { storage, locks });
const right = createRemedialStore(() => account, { storage, locks });
memory.set(REMEDIAL_KEY, JSON.stringify({ ...original, correctedCards:{ older:'stamp' }, wrong:{ saved:true } }));
const guest = left.read();
account = 'A';
assert.deepEqual(left.read().state, normalizeRemedial(null));
assert.equal((await left.update(() => quick, guest)).applied, false, 'old guest controls cannot write under account A');
const freeA = right.read();
await left.update(() => quick);
assert.equal((await right.update(() => original, freeA)).applied, false, 'stale tabs cannot write over the other tab');
assert.deepEqual(right.read().state, quick);
assert.deepEqual(JSON.parse(memory.get(REMEDIAL_KEY)), guest.state);
await left.update(state => ({ ...state, correctedCards:{ 'account-a':'new-stamp' } }));
account = 'B';
assert.deepEqual(left.read().state, normalizeRemedial(null));
await left.update(() => original);
assert.notEqual(remedialStorageKey('A'), remedialStorageKey('B'));
account = undefined;
assert.deepEqual(left.read().state, guest.state);
account = 'A';
assert.deepEqual(left.read().state.correctedCards, { 'account-a':'new-stamp' });

console.log(`Remedial practice passed: ${allContexts.length} contextual items, ${yearFourWithKanji.length} Year 4 kana alternatives, ${variants.size} distractor sets across 221 legacy translations, exact independent recall and assisted recognition, scoped storage and stale-tab guards.`);
