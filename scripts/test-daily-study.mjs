import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildCatalog, parseCourseRoute } from '../src/course-catalog.mjs';
import { buildDailyMaterials, chooseMode, dailyModes, dailyPrompt, matchesDailyAnswer, normalizeTyped } from '../src/daily-material.mjs';
import { addStudyDays, changeDailyQueue, currentTurn, dailyBacklogLimit, dailyCandidates, dailySkill, dailyStreak, dailySummary, dailyTurnToken, gradeDaily, normaliseDaily, noteCueExposure, noteDailyFlash, noteDailySignal, noteRemedialAttempt, planDaily, planDiagnosis, planDiagnosisRecovery, planExtra, planQueuedBatch, planQueuedTask, planWeakTask, recordDailyExposure, relatedDailyExposure, showDailyRecoveryPrompt, signalVariant, studyDay, turnMatches, weeklyDailyActivity } from '../src/daily-plan.mjs';
import { createDailyStore, dailyStorageKey } from '../src/daily-store.mjs';
import { contrastTrails } from '../src/discover-trails.mjs';
import { sameDayDiagnosisRecovery, studyOverview } from '../src/study-overview.mjs';
import { grammarTopic } from '../src/daily-topics.mjs';

const boot = JSON.parse(await readFile(new URL('../data/course-boot.json', import.meta.url)));
const items = boot.manifest.lessons.flatMap(lesson => ['grammar', 'vocabulary'].flatMap(type =>
  boot.groups[lesson[type]].map(item => ({ ...item, type }))));
const catalog = buildCatalog(boot.manifest, items);
const materials = buildDailyMaterials(catalog, items, path => boot.groups[path]);
const sources = new Map(items.map(item => [item.id, item]));
assert.equal(new Set([...materials.values()].map(item => item.lessonKey)).size, 62);
assert.equal(grammarTopic(materials.get('y1-l01-g003')), '名詞句否定');
for (const material of materials.values()) assert.doesNotMatch(grammarTopic(material), /[\p{Script=Hiragana}\p{Script=Katakana}]/u);
const preference = materials.get('y4-l12-g008');
assert.equal(preference.term, 'どちらかといえば、～ほうだ');
const townVariant = preference.examples.findIndex(example => example.ja.startsWith('この町は'));
assert.ok(townVariant >= 0);
const town = dailyPrompt(preference, 'context', townVariant);
assert.equal(town.answer, '在我們國家，這個城鎮算是比較熱鬧的。');
assert.equal(town.example.clarification.zh.original, '在我們國家，這條街還算是熱鬧的。');
assert.ok(preference.examples.some(example => example.ja.startsWith('食事をしながら')));
assert.ok(preference.examples.every(example => !example.ja.includes('食事ながら')));
assert.equal(materials.has('y3-l1-v090'), false, 'identical reading, cue and answer is excluded');

for (const material of materials.values()) {
  const source = sources.get(material.id);
  const parser = parseCourseRoute(material.source);
  assert.equal(parser.key, material.lessonKey);
  assert.equal(parser.itemId, source.id);
  assert.equal(parser.module, source.type);
  assert.equal(source.source.type, 'school_pdf');
  for (const last of [undefined, 'produce', 'meaning', 'gap', 'context']) {
    for (const hint of [undefined, 'meaning']) {
      const prompt = dailyPrompt(material, chooseMode(material, last, hint));
      assert(prompt.cue && prompt.answer, material.id);
      assert.notEqual(normalizeTyped(prompt.cue), normalizeTyped(prompt.answer), material.id);
      for (const answer of prompt.answers || []) {
        assert(!normalizeTyped(prompt.cue).includes(normalizeTyped(answer)), material.id);
        assert(matchesDailyAnswer(answer, prompt.answers), material.id);
      }
    }
  }
  if (material.example) {
    assert.doesNotMatch(material.example.ja, /[×✕✖✗❌△]|(?:^|[\s{｛／/（(])[xXｘＸ](?=[\s)）:：\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])/u, material.id);
    assert.notEqual(material.example.zh, '原文未提供中文翻譯。', material.id);
  }
}

assert(matchesDailyAnswer('  ﾌｸﾛｳ　', ['フクロウ']));
assert(matchesDailyAnswer('ふくろう。', ['フクロウ']));
assert(!matchesDailyAnswer('ふくろ', ['フクロウ']));
assert(matchesDailyAnswer(' おもう ', ['思う', 'おもう']));
assert(!matchesDailyAnswer('思います', ['思う', 'おもう']));
for (const [id, mode, answer] of [
  ['y1-l01-g003', 'gap', 'ではありません'], ['y1-l15-g002', 'gap', 'はいって'],
  ['y1-l06-v009', 'produce', '撮ります'], ['y1-l02-v009', 'produce', 'お土産'],
  ['y1-l01-v030', 'produce', 'よろしくお願いします'], ['y1-l02-v046', 'produce', 'どうもありがとうございます'],
  ['y3-l3-v029', 'reading', 'こえ'], ['y3-l43-g001', 'gap', 'ふり']
]) assert(matchesDailyAnswer(answer, dailyPrompt(materials.get(id), mode).answers), `${id}: ${answer}`);
assert(!matchesDailyAnswer('こえしみんの', dailyPrompt(materials.get('y3-l3-v029'), 'reading').answers));
for (const id of ['y3-l3-g006', 'y4-l10-g007']) {
  assert.doesNotMatch(materials.get(id)?.example?.ja ?? '', /[／/]\s*[xX]/u, id);
}
assert.equal(studyDay(Date.parse('2026-12-31T15:59:59Z')), '2026-12-31');
assert.equal(studyDay(Date.parse('2026-12-31T16:00:00Z')), '2027-01-01');
assert.equal(addStudyDays('2028-02-28', 1), '2028-02-29');

const day = '2026-12-31';
const pristine = () => normaliseDaily({ version: 1, strategy: 'balanced' }, materials);
assert.equal(normaliseDaily(null, materials).strategy, 'breadth');
assert.equal(normaliseDaily({ version: 1 }, materials).strategy, 'balanced');
assert.equal(normaliseDaily({ version: 1, strategy: 'breadth' }, materials).strategy, 'breadth');
const intermediate = normaliseDaily({ version: 1, strategy: 'intermediate' }, materials);
const intermediateFirst = planDaily({ materials, state: intermediate, day });
const intermediateFresh = intermediateFirst.filter(turn => materials.get(turn.id).book === '中級 I');
assert.equal(intermediateFresh.length, 4);
assert(intermediateFresh.every(turn => ['apply', 'produce'].includes(turn.mode)));
assert(intermediateFresh.some(turn => turn.mode === 'apply' && materials.get(turn.id).year === 4));
assert.equal(intermediateFirst.filter(turn => materials.get(turn.id).book !== '中級 I').length, 2);
intermediate.session = { id: 99, day, kind: 'core', strategy: 'intermediate', turns: intermediateFirst };
assert.equal(normaliseDaily(intermediate, materials).session.strategy, 'intermediate');
const state = pristine();
const plan = planDaily({ materials, state, day });
assert.equal(plan.length, 6);
assert.equal(new Set(plan.map(turn => materials.get(turn.id).year)).size, 4);
assert.equal(new Set(plan.map(turn => materials.get(turn.id).type)).size, 2);
assert(plan.some(turn => turn.mode === 'gap'));
assert(plan.some(turn => turn.mode === 'produce'));
assert(plan.some(turn => turn.mode === 'meaning'));
assert(plan.some(turn => turn.id === 'y4-l5-g004' && turn.mode === 'apply'));
assert(planDaily({ materials, state: normaliseDaily(null, materials), day }).some(turn => turn.id === 'y4-l5-g004' && turn.mode === 'apply'));
state.session = { id: 1, day, turns: plan, finished: null };
const first = currentTurn(state.session);
gradeDaily(state, 'again', day, 1);
assert.equal(first.result, undefined, 'grading cannot occur before retrieval and reveal');
first.reveal = 'blank';
gradeDaily(state, 'again', day, 1);
assert.equal(state.session.turns.at(-1).id, first.id);
assert(state.session.turns.at(-1).retry);
assert.notEqual(currentTurn(state.session).id, first.id);
assert.equal(state.cards[first.id].due, addStudyDays(day, 1));

// Starting on a second day resumes the old set. A later retry does not erase the first miss.
const tomorrow = addStudyDays(day, 1);
const same = planDaily({ materials, state, day: tomorrow });
assert.equal(same.length, 6);
currentTurn(state.session).reveal = 'compare';
const resumed = normaliseDaily(JSON.parse(JSON.stringify(state)), materials);
assert.equal(currentTurn(resumed.session).reveal, 'compare');
while (currentTurn(state.session)) {
  currentTurn(state.session).reveal = 'blank';
  gradeDaily(state, 'remembered', day, 2);
}
assert.deepEqual(dailySummary(state.session), { total: 6, firstPass: 5, recovered: 1, selfReported: 5 });
assert.equal(state.cards[first.id].weak, true);
assert.deepEqual(planDaily({ materials, state, day }), []);
assert.deepEqual(planDaily({ materials, state, day: tomorrow })[0], { id: first.id, mode: first.mode, retry: false, variant: 1 });

const flashId = plan[1].id;
const cards = { [flashId]: { status: 'incorrect', lastReviewed: 'orphan-time' } };
assert.equal(dailyCandidates(materials, pristine(), day, cards).weaknesses.length, 1);
assert.equal(dailyCandidates(materials, pristine(), day, cards, { [flashId]: 'orphan-time' }).weaknesses.length, 0);
assert.equal(dailyCandidates(materials, pristine(), day, { [flashId]: { bookmarked: true, lastReviewed: 'bookmark-time' } }).weaknesses.length, 0);
cards[flashId].lastReviewed = 'new-bookmark-time';
assert.equal(dailyCandidates(materials, state, day, cards).weaknesses.length, 1, 'only the daily miss remains');
noteDailyFlash(state, flashId, 'incorrect', 'new-grade-time', 3);
assert.equal(dailyCandidates(materials, state, day, cards).weaknesses.length, 2);
assert.equal(dailyCandidates(materials, state, day, cards, { [flashId]: 'new-grade-time' }).weaknesses.length, 1);
noteDailyFlash(state, flashId, 'correct', 'corrected', 4);
assert.equal(dailyCandidates(materials, state, day, cards).weaknesses.length, 1);

const sameSkill = pristine();
const thought = 'y2-l21-v001';
const practise = (value, id, mode, date, result, options = {}) => {
  const base = Date.parse(`${date}T10:00:00+08:00`);
  value.session = { id: base, kind: 'diagnosis', day: date,
    turns: [{ id, mode, retry: false, reveal: 'blank', ...options }] };
  return gradeDaily(value, result, date, base, materials.get(id));
};
assert(dailyModes(materials.get(thought)).includes('reading'));
practise(sameSkill, thought, 'reading', day, 'again');
practise(sameSkill, thought, 'reading', tomorrow, 'again');
const dayTwo = addStudyDays(day, 2);
const dayThree = addStudyDays(day, 3);
practise(sameSkill, thought, 'meaning', dayTwo, 'remembered');
assert.equal(dailySkill(sameSkill, thought, 'reading').weak, true, 'meaning recall cannot clear a reading weakness');
assert.equal(weeklyDailyActivity(sameSkill, dayTwo).recovered.length, 0);
let candidate = dailyCandidates(materials, sameSkill, dayTwo);
const readingTask = candidate.weaknesses.find(row => row.material.id === thought && row.mode === 'reading');
assert.equal(readingTask.dueDay, dayThree);
assert.deepEqual(planWeakTask(candidate, sameSkill, dayTwo, readingTask.key), []);
practise(sameSkill, thought, 'reading', dayTwo, 'remembered');
assert.equal(dailySkill(sameSkill, thought, 'reading').weak, true, 'premature recall does not clear a scheduled retest');
practise(sameSkill, thought, 'produce', dayTwo, 'again');
candidate = dailyCandidates(materials, sameSkill, dayThree);
const exact = planWeakTask(candidate, sameSkill, dayThree, readingTask.key);
assert.deepEqual(exact.map(turn => turn.mode), ['reading']);
practise(sameSkill, thought, 'reading', dayThree, 'remembered');
assert.equal(dailySkill(sameSkill, thought, 'reading').weak, false);
assert.equal(dailySkill(sameSkill, thought, 'produce').weak, true, 'recovery must not clear a concurrent production miss');
assert.equal(weeklyDailyActivity(sameSkill, dayThree).recovered[0].mode, 'reading');
assert.equal(weeklyDailyActivity(sameSkill, dayThree).evidenceLessons.size, 1);
assert.equal(dailySkill(normaliseDaily(sameSkill, materials), thought, 'reading').lastUnaided, dayThree);
noteDailySignal(sameSkill, thought, { questionId: 'other-form', origin: 'remedial', correct: false,
  at: Date.parse(`${dayTwo}T10:00:00+08:00`) });
assert(dailyCandidates(materials, sameSkill, dayThree).weaknesses.some(row => row.signal?.questionId === 'other-form'));

const triples = [...materials.values()].filter(material => material.type === 'vocabulary' && dailyModes(material).length === 3);
assert(triples.length > 1500);
for (const material of triples) {
  let last;
  const completed = new Set();
  for (let i = 0; i < 3; i++) {
    last = chooseMode(material, last);
    completed.add(last);
  }
  assert.deepEqual(completed, new Set(['produce', 'meaning', 'reading']), material.id);
}
const rotating = pristine();
rotating.strategy = 'breadth';
const solo = new Map([[thought, materials.get(thought)]]);
for (const [offset, skill] of [[0, 'produce'], [1, 'reading'], [2, 'produce'], [3, 'reading']]) {
  const date = addStudyDays(day, offset);
  const turns = planDaily({ materials: solo, state: rotating, day: date });
  assert.equal(turns[0].mode, skill, 'a due skill keeps its direction and only free days can introduce another skill');
  practise(rotating, thought, skill, date, 'remembered');
}
const meaningDay = [4, 5, 6].map(offset => addStudyDays(day, offset)).find(date =>
  planDaily({ materials: solo, state: rotating, day: date }).some(turn => turn.mode === 'meaning'));
assert(meaningDay, 'light days also introduce an untested meaning skill');
practise(rotating, thought, 'meaning', meaningDay, 'remembered');
assert.deepEqual(new Set(Object.keys(rotating.cards[thought].skills)), new Set(['produce', 'reading', 'meaning']));

const protection = pristine();
practise(protection, thought, 'produce', day, 'remembered');
practise(protection, thought, 'reading', dayTwo, 'again');
changeDailyQueue(protection, thought, tomorrow, true);
let protectedCandidates = dailyCandidates(materials, protection, dayTwo);
assert.equal(protectedCandidates.requested.find(row => row.material.id === thought).mode, 'produce');
assert.equal(planQueuedTask(materials, protectedCandidates, protection, dayTwo, thought)[0].mode, 'produce',
  'a future reading weakness cannot displace production already due');
assert.equal(planDaily({ materials, state: protection, day: dayTwo, candidates: protectedCandidates }).find(turn => turn.id === thought).mode, 'produce');
protection.strategy = 'intermediate';
assert.equal(planDaily({ materials, state: protection, day: dayTwo }).find(turn => turn.id === thought).mode, 'produce',
  'intermediate production does not replace an already scheduled skill');
const sameGrammar = 'y3-l43-g001';
const grammarPast = pristine();
practise(grammarPast, sameGrammar, 'gap', day, 'remembered');
changeDailyQueue(grammarPast, sameGrammar, tomorrow, true);
const grammarCandidates = dailyCandidates(materials, grammarPast, dayTwo);
assert.equal(planQueuedTask(materials, grammarCandidates, grammarPast, dayTwo, sameGrammar)[0].mode, 'gap',
  'a queued grammar construction keeps its scheduled skill rather than starting application');

for (const [id, first, second] of [['y1-l05-v050', '二日', '十四日'], ['y1-l11-v041', '一人', '二人']]) {
  const material = materials.get(id);
  const counters = pristine();
  const scope = new Map([[id, material]]);
  const test = [{ id, mode: 'reading', variant: 0, reveal: 'blank' },
    { id: thought, mode: 'produce' }, { id: 'y1-l01-g003', mode: 'gap' }];
  counters.session = { id: 70, day, kind: 'core', turns: test };
  gradeDaily(counters, 'again', day, 1, material);
  assert.equal(dailyPrompt(material, 'reading', test.at(-1).variant).cue, first, 'immediate retry presents the same quantity');
  practise(counters, id, 'reading', tomorrow, 'remembered', { variant: 1 });
  assert.equal(dailyPrompt(material, 'reading', 1).cue, second);
  assert(dailySkill(counters, id, 'reading', 0).weak, 'successful reading of a different quantity retains the miss');
  assert.equal(weeklyDailyActivity(counters, tomorrow).recovered.length, 0);
  const delayed = planDaily({ materials: scope, state: counters, day: tomorrow });
  assert.equal(dailyPrompt(material, delayed[0].mode, delayed[0].variant).cue, first, 'delayed queue keeps the failed quantity');
  const diagnostic = planDiagnosis({ materials: scope, state: counters, day: tomorrow }, 1, 'reading');
  assert.equal(dailyPrompt(material, diagnostic[0].mode, diagnostic[0].variant).cue, first, 'direct diagnostic retests the exact weakness');
  practise(counters, id, 'reading', tomorrow, 'remembered', { variant: 0 });
  assert.equal(dailySkill(normaliseDaily(counters, materials), id, 'reading', 0).weak, false);
  assert.equal(weeklyDailyActivity(counters, tomorrow).recovered.length, 1);
}

const mistake = pristine();
assert.equal(practise(mistake, 'y1-l01-g003', 'gap', day, 'remembered', { reveal: 'mistake', mistake: 0 }), false);
assert.equal(currentTurn(mistake.session).result, undefined);
assert.equal(mistake.cards['y1-l01-g003'], undefined);
assert.equal(Object.keys(mistake.activity).length, 0);

const assisted = pristine();
practise(assisted, thought, 'reading', day, 'again');
const scheduled = dailySkill(assisted, thought, 'reading');
scheduled.lapses = 6;
scheduled.due = addStudyDays(day, 42);
const guidedTask = dailyCandidates(materials, assisted, tomorrow).weaknesses.find(row => row.material.id === thought);
assert.deepEqual(planWeakTask({ weaknesses: [guidedTask] }, assisted, tomorrow, guidedTask.key), []);
const earlyHelp = planWeakTask({ weaknesses: [guidedTask] }, assisted, tomorrow, guidedTask.key, true);
assert.equal(earlyHelp[0].early, true);
assisted.session = { id: 17, day: tomorrow, kind: 'focus', turns: earlyHelp };
currentTurn(assisted.session).reveal = 'match';
gradeDaily(assisted, 'remembered', tomorrow, 2, materials.get(thought));
assert.deepEqual(dailySkill(assisted, thought, 'reading'), scheduled, 'early practice leaves the delayed retest in place');
assert.equal(assisted.activity[tomorrow].retries, 1);
assert.equal(assisted.activity[tomorrow].delayedRemembered, 0);
assert.equal(dailySummary(assisted.session).firstPass, 0);
assert.equal(dailySummary(assisted.session).earlyUnaided, 1);
assert.equal(dailySummary(assisted.session).assisted, undefined);
const earlyWithHint = planWeakTask(dailyCandidates(materials, assisted, tomorrow), assisted, tomorrow, guidedTask.key, true);
assisted.session = { id: 18, day: tomorrow, kind: 'focus', turns: earlyWithHint };
Object.assign(currentTurn(assisted.session), { hinted: true, reveal: 'match' });
gradeDaily(assisted, 'remembered', tomorrow, 3, materials.get(thought));
assert.equal(dailySummary(assisted.session).earlyUnaided, undefined);
assert.equal(dailySummary(assisted.session).assisted, 1);
assert.deepEqual(dailySkill(assisted, thought, 'reading'), scheduled);

const sourceSignals = pristine();
const trailId = 'y3-l43-g001';
const at = Date.parse('2026-12-31T14:00:00Z');
const trailMaterial = materials.get(trailId);
const originExample = dailyPrompt(trailMaterial, 'apply', 0).example.ja;
const variant = signalVariant(trailMaterial, originExample);
noteDailySignal(sourceSignals, trailId, { trailId: 'kuru', questionId: 'kuru-q2', at, correct: false, origin: 'trail', variant });
assert(!dailyCandidates(materials, sourceSignals, day).due.some(row => row.material.id === trailId));
const trailRetest = planDaily({ materials, state: sourceSignals, day: tomorrow }).find(turn => turn.id === trailId);
assert.equal(trailRetest.mode, 'apply');
assert(trailRetest.variant > 0);
assert.notEqual(dailyPrompt(trailMaterial, trailRetest.mode, trailRetest.variant).example.ja, originExample);
assert.equal(JSON.stringify(sourceSignals.signals).includes(originExample), false, 'source sentences are not copied into progress data');
assert.equal(noteDailySignal(sourceSignals, trailId, { trailId: 'kuru', questionId: 'kuru-q2', at: at - 1, correct: true, origin: 'trail' }), false);
noteDailySignal(sourceSignals, trailId, { trailId: 'kuru', questionId: 'kuru-q3', at: at + 1, correct: true, origin: 'trail' });
noteDailySignal(sourceSignals, trailId, { questionId: 'kuru-q2', at: at + 2, correct: true, origin: 'remedial' });
noteDailyFlash(sourceSignals, trailId, 'correct', 'grade', at + 3);
assert(dailyCandidates(materials, sourceSignals, tomorrow).due.some(row => row.material.id === trailId));
assert.equal(noteDailySignal(sourceSignals, trailId, { trailId: 'kuru', questionId: 'kuru-q2', at: at + 4, correct: true, origin: 'trail' }), false);
sourceSignals.signals[`trail:kuru:${trailId}:kuru-q2`].due = addStudyDays(day, 2);
noteDailySignal(sourceSignals, trailId, { trailId: 'kuru', questionId: 'kuru-q2', at: at + 86_400_000, correct: true, origin: 'trail' });
assert(!dailyCandidates(materials, sourceSignals, tomorrow).weaknesses.length);
noteDailyFlash(sourceSignals, flashId, 'correct', 'grade', at);
const knownFlash = { [flashId]: { status: 'correct', lastReviewed: 'grade' } };
assert(!dailyCandidates(materials, sourceSignals, day, knownFlash).fresh.some(row => row.material.id === flashId));
assert(dailyCandidates(materials, sourceSignals, addStudyDays(day, 4), knownFlash).due.some(row => row.material.id === flashId));

const trailSignals = pristine();
for (const trail of contrastTrails) for (const question of trail.questions) {
  if (question.reviewExample) {
    const material = materials.get(question.source);
    const reviewed = signalVariant(material, question.sentence, question.reviewExample);
    assert.equal(dailyPrompt(material, 'apply', reviewed).example.ja, question.reviewExample, `${trail.id}/${question.id}`);
  }
  noteDailySignal(trailSignals, question.source, { trailId: trail.id, questionId: question.id, origin: 'trail', correct: false, at });
}
assert.equal(Object.keys(trailSignals.signals).length, contrastTrails.flatMap(trail => trail.questions).length);
assert.equal(Object.keys(normaliseDaily(trailSignals, materials).signals).length, Object.keys(trailSignals.signals).length);
const sharedSource = 'y2-l25-g001';
const shared = pristine();
noteDailySignal(shared, sharedSource, { trailId: 'tara', questionId: sharedSource, origin: 'trail', correct: false, at });
noteDailySignal(shared, sharedSource, { trailId: 'counterfactual', questionId: sharedSource, origin: 'trail', correct: true, at: at + 1 });
assert.equal(noteDailySignal(shared, sharedSource, { trailId: 'tara', questionId: sharedSource, origin: 'trail', correct: true, at: at + 2 }), false);
assert.equal(dailyCandidates(materials, shared, tomorrow).due.find(row => row.material.id === sharedSource).signal.trailId, 'tara');

const crossing = pristine();
const returnDay = '2027-01-15';
crossing.session = { id: 100, day, kind: 'core', turns: planDaily({ materials, state: crossing, day }), finished: null };
const recoveredId = currentTurn(crossing.session).id;
while (!currentTurn(crossing.session).retry) {
  const turn = currentTurn(crossing.session);
  turn.reveal = 'blank';
  gradeDaily(crossing, turn.id === recoveredId ? 'again' : 'remembered', day, at, materials.get(turn.id));
}
const retry = currentTurn(crossing.session);
retry.reveal = 'blank';
const renderedToken = dailyTurnToken(crossing.session, 'abc');
assert(turnMatches(crossing.session, 'abc', renderedToken));
assert(!turnMatches(crossing.session, 'xyz', renderedToken));
assert(!turnMatches(crossing.session, 'abc', { ...renderedToken, reveal: undefined }));
assert(!turnMatches(crossing.session, 'abc', { ...renderedToken, retry: false }));
assert(!turnMatches(crossing.session, 'abc', { ...renderedToken, id: flashId }));
gradeDaily(crossing, 'remembered', returnDay, at + 15 * 86_400_000, materials.get(recoveredId));
assert(!turnMatches(crossing.session, 'abc', renderedToken));
assert.equal(crossing.days[day].finished, returnDay);
assert.equal(crossing.days[returnDay], undefined, 'an old retry does not complete the new daily round');
assert.equal(crossing.activity[day].first, 6);
assert.equal(crossing.activity[returnDay].first, 0);
assert.equal(crossing.activity[returnDay].retries, 1);
assert.equal(crossing.cards[recoveredId].due, '2027-01-17');
assert.equal(crossing.cards[recoveredId].lastDay, returnDay);
assert.equal(planDaily({ materials, state: crossing, day: returnDay }).length, 6);
assert.equal(weeklyDailyActivity(crossing, returnDay).lessons.size, 1);

const diagnostics = planDiagnosis({ materials, state: crossing, day: returnDay }, 4, 'grammar');
assert.equal(diagnostics.length, 4);
assert.equal(new Set(diagnostics.map(turn => materials.get(turn.id).lessonKey)).size, 4);
assert(diagnostics.every(turn => materials.get(turn.id).type === 'grammar' && materials.get(turn.id).year === 4));
const readingDiagnosis = planDiagnosis({ materials, state: crossing, day: returnDay }, 2, 'reading');
assert.equal(readingDiagnosis.length, 4);
assert(readingDiagnosis.every(turn => turn.mode === 'reading' && dailyPrompt(materials.get(turn.id), turn.mode).answers.length));
crossing.session = { id: 101, day: returnDay, kind: 'diagnosis', turns: diagnostics, finished: null };
while (currentTurn(crossing.session)) {
  const turn = currentTurn(crossing.session);
  turn.reveal = 'compare';
  if (turn === diagnostics[0]) turn.hinted = true;
  gradeDaily(crossing, 'remembered', returnDay, at + 15 * 86_400_000, materials.get(turn.id));
}
assert.equal(crossing.days[returnDay], undefined);
assert.equal(crossing.activity[returnDay].first, 4);
assert.equal(dailySummary(crossing.session).firstPass, 3);
assert.equal(dailySummary(crossing.session).selfCompared, 3);
assert.equal(dailySummary(crossing.session).assisted, 1);
assert.equal(dailySummary(crossing.session).selfReported, 3);
assert.equal(dailySummary(crossing.session).checkedWithHelp, 0);

const missingForm = normaliseDaily({ version: 1, session: { id: 210, day, kind: 'diagnosis', turns: [
  { id: 'y4-l7-g006', mode: 'apply', reveal: 'missing', mistake: 0 },
  { id: 'y4-l12-g007', mode: 'apply', reveal: 'match', hinted: true },
  { id: 'y4-l11-g009', mode: 'apply', reveal: 'self' }
] } }, materials);
assert.equal(currentTurn(missingForm.session).mistake, 0);
assert.equal(gradeDaily(missingForm, 'remembered', day, at, materials.get('y4-l7-g006')), false);
assert.equal(missingForm.cards['y4-l7-g006'], undefined);
gradeDaily(missingForm, 'again', day, at, materials.get('y4-l7-g006'));
gradeDaily(missingForm, 'remembered', day, at, materials.get('y4-l12-g007'));
gradeDaily(missingForm, 'remembered', day, at, materials.get('y4-l11-g009'));
assert.equal(dailySkill(missingForm, 'y4-l12-g007', 'apply').lastUnaided, undefined);
assert.equal(dailySkill(missingForm, 'y4-l11-g009', 'apply').lastUnaided, day);
assert.deepEqual(dailySummary(missingForm.session),
  { total: 3, firstPass: 1, recovered: 0, selfCompared: 1, assisted: 1, selfReported: 1, checkedWithHelp: 1 });

const recastModel = materials.get('y4-l7-g006');
const alternativeTurn = { id: recastModel.id, mode: 'apply', reveal: 'alternative' };
const recastState = normaliseDaily({ version: 1, session: { id: 211, day, turns: [alternativeTurn] } }, materials);
assert.equal(gradeDaily(recastState, 'remembered', day, at, recastModel), false);
const pending = currentTurn(recastState.session);
pending.recast = true;
assert.equal(gradeDaily(recastState, 'remembered', day, at, recastModel), false, 'a recast must be assisted');
pending.hinted = true;
const restoredRecast = normaliseDaily(recastState, materials);
assert.equal(currentTurn(restoredRecast.session).recast, true);
gradeDaily(restoredRecast, 'remembered', day, at, recastModel);
assert.equal(dailySkill(restoredRecast, recastModel.id, 'apply').lastUnaided, undefined);
assert.equal(dailySkill(restoredRecast, recastModel.id, 'apply').weak, true);
assert.equal(dailySummary(restoredRecast.session).firstPass, 0);
assert.equal(dailySummary(restoredRecast.session).assisted, 1);

const meaningOnlySession = normaliseDaily({ version: 1, session: { id: 221, day, kind: 'diagnosis', turns: [alternativeTurn] } }, materials);
assert.equal(gradeDaily(meaningOnlySession, 'remembered', day, at, recastModel), false);
gradeDaily(meaningOnlySession, 'again', day, at, recastModel);
const restoredMeaning = normaliseDaily(meaningOnlySession, materials);
assert.equal(restoredMeaning.diagnosis.outcomes[0].first, 'meaningOnly');
assert.equal(dailySkill(restoredMeaning, recastModel.id, 'apply').lastUnaided, undefined);
assert.equal(dailySkill(restoredMeaning, recastModel.id, 'apply').weak, true);
assert.equal(planDiagnosisRecovery(materials, restoredMeaning, day)[0].id, recastModel.id);

const practice = normaliseDaily({ version: 1, session: { id: 212, day, turns: [
  { id: 'y1-l01-g003', mode: 'gap', reveal: 'mistake', mistake: 0 },
  { id: 'y1-l01-g002', mode: 'apply' }, { id: 'y1-l01-g001', mode: 'apply' }
] } }, materials);
const negative = materials.get('y1-l01-g003');
gradeDaily(practice, 'again', day, at, negative);
const alternateCloze = practice.session.turns.at(-1);
assert.deepEqual(alternateCloze, { id: negative.id, mode: 'gap', retry: true });
assert.match(dailyPrompt(negative, alternateCloze.mode, alternateCloze.variant).cue, /教師/u);
const firstNegative = dailySkill(practice, negative.id, 'gap');
while (currentTurn(practice.session)) {
  const turn = currentTurn(practice.session);
  turn.reveal = 'blank';
  gradeDaily(practice, 'remembered', day, at, materials.get(turn.id));
}
const lastNegative = dailySkill(practice, negative.id, 'gap');
assert.deepEqual(lastNegative, firstNegative, 'a same-day retry preserves the initial weak evidence and schedule');
const returnNegative = planDaily({ materials, state: practice, day: tomorrow }).find(turn => turn.id === negative.id);
assert(returnNegative);
assert.match(dailyPrompt(negative, returnNegative.mode, returnNegative.variant).cue, /看護師/u, 'next-day review rotates away from the cue seen on retry');

for (const id of ['y1-l15-g002', 'y3-l43-g001', 'y3-l47-g001']) {
  const material = materials.get(id);
  const initial = normaliseDaily({ version: 1, session: { id: 213, day, turns: [
    { id, mode: 'gap', reveal: 'mistake', mistake: 0 },
    { id: 'y1-l01-g002', mode: 'apply' }, { id: 'y1-l01-g001', mode: 'apply' }
  ] } }, materials);
  gradeDaily(initial, 'again', day, at, material);
  const retry = initial.session.turns.at(-1);
  assert.equal(retry.retry, true, id);
  assert.equal(dailyPrompt(material, retry.mode, retry.variant).cue, dailyPrompt(material, 'gap', 0).cue, id);
  const earlyRecord = dailySkill(initial, id, 'gap');
  while (currentTurn(initial.session)) {
    const turn = currentTurn(initial.session);
    turn.reveal = turn.retry ? 'match' : 'blank';
    gradeDaily(initial, 'remembered', day, at, materials.get(turn.id));
  }
  assert.deepEqual(dailySkill(initial, id, 'gap'), earlyRecord, id);
  const nextDay = planDaily({ materials, state: initial, day: tomorrow }).find(turn => turn.id === id);
  assert.equal(nextDay?.variant, 1, id);
  assert.notEqual(dailyPrompt(material, nextDay.mode, nextDay.variant).cue, dailyPrompt(material, 'gap', 0).cue, id);
}

const damaged = normaliseDaily({ version: 1, days: { [day]: { total: 1, firstPass: 1, recovered: 0, followUps: 'bad', unexpected: '<img>' },
  '2027-02-29': { total: 1, firstPass: 1, recovered: 0 } } }, materials);
assert.deepEqual(damaged.days, { [day]: { total: 1, firstPass: 1, recovered: 0 } });

for (const missRate of [0, 20, 40, 60, 80, 100]) {
  const model = pristine();
  let peak = 0;
  let finalDue;
  const overlap = [];
  let previous = new Set();
  // One 60-day pause follows the first 120 sessions. The percentage is a
  // deterministic schedule over first attempts; retries use the same result.
  for (let offset = 0; offset < 365; offset++) {
    const calendar = offset + (offset >= 120 ? 60 : 0);
    const date = addStudyDays(day, calendar);
    const candidate = dailyCandidates(materials, model, date);
    const turns = planDaily({ materials, state: model, day: date });
    if (candidate.due.length >= dailyBacklogLimit) assert(turns.every(turn => model.cards[turn.id]), 'high due counts must not introduce new items');
    peak = Math.max(peak, candidate.due.length);
    finalDue = candidate.due.length;
    if (offset > 0) overlap.push(turns.filter(turn => previous.has(turn.id)).length);
    previous = new Set(turns.map(turn => turn.id));
    model.session = { id: offset, day: date, kind: 'core', turns };
    while (currentTurn(model.session)) {
      const turn = currentTurn(model.session);
      const index = turns.findIndex(entry => entry.id === turn.id);
      turn.reveal = 'blank';
      gradeDaily(model, (offset * 37 + index * 11) % 100 < missRate ? 'again' : 'remembered', date,
        at + calendar * 86_400_000, materials.get(turn.id));
    }
  }
  if (missRate === 100) {
    assert(peak < 60, `all-miss backlog was ${peak}`);
    assert(overlap.filter(count => count === 6).length < 6, 'repeated misses must not repeat an identical six-item set');
    assert(weeklyDailyActivity(model, addStudyDays(day, 424)).lessons.size > 6, 'recent coverage spans distinct lessons');
  }
  console.log(`${missRate}% misses: ${Object.keys(model.cards).length} distinct, ${peak} peak due, ${finalDue} due before final session (with 60-day pause).`);
}

// Match the learner's default with 75% first-attempt recall and no added rounds.
const breadthSimulation = normaliseDaily(null, materials);
let breadthPeak = 0;
let allLessonsDay;
for (let offset = 0; offset < 365; offset++) {
  const date = addStudyDays(day, offset);
  const candidate = dailyCandidates(materials, breadthSimulation, date);
  breadthPeak = Math.max(breadthPeak, candidate.due.length);
  const turns = planDaily({ materials, state: breadthSimulation, day: date, candidates: candidate });
  if (candidate.due.length >= dailyBacklogLimit) {
    const gap = weeklyDailyActivity(breadthSimulation, date).fresh < 2;
    assert(turns.filter(turn => !breadthSimulation.cards[turn.id]).length <= Number(gap));
  }
  breadthSimulation.session = { id: offset, day: date, kind: 'core', strategy: 'breadth', turns };
  while (currentTurn(breadthSimulation.session)) {
    const turn = currentTurn(breadthSimulation.session);
    turn.reveal = 'blank';
    const index = turns.findIndex(first => first.id === turn.id);
    gradeDaily(breadthSimulation, (offset * 37 + index * 11) % 100 < 25 ? 'again' : 'remembered',
      date, at + offset * 86_400_000, materials.get(turn.id));
  }
  const tested = new Set(Object.values(breadthSimulation.activity).flatMap(row => row.lessons));
  if (tested.size === 62) allLessonsDay ??= offset + 1;
}
assert(allLessonsDay && allLessonsDay <= 100, 'breadth should cover all 62 lessons with 75% recall');
assert(breadthPeak < 35, `breadth due count peaked at ${breadthPeak}`);
console.log(`Breadth at 75% recall: ${Object.keys(breadthSimulation.cards).length} distinct items and all 62 lessons by day ${allLessonsDay}, peak due ${breadthPeak}.`);

const simulation = pristine();
let oldestWait = 0;
let longestBacklog = 0;
for (let offset = 0; offset < 365; offset++) {
  const date = addStudyDays(day, offset);
  const due = dailyCandidates(materials, simulation, date).due;
  longestBacklog = Math.max(longestBacklog, due.length);
  oldestWait = Math.max(oldestWait, ...due.map(row => (Date.parse(date) - Date.parse(row.record.due)) / 86_400_000));
  const turns = planDaily({ materials, state: simulation, day: date });
  assert.equal(turns.length, 6);
  assert.equal(new Set(turns.map(turn => turn.id)).size, turns.length);
  simulation.session = { id: offset, day: date, turns, finished: null };
  while (currentTurn(simulation.session)) {
    const turn = currentTurn(simulation.session);
    const index = turns.indexOf(turn);
    turn.reveal = 'blank';
    // Model a mix of strong and weak practice, including some repeated misses.
    gradeDaily(simulation, !turn.retry && (offset * 3 + index) % 7 === 0 ? 'again' : 'remembered', date, offset * 10 + index);
  }
  if ([89, 179, 364].includes(offset)) {
    assert.equal(dailyStreak(normaliseDaily(simulation, materials), date), offset + 1);
    console.log(`Day ${offset + 1}: ${Object.keys(simulation.cards).length} items practised, ${due.length} due at opening.`);
  }
}
assert(oldestWait < 7, `oldest due item waited ${oldestWait} days`);
assert(longestBacklog < 24, `longest backlog was ${longestBacklog}`);
const coverage = [...Object.keys(simulation.cards)].map(id => materials.get(id));
const years = [1, 2, 3, 4].map(year => coverage.filter(material => material.year === year).length);
const types = ['vocabulary', 'grammar'].map(type => coverage.filter(material => material.type === type).length);
console.log(`Year distribution: ${years.join(', ')}. Vocabulary/grammar: ${types.join(', ')}.`);
assert(Math.min(...years) >= .8 * Math.max(...years), 'rotation must continue introducing material from all four years');
assert(Math.min(...types) >= 55, 'rotation must continue introducing both materials');

const seededBacklog = pristine();
for (const item of [...materials.values()].slice(0, 20)) {
  seededBacklog.cards[item.id] = { due: addStudyDays(day, item.year - 5), last: 1, streak: 1, mode: chooseMode(item), weak: false };
}
assert(planDaily({ materials, state: seededBacklog, day }).every(({ id }) => id in seededBacklog.cards), 'large backlogs take the full session');
const overloaded = dailyCandidates(materials, seededBacklog, day);
assert.equal(planExtra(overloaded, 'fresh', 4, 0).length, 0);
assert.equal(planExtra(overloaded, 'due').length, 4);
const extra = planExtra(dailyCandidates(materials, state, day), 'fresh', 4, 1);
assert.equal(extra.length, 4);
assert(extra.every(turn => materials.get(turn.id).year === 4));
state.session = { id: 3, day, kind: 'extra', turns: extra, finished: null };
while (currentTurn(state.session)) {
  currentTurn(state.session).reveal = 'blank';
  gradeDaily(state, 'remembered', day, 4);
}
assert.equal(state.days[day].total, 6);
assert.deepEqual(state.extras[day], { rounds: 1, total: 4, firstPass: 4, recovered: 0 });

const elective = pristine();
const wanted = 'y3-l43-g001';
const requestBacklog = normaliseDaily(seededBacklog, materials);
requestBacklog.strategy = 'breadth';
const seen = Object.keys(requestBacklog.cards).at(-1);
changeDailyQueue(requestBacklog, seen, addStudyDays(day, -2), true);
changeDailyQueue(requestBacklog, wanted, addStudyDays(day, -1), true);
assert(dailyCandidates(materials, requestBacklog, day).due.length >= dailyBacklogLimit);
const prioritised = planDaily({ materials, state: requestBacklog, day });
assert.equal(prioritised.filter(turn => turn.id === seen).length, 1, 'older seen request gets the reserved slot');
assert(!prioritised.some(turn => turn.id === wanted));
assert.equal(prioritised.length, 6);

const queueResume = pristine();
changeDailyQueue(queueResume, wanted, day, true);
queueResume.parked = { id: 100, day, kind: 'core', turns: [{ id: thought, mode: 'reading', retry: false }] };
const nowTurns = planQueuedTask(materials, dailyCandidates(materials, queueResume, day), queueResume, day, wanted);
queueResume.session = { id: 101, day, kind: 'queue', turns: nowTurns };
const reloadedQueue = normaliseDaily(JSON.parse(JSON.stringify(queueResume)), materials);
assert.equal(reloadedQueue.parked.id, 100);

const group = pristine();
const list = ['y4-l11-g001', wanted, thought, 'y1-l14-v027', 'y2-l26-v028', 'y3-l47-g001'];
for (const [index, id] of list.entries()) group.queued[id] = addStudyDays(day, index + 1);
const unfinished = { id: 72, day, kind: 'core', turns: [{ id: 'y1-l01-g003', mode: 'gap', retry: false }] };
group.parked = unfinished;
const grouped = planQueuedBatch(materials, dailyCandidates(materials, group, day), group, day, unfinished);
assert.deepEqual(grouped.map(turn => turn.id), list.slice(0, 4));
assert(grouped.every(turn => turn.early));
group.session = { id: 73, day, kind: 'queue', turns: grouped };
currentTurn(group.session).reveal = 'blank';
gradeDaily(group, 'remembered', day, at, materials.get(list[0]));
const afterFirst = normaliseDaily(JSON.parse(JSON.stringify(group)), materials);
assert.equal(currentTurn(afterFirst.session).id, list[1]);
assert.equal(afterFirst.parked.id, unfinished.id);
assert.deepEqual(afterFirst.queuePractice[list[0]], { day, outcome: 'early' });
assert.equal(afterFirst.queued[list[0]], tomorrow);
assert.equal(afterFirst.cards[list[0]], undefined);
Object.assign(currentTurn(afterFirst.session), { hinted: true, reveal: 'blank' });
gradeDaily(afterFirst, 'remembered', day, at + 1, materials.get(list[1]));
assert.deepEqual(afterFirst.queuePractice[list[1]], { day, outcome: 'assisted' });
assert.equal(afterFirst.queued[list[1]], addStudyDays(day, 2));
assert.equal(afterFirst.activity[day].delayedRemembered, 0);
assert.equal(dailySummary(afterFirst.session).earlyUnaided, 1);
assert.equal(dailySummary(afterFirst.session).assisted, 1);
assert.equal(dailySummary(afterFirst.session).firstPass, 0);
while (currentTurn(afterFirst.session)) {
  const turn = currentTurn(afterFirst.session);
  turn.reveal = 'blank';
  gradeDaily(afterFirst, 'again', day, at + 2, materials.get(turn.id));
}
assert.deepEqual(afterFirst.queuePractice[list[2]], { day, outcome: 'attempted' });
const nextGroup = planQueuedBatch(materials, dailyCandidates(materials, afterFirst, day), afterFirst, day, unfinished);
assert.deepEqual(nextGroup.map(turn => turn.id), list.slice(4), 'the second batch continues with unpractised entries');
assert.deepEqual(afterFirst.queued, group.queued, 'early grades never move a queued date');
assert.equal(planQueuedTask(materials, dailyCandidates(materials, afterFirst, day), afterFirst, day, list[0]).length, 1,
  'a learner can still manually repeat an item today');

const recoveryNudge = normaliseDaily({ version: 1, strategy: 'breadth', days: Object.fromEntries(
  [1, 3, 5].map(offset => [addStudyDays(day, -offset), { total: 6, firstPass: 3, recovered: 1, dueAtOpen: 18 }])) }, materials);
const heavy = { due: Array.from({ length: 14 }, (_, index) => ({ weak: index < 9 })) };
assert(showDailyRecoveryPrompt(recoveryNudge, heavy, day));
assert(!showDailyRecoveryPrompt(normaliseDaily(null, materials), heavy, day));
assert(!showDailyRecoveryPrompt({ ...recoveryNudge, strategy: 'balanced' }, heavy, day));
assert(!showDailyRecoveryPrompt(recoveryNudge, { due: heavy.due.slice(0, 6) }, day));
assert.equal(reloadedQueue.session.kind, 'queue');
currentTurn(reloadedQueue.session).reveal = 'blank';
gradeDaily(reloadedQueue, 'again', day, at, materials.get(wanted));
assert.equal(reloadedQueue.queued[wanted], tomorrow);
assert.equal(reloadedQueue.days[day], undefined);
assert.equal(reloadedQueue.activity[day].delayedRemembered, 0);
assert.equal(reloadedQueue.parked.id, 100);

changeDailyQueue(elective, wanted, day, true);
assert.equal(elective.queued[wanted], tomorrow);
assert(!planDaily({ materials, state: elective, day }).some(turn => turn.id === wanted));
assert(planDaily({ materials, state: elective, day: tomorrow }).some(turn => turn.id === wanted));
const longer = planExtra(dailyCandidates(materials, elective, day), 'fresh', 4, 1, 12);
assert.equal(longer.length, 12);
assert(longer.every(turn => materials.get(turn.id).year === 4));
elective.session = { id: 77, day, kind: 'extra', turns: longer };
assert.equal(normaliseDaily(elective, materials).session.turns.length, 12);
changeDailyQueue(elective, wanted, day, false);
assert.equal(elective.queued[wanted], undefined);

const evidence = pristine();
const turns = [{ id: wanted, mode: 'gap', retry: false, reveal: 'blank' }];
evidence.session = { id: 1, day, kind: 'core', turns };
gradeDaily(evidence, 'again', day, at, materials.get(wanted));
evidence.session = { id: 2, day: returnDay, kind: 'core', turns: [{ id: wanted, mode: 'gap', retry: false, reveal: 'blank' }] };
gradeDaily(evidence, 'remembered', returnDay, at + 15 * 86_400_000, materials.get(wanted));
const recovered = weeklyDailyActivity(normaliseDaily(evidence, materials), returnDay);
assert.equal(recovered.weekLater, 1);
assert.equal(recovered.weekRemembered, 1);
assert.deepEqual(recovered.recovered, [{ id: wanted, mode: 'gap', variant: 0, days: 15, previousDay: day, method: 'self', date: returnDay }]);

const mapId = 'y1-l14-v027';
const map = materials.get(mapId);
const jan8 = '2027-01-08';
const jan14 = '2027-01-14';
const jan15 = '2027-01-15';
const exposed = pristine();
practise(exposed, mapId, 'reading', jan8, 'again');
const formalSchedule = dailySkill(exposed, mapId, 'reading');
exposed.session = { id: 81, day: jan14, kind: 'queue', turns: [{ id: mapId, mode: 'reading', retry: false, early: true, reveal: 'blank' }] };
recordDailyExposure(exposed, currentTurn(exposed.session), map, jan14);
const reloadedExposure = normaliseDaily(JSON.parse(JSON.stringify(exposed)), materials);
assert.equal(reloadedExposure.exposure[mapId].reading, jan14, 'ungraded model reveal survives reload');
assert.equal(currentTurn(reloadedExposure.session).previousExposure, jan8);
assert.deepEqual(dailySkill(reloadedExposure, mapId, 'reading'), formalSchedule, 'viewing the model does not reschedule the skill');
gradeDaily(reloadedExposure, 'remembered', jan14, at, map);
assert.deepEqual(dailySkill(reloadedExposure, mapId, 'reading'), formalSchedule, 'an early grade preserves the formal schedule');
practise(reloadedExposure, mapId, 'reading', jan15, 'remembered');
const actualEvidence = weeklyDailyActivity(reloadedExposure, jan15);
assert.equal(actualEvidence.delayedRemembered, 1);
assert.equal(actualEvidence.delayedSelf, 1);
assert.equal(actualEvidence.delayedExact, 0);
assert.equal(actualEvidence.weekLater, 0);
assert.equal(actualEvidence.weekRemembered, 0);
assert.deepEqual(actualEvidence.recovered, [{ id: mapId, mode: 'reading', variant: 0, days: 1, previousDay: jan8, method: 'self', date: jan15 }]);

const sameDayHint = pristine();
practise(sameDayHint, mapId, 'reading', jan8, 'again');
recordDailyExposure(sameDayHint, { id: mapId, mode: 'reading', hinted: true }, map, jan15);
practise(sameDayHint, mapId, 'reading', jan15, 'remembered');
assert.equal(weeklyDailyActivity(sameDayHint, jan15).delayedRemembered, 0);
assert.equal(weeklyDailyActivity(sameDayHint, jan15).recovered.length, 0);

const quantity = pristine();
const counterId = 'y1-l05-v050';
practise(quantity, counterId, 'reading', jan8, 'again', { variant: 0 });
recordDailyExposure(quantity, { id: counterId, mode: 'reading', variant: 1 }, materials.get(counterId), jan14);
practise(quantity, counterId, 'reading', jan15, 'remembered', { variant: 0 });
assert.equal(weeklyDailyActivity(quantity, jan15).weekRemembered, 1, 'seeing a different quantity does not reset this interval');

const crossedSkills = pristine();
practise(crossedSkills, mapId, 'produce', jan14, 'again');
const production = { id: mapId, mode: 'produce' };
noteCueExposure(crossedSkills, jan15, mapId, production);
assert.equal(relatedDailyExposure(crossedSkills, production, map, jan15), false, 'seeing the same prompt cannot reveal its answer');
noteCueExposure(crossedSkills, jan15, mapId, { id: mapId, mode: 'meaning' });
assert.equal(relatedDailyExposure(crossedSkills, production, map, jan15), true, 'the meaning prompt displayed the answer to production');
crossedSkills.session = { id: 501, day: jan15, kind: 'diagnosis', turns: [{ ...production, reveal: 'match', revealedOn: jan15 }] };
gradeDaily(crossedSkills, 'remembered', addStudyDays(jan15, 1), at, map);
const sameDay = normaliseDaily(crossedSkills, materials);
assert.equal(sameDay.activity[jan15].relatedExposure, 1);
assert.equal(sameDay.activity[jan15].delayed, 0);
assert.equal(sameDay.session.turns[0].relatedExposure, true);
assert.equal(dailySkill(sameDay, mapId, 'produce').weak, false, 'grading still updates the schedule');
assert(dailySkill(sameDay, mapId, 'produce').due > jan15);
noteCueExposure(sameDay, '2027-01-16', mapId);
assert.equal(relatedDailyExposure(sameDay, production, map, '2027-01-16'), true, 'an intentional archive reveal counts');
assert.equal(relatedDailyExposure(sameDay, production, map, '2027-01-17'), false, 'no exposure is carried to the next calendar day');

const overviewState = pristine();
const taraId = 'y2-l25-g001';
practise(overviewState, taraId, 'gap', jan14, 'again');
overviewState.activity[jan14].retries = 2;
const queueId = 'y1-l14-v027';
changeDailyQueue(overviewState, queueId, jan14, true);
const contrastSchedule = { tara: { [taraId]: jan15, 'y3-l2-g001': jan15 } };
const overview = studyOverview({ state: overviewState, day: jan14, materials, contrast: contrastSchedule,
  candidate: dailyCandidates(materials, overviewState, jan14) });
assert.equal(overview.first + overview.retries, 3);
assert.equal(overview.upcoming.length, 2, 'tomorrow includes independent contrast tasks and deduplicates material IDs');
assert(!overview.upcoming.some(item => item.task.material.id === queueId), 'self-queued items have their own count');
assert(overview.pending.some(item => item.reviewUrl === '#/courses?trail=tara&question=y3-l2-g001'),
  'contrast review does not depend on a separate Daily signal');
assert.deepEqual(new Set(overview.pending.map(item => item.origin)), new Set(['trail', 'diagnosis']));
assert.equal(overview.totalAttempts, 3);
assert.equal(overview.goal.kind, 'recall', 'a single weaker item does not force a three-item recovery goal');
const unstarted = pristine();
assert.deepEqual(studyOverview({ state: unstarted, day: jan14, materials,
  candidate: dailyCandidates(materials, unstarted, jan14) }).goal, { kind: 'explore', count: 0, target: 2 });
const challengeProjection = studyOverview({ state: unstarted, day: jan14, materials, challenge: { todayCompleted: 1, lastSevenCompleted: 3 },
  candidate: dailyCandidates(materials, unstarted, jan14) });
assert.deepEqual([...challengeProjection.years], [4]);
assert.equal(challengeProjection.totalAttempts, 0, 'challenge rounds are separate from counted retrieval attempts');
assert.equal(challengeProjection.goal.count, 0, 'challenge runs establish Year 4 activity without awarding an unaided recall or course lesson goal');
const challengeFollowupProjection = studyOverview({ state: unstarted, day: jan14, materials, challenge: { todayFollowups: 2, lastSevenFollowups: 2 },
  candidate: dailyCandidates(materials, unstarted, jan14) });
assert.deepEqual([...challengeFollowupProjection.years], [4]);
assert.equal(challengeFollowupProjection.totalAttempts, 0, 'challenge follow-ups also have their own count');
for (const id of [mapId, thought]) practise(overviewState, id, 'reading', jan14, 'again');
assert.equal(studyOverview({ state: overviewState, day: jan14, materials,
  candidate: dailyCandidates(materials, overviewState, jan14) }).goal.kind, 'recovery');
practise(overviewState, mapId, 'reading', jan15, 'remembered', { reveal: 'match' });
assert.equal(weeklyDailyActivity(overviewState, jan15).delayedExact, 1);

const diagnosticHistory = pristine();
const diagnosticIds = [mapId, thought, wanted, taraId];
diagnosticHistory.session = { id: 92, day: jan14, kind: 'diagnosis', turns: diagnosticIds.map(id => ({ id, mode: 'apply' })) };
for (const [index, id] of diagnosticIds.entries()) {
  currentTurn(diagnosticHistory.session).reveal = index === 0 ? 'match' : 'self';
  gradeDaily(diagnosticHistory, index === 3 ? 'again' : 'remembered', jan14, at + index, materials.get(id));
}
const portableDiagnosis = normaliseDaily(JSON.parse(JSON.stringify(diagnosticHistory)), materials);
assert.deepEqual(portableDiagnosis.diagnosis.outcomes.map(row => row.first), ['exact', 'self', 'self', 'miss']);
assert.equal(portableDiagnosis.activity[jan14].rounds.diagnosis, 4);
assert.equal(portableDiagnosis.days[jan14], undefined);
assert.deepEqual(sameDayDiagnosisRecovery({ day: jan14, outcomes: [
  { id: mapId, first: 'miss' }, { id: thought, first: 'miss' }, { id: wanted, first: 'miss' }, { id: taraId, first: 'exact' }
], practice: { [mapId]: jan14, [thought]: jan14, [wanted]: jan15, [taraId]: jan14 },
practiceResults: { [mapId]: 'exact', [thought]: 'helpedSelf', [wanted]: 'self', [taraId]: 'exact' } }, jan14), { total: 1, exact: 1 });

const dozen = planDiagnosis({ materials, state: pristine(), day: jan14 }, 0, '', 12);
assert.equal(dozen.length, 12);
assert.equal(new Set(dozen.map(turn => materials.get(turn.id).lessonKey)).size, 12);
assert.equal(planDiagnosis({ materials, state: pristine(), day: jan14 }, 0, '', 8).length, 8);
const manyMisses = pristine();
manyMisses.session = { id: 110, day: jan14, kind: 'diagnosis', turns: dozen };
while (currentTurn(manyMisses.session)) {
  const turn = currentTurn(manyMisses.session);
  turn.reveal = 'blank';
  gradeDaily(manyMisses, 'again', jan14, at, materials.get(turn.id));
}
const firstBatch = planDiagnosisRecovery(materials, manyMisses, jan14);
assert.equal(firstBatch.length, 4);
manyMisses.session = { id: 111, day: jan14, kind: 'focus', diagnosisRecovery: true, turns: firstBatch };
while (currentTurn(manyMisses.session)) {
  const turn = currentTurn(manyMisses.session);
  turn.reveal = 'blank';
  gradeDaily(manyMisses, 'remembered', jan14, at, materials.get(turn.id));
}
assert.deepEqual(planDiagnosisRecovery(materials, normaliseDaily(manyMisses, materials), jan14).map(turn => turn.id),
  dozen.slice(4, 8).map(turn => turn.id), 'long diagnostic recovery advances to the next distinct group');
const retryDiagnosed = planDiagnosisRecovery(materials, portableDiagnosis, jan14);
assert.deepEqual(retryDiagnosed.map(turn => [turn.id, turn.mode, turn.early]), [[taraId, 'apply', true]]);
const scheduledDiagnosed = dailySkill(portableDiagnosis, taraId, 'apply').due;
portableDiagnosis.session = { id: 111, day: jan14, kind: 'focus', diagnosisRecovery: true, turns: retryDiagnosed };
currentTurn(portableDiagnosis.session).reveal = 'self';
gradeDaily(portableDiagnosis, 'remembered', jan14, at, materials.get(taraId));
assert.equal(dailySkill(portableDiagnosis, taraId, 'apply').due, scheduledDiagnosed);
assert.equal(portableDiagnosis.activity[jan14].delayedRemembered, 0);
assert.deepEqual(sameDayDiagnosisRecovery(normaliseDaily(portableDiagnosis, materials).diagnosis, jan14), { total: 1, exact: 0 });
assert.deepEqual(planDiagnosisRecovery(materials, portableDiagnosis, jan14), []);
assert.equal(planDiagnosisRecovery(materials, portableDiagnosis, jan15)[0].early, undefined);
noteRemedialAttempt(portableDiagnosis, jan14, 'cloze-first', taraId);
assert.equal(noteRemedialAttempt(portableDiagnosis, jan14, 'cloze-first', taraId), false);
const todayProjection = studyOverview({ state: portableDiagnosis, day: jan14, materials,
  candidate: dailyCandidates(materials, portableDiagnosis, jan14), contrast: contrastSchedule,
  contrastActivity: { [jan14]: { tara: [taraId, 'y3-l2-g001'] } } });
assert.equal(todayProjection.remedial, 1);
assert.equal(todayProjection.trail, 2);
assert.equal(todayProjection.rounds.diagnosis, 4);
assert.equal(todayProjection.totalAttempts, todayProjection.first + todayProjection.retries + 3);

const values = new Map();
let blocked = false;
const browserState = {
  getItem: key => values.get(key) ?? null,
  setItem: (key, value) => {
    if (blocked) throw new Error('Storage full');
    values.set(key, value);
  }
};
const store = createDailyStore(materials, () => browserState);
await store.change('a/b', stored => {
  stored.days[day] = { total: 1, firstPass: 1, recovered: 0 };
  changeDailyQueue(stored, wanted, day, true);
});
assert.equal(store.read(undefined).state.days[day], undefined);
assert.equal(store.read('account-other').state.days[day], undefined);
assert.equal(store.read(undefined).state.queued[wanted], undefined);
assert.equal(store.read('account-other').state.queued[wanted], undefined);
assert.equal(store.read('a/b').state.queued[wanted], tomorrow);
assert(values.has(dailyStorageKey('a/b')));
assert.equal(createDailyStore(materials, () => browserState).read('a/b').state.days[day].firstPass, 1);
blocked = true;
const fallback = await store.change('a/b', stored => { stored.days[tomorrow] = { total: 1, firstPass: 0, recovered: 0 }; });
assert.equal(fallback.available, false);
assert.equal(store.read('a/b').state.days[tomorrow].firstPass, 0);
assert.equal(store.read(undefined).state.days[tomorrow], undefined);
blocked = false;
await store.change('a/b', stored => { stored.days[addStudyDays(day, 2)] = { total: 1, firstPass: 1, recovered: 0 }; });
assert.equal(createDailyStore(materials, () => browserState).read('a/b').state.days[tomorrow].firstPass, 0);
assert.deepEqual(normaliseDaily({ version: 99, cards: state.cards }, materials), normaliseDaily(null, materials));
console.log(`Daily retrieval checks passed for ${materials.size} source items. Peak due load ${longestBacklog}, longest wait ${oldestWait} days.`);
