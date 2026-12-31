import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildCatalog } from '../src/course-catalog.mjs';
import { grammarIndex, searchGrammar } from '../src/grammar-lookup.mjs';
import { buildQuestionBank } from '../src/remedial.mjs';
import {
  clarifiedSourceExample, questionExplanationText, questionOptionText, questionPromptText, sourceClarificationLabel,
  sourceCategory, sourceCategoryClarification, sourceEditorialNotes, sourceExampleClarification, sourcePattern,
  sourceMeaning, sourcePronunciation, sourceReading, sourceSpelling, sourceSpellingClarification, visibleSourceNotes
} from '../src/source-clarifications.mjs';
import { createDiscoveryIndex, searchDiscovery } from '../src/discover-search.mjs';
import { studyDetailsHtml, studyExampleHtml, studySearchText } from '../src/study-content.mjs';

const {manifest, groups} = JSON.parse(await readFile(new URL('../data/course-boot.json', import.meta.url), 'utf8'));
const records = manifest.lessons.flatMap(lesson => ['vocabulary', 'grammar', 'reference'].flatMap(type =>
  (groups[lesson[type]] || []).map(item => ({...item, type}))));
const items = new Map(records.map(item => [item.id, item]));
const snapshot = JSON.stringify(records);
const examples = node => [
  ...(node.examples || []), ...(node.subpatterns || []).flatMap(examples), ...(node.children || []).flatMap(examples)
];

const corrections = [
  ['y3-l49-g002', /研究室媽/, /研究室嗎/],
  ['y4-l6-g003', /ゲームー/, /コンピューターゲームばかり/],
  ['y4-l6-g004', /我想瘦下來。怎麼辦才好呢？…可以每天游泳、慢跑之類的。/, /學生覺得今天的測驗/],
  ['y4-l6-g007', /ゲームー/, /コンピューターゲームを楽しむ/],
  ['y4-l10-g005', /1週間から/, /1週間前から/],
  ['y4-l11-g004', /春らしい色のバック/, /春らしい色のバッグ/],
  ['y4-l12-g008', /食事ながら/, /食事をしながら/],
  ['y4-l12-g008', /這條街/, /這個城鎮/]
];
for (const [id, original, corrected] of corrections) {
  const item = items.get(id);
  const raw = examples(item).find(example => original.test(example.ja + example.zh)
    && corrected.test(Object.values(clarifiedSourceExample(item, example)).join('')));
  assert.ok(sourceExampleClarification(item, raw), id);
  assert.match(studyDetailsHtml(item, {inline:true}), corrected, id);
  assert.match(studySearchText(item), original, id);
  assert.match(studySearchText(item), corrected, id);
  const markup = studyExampleHtml(item, raw);
  assert.equal(markup.split(sourceClarificationLabel).length, 2, id);
  assert.match(markup.slice(0, markup.indexOf('<details')), corrected, id);
  assert.match(markup.slice(markup.indexOf('<details')), original, id);
  const hidden = studyExampleHtml(item, raw, {hideZh:true});
  assert.doesNotMatch(hidden, /游泳|慢跑|測驗|能喝|比較常喝|研究室嗎|研究室媽/);
}

const crossReference = items.get('y4-l11-g005');
assert.match(studyDetailsHtml(crossReference), /春らしい色のバッグ/);
assert.match(studyDetailsHtml(crossReference), /春らしい色のバック/);
const index = grammarIndex(records.filter(item => item.type === 'grammar'));
for (const [id, corrected] of [
  ['y4-l10-g005', 'はずがない／はずはない'],
  ['y4-l12-g008', 'どちらかといえば、～ほうだ']
]) {
  const item = items.get(id);
  assert.equal(sourcePattern(item), corrected);
  assert.equal(searchGrammar(index, corrected)[0].item.id, id);
  assert.ok(studyDetailsHtml(item).includes(item.pattern));
}
assert.ok(searchGrammar(index, '測驗「很難」').some(row => row.item.id === 'y4-l6-g004'));
const missedTrain = items.get('y4-l12-v027');
assert.equal(sourceCategory(missedTrain), '動詞Ⅱ・自動詞');
assert.equal(sourceCategoryClarification(missedTrain).original, '名詞 Ⅱ 自');
assert.equal(visibleSourceNotes(missedTrain), undefined);
assert.deepEqual(sourceEditorialNotes(missedTrain), [missedTrain.notes]);
assert.match(studyDetailsHtml(missedTrain), /學校教材原文<\/summary>\s*<p>名詞 Ⅱ 自<\/p>/);
assert.match(studySearchText(missedTrain), /動詞Ⅱ・自動詞/);
const preference = items.get('y4-l12-g008');
assert.equal(visibleSourceNotes(preference), undefined);
assert.deepEqual(sourceEditorialNotes(preference), preference.notes);
const preferenceDetails = studyDetailsHtml(preference, {inline:true});
assert.match(preferenceDetails, /查看來源校訂紀錄<\/summary>\s*<ul>.*App 的 pattern/);
assert.doesNotMatch(studySearchText(preference), /App 的 pattern|不要自行改寫/);
const work = items.get('y1-l08-v009');
assert.equal(sourceSpelling(work), '[お]仕事');
assert.match(studySearchText(work), /\[お\]仕事/);
assert.match(studyDetailsHtml(work), /學校教材原文/);
assert.match(studyDetailsHtml(work), /\[お」仕事/);
const vocabularyCorrections = [
  ['y1-l02-v046', '[どうも]ありがとう[ございます]。', '[どうも]ありがとう[ございます]。', 'どうもありがとうございます。'],
  ['y1-l02-v047', 'こちらこそ[どうぞ]よろしく[お願いします]。', 'こちらこそ[どうぞ]よろしく[おねがいします]。', 'こちらこそ、どうぞよろしくおねがいします。'],
  ['y1-l05-v060', '[どうも]ありがとうございました。', '[どうも]ありがとうございました。', 'どうもありがとうございました。'],
  ['y1-l06-v051', 'じゃ、またあした。', 'じゃ、またあした。', 'じゃ、またあした。'],
  ['y1-l11-v057', 'ちょっと郵便局まで。', 'ちょっとゆうびんきょくまで。', 'ちょっとゆうびんきょくまで。'],
  ['y2-l40-v033', '～便', '～びん', 'だいにびん'],
  ['y4-l9-v075', '［お］年寄り', '［お］としより', 'おとしより'],
  ['y4-l11-v031', 'つながる［電話が～］', 'つながる［でんわが～］', 'でんわがつながる'],
  ['y4-l11-v065', 'かける［費用を～］', 'かける［ひようを～］', 'ひようをかける'],
  ['y4-l12-v025', 'かける［迷惑を～］', 'かける［めいわくを～］', 'めいわくをかける']
];
const vocabularyDiscovery = createDiscoveryIndex([], vocabularyCorrections.map(([id]) => items.get(id)));
for (const [id, written, reading, speech] of vocabularyCorrections) {
  const item = items.get(id);
  const clarification = sourceSpellingClarification(item);
  const field = clarification.field || 'kanji';
  assert.equal(clarification.original, item[field], id);
  assert.equal(sourceSpellingClarification({ ...item, [field]: '別の原文' }), undefined, id);
  assert.equal(sourceSpelling(item), written, id);
  assert.equal(sourceReading(item), reading, id);
  assert.equal(sourcePronunciation(item), speech, id);
  assert.ok(studyDetailsHtml(item).includes(item[field]), id);
  assert.ok(studySearchText(item).includes(reading), id);
  assert.equal(searchDiscovery(vocabularyDiscovery, written, 'vocabulary').results.find(row => row.id === id)?.title, written, id);
}
const seems = items.get('y4-l12-g007');
const seemsHtml = studyDetailsHtml(seems);
assert.match(seemsHtml, /#\/lesson\/y3-beginner-2-l47\/grammar\?item=y3-l47-g002/);
assert.match(seemsHtml, /學校教材原文<\/summary>\s*<p>.*『みんなの日本語中級 I』第47課/);

const bank = buildQuestionBank(buildCatalog(manifest, records), records);
const postOffice = items.get('y1-l11-v057');
assert.equal(sourceMeaning(postOffice), '我去一下郵局。');
assert.match(studySearchText(postOffice), /我去一下郵局。/);
assert.match(studyDetailsHtml(postOffice), /學校教材原文<\/summary>[\s\S]*<p>我去一下\(郵局\)。<\/p>/);
const postalQuestion = bank.find(item => item.id === 'original-v1-y1-l11-v057');
const postalOption = postalQuestion.options.find(option => option.id === postalQuestion.answerId);
assert.equal(postalOption.text, '我去一下(郵局)。');
assert.equal(questionOptionText(postalQuestion, postalOption), '我去一下郵局。');
assert.match(questionExplanationText(postalQuestion), /我去一下郵局。/);
assert.equal(clarifiedSourceExample(postalQuestion.exampleSourceId, postalQuestion.example).zh, '我去一下郵局。');
const quizSnapshot = JSON.stringify(bank);
const question = bank.find(q => q.id === 'original-example-v1-y4-l6-g004-22');
assert.equal(question.answerId, 'o0');
const option = question.options.find(option => option.id === 'o0');
assert.equal(option.text, '我想瘦下來。怎麼辦才好呢？…可以每天游泳、慢跑之類的。');
assert.match(questionOptionText(question, option), /今天的測驗/);
assert.equal(questionOptionText({...question, lessonKey:'y4-intermediate-1-l05'}, option), option.text);
for (const q of bank) {
  const normalize = text => text.normalize('NFKC').trim().replace(/\s+/gu, ' ');
  const displayed = q.options.map(option => normalize(questionOptionText(q, option)));
  assert.equal(new Set(displayed).size, q.options.length, q.id);
  assert.doesNotMatch(questionPromptText(q), /ゲームー|食事ながら|どちらかというば|はずが\/はない|1週間から|春らしい色のバック|\[お」仕事/, q.id);
}
assert.equal(JSON.stringify(bank), quizSnapshot);
assert.equal(JSON.stringify(records), snapshot);
console.log('Source clarification render, search, hidden translations and stable answer options passed.');
