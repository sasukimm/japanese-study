import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildCatalog, lessonKey, parseCourseRoute } from '../src/course-catalog.mjs';
import { gaps, grammarModels, targetedSchoolExamples, vocabularyExamples } from '../src/daily-context-exercises.mjs';
import { vocabularyFrameExamples } from '../src/daily-context-frames.mjs';
import { clozeHints, clozeMistakes, counterReadings } from '../src/daily-context-targeting.mjs';
import { yearOneExpandedExamples } from '../src/daily-context-year1-expanded.mjs';
import { yearTwoExpandedExamples } from '../src/daily-context-year2-expanded.mjs';
import { yearOneFurtherExamples } from '../src/daily-context-year1-further.mjs';
import { yearTwoFurtherExamples } from '../src/daily-context-year2-further.mjs';
import { upperExpandedExamples } from '../src/daily-context-upper-expanded.mjs';
import { upperFurtherExamples } from '../src/daily-context-upper-further.mjs';
import { yearThreeVocabularyExamples } from '../src/daily-context-year3.mjs';
import { yearFourVocabularyExamples } from '../src/daily-context-year4.mjs';
import { yearFourExampleReviews, yearFourReviewPoints } from '../src/daily-context-year4-review.mjs';
import { openTranslationStretches, productionChecks } from '../src/daily-context-recall.mjs';
import { schoolExamples, vocabularyContexts } from '../src/daily-context.mjs';
import { buildDailyMaterials, canDailyRecast, dailyDiagnosticReason, dailyModes, dailyPrompt, dailyVariantCount, evaluateDailyDraft, evaluateDailyRecast, matchesDailyAnswer, normalizeTyped } from '../src/daily-material.mjs';
import { isIntermediateReaderRoute } from '../src/intermediate-reading-lessons.mjs';
import { sourceClarificationLabel } from '../src/source-clarifications.mjs';
import { readingDisplay } from '../src/reading-corrections.mjs';

const { manifest, groups } = JSON.parse(await readFile(new URL('../data/course-boot.json', import.meta.url)));
const items = manifest.lessons.flatMap(lesson => ['grammar', 'vocabulary'].flatMap(type =>
  groups[lesson[type]].map(item => ({ ...item, type }))));
const catalog = buildCatalog(manifest, items);
const catalogByKey = new Map(catalog.map(lesson => [lesson.key, lesson]));
const sourceById = new Map(items.map(item => [item.id, item]));
const materials = buildDailyMaterials(catalog, items, path => groups[path]);
const openSlot = /[~〜…⋯]|[.・_]{2,}/u;

const yearThreeExpanded = Object.fromEntries(Object.entries(upperExpandedExamples).filter(([id]) => id.startsWith('y3-')));
const yearFourExpanded = Object.fromEntries(Object.entries(upperExpandedExamples).filter(([id]) => id.startsWith('y4-')));
const yearThreeFurther = Object.fromEntries(Object.entries(upperFurtherExamples).filter(([id]) => id.startsWith('y3-')));
const yearFourFurther = Object.fromEntries(Object.entries(upperFurtherExamples).filter(([id]) => id.startsWith('y4-')));
for (const [year, lessonTotal, perLesson, examples] of [
  [1, 20, 8, yearOneExpandedExamples], [2, 20, 8, yearTwoExpandedExamples],
  [1, 20, 7, yearOneFurtherExamples], [2, 20, 2, yearTwoFurtherExamples],
  [3, 14, 10, yearThreeExpanded], [4, 8, 20, yearFourExpanded],
  [3, 14, 4, yearThreeFurther], [4, 8, 19, yearFourFurther]
]) {
  const lessonCounts = new Map();
  for (const [id, [ja, zh]] of Object.entries(examples)) {
    const material = materials.get(id);
    assert.equal(material?.type, 'vocabulary', id);
    assert.equal(material.year, year, id);
    assert.equal(material.example?.ja, ja, id);
    assert.equal(material.example.zh, zh, id);
    assert.equal(material.example.sourceLabel, 'AI 補充說明', id);
    assert.equal(material.example.source, undefined, id);
    assert.match(ja, /[。！!？?][」』]?$/u, id);
    lessonCounts.set(material.lesson, (lessonCounts.get(material.lesson) || 0) + 1);
  }
  assert.equal(lessonCounts.size, lessonTotal, `all Year ${year} lessons receive new contexts`);
  assert([...lessonCounts.values()].every(count => count >= perLesson), `Year ${year} has a balanced new collection`);
}

for (const [id, ja, zh] of [
  ['y1-l11-v006', 'お土産に小さな箱を二つ買いました。', '我買了兩個小盒子做手信。'],
  ['y1-l11-v014', '「りんごはいくつありますか。」「とおあります。」', '「有多少個蘋果？」「有十個。」'],
  ['y2-l23-v003', 'このドアは押さずに、手前に引いてください。', '請把這道門往自己這邊拉，別推。'],
  ['y2-l28-v036', 'この靴は大きくも小さくもなく、ちょうどいいです。', '這對鞋不大也不小，尺寸剛剛好。']
]) {
  const material = materials.get(id);
  for (const mode of ['meaning', 'produce']) {
    const prompt = dailyPrompt(material, mode);
    assert.equal(prompt.example?.ja, ja, `${id} ${mode}: contextual Japanese`);
    assert.equal(prompt.example?.zh, zh, `${id} ${mode}: matching translation`);
    assert.equal(prompt.example?.sourceLabel, 'AI 補充說明', `${id} ${mode}: attribution`);
    if (mode === 'meaning') assert.equal(prompt.audio, ja, `${id}: contextual audio`);
  }
}

for (const [id, [ja, zh]] of Object.entries(yearThreeVocabularyExamples)) {
  const material = materials.get(id);
  assert.equal(material.year, 3, id);
  assert.equal(material.type, 'vocabulary', id);
  assert.equal(material.example?.ja, ja, id);
  assert.equal(material.example.zh, zh, id);
  assert.equal(material.example.sourceLabel, 'AI 補充說明', id);
}

assert.deepEqual(Object.keys(clozeMistakes).sort(), Object.keys(gaps).sort(), 'every exact cloze defines at least one known mistake');
assert.deepEqual(Object.keys(clozeHints).sort(), Object.keys(gaps).sort());
assert.equal(new Set(Object.values(clozeHints)).size, 27);
for (const id of Object.keys(gaps)) {
  const material = materials.get(id);
  const prompt = dailyPrompt(material, 'gap');
  assert.doesNotMatch(prompt.question, /(?:た形|て形|ない形|ば形|辭書形|普通形|意向形|助詞|句型|接續|「ら」)/u, id);
  assert.equal(prompt.hint, clozeHints[id], `${id}: usable specific hint`);
  assert(prompt.transfer, `${id}: concrete transfer situation`);
  assert(prompt.mistakes.length, id);
  assert.equal(evaluateDailyDraft(prompt, prompt.example.ja).reveal, 'match', id);
  const previous = [];
  for (const mistake of prompt.mistakes) {
    assert(mistake.explanation, id);
    for (const answer of mistake.answers) {
      assert(!matchesDailyAnswer(answer, prompt.answers), `${id}: a valid variant is never a known error`);
      assert(!matchesDailyAnswer(answer, previous), `${id}: each mistake has one unambiguous hint`);
      previous.push(answer);
    }
  }
  assert.equal(dailyVariantCount(material, 'gap'), 2, id);
  const transfer = dailyPrompt(material, 'gap', 1);
  assert.notEqual(transfer.cue, prompt.cue, id);
  assert.notEqual(transfer.context, prompt.context, id);
  assert.notEqual(transfer.question, prompt.question, id);
  assert.equal(evaluateDailyDraft(transfer, transfer.example.ja).reveal, 'match', id);
  assert.doesNotMatch(transfer.question, /(?:た形|て形|ない形|ば形|辭書形|普通形|意向形|助詞|句型|接續|「ら」)/u, id);
  assert(transfer.hint, id);
  assert(!transfer.hint.includes('教師') || !transfer.cue.includes('看護師'), id);
  for (const answer of transfer.answers) assert.deepEqual(evaluateDailyDraft(transfer, answer), { reveal: 'match' }, id);
  for (const mistake of transfer.mistakes) {
    for (const answer of mistake.answers) {
      assert(!matchesDailyAnswer(answer, transfer.answers), id);
      assert.equal(evaluateDailyDraft(transfer, answer).reveal, 'mistake', id);
    }
  }
  if (transfer.formPractice) assert(sourceById.has(transfer.formPractice.source.match(/[?&]verb=([^&]+)/)[1]), id);
}
const permission = dailyPrompt(materials.get('y1-l15-g002'), 'gap', 1);
assert.equal(permission.cue, 'この椅子を＿＿もいいです。');
assert.match(permission.formPractice.source, /verb=y1-l14-v005&form=te/u);
assert.match(permission.mistakes[evaluateDailyDraft(permission, 'つかいて').mistake].explanation, /「う」換成「って」/u);
const unwell = dailyPrompt(materials.get('y2-l26-v028'), 'produce');
for (const answer of ['気分が悪い', 'きぶんがわるい', '具合が悪い', 'ぐあいがわるい']) {
  assert.deepEqual(evaluateDailyDraft(unwell, answer), { reveal: 'match' }, answer);
}
assert.equal(evaluateDailyDraft(unwell, '機嫌が悪い').reveal, 'compare');
assert.match(unwell.explanation, /気分が悪い.*噁心.*具合が悪い.*身體狀況/u);
const politeNegative = dailyPrompt(materials.get('y1-l01-g003'), 'gap');
for (const draft of ['わたしは教師ではありません。', '私は、教師じゃありません！', 'わたしはきょうしじゃないです.', '私はきょうしではありません']) {
  assert.deepEqual(evaluateDailyDraft(politeNegative, draft), { reveal: 'match' }, draft);
  assert.equal(dailyDiagnosticReason(politeNegative, draft), undefined, draft);
}
for (const draft of ['わたしは教師です。', '私は教師です！', 'わたしはきょうしだ']) {
  const parsed = evaluateDailyDraft(politeNegative, draft);
  assert.equal(parsed.reveal, 'mistake', draft);
  assert.match(politeNegative.mistakes[parsed.mistake].explanation, /肯定.*否認/u, draft);
  assert.equal(dailyDiagnosticReason(politeNegative, draft, parsed), 'polarity', draft);
}
assert.equal(dailyDiagnosticReason(politeNegative, 'わたしは教師ではありませんでした。'), 'time');
assert.equal(dailyDiagnosticReason(politeNegative, 'わたしは教師。'), 'form');
for (const draft of ['わたしは教師ではありません？', 'わたしは看護師ではありません。', 'わたしは教師じゃありませんが、別の仕事をしています。']) {
  assert.equal(evaluateDailyDraft(politeNegative, draft).reveal, 'compare', draft);
}
const entrance = dailyPrompt(materials.get('y1-l15-g002'), 'gap');
assert.equal(evaluateDailyDraft(entrance, 'きょうしつにはいっても良いです。').reveal, 'match');
assert.equal(evaluateDailyDraft(entrance, '教室に入りてもいいです。').reveal, 'mistake');
assert.equal(dailyDiagnosticReason(entrance, '教室に入りてもいいです。'), 'form');
assert.equal(evaluateDailyDraft(entrance, '教室に入ってもいいですか。').reveal, 'compare');
assert(matchesDailyAnswer('じゃないです', politeNegative.answers));
assert(!matchesDailyAnswer('です', politeNegative.answers));
assert(politeNegative.mistakes.some(mistake => matchesDailyAnswer('です。', mistake.answers)));
const plainFormalNegative = evaluateDailyDraft(politeNegative, 'ではない');
assert.equal(plainFormalNegative.reveal, 'mistake');
assert.match(politeNegative.mistakes[plainFormalNegative.mistake].explanation, /^「ではない」/u);
const pastNegative = evaluateDailyDraft(politeNegative, 'ではありませんでした');
assert.equal(pastNegative.reveal, 'mistake');
assert.match(politeNegative.mistakes[pastNegative.mistake].explanation, /過去.*現在.*ではありません/u);
const correctingIdentity = materials.get('y1-l01-g003');
const hospitalPractice = dailyPrompt(correctingIdentity, 'gap', 1);
assert.equal(dailyVariantCount(correctingIdentity, 'gap'), 2);
assert.match(hospitalPractice.question, /醫院.*義工.*護士/u);
assert.equal(hospitalPractice.cue, 'わたしは看護師＿＿。');
assert.equal(hospitalPractice.context, '我不是護士。');
assert.deepEqual(hospitalPractice.answers, politeNegative.answers);
assert.equal(hospitalPractice.example.sourceLabel, 'AI 補充說明');
assert.equal(hospitalPractice.example.source, undefined);
assert.match(politeNegative.transfer, /誤|家長/u);
for (const [id, cue, translation, good, bad, rationale, verbId] of [
  ['y3-l43-g001', '荷物が棚から＿＿そうです。', '行李好像快要從架上掉下來。', ['落ち', 'おち'], '落ちる', /親眼.*落ちます/u, 'y3-l43-v007'],
  ['y3-l47-g001', '駅の案内によると、明日から終電が早く＿＿そうです。', '據車站的告示，尾班車由明天起會提早。', ['なる', '成る'], 'なり', /轉述告示.*なる/u, 'y1-l19-v005']
]) {
  const material = materials.get(id);
  assert.equal(dailyVariantCount(material, 'gap'), 2);
  const earlier = dailyPrompt(material, 'gap');
  const later = dailyPrompt(material, 'gap', 1);
  assert.notEqual(later.question, earlier.question);
  assert.notEqual(later.hint, earlier.hint);
  assert.equal(later.cue, cue);
  assert.equal(later.context, translation);
  assert.equal(later.example.sourceLabel, 'AI 補充說明');
  assert.match(later.formPractice.source, new RegExp(`verb=${verbId}`));
  for (const draft of good) assert.deepEqual(evaluateDailyDraft(later, draft), { reveal: 'match' });
  const error = evaluateDailyDraft(later, bad);
  assert.equal(error.reveal, 'mistake');
  assert.match(later.mistakes[error.mistake].explanation, rationale);
}
const hospitalComparison = materials.get('y3-l1-g002');
const patientExamples = hospitalComparison.applyExamples.filter(example => example.ja.includes('入院している'));
assert.equal(patientExamples.length, 2);
for (const example of patientExamples) {
  const prompt = dailyPrompt(hospitalComparison, 'apply', hospitalComparison.applyExamples.indexOf(example));
  assert.match(prompt.cue, /住院/u);
  assert.equal(prompt.example.ja, example.ja);
  const original = sourceById.get(hospitalComparison.id).examples.find(item => item.ja === example.ja);
  assert.equal(example.clarification.zh.original, original.zh);
  assert.equal(example.sourceLabel, sourceClarificationLabel);
}
const wondering = dailyPrompt(materials.get('y4-l7-g006'), 'apply');
assert.match(wondering.question, /自言自語/u);
assert.match(wondering.form, /かな/u);
for (const draft of ['行っています', '明日は雨が降るかもしれません', '魚かなり多いです']) {
  const outcome = evaluateDailyDraft(wondering, draft);
  assert.equal(outcome.reveal, 'missing', draft);
  assert.match(wondering.features[outcome.mistake].label, /かな/u);
}
assert.deepEqual(evaluateDailyDraft(wondering, '明日、雨が降るかな。'), { reveal: 'match' });
assert.deepEqual(evaluateDailyDraft(wondering, '明日は雨になるのかなあ？'), { reveal: 'match' });
assert.deepEqual(evaluateDailyDraft(wondering, '明日、雨が降るのかな。'), { reveal: 'match' });
for (const [draft, reason] of [
  ['かな', /時間.*明天.*下雨/u], ['学校へ行くかな。', /去學校.*明天.*下雨/u],
  ['昨日は雨が降ったかな。', /時間改變.*明天/u], ['明日は雪が降るかな。', /天氣現象.*下雨/u],
  ['どうか明日は雨が降りませんように。', /祈求.*自問/u]
]) {
  const response = evaluateDailyDraft(wondering, draft);
  assert.equal(response.reveal, 'mistake', draft);
  assert.match(wondering.production.mistakes[response.mistake].explanation, reason);
}
assert.deepEqual(evaluateDailyDraft(wondering, '明日、雨が降るだろうか。'), { reveal: 'alternative' });
assert.deepEqual(evaluateDailyDraft(wondering, '明日、雨が降るかしら。'), { reveal: 'alternative' });
assert.match(wondering.production.explanation, /だろうか.*思索.*かしら.*自然.*かな.*口語/u);
for (const draft of ['明日、雨が降るかな。', '明日は雨になるのかなあ？', 'あした、あめかな？']) {
  assert(evaluateDailyRecast(wondering, draft), draft);
}
for (const draft of ['明日、雨が降るだろうか。', '明日、雨が降るかしら。', '学校へ行くかな。', '明日は晴れるかな', 'かな？']) {
  assert(!evaluateDailyRecast(wondering, draft), draft);
}
for (const [id, alternative, recast] of [
  ['y4-l9-g001', '先生、何を読んでいらっしゃいますか。', '先生、今何をお読みですか。'],
  ['y4-l10-g007', '五分間、休まずに走ってください。', '５分間、走り続けてください。']
]) {
  const prompt = dailyPrompt(materials.get(id), 'apply');
  const mistake = evaluateDailyDraft(prompt, '行っています');
  assert.equal(mistake.reveal, 'mistake', id);
  assert(prompt.production.mistakes[mistake.mistake].explanation, id);
  assert(prompt.criteria.every(question => question.endsWith('？')), id);
  assert.deepEqual(evaluateDailyDraft(prompt, alternative), { reveal: 'alternative' }, id);
  assert(evaluateDailyRecast(prompt, recast), id);
  assert(!evaluateDailyRecast(prompt, alternative), id);
  assert(!evaluateDailyRecast(prompt, '行っています'), id);
}
for (const [id, cases] of Object.entries(productionChecks)) {
  const material = materials.get(id);
  for (const model of Object.keys(cases)) {
    const index = material.applyExamples.findIndex(example => example.ja === model);
    assert(index >= 0, `${id}: source example for meaning check`);
    assert(dailyPrompt(material, 'apply', index).production.mistakes.length, id);
    assert.equal(evaluateDailyDraft(dailyPrompt(material, 'apply', index), model).reveal, 'match', id);
  }
}
for (const [id, model, input, explanation] of [
  ['y1-l01-g003', 'わたしは教師じゃありません。', '私は教師です。', /教師/u],
  ['y1-l04-g003', '毎朝7時に起きます。', '毎朝８時に起きます。', /七點/u],
  ['y1-l05-g002', 'きのうはどこへも行きませんでした。', '昨日はどこかへ行きました。', /哪裏都沒去/u],
  ['y1-l06-g001', '毎晩7時から9時までテレビを見ます。', '毎晩１９時から２２時までテレビを見ます。', /七點至九點/u],
  ['y1-l06-g005', '毎日12時に食堂で昼ごはんを食べます。', '毎日11時に食堂で昼食を食べます。', /十二點/u],
  ['y2-l25-g001', '雨が降ったら、出かけません。', '雨が降ったら出かけます。', /不外出/u],
  ['y2-l26-g002', '細かいお金がないんですが、200円貸していただけませんか。', '三百円貸していただけませんか。', /兩百日圓/u],
  ['y2-l32-g001', 'かぜの薬を飲んだら、車を運転しないほうがいいですよ。', '風邪の薬を飲んだら車を運転したほうがいいです。', /不要開車/u],
  ['y3-l47-g001', '天気予報によると、あしたは雨が降るそうです。', '天気予報によると明日は雨が降らないそうです。', /明天會下雨/u],
  ['y3-l3-g003', 'あしたの朝9時から試験を行うことになっています。', '試験は明日の朝八時に始まります。', /明天上午九點/u],
  ['y4-l6-g002', '仕事が忙しいので、今夜のパーティーに出るつもりはない。', '今夜のパーティーに参加するつもりです。', /沒有出席的打算/u],
  ['y4-l7-g001', 'この薬は一日２回飲まなくてはならない。', 'この薬は一日三回飲まなければなりません。', /一天兩次/u],
  ['y4-l12-g009', 'どうか大きい地震が起きませんように。', '大地震が起きますように。', /希望不要發生/u],
  ['y4-l10-g007', '5分間走り続けてください。', '5分間走り続けないでください。', /別繼續跑/u],
  ['y4-l10-g007', '5分間走り続けてください。', '十分間走り続けてください。', /五分鐘/u]
]) {
  const material = materials.get(id);
  const index = material.applyExamples.findIndex(example => example.ja === model);
  assert(index >= 0, id);
  const prompt = dailyPrompt(material, 'apply', index);
  const result = evaluateDailyDraft(prompt, input);
  assert.equal(result.reveal, 'mistake', input);
  assert.match(prompt.production.mistakes[result.mistake].explanation, explanation, input);
}
for (const [id, model, drafts, reason, checkpoint] of [
  ['y4-l12-g009', 'どうか大きい地震が起きませんように。',
    ['台風が来ませんように。', 'どうか台風が来ないように。', '大型の台風が接近しませんように。'], /颱風.*大地震.*否定/u, /大地震/u],
  ['y4-l9-g001', '先生は何をお読みですか。',
    ['先生は何をお書きですか。', '先生は今、何を書いていらっしゃいますか。'], /書く.*寫.*讀/u, /老師.*閱讀/u],
  ['y4-l10-g007', '5分間走り続けてください。',
    ['５分間歩き続けてください。', '五分間は休まずに歩いてください。', '５分間ウォーキングを続けてください。'], /步行.*跑.*五分鐘/u, /連續跑五分鐘/u]
]) {
  const material = materials.get(id);
  const variant = material.applyExamples.findIndex(example => example.ja === model);
  assert(variant >= 0, id);
  const prompt = dailyPrompt(material, 'apply', variant);
  assert.match(prompt.semanticCheckpoint, checkpoint, id);
  for (const draft of drafts) {
    const result = evaluateDailyDraft(prompt, draft);
    assert.equal(result.reveal, 'mistake', draft);
    assert.match(prompt.production.mistakes[result.mistake].explanation, reason, draft);
    assert.equal(evaluateDailyRecast(prompt, draft), false, draft);
  }
}
const marriage = dailyPrompt(materials.get('y4-l12-g009'), 'apply');
const stormAtMarriage = evaluateDailyDraft(marriage, '台風が来ませんように。');
assert.equal(stormAtMarriage.reveal, 'mistake');
assert.match(marriage.production.mistakes[stormAtMarriage.mistake].explanation, /心地善良的人結婚/u);
for (const [id, model, input, expected] of [
  ['y1-l06-g001', '毎晩7時から9時までテレビを見ます。', '毎晩１９時から２１時までテレビを見ます。', 'self'],
  ['y1-l06-g001', '毎晩7時から9時までテレビを見ます。', '毎晩十九時から二十一時までテレビを見ます。', 'self'],
  ['y3-l3-g003', 'あしたの朝9時から試験を行うことになっています。', '試験は明日の朝九時に始まります。', 'self'],
  ['y4-l12-g009', 'どうか大きい地震が起きませんように。', '大地震が起こりませんように。', 'match'],
  ['y4-l12-g009', 'どうか大きい地震が起きませんように。', 'どうか大地震が起きませんように。', 'match'],
  ['y4-l12-g009', 'どうか大きい地震が起きませんように。', 'どうか、大きな地震が起きませんように。', 'match'],
  ['y4-l12-g009', 'どうか大きい地震が起きませんように。', '地震が起きませんように。', 'self'],
  ['y4-l10-g007', '5分間走り続けてください。', '五分間走り続けてください。', 'match'],
  ['y4-l10-g007', '5分間走り続けてください。', '五分間は休まず走り続けてください。', 'self'],
  ['y4-l10-g007', '5分間走り続けてください。', '５分間走り続けてください。', 'match'],
  ['y4-l10-g007', '5分間走り続けてください。', '五分間ずっと走ってください。', 'alternative']
]) {
  const material = materials.get(id);
  const prompt = dailyPrompt(material, 'apply', material.applyExamples.findIndex(example => example.ja === model));
  assert.equal(evaluateDailyDraft(prompt, input).reveal, expected, input);
}
const opinion = dailyPrompt(materials.get('y2-l21-v001'), 'meaning');
assert.equal(opinion.context, '明日は晴れると思います。');
assert.equal(opinion.contextLanguage, 'ja');
assert.match(opinion.semanticCheckpoint, /看法或估計/u);
assert.equal(evaluateDailyDraft(opinion, '').reveal, 'blank');
for (const [id, stretch] of Object.entries(openTranslationStretches)) {
  const material = materials.get(id);
  const index = material.applyExamples.findIndex(example => example.ja === stretch.model);
  const prompt = dailyPrompt(material, 'apply', index);
  assert.equal(prompt.label, '日文回譯', id);
  assert.equal(prompt.stretch, stretch, id);
  assert.equal(prompt.form, undefined, id);
  assert(prompt.example.source, id);
  assert.equal(dailyPrompt(material, 'context', index).stretch, undefined, id);
}
const futureThought = dailyPrompt(materials.get('y2-l21-g001'), 'gap', 1);
assert.equal(futureThought.cue, 'お客さんは明日の午後に＿＿と思います。');
assert.match(futureThought.hint, /来ます/u);
assert.equal(evaluateDailyDraft(futureThought, 'くる').reveal, 'match');
assert.equal(evaluateDailyDraft(futureThought, '来ます').reveal, 'mistake');
for (const [id, cue, clue, expected, alternative] of [
  ['y4-l7-v049', /難得.*機會/u, /博物館.*展覽仍開放/u, 'せっかく', 'わざわざ'],
  ['y3-l3-v036', /特地.*工夫/u, /繞遠路.*文件/u, 'わざわざ', 'せっかく'],
  ['y1-l06-v044', /總是/u, /每個工作日/u, 'いつも', 'たいてい'],
  ['y2-l28-v040', /大部分/u, /多數日子.*步行/u, 'たいてい', 'いつも'],
  ['y1-l18-v027', /務必|一定/u, /希望.*自行決定/u, 'ぜひ', '必ず'],
  ['y2-l36-v023', /一定|務必/u, /規則.*每次/u, '必ず', 'ぜひ']
]) {
  const prompt = dailyPrompt(materials.get(id), 'produce');
  assert.match(prompt.cue, cue, id);
  assert.match(prompt.context, clue, id);
  assert.equal(evaluateDailyDraft(prompt, expected).reveal, 'match', id);
  const correction = evaluateDailyDraft(prompt, alternative);
  assert.equal(correction.reveal, 'mistake', id);
  assert.match(prompt.mistakes[correction.mistake].explanation, new RegExp(alternative), id);
}
assert.equal(evaluateDailyDraft(dailyPrompt(materials.get('y4-l7-v049'), 'produce'), '折角').reveal, 'match');
for (const id of ['y4-l7-v049', 'y3-l3-v036']) {
  const material = materials.get(id);
  const first = dailyPrompt(material, 'produce');
  const later = dailyPrompt(material, 'produce', 1);
  assert.equal(dailyVariantCount(material, 'produce'), 2);
  assert.notEqual(first.context, later.context, id);
  assert.notEqual(first.example.ja, later.example.ja, id);
}
const museum = dailyPrompt(materials.get('y4-l7-v049'), 'produce');
assert.match(museum.example.ja, /せっかく.*博物館に寄っていかない/u);
assert.match(museum.explanation, /機會.*提議/u);
assert.match(museum.vocabularyContrast[1], /のに、美術館は休館日/u);
const spelling = dailyPrompt(materials.get('y3-l1-v038'), 'produce');
assert.deepEqual(evaluateDailyDraft(spelling, 'イントネーション'), { reveal: 'match' });
assert.deepEqual(evaluateDailyDraft(spelling, 'ｲﾝﾄﾈｰｼｮﾝ'), { reveal: 'match' });
for (const draft of ['いんとねーしょん', 'インとねーしょん']) {
  const response = evaluateDailyDraft(spelling, draft);
  assert.equal(response.reveal, 'mistake');
  assert.match(spelling.mistakes[response.mistake].explanation, /讀音吻合.*片假名/u);
}

const ski = dailyPrompt(materials.get('y2-l35-g005'), 'apply');
const skiPositive = 'スキーに行くつもりですが、おすすめの場所はありますか。';
const skiNegative = 'スキーに行くつもりですが、おすすめの場所はありませんか。';
assert.match(ski.form, /はありませんか/u);
assert.equal(evaluateDailyDraft(ski, skiPositive).reveal, 'alternative');
assert.equal(canDailyRecast(ski, 'alternative'), true);
assert.equal(evaluateDailyRecast(ski, skiPositive), false);
assert.equal(evaluateDailyRecast(ski, 'どこかいいところはありませんか。'), false);
assert.equal(evaluateDailyRecast(ski, skiNegative), true);
const question = dailyPrompt(materials.get('y2-l35-g005'), 'apply', 1);
assert.equal(evaluateDailyDraft(question, '何か質問はありますか。').reveal, 'missing');
assert.equal(canDailyRecast(question, 'missing'), true);
assert.equal(evaluateDailyRecast(question, '何か質問はありませんか。'), true);
const suzuki = dailyPrompt(materials.get('y4-l5-g006'), 'apply');
const reversed = '鈴木さんはいい先生にならないと思います。';
const suzukiFeedback = evaluateDailyDraft(suzuki, reversed);
assert.equal(suzukiFeedback.reveal, 'mistake');
assert.match(suzuki.production.mistakes[suzukiFeedback.mistake].explanation, /「ならない」.*肯定的「なる」/u);
assert.equal(canDailyRecast(suzuki, 'mistake'), true);
assert.equal(evaluateDailyRecast(suzuki, reversed), false);
assert.equal(evaluateDailyRecast(suzuki, '鈴木さんはいい先生になるだろうと思います。'), true);

function schoolPrompt(id, ja) {
  const material = materials.get(id);
  const variant = material.applyExamples.findIndex(example => example.ja === ja);
  assert(variant >= 0, id);
  return dailyPrompt(material, 'apply', variant);
}
const yearFourTranslations = [...materials.values()].filter(material => material.year === 4 && material.applyExamples.length);
assert.deepEqual(new Set(yearFourTranslations.map(material => material.id)), new Set(Object.keys(yearFourReviewPoints)));
const exactReviewModels = new Set(Object.keys(yearFourExampleReviews));
let yearFourVariantCount = 0;
for (const material of yearFourTranslations) {
  for (const example of material.applyExamples) {
    const prompt = schoolPrompt(material.id, example.ja);
    exactReviewModels.delete(example.ja);
    yearFourVariantCount++;
    assert(prompt.criteria.length >= 2, material.id);
    assert(prompt.criteria.includes(yearFourReviewPoints[material.id]) ||
      example.ja in yearFourExampleReviews || prompt.production?.criteria, material.id);
    assert.equal(evaluateDailyDraft(prompt, example.ja).reveal, 'match', material.id);
    assert.equal(evaluateDailyDraft(prompt, 'おはようございます。').reveal, 'mistake', material.id);
    for (const feature of prompt.features || []) {
      assert(feature.pattern.test(example.ja.replace(/\s+/gu, '')), material.id);
    }
  }
}
assert.equal(yearFourVariantCount, 180);
assert.deepEqual([...exactReviewModels], []);

const readingTeacher = dailyPrompt(materials.get('y4-l9-g001'), 'apply');
for (const draft of ['です', 'ですか。', '先生は何を', '何をですか。']) {
  const result = evaluateDailyDraft(readingTeacher, draft);
  assert.equal(result.reveal, 'mistake', draft);
  assert.match(readingTeacher.production.mistakes[result.mistake].explanation, /未說出閱讀.*問題.*完整/u);
  assert.equal(dailyDiagnosticReason(readingTeacher, draft), 'action');
}
assert.equal(dailyDiagnosticReason(readingTeacher, '先生は何を拝読していますか。'), 'role');
assert.equal(dailyDiagnosticReason(readingTeacher, '先生、何を読んでいらっしゃいますか。'), 'meaning');
assert.equal(dailyDiagnosticReason(readingTeacher, ''), 'blank');
assert.equal(dailyDiagnosticReason(wondering, '昨日は雨が降ったかな。'), 'time');
assert.equal(dailyDiagnosticReason(wondering, '明日は雪が降るかな。'), 'action');
assert.equal(dailyDiagnosticReason(wondering, '明日、雨が降るのかな。'), undefined);
const humbleQuestion = '先生は何を拝読していますか。';
const wrongDirection = evaluateDailyDraft(readingTeacher, humbleQuestion);
assert.equal(wrongDirection.reveal, 'mistake');
assert.match(readingTeacher.production.mistakes[wrongDirection.mistake].explanation, /拝読.*自己.*老師.*お読み/u);
assert.equal(canDailyRecast(readingTeacher, wrongDirection.reveal), true);
assert.equal(evaluateDailyRecast(readingTeacher, humbleQuestion), false);
assert.equal(evaluateDailyRecast(readingTeacher, '先生は今何をお読みですか。'), true);
assert.match(readingTeacher.stretch.task, /你.*老師.*論文/u);
assert.equal(readingTeacher.stretch.ja, '先生の論文を拝読しました。');
const humbleStem = '先生は何をお読みしていますか。';
const wrongStem = evaluateDailyDraft(readingTeacher, humbleStem);
assert.equal(wrongStem.reveal, 'mistake');
assert.match(readingTeacher.production.mistakes[wrongStem.mistake].explanation, /謙讓形式「お読みする」.*「お読みです」.*「お読みになっています」/u);
assert.equal(evaluateDailyRecast(readingTeacher, humbleStem), false);
assert.deepEqual(readingTeacher.stretch.another.ja, ['先生はどなたをお待ちですか。', 'こちらで先生をお待ちしています。']);

for (const [id, model, wrong, explanation] of [
  ['y3-l49-g002', 'よく映画をご覧になりますか。', '先生はよく映画を拝見しますか。', /對方.*ご覧/u],
  ['y3-l50-g002', '私はミラーと申します。', '私はミラーとおっしゃいます。', /自己.*申します/u],
  ['y4-l5-g006', 'アジアの経済はこれからますます発展するだろう。', 'アジアの経済はこれからもっと発展しないでしょう。', /發展.*肯定/u],
  ['y4-l7-g001', 'この薬は一日２回飲まなくてはならない。', 'この薬は1日2回飲まなくてもいいです。', /必須.*兩次/u],
  ['y4-l7-g001', '作文は長くなくてもかまいません。', '作文は長くなくてはなりません。', /容許作文短/u],
  ['y4-l8-g002', '先生が来るまで、ここで待っていましょう。', '先生が来るまでに、ここで待っていましょう。', /期限.*持續/u],
  ['y4-l8-g002', '先生が来るまでに、掃除を終わらせた。', '先生が来るまで掃除を終わらせました。', /期限.*までに/u],
  ['y4-l10-g003', '調べた結果、原因が分かりました。', '調べた結果、原因がわかりませんでした。', /查明了原因/u],
]) {
  const prompt = schoolPrompt(id, model);
  const result = evaluateDailyDraft(prompt, wrong);
  assert.equal(result.reveal, 'mistake', id);
  assert.match(prompt.production.mistakes[result.mistake].explanation, explanation, id);
  assert.equal(evaluateDailyRecast(prompt, wrong), false, id);
  assert.equal(evaluateDailyRecast(prompt, model), true, id);
}
const novel = schoolPrompt('y4-l5-g001', 'イギリスの人気小説が日本語に翻訳されました。それが今年日本でベストセラーになりました。');
assert.match(novel.question, /第二句.*同一本小說/u);
assert.match(novel.criteria.join(' '), /指示詞.*同一本小說/u);
assert.equal(evaluateDailyRecast(novel, 'イギリスの人気小説が日本語に訳されました。その小説は今年日本でベストセラーになった。'), true);
assert.equal(evaluateDailyRecast(novel, 'イギリスの人気小説が日本語に訳されました。そが今年日本でベストセラーになった。'), false);
const changedIntonation = dailyPrompt(materials.get('y3-l1-v038'), 'produce', 1);
assert.match(changedIntonation.cue, /提問時句尾升高/u);
assert.notEqual(changedIntonation.cue, spelling.cue);
assert.match(changedIntonation.example.ja, /文末のイントネーション/u);
assert.equal(evaluateDailyDraft(changedIntonation, 'イントネーション').reveal, 'match');

const quotedBreak = schoolPrompt('y4-l6-g001', '田中さんは昨日何て言っていましたか。…今日は休むって言っていました。');
assert.match(quotedBreak.question, /昨天.*今天會休息/u);
assert.match(quotedBreak.semanticCheckpoint, /昨天.*說話.*今天.*休息/u);
for (const draft of ['今日は休まないって', '田中さんは昨日何て言っていましたか？…今日は休まないって言っていました。']) {
  const reversed = evaluateDailyDraft(quotedBreak, draft);
  assert.equal(reversed.reveal, 'mistake', draft);
  assert.match(quotedBreak.production.mistakes[reversed.mistake].explanation, /不休息.*肯定的「休む」/u);
  assert.equal(evaluateDailyRecast(quotedBreak, draft), false);
}
assert.equal(evaluateDailyRecast(quotedBreak, '今日は休むって。'), true);
assert.equal(evaluateDailyDraft(quotedBreak, '今日は休むと言っていました。').reveal, 'alternative');
const miller = schoolPrompt('y4-l7-g003', 'ミラーさんがあんなに歌がうまいなんて、知りませんでした。');
assert.match(miller.cue, /原來米勒.*之前真不知道/u);
assert.equal(miller.example.clarification.zh.original, '我還不知道米勒先生唱歌唱的那麼好。');
assert.match(miller.example.clarification.explanation, /なんて.*驚訝.*知りませんでした/u);
assert.match(miller.semanticCheckpoint, /意外.*唱得那麼好/u);
assert.equal(evaluateDailyDraft(miller, 'ミラーさんがあんなに歌が上手だとは知りませんでした。').reveal, 'self');
assert.equal(evaluateDailyDraft(miller, '').reveal, 'blank');
for (const draft of ['asdf', '？？', '123', 'ああああ']) {
  const rejected = evaluateDailyDraft(miller, draft);
  assert.equal(rejected.reveal, 'mistake', draft);
  assert.match(miller.production.mistakes[rejected.mistake].explanation, /未見對題意.*留空/u);
}
for (const id of ['y3-l3-v068', 'y4-l11-v038']) {
  const prompt = dailyPrompt(materials.get(id), 'produce');
  for (const variant of ['やはり', 'やっぱり']) assert.equal(evaluateDailyDraft(prompt, variant).reveal, 'match', id);
}
assert(matchesDailyAnswer('まいとし', dailyPrompt(materials.get('y2-l36-v015'), 'reading').answers));
assert(matchesDailyAnswer('まいねん', dailyPrompt(materials.get('y2-l36-v015'), 'reading').answers));
for (const [id, answer] of [
  ['y2-l21-v017', '本当'], ['y2-l21-v036', '本当に'], ['y1-l02-v031', 'お土産'],
  ['y1-l01-v031', 'どうぞよろしくお願いします'], ['y3-l48-v001', '下ろす']
]) assert(matchesDailyAnswer(answer, dailyPrompt(materials.get(id), 'produce').answers), id);
assert(!matchesDailyAnswer('本当', dailyPrompt(materials.get('y2-l21-v036'), 'produce').answers));
for (const [id, mode, accepted, rejected, spoken] of [
  ['y1-l17-v026', 'reading', ['にさんにち', '２、３にち'], ['ににち', 'さんにち'], 'にさんにち'],
  ['y1-l17-v026', 'produce', ['二、三日', 'にさんにち'], ['二日', '三日'], 'にさんにち'],
  ['y3-l1-v006', 'reading', ['ちちおや'], ['ははおや', 'ちちおや＊ははおや'], 'ちちおや'],
  ['y3-l1-v041', 'reading', ['こうりゅう'], ['こうりゅうパーティー'], 'こうりゅう'],
  ['y2-l34-v041', 'produce', ['四分の一', '４分の１', 'よんぶんのいち'], ['三分の一', '１/４'], 'よんぶんのいち'],
  ['y1-l11-v014', 'reading', ['とお'], ['じゅう', 'とう', 'とおつ'], 'とお'],
  ['y2-l37-v057', 'produce', ['一匹もいません'], ['一人もいません'], 'いっぴきもいません']
]) {
  const prompt = dailyPrompt(materials.get(id), mode);
  assert.equal(prompt.audio, spoken, id);
  for (const answer of accepted) assert(matchesDailyAnswer(answer, prompt.answers), `${id}: ${answer}`);
  for (const answer of rejected) assert(!matchesDailyAnswer(answer, prompt.answers), `${id}: ${answer}`);
}
assert.equal(dailyPrompt(materials.get('y3-l1-v006'), 'reading').cue, '父親');
assert(dailyPrompt(materials.get('y3-l1-v006'), 'reading').mistakes.some(({ answers }) => matchesDailyAnswer('ははおや', answers)));
assert.match(materials.get('y3-l1-v006').explanation, /母親（ははおや）/u);
assert.equal(dailyPrompt(materials.get('y3-l1-v041'), 'reading').cue, '交流');
assert(dailyPrompt(materials.get('y3-l1-v041'), 'reading').mistakes.some(({ answers }) => matchesDailyAnswer('こうりゅうパーティー', answers)));
assert.match(materials.get('y3-l1-v041').explanation, /交流パーティー（こうりゅうパーティー）/u);
assert.equal(materials.get('y1-l14-v004').example.zh, '外面很冷，所以我會進咖啡店。');
assert.match(materials.get('y1-l14-v004').explanation, /第 I 類動詞/u);

for (const [id, examples] of counterReadings) {
  const material = materials.get(id);
  assert(dailyModes(material).includes('reading'), id);
  assert.equal(dailyVariantCount(material, 'reading'), examples.length, id);
  assert.equal(new Set(examples.map(([, zh]) => zh)).size, examples.length, `${id}: each quantity has its own gloss`);
  for (const [index, [cue, zh, ...answers]] of examples.entries()) {
    const prompt = dailyPrompt(material, 'reading', index);
    assert.equal(prompt.cue, cue, id);
    assert.equal(prompt.context, zh, id);
    assert.equal(prompt.audio, answers[0], id);
    assert.deepEqual(prompt.answers, answers, id);
    assert.equal(prompt.referenceType, 'reading', id);
    assert.equal(prompt.example, undefined, `${id}: feedback cannot fall back to a different quantity`);
    assert.doesNotMatch(prompt.cue + prompt.audio, /[-－~～]/u, id);
  }
}
for (const [id, variant, cue, meaning, answer] of [
  ['y2-l40-v037', 2, '六杯', '六杯', 'ろっぱい'],
  ['y3-l48-v019', 1, '三パーセント', '百分之三', 'さんぱーせんと'],
  ['y3-l49-v019', 1, '三年二組', '三年級二班', 'さんねんにくみ'],
  ['y3-l45-v011', 0, '110番', '日本警方的緊急通報號碼 110', 'ひゃくとおばん'],
  ['y3-l45-v012', 0, '119番', '日本消防及救護的緊急通報號碼 119', 'ひゃくじゅうきゅうばん']
]) {
  const prompt = dailyPrompt(materials.get(id), 'reading', variant);
  assert.equal(prompt.cue, cue);
  assert.equal(prompt.context, meaning);
  assert.equal(prompt.audio, answer);
}
for (const [id, readings] of [
  ['y2-l40-v036', ['いっぽん', 'さんぼん', 'ろっぽん']],
  ['y2-l40-v037', ['いっぱい', 'さんばい', 'ろっぱい']]
]) {
  const material = materials.get(id);
  for (const [index, reading] of readings.entries()) {
    assert(matchesDailyAnswer(reading, dailyPrompt(material, 'reading', index).answers), id);
  }
}

for (const id of Object.keys(gaps)) assert(materials.get(id)?.gap, `gap no longer matches the school record: ${id}`);
for (const [id, examples] of Object.entries(targetedSchoolExamples)) {
  for (const ja of examples) assert(materials.get(id)?.applyExamples.some(example => example.ja === ja && example.target), `${id}: ${ja}`);
}
for (const [id, entry] of [...Object.entries(grammarModels), ...Object.entries(vocabularyExamples)]) {
  assert(materials.get(id)?.examples.some(example => example.ja === entry[0] && example.editorial), id);
}
assert.equal(Object.keys(vocabularyFrameExamples).length, 100);
for (const [id, [ja, zh]] of Object.entries(vocabularyFrameExamples)) {
  const material = materials.get(id);
  assert(material?.frame, `complete sentence belongs to an open expression: ${id}`);
  const prompt = dailyPrompt(material, 'produce');
  assert.equal(prompt.referenceType, 'example', id);
  assert.equal(prompt.answer, ja, id);
  assert.equal(prompt.example.zh, zh, id);
  assert.equal(prompt.example.sourceLabel, 'AI 補充說明', id);
  assert.equal(prompt.example.source, undefined, id);
}
const yearFourAdditions = new Map();
for (const [id, [ja, zh]] of Object.entries(yearFourVocabularyExamples)) {
  const material = materials.get(id);
  assert.equal(material?.year, 4, id);
  assert.equal(material.type, 'vocabulary', id);
  assert.equal(material.example?.ja, ja, `the added context is surfaced: ${id}`);
  assert.equal(material.example.zh, zh, id);
  assert.equal(material.example.sourceLabel, 'AI 補充說明', id);
  assert.equal(material.example.source, undefined, id);
  yearFourAdditions.set(material.lesson, (yearFourAdditions.get(material.lesson) || 0) + 1);
}
for (const lesson of [5, 6, 7, 8, 9, 10, 11, 12]) {
  assert(yearFourAdditions.get(lesson) >= 14, `Year 4 Lesson ${lesson} has a balanced collection of new examples`);
}
for (const [id, collocation, gloss] of [
  ['y4-l5-v011', '電話が切れて', '斷線'],
  ['y4-l6-v041', '携帯電話を買い換え', '換了一部新手機'],
  ['y4-l7-v039', '二次会は遠慮して', '不去了'],
  ['y4-l8-v046', '食文化に関心を持つ', '飲食文化有興趣'],
  ['y4-l8-v066', 'ダメージを受け', '損毀'],
  ['y4-l9-v073', 'レベルに関係なく', '無論'],
  ['y4-l10-v011', 'めったにありません', '很少'],
  ['y4-l11-v044', '船に酔い', '暈船'],
  ['y4-l12-v047', 'おいでいただき', '撥冗']
]) {
  const { example } = dailyPrompt(materials.get(id), 'meaning');
  assert(example.ja.includes(collocation) && example.zh.includes(gloss), id);
}
for (const material of materials.values()) {
  assert(material.transfer, material.id);
  assert.equal(new Set(dailyModes(material)).size, dailyModes(material).length, material.id);
  if (material.frame) {
    assert(dailyModes(material).includes('produce'), `complete sentence is available: ${material.id}`);
    assert.equal(dailyModes(material).includes('reading'), Boolean(material.counters), `only fixed quantities can have exact readings: ${material.id}`);
    assert.deepEqual(material.spellings, [], material.id);
    for (const mode of material.counters ? ['produce'] : ['produce', 'reading']) {
      const prompt = dailyPrompt(material, mode);
      assert.match(prompt.question, /一句完整的日文/u, material.id);
      assert.equal(prompt.answerModel, true, material.id);
      assert.equal(prompt.answers, undefined, material.id);
      assert.equal(prompt.referenceType, 'example', material.id);
      assert.equal(prompt.answer, prompt.example.ja, material.id);
      assert.doesNotMatch(prompt.answer.normalize('NFKC'), openSlot, material.id);
      assert.equal(prompt.audio, prompt.answer, material.id);
    }
  }
  for (const mode of dailyModes(material)) for (let variant = 0; variant < dailyVariantCount(material, mode); variant++) {
    const prompt = dailyPrompt(material, mode, variant);
    assert(prompt.cue && prompt.answer, material.id);
    assert.notEqual(normalizeTyped(prompt.cue), normalizeTyped(prompt.answer), material.id);
    if (material.type === 'vocabulary' && prompt.audio) {
      assert.doesNotMatch(prompt.audio.normalize('NFKC'), /[\[\]()*／/〔〕~〜]/u, `${material.id}: speech contains annotation`);
    }
    for (const answer of prompt.answers || []) {
      if (material.type === 'vocabulary') {
        assert.doesNotMatch(answer.normalize('NFKC'), openSlot, material.id);
        assert.doesNotMatch(answer.normalize('NFKC'), /[\[\]()*／/〔〕]/u, `${material.id}: answer contains annotation`);
      }
      for (const field of ['cue', 'context', 'hint', 'question']) {
        assert(!normalizeTyped(prompt[field]).includes(normalizeTyped(answer)), `${material.id}: ${field} gives away ${answer}`);
      }
      assert(matchesDailyAnswer(answer, prompt.answers), material.id);
    }
    if (mode === 'apply') {
      assert.equal(prompt.cue, prompt.example.zh);
      assert.equal(prompt.answer, prompt.example.ja);
      assert.equal(prompt.answerModel, true);
      assert.equal(prompt.answers, undefined);
      assert(prompt.criteria.length >= 2, material.id);
      assert.equal(prompt.context, undefined, material.id);
      assert.equal(Boolean(prompt.form), Boolean(prompt.example.target), material.id);
      assert.equal(Boolean(prompt.lessonTopic), !prompt.example.target, material.id);
      if (prompt.example.target) {
        assert.equal(prompt.label, '文法回想', material.id);
        assert(!prompt.question.includes(prompt.form), material.id);
        assert.equal(evaluateDailyDraft(prompt, prompt.answer).reveal, 'match', material.id);
      }
      else {
        assert.equal(prompt.label, '日文回譯', material.id);
        assert.doesNotMatch(prompt.question + prompt.hint, /句型/u, material.id);
      }
    }
  }
  for (const example of material.examples) {
    assert.doesNotMatch(example.ja + example.zh, /食事ながら|研究室媽|ゲームー|階段の前に1週間から|春らしい色のバック|今日のテストは「難しい」とか「問題が多すぎる」とか|遊游泳/u, material.id);
    if (example.editorial) {
      assert.equal(example.sourceLabel, 'AI 補充說明', material.id);
      assert.equal(example.source, undefined, material.id);
      continue;
    }
    const route = parseCourseRoute(example.source);
    if (route.module === 'reading') {
      assert.equal(route.mode, 'extension', material.id);
      assert(!isIntermediateReaderRoute(route), 'extension routes never invoke the school reader');
      const reading = readingDisplay(groups[catalogByKey.get(route.key).reading]);
      const index = Number(route.itemId.replace(/^paragraph/u, '')) - 1;
      assert.equal(example.sourceLabel, `App 原創延伸閱讀 · ${reading.title} · 第 ${index + 1} 段`, material.id);
      assert.equal(example.ja, reading.paragraphs[index].ja.trim(), material.id);
      assert.equal(example.zh, reading.paragraphs[index].zh.trim(), material.id);
      assert.deepEqual(example.clarification, reading.correction?.index === index ? reading.correction : undefined, material.id);
    } else {
      const source = sourceById.get(route.itemId);
      assert.equal(route.key, lessonKey(source));
      const pair = schoolExamples(source).find(pair => pair.ja === example.ja && pair.zh === example.zh);
      assert.ok(pair, material.id);
      assert.deepEqual(example.clarification, pair.clarification, material.id);
      assert.equal(example.sourceLabel, pair.clarification ? sourceClarificationLabel : '學校教材例句', material.id);
    }
  }
}

const neutralCases = [
  ['y1-l04-g003', 'あした休みます'],
  ['y1-l07-g003', '会社へ電話をかけます'],
  ['y1-l07-g004', '日本人の友達からもらいました'],
  ['y1-l07-g004', 'ワンさんから中国語を習います'],
  ['y1-l07-g004', '銀行からお金を借りました'],
  ['y1-l16-g005', 'このホテルは安いですが'],
  ['y1-l19-g002', '去年北海道で馬に乗りました'],
  ['y2-l27-g003', 'ピカソの絵が見られます'],
  ['y2-l27-g003', '天気予報が聞けます'],
  ['y2-l32-g001', '牧場へ行ったらいいですよ'],
  ['y2-l33-g002', '起きなさい'],
  ['y2-l33-g002', '勉強しなさい'],
  ['y3-l42-g001', '自分の店が持てるように'],
  ['y3-l42-g001', '日本語が上手になるように'],
  ['y3-l45-g002', '狭いですが'],
  ['y3-l45-g002', 'デパートへ行きましたが'],
  ['y3-l45-g002', '雨が降っても'],
  ['y3-l2-g001', '薬を飲むと'],
  ['y3-l2-g001', '家に帰ると'],
  ['y4-l5-g008', '待っていてくれますか'],
  ['y4-l12-g007', '資料が届いたようです']
];
for (const [id, comparison] of neutralCases) {
  const material = materials.get(id);
  const index = material.applyExamples.findIndex(example => example.ja.includes(comparison));
  assert(index >= 0, `comparison remains reviewable: ${id} ${comparison}`);
  assert.equal(dailyPrompt(material, 'apply', index).lessonTopic, material.term);
  assert.equal(dailyPrompt(material, 'apply', 0).form, material.term, `verified form comes first: ${id}`);
}
const exchange = materials.get('y1-l19-g002');
const exchangeIndex = exchange.applyExamples.findIndex(example => example.ja.includes('富士山に登った'));
assert.match(dailyPrompt(exchange, 'apply', exchangeIndex).question, /這段對話/u);
assert.match(dailyPrompt(materials.get('y4-l12-g007'), 'apply', 0).question, /這段內容/u);
assert.match(dailyPrompt(materials.get('y3-l3-g002'), 'gap').explanation, /辭書形／ない形/u);
assert.match(dailyPrompt(materials.get('y1-l17-g002'), 'gap').hint, /再加「で」/u);
const trainInstructions = materials.get('y4-l5-g008');
assert.match(trainInstructions.transfer, /哪一道門會打開.*上車/u);
assert.doesNotMatch(dailyPrompt(trainInstructions, 'apply').hint, /原因|理由/u);
assert.match(materials.get('y2-l39-v004').transfer, /故事.*動物/u);
assert.match(materials.get('y3-l47-v001').transfer, /昨天.*風/u);
assert.match(materials.get('y3-l49-v006').transfer, /客人.*敬語/u);
assert.match(materials.get('y4-l12-v020').transfer, /鬧鐘響了/u);
assert.match(dailyPrompt(materials.get('y4-l11-v049'), 'produce').answer, /博物館へ行くっていうのはどうですか/u);
assert.match(dailyPrompt(materials.get('y4-l11-v031'), 'produce').answer, /つながる/u, 'a supplied headword stays gradeable when the kanji field is only a collocation');
const postOffice = materials.get('y1-l11-v057');
const postOfficeProduction = dailyPrompt(postOffice, 'produce');
assert.equal(postOfficeProduction.cue, '我去一下郵局。');
assert.equal(postOfficeProduction.answer, 'ちょっと郵便局まで。');
assert.match(postOffice.transfer, /ちょっと～まで/u);
const postOfficeReading = dailyPrompt(postOffice, 'reading');
assert.equal(postOfficeReading.cue, 'ちょっと郵便局まで。');
for (const prompt of [postOfficeProduction, postOfficeReading]) {
  assert.equal(prompt.audio, 'ちょっとゆうびんきょくまで');
  assert(matchesDailyAnswer('ちょっとゆうびんきょくまで', prompt.answers));
  assert(!matchesDailyAnswer('ちょっとまで', prompt.answers));
}
assert(matchesDailyAnswer('ちょっと郵便局まで。', postOfficeProduction.answers));
assert(!matchesDailyAnswer('ちょっと郵便局まで。', postOfficeReading.answers));
assert(matchesDailyAnswer('じゃ、また明日', dailyPrompt(materials.get('y1-l06-v051'), 'produce').answers));
assert(!matchesDailyAnswer('じゃ、また', dailyPrompt(materials.get('y1-l06-v051'), 'produce').answers));
for (const [id, forms, speech] of [
  ['y1-l02-v046', ['ありがとう', 'どうもありがとう', 'ありがとうございます', 'どうもありがとうございます'], 'どうもありがとうございます'],
  ['y1-l02-v047', ['こちらこそよろしく', 'こちらこそ、どうぞよろしくお願いします'], 'こちらこそ、どうぞよろしくおねがいします'],
  ['y1-l05-v060', ['ありがとうございました', 'どうもありがとうございました'], 'どうもありがとうございました'],
  ['y4-l9-v075', ['年寄り', 'お年寄り'], 'おとしより']
]) {
  const prompt = dailyPrompt(materials.get(id), 'produce');
  assert.equal(prompt.audio, speech, id);
  for (const form of forms) assert(matchesDailyAnswer(form, prompt.answers), `${id}: ${form}`);
}
assert(!matchesDailyAnswer('おお年寄り', dailyPrompt(materials.get('y4-l9-v075'), 'produce').answers));
const flightNumber = dailyPrompt(materials.get('y2-l40-v033'), 'produce');
assert.equal(flightNumber.answerModel, true);
assert.equal(flightNumber.answers, undefined);
assert.match(flightNumber.audio, /第２便/u);
assert.match(dailyPrompt(materials.get('y4-l12-v028'), 'produce').example.zh, /深夜.*噪音/u);
assert.match(dailyPrompt(materials.get('y4-l11-v034'), 'produce').example.zh, /至少三百人/u);
assert.match(dailyPrompt(materials.get('y4-l11-v011'), 'produce').example.ja, /一人一人のプレゼントに/u);
assert.equal([...materials.values()].filter(material => material.frame).length, 174, 'review covers suffixes, counters and sentence frames');
const pendingFrame = { ...materials.get('y1-l08-v048'), examples: [], example: undefined };
assert.equal(dailyPrompt(pendingFrame, 'produce').referenceType, 'pattern');
assert.equal(dailyPrompt(pendingFrame, 'produce').audio, '', 'an unfilled pattern in future data must never be spoken literally');

for (const [id, transfer] of [
  ['y4-l12-v027', /動詞.*列車.*巴士/u], ['y4-l11-v034', /持續到現在.*截至目前/u], ['y4-l11-v038', /還是決定搭車.*口語/u]
]) {
  const material = materials.get(id);
  assert.equal(dailyPrompt(material, 'produce').context, undefined, id);
  assert.doesNotMatch(material.explanation, /名詞 Ⅱ 自|接続詞/u, id);
  assert.match(material.transfer, transfer, id);
}
assert.match(dailyPrompt(materials.get('y2-l21-v017'), 'produce').context, /名詞形式/u);
assert.match(dailyPrompt(materials.get('y2-l21-v036'), 'produce').context, /副詞/u);

for (const id of ['y1-l06-v025', 'y1-l06-v026']) {
  const { answers } = dailyPrompt(materials.get(id), 'produce');
  for (const valid of ['牛乳', 'ぎゅうにゅう', 'ミルク', ' ﾐﾙｸ　']) assert(matchesDailyAnswer(valid, answers));
  assert(!matchesDailyAnswer('豆乳', answers));
}
for (const [id, alternative] of [['y1-l03-v013', 'トイレ'], ['y1-l11-v025', 'こうくうびん']]) {
  assert(matchesDailyAnswer(alternative, dailyPrompt(materials.get(id), 'produce').answers), id);
}

// Deliberately misleading sources prove that neither the Japanese spelling
// nor the Chinese translation alone can select a context.
const lesson = { schoolYear: 1, book: '初級 I', lesson: 1 };
const key = lessonKey(lesson);
const fakeLesson = { ...lesson, key, reading: 'reading' };
const vocabulary = [
  { id: 'bento', kanji: '弁当', kana: 'べんとう', meaningZh: '便當' },
  { id: 'compound', kanji: '大学', kana: 'だいがく', meaningZh: '大學' },
  { id: 'future', kanji: '明日', kana: 'あす', meaningZh: '明天' },
  { id: 'tomorrow', kanji: '明日', kana: 'あした', meaningZh: '明天' }
].map(item => ({ ...item, ...lesson, source: { type: 'school_pdf' }, type: 'vocabulary' }));
const reading = {
  key, title: '語例', paragraphs: [
    { ja: '弁当を食べましょう。', zh: '一起吃午飯吧。' },
    { ja: '教科書を買いました。', zh: '我買了便當。' },
    { ja: '大学院へ行きます。', zh: '我去大學。' },
    { ja: '明日は晴れです。', zh: '明天晴朗。' },
    { ja: '明日は休みです。', zh: '明天休息。', tokens: [{ text: '明日', reading: 'あした' }, 'は休みです。'] },
    { ja: '駅で弁当を買った。', zh: '我在車站買了便當。' }
  ]
};
const contexts = vocabularyContexts([fakeLesson], vocabulary, new Map(), () => reading);
assert.deepEqual([...contexts.keys()].sort(), ['bento', 'tomorrow']);
assert.equal(contexts.get('bento')[0].source, `#/lesson/${key}/reading?item=paragraph6&mode=extension`);
assert.equal(contexts.get('tomorrow')[0].source, `#/lesson/${key}/reading?item=paragraph5&mode=extension`);
assert.equal(schoolExamples({
  ...lesson, type: 'grammar', id: 'bad', examples: [
    { ja: '× 映画を見ます。', zh: '我看電影。' },
    { ja: '東京へ行きます。／X 東京を行きます。', zh: '我去東京。' },
    { ja: '先生にお会いしました。', zh: '原文未提供中文翻譯。' }
  ]
}).length, 0);

for (const year of [1, 2, 3, 4]) {
  const yearMaterials = [...materials.values()].filter(material => material.year === year);
  const vocabulary = yearMaterials.filter(material => material.type === 'vocabulary');
  const grammar = yearMaterials.filter(material => material.type === 'grammar');
  const contexts = vocabulary.filter(material => material.example).length;
  const readingContexts = vocabulary.filter(material => material.examples.some(example => example.sourceLabel.startsWith('App'))).length;
  const multipleGrammarCues = grammar.filter(material => dailyVariantCount(material, 'apply') > 1).length;
  assert(contexts >= 20 && readingContexts >= 10 && multipleGrammarCues > grammar.length / 2, `Year ${year}`);
  assert(grammar.every(material => dailyModes(material).includes('apply')), `Year ${year} application coverage`);
  console.log(`Year ${year}: ${contexts}/${vocabulary.length} vocab items with context, ${readingContexts} from App reading, ${grammar.length} application items (${multipleGrammarCues} with multiple cues), ${grammar.filter(item => item.gap).length} verified fills.`);
}
