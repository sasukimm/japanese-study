import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createDiscoveryIndex, indexDiscoveryContext, matchingTrails, normalizeDiscovery, searchDiscovery } from '../src/discover-search.mjs';
import { contrastTrailById, contrastTrails, contrastTransfer, trailSources, trailUrl, trailYears } from '../src/discover-trails.mjs';
import { contrastSummaryCues } from '../src/discover-summary.mjs';
import { contrastScope, createContrastReview } from '../src/discover-review.mjs';

const boot = JSON.parse(await readFile(new URL('../data/course-boot.json', import.meta.url)));
const lessons = boot.manifest.lessons;
const items = lessons.flatMap(lesson => ['vocabulary', 'grammar'].flatMap(type =>
  boot.groups[lesson[type]].map(item => ({ ...item, type }))));
const references = lessons.flatMap(lesson => boot.groups[lesson.reference] || []);
const index = createDiscoveryIndex(lessons, items, references);

assert.equal(index.filter(row => row.kind === 'lesson').length, 62);
assert.equal(index.filter(row => row.kind === 'reference').length, references.length);
assert.equal(index.filter(row => row.kind === 'vocabulary' || row.kind === 'grammar').length, items.length);
assert.ok(index.filter(row => row.kind === 'lesson').every(row => row.reading && row.title));
assert.equal(normalizeDiscovery('　～ タラ？！'), normalizeDiscovery('たら'));
assert.equal(normalizeDiscovery('謙譲語'), normalizeDiscovery('謙讓語'));

const find = (query, kind) => searchDiscovery(index, query, kind).results;
assert.equal(find('チズ', 'lesson')[0].id, 'y4-intermediate-1-l05');
assert.equal(find('きんかくじ', 'lesson')[0].id, 'y2-beginner-2-l37');
assert.equal(find('外来語', 'lesson')[0].id, 'y3-intermediate-1-l02');
assert.equal(find('はじめまして', 'lesson')[0].id, 'y1-beginner-1-l01');
assert.equal(find('ぼーなすはなににつかいますか', 'lesson')[0].id, 'y3-beginner-2-l42');
assert.equal(find('中級 I 第 1 課', 'lesson')[0].id, 'y3-intermediate-1-l01');
assert.ok(find('地図', 'vocabulary').some(result => result.id === 'y1-l14-v027'));
assert.equal(find('聽說', 'grammar')[0].id, 'y3-l47-g001');
assert.ok(find('たら').slice(0, 8).some(result => result.id === 'y4-l11-g002'));
for (const [term, id] of [['うけみ', 'y2-l37-g001'], ['けいご', 'y3-l49-g001'],
  ['そんけいご', 'y3-l49-g002'], ['けんじょうご', 'y3-l50-g001'], ['じどうし', 'y2-l29-g001']]) {
  assert.ok(find(term, 'grammar').some(result => result.id === id), term);
}
for (const [term, id] of [['食べる', 'y1-l06-v001'], ['食べられなかった', 'y1-l06-v001'],
  ['開けておいた', 'y1-l14-v008']]) {
  assert.ok(find(term, 'vocabulary').some(result => result.id === id), term);
}
for (const [id, forms] of [
  ['y1-l06-v001', ['食べました', 'たべませんでした', '食べた', '食べない', '食べなかった',
    '食べたい', 'たべたいです', '食べたくない', '食べたくありません', 'たべたかった', 'たべたくありませんでした']],
  ['y1-l05-v001', ['行きました', '行った', 'いっていました', '行ってしまった', 'いってしまわなかった',
    '行ってしまいませんでした', '行っちゃった', 'いっちゃいませんでした']],
  ['y1-l06-v002', ['飲んでしまいました', 'のんじゃった', '飲んじゃわない', 'のんじゃわなかった']],
  ['y1-l06-v010', ['したかった', 'しちゃった']],
  ['y1-l14-v018', ['見せてもらった', 'みせてもらいました', '見せてもらえなかった', '見せていただきました', '見せてもらえますか']],
  ['y1-l06-v006', ['読んでもらう', 'よんでもらいませんでした', '読んでいただけた']],
  ['y1-l06-v007', ['書きませんでした', '書いている', 'かいていませんでした']],
  ['y1-l05-v003', ['来なかった', 'こなかった', 'きました']],
  ['y3-l1-v027', ['聞き取りませんでした', 'ききとった']],
  ['y4-l9-v028', ['生きました', '生きている']],
  ['y4-l5-v010', ['かかってきた']],
  ['y4-l5-v016', ['増やしませんでした', '増やしている']],
  ['y2-l24-v004', ['連れて行った']]
]) for (const term of forms) {
  const row = find(term, 'vocabulary').find(result => result.id === id);
  assert.equal(row?.matchLabel, '詞形變化', term);
  assert.ok(row.href.endsWith(`?item=${id}`), term);
}
const heard = find('聞いた', 'vocabulary').slice(0, 2);
assert.deepEqual(heard.map(row => row.id), ['y1-l06-v005', 'y2-l23-v001']);
assert.deepEqual(heard.map(row => row.matchLabel), ['詞形變化', '詞形變化']);
assert.ok(!find('切った', 'vocabulary').some(row => row.id === 'y2-l22-v001'), '着る is not a godan verb');
assert.equal(find('連れて行いた', 'vocabulary').length, 0);
for (const term of ['行きたいかった', '行ちゃった', '食べじゃった', '行きてしまった', '食べてしまわました', '見せでもらった', '読んていただいた']) {
  assert.equal(find(term, 'vocabulary').length, 0, term);
}
for (const [id, forms] of [
  ['y1-l13-g003', ['たいです', 'たくない', 'たかった']],
  ['y2-l21-g001', ['と思う', 'と思った', 'と思いました', 'とおもった']],
  ['y2-l21-g003', ['と言う', 'と言いました', 'といわなかった']],
  ['y2-l24-g002', ['てもらった', 'でもらいました', 'てもらえない']],
  ['y2-l26-g002', ['ていただけませんか']],
  ['y2-l36-g002', ['ようになる', 'ようになった', 'ようになりました', 'ようになります', 'ようにならない']],
  ['y2-l36-g003', ['ようにする', 'ようにしていた']],
  ['y2-l29-g003', ['てしまう', 'でしまった', 'てしまわなかった']],
  ['y2-l30-g003', ['でおいた']],
  ['y2-l31-g003', ['ようと思った', 'と思っていました']],
  ['y2-l33-g005', ['と言っていた', 'といってた']],
  ['y3-l1-g001', ['てもらえませんか']],
  ['y3-l3-g002', ['ことにした', 'ことにしました', 'ことにしていた', 'ことにしよう']],
  ['y3-l3-g003', ['ことになった', 'ことになっていました']],
  ['y3-l4-g003', ['ちゃった', 'じゃわなかった']],
  ['y3-l41-g002', ['ていただいた', 'でいただきました']],
  ['y3-l44-g001', ['すぎる', 'すぎた']],
  ['y3-l47-g002', ['ようだった']],
  ['y4-l5-g004', ['ようとする', 'ようとした', 'ようとしている', 'ようとしない', 'ようとしたら']],
  ['y4-l6-g001', ['って言ってた']],
  ['y4-l6-g002', ['つもりでした', 'つもりはありません']]
]) for (const term of forms) {
  const row = find(term, 'grammar')[0];
  assert.equal(row?.id, id, term);
  assert.equal(row.matchLabel, '相關寫法', term);
  assert.ok(row.href.endsWith(`?item=${id}`));
}
for (const term of ['ことにした', 'ことにしていました', 'ことになる', 'ようとする', 'ようとしている']) {
  assert.equal(matchingTrails(term)[0]?.id, 'decide', term);
  assert.equal(find(term, 'trail')[0]?.href, '#/courses?trail=decide', term);
}
assert.deepEqual(contrastTrailById.get('decide').questions.map(question => question.id),
  ['y2-l31-g004', 'y3-l3-g002', 'y3-l3-g003', 'y4-l5-g004']);
assert.ok(find('行かなかった', 'grammar').some(result => result.id === 'y1-l20-g001'));
assert.ok(find('開けておいた', 'grammar').some(result => result.id === 'y2-l30-g003'));
assert.ok(find('食べられなかった', 'grammar').some(result => result.id === 'y2-l27-g001'));
assert.ok(find('食べられなかった', 'grammar').some(result => result.id === 'y2-l37-g001'));
assert.equal(find('聽講', 'grammar')[0].id, 'y3-l47-g001');
assert.ok(find('唔使', 'grammar').some(result => result.id === 'y1-l17-g003'));
assert.ok(find('落雨').length > 0);
for (const [id, original, standard] of [
  ['y4-l10-g005', 'はずが/はない', 'はずがない／はずはない'],
  ['y4-l12-g008', 'どちらかというば、～ほうだ', 'どちらかといえば、～ほうだ']
]) {
  for (const query of [original, standard]) {
    const corrected = find(query, 'grammar').find(result => result.id === id);
    assert.equal(corrected.title, standard);
    assert.equal(corrected.correction, 'AI 補充說明 · 校訂 · 原文「' + original + '」');
    assert.equal(items.find(item => item.id === id).pattern, original);
  }
}
const translated = find('測驗「很難」', 'grammar').find(result => result.id === 'y4-l6-g004');
assert.match(translated.context, /似乎有不少學生/);
assert.equal(translated.correction, 'AI 補充說明 · 校訂');
assert.equal(find('可以每天游泳、慢跑之類的', 'grammar').find(result => result.id === 'y4-l6-g004')?.context, '');
assert.ok(find('第1課', 'lesson').some(result => result.id === 'y1-beginner-1-l01'));
assert.equal(find('【　】').length, 0);
assert.equal(find('xyxvxxnotacourse').length, 0);

const sourceIds = new Set(items.filter(item => ['grammar', 'vocabulary'].includes(item.type)).map(item => item.id));
assert.equal(contrastTrails.length, 19);
assert.equal(new Set(contrastTrails.map(trail => trail.id)).size, contrastTrails.length);
assert.ok(contrastTrails.filter(trail => trailYears(trail).length > 1).length >= 14);
assert.deepEqual([...new Set(contrastTrails.flatMap(trailYears))].sort(), [1, 2, 3, 4]);
assert.deepEqual(Object.keys(contrastSummaryCues).sort(), contrastTrails.map(trail => trail.id).sort());
for (const trail of contrastTrails) {
  assert.ok(trail.questions.length >= 2);
  assert.equal(contrastSummaryCues[trail.id].length, trail.questions.length, `${trail.id} covers every answer`);
  for (const [index, [cue, meaning]] of contrastSummaryCues[trail.id].entries()) {
    const question = trail.questions[index];
    assert.ok(question.sentence.replace('＿＿', question.choices[question.answer]).includes(cue), `${trail.id}: ${cue}`);
    assert.ok(meaning.trim(), `${trail.id}: ${cue} needs a comparison label`);
  }
  assert.ok(trailSources(trail).every(id => sourceIds.has(id)), trail.id);
  assert.equal(new Set(trail.questions.map(question => question.id)).size, trail.questions.length, trail.id);
  assert.ok(sourceIds.has(contrastTransfer[trail.id][3]), trail.id);
  assert.ok(searchDiscovery(index, trail.title, 'trail').results.some(row => row.href === trailUrl(trail.id)));
  for (const { context, sentence, choices, answer, explanation } of trail.questions) {
    assert.ok(context && sentence && explanation && choices[answer], trail.id);
    assert.equal(new Set(choices).size, choices.length, trail.id);
  }
}

assert.equal(matchingTrails('ソウデス')[0].id, 'sou');
assert.ok(matchingTrails('たら').some(trail => trail.id === 'tara'));
assert.ok(matchingTrails('', { sourceIds: ['y1-l19-g002'] }).some(trail => trail.id === 'experience'));
const deferred = createDiscoveryIndex(lessons, items, references, { deferContext: true });
assert.ok(deferred.some(row => row.contextRecord));
for (const row of deferred) if (row.contextRecord) indexDiscoveryContext(row);
assert.equal(searchDiscovery(deferred, '曲がる').total, searchDiscovery(index, '曲がる').total);
const stored = new Map();
const storage = { getItem: key => stored.get(key), setItem: (key, value) => stored.set(key, value) };
let time = Date.parse('2026-12-31T15:59:00Z');
const reviewOptions = { getStorage: () => storage, now: () => time };
const guest = createContrastReview(contrastScope(null), reviewOptions);
const account = createContrastReview(contrastScope('example'), reviewOptions);
const tara = contrastTrailById.get('tara');
const experience = contrastTrailById.get('experience');
assert.match(experience.questions[1].context, /朋友.*雨天.*預留時間/u);
assert.doesNotMatch(experience.questions[1].context, /偶爾|有時|遲到|一次/u);
assert.equal(experience.questions[1].choices[experience.questions[1].answer], '下雨時有時會遲到');
const missed = tara.questions[0].id;
guest.record(tara.id, missed, false);
guest.record(tara.id, missed, true);
assert.deepEqual(guest.due(tara), []);
time = Date.parse('2026-12-31T16:00:00Z');
assert.deepEqual(guest.due(tara).map(question => question.id), [missed]);
assert.deepEqual(account.due(tara), []);
guest.record(tara.id, missed, true);
assert.deepEqual(guest.due(tara), []);
stored.set('jp-study-contrast-review-v1:guest', '{bad json');
assert.deepEqual(guest.due(tara), []);
const decide = contrastTrailById.get('decide');
const savedDecisions = { 'y3-l3-g002': '2026-12-31', 'y3-l3-g003': '2027-01-01' };
stored.set('jp-study-contrast-review-v1:guest', JSON.stringify({ decide: savedDecisions }));
assert.deepEqual(guest.pending().decide, savedDecisions);
assert.deepEqual(guest.due(decide).map(question => question.id), Object.keys(savedDecisions));
const disabled = createContrastReview('guest', { getStorage: () => { throw Error('disabled'); } });
assert.doesNotThrow(() => disabled.record(tara.id, missed, false));
assert.deepEqual(disabled.due(tara), []);
assert.deepEqual(trailSources(contrastTrailById.get('opportunity-effort')), ['y4-l7-v049', 'y3-l3-v036']);
assert.deepEqual(trailSources(contrastTrailById.get('frequency')), ['y1-l06-v044', 'y2-l28-v040']);
assert.deepEqual(trailSources(contrastTrailById.get('invitation-requirement')), ['y1-l18-v027', 'y2-l36-v023']);
assert.ok(matchingTrails('せっかく', { sourceIds: ['y4-l7-v049'] }).some(trail => trail.id === 'opportunity-effort'));
console.log(`Discovery index passed for all 62 lessons, school records, course aliases, and ${contrastTrails.length} source-linked contrast trails.`);
