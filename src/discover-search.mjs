import { lessonKey, lessonUrl, materialUrl } from './course-catalog.mjs';
import { getIntermediateReadingLesson } from './intermediate-reading-lessons.mjs';
import { grammarTopics } from './grammar-topics.mjs';
import { studySearchText } from './study-content.mjs';
import { clarifiedSourceExample, sourceCategory, sourceClarificationLabel, sourceMeaning, sourcePattern, sourcePatternClarification, sourceReading, sourceSpelling, sourceSpellingClarification } from './source-clarifications.mjs';
import { lessonTitleFor, isIntermediateBook } from './y13-study.mjs';
import { contrastTrails, trailUrl, trailYears } from './discover-trails.mjs';
import { pairedCourseVerbForms, reviewedCourseVerbForms } from './course-verbs.mjs';
import verbs from '../data/conjugation/verbs.json' with { type: 'json' };

const beginnerTitleReadings = [
  'はじめまして', 'これからおせわになります', 'これをください', 'そちらはなんじまでですか',
  'このでんしゃはこうしえんへいきますか', 'いっしょにいきませんか', 'いらっしゃい', 'そろそろしつれいします',
  'ざんねんですが', 'なんぷらーありますか', 'これをおねがいします', 'ぎおんまつりはどうでしたか',
  'べつべつにおねがいします', 'みどりちょうまでおねがいします', 'ごかぞくは', 'つかいかたをおしえてください',
  'どうしましたか', 'しゅみはなんですか', 'だいえっとはあしたからします', 'いっしょにいかない',
  'わたしもそうおもいます', 'どんなへやをおさがしですか', 'どうやっていきますか', 'てつだいにいきましょうか',
  'いろいろおせわになりました', 'ごみはどこにだしたらいいですか', 'なんでもつくれるんですね', 'しゅっちょうもおおいししけんもあるし',
  'わすれものをしてしまったんです', 'ひじょうぶくろをじゅんびしておかないと', 'りょうりをならおうとおもっています', 'むりをしないほうがいいですよ',
  'これはどういういみですか', 'わたしがしたとおりにしてください', 'どこかいいところありませんか', 'まいにちうんどうするようにしています',
  'きんかくじはじゅうよんせいきにたてられました', 'かたづけるのがすきなんです', 'おくれてすみません', 'ともだちができたかどうかしんぱいです',
  'ごけっこんおめでとうございます', 'ぼーなすはなににつかいますか', 'まいにちたのしそうです', 'このしゃしんみたいにしてください',
  'こーすをまちがえたばあいはどうしたらいいですか', 'せんしゅうなおしてもらったばかりなのにまた',
  'こんやくしたそうです', 'やすませていただけませんか', 'よろしくおつたえください', 'こころからかんしゃいたします'
];

const year3IntermediateReadings = ['たたみ', 'がいらいご', 'じかんよとまれ', 'でんわぎらい'];
const courseAliases = { '初級 I': '初級1 初級一', '初級 II': '初級2 初級二', '中級 I': '中級1 中級一' };
const characterAliases = { 説: '說', 譲: '讓', 听: '聽', 条: '條' };
export const grammarTopicReadings = {
  '助詞':'じょし', '名詞修飾與名詞化':'めいししゅうしょく めいしか',
  '普通形與丁寧形':'ふつうけい ていねいけい ふつうたい ていねいたい',
  '自動詞與他動詞':'じどうし たどうし', '可能':'かのうけい', '被動':'うけみ 受身',
  '使役':'しえき', '使役被動':'しえきうけみ 使役受身', '授受':'じゅじゅ',
  '條件與假設':'じょうけんけい 条件形', '敬語用法':'けいご', '尊敬語':'そんけいご',
  '謙讓語':'けんじょうご', '意向與願望':'いこうけい', '疑問句':'ぎもんし',
  '形容詞':'けいようし', '推測與傳聞':'すいりょう でんぶん', '例外':'れいがい'
};
const grammarAliases = {
  'y1-l14-g003': 'てください ください 請求',
  'y1-l14-g005': 'ている ています 正在',
  'y1-l15-g002': 'てもいい てもいいです',
  'y1-l17-g003': 'なくてもいい 不必 不用',
  'y1-l19-g002': 'たことがある たことがあります',
  'y2-l25-g001': 'たら 如果 假如',
  'y2-l25-g002': 'たら',
  'y2-l29-g002': 'ている ています',
  'y2-l30-g001': 'てある てあります',
  'y2-l30-g002': 'ている てある',
  'y2-l30-g003': 'ておく ておきます',
  'y2-l35-g002': '条件形 條件形',
  'y3-l2-g001': 'たら 發現',
  'y3-l43-g001': 'そう そうだ そうです 看來',
  'y3-l47-g001': 'そう そうだ そうです 聽說',
  'y4-l9-g006': 'たら ば 反事實',
  'y4-l11-g002': 'たら たらどう 建議'
};

const ongoing = ['いる', 'います', 'いた', 'いました', 'いない', 'いなかった', 'いません', 'いませんでした'];
const teForms = endings => ['て', 'で'].flatMap(link => endings.map(ending => link + ending));
const teIru = teForms(ongoing);
const teAru = teForms(['ある', 'あります', 'あった', 'ありました']);
const desireEndings = ['たい', 'たいです', 'たかった', 'たかったです', 'たくない', 'たくないです', 'たくありません',
  'たくなかった', 'たくなかったです', 'たくありませんでした'];
const completionEndings = ['う', 'った', 'って', 'わない', 'わなかった', 'います', 'いました', 'いません', 'いませんでした'];
const shimau = completionEndings.map(ending => 'しま' + ending);
const morau = [
  ...completionEndings.map(ending => 'もら' + ending),
  'もらおう', 'もらえる', 'もらえた', 'もらえない', 'もらえなかった', 'もらえます', 'もらえました', 'もらえません', 'もらえませんでした'
];
const itadaku = ['いただく', 'いただいた', 'いただいて', 'いただかない', 'いただかなかった', 'いただきます', 'いただきました',
  'いただきません', 'いただきませんでした', 'いただける', 'いただけた', 'いただけない', 'いただけなかった',
  'いただけます', 'いただけました', 'いただけません', 'いただけませんでした'];
const requestMorau = ['もらえますか', 'もらえませんか'];
const requestItadaku = ['いただけますか', 'いただけませんか'];
const teAuxiliaries = [...shimau, ...morau, ...itadaku, ...requestMorau, ...requestItadaku];
const conversationalCompletion = [
  ...completionEndings.map(ending => ['ちゃ' + ending, 'て']),
  ...completionEndings.map(ending => ['じゃ' + ending, 'で'])
];
const quotation = ['言う', '言います', '言った', '言いました', '言わない', '言わなかった', '言いません', '言いませんでした'];
const reportedQuote = [...ongoing.map(ending => '言って' + ending), '言ってる', '言ってた'];
const quoteVariants = (particle, verbForms) => verbForms.flatMap(form => [particle + form, particle + form.replace('言', 'い')]);
const action = ['する', 'した', 'します', 'しました', 'しない', 'しなかった', 'しません', 'しませんでした',
  ...ongoing.map(ending => 'して' + ending)];
const resulting = ['なる', 'なった', 'なります', 'なりました', 'ならない', 'ならなかった', 'なりません', 'なりませんでした',
  ...ongoing.map(ending => 'なって' + ending)];
const grammarVariants = {
  'y1-l13-g003': desireEndings,
  'y1-l14-g005': teIru,
  'y1-l15-g001': teIru,
  'y1-l19-g002': ['たことがある', 'たことがあります', 'たことがあった', 'たことがない', 'たことがありません'],
  'y2-l21-g001': ['思う', '思います', '思った', '思いました', '思わない', '思わなかった', '思いません', '思いませんでした']
    .flatMap(form => ['と' + form, 'と' + form.replace('思', 'おも')]),
  'y2-l21-g003': quoteVariants('と', quotation),
  'y2-l24-g002': teForms(morau),
  'y2-l26-g002': teForms(requestItadaku),
  'y2-l28-g002': teIru,
  'y2-l29-g002': teIru,
  'y2-l29-g003': teForms(shimau),
  'y2-l29-g004': teForms(['しまった', 'しまいました']),
  'y2-l30-g001': teAru,
  'y2-l30-g002': [...teAru, ...teIru],
  'y2-l30-g003': teForms(['おく', 'おきます', 'おいた', 'おきました', 'おかない']),
  'y2-l31-g003': [...ongoing.flatMap(ending => ['と思って' + ending, 'とおもって' + ending]),
    ...['思う', '思います', '思った', '思いました', '思っていた', '思っています', '思っていました']
      .flatMap(form => ['ようと' + form, 'ようと' + form.replace('思', 'おも')])],
  'y2-l31-g004': ['つもりだ', 'つもりです'],
  'y2-l33-g005': quoteVariants('と', reportedQuote),
  'y2-l36-g002': resulting.map(form => 'ように' + form),
  'y2-l36-g003': action.map(form => 'ように' + form),
  'y3-l1-g001': teForms(requestMorau),
  'y3-l3-g002': [...action, 'しよう'].map(form => 'ことに' + form),
  'y3-l3-g003': resulting.map(form => 'ことに' + form),
  'y3-l4-g003': conversationalCompletion.map(([ending]) => ending),
  'y3-l41-g002': teForms(itadaku),
  'y3-l44-g001': ['すぎる', 'すぎた', 'すぎない', 'すぎました'],
  'y3-l46-g002': ['たばかりだ', 'たばかりです', 'たばかりだった', 'たばかりでした'],
  'y3-l46-g003': ['はずだ', 'はずです', 'はずだった', 'はずでした'],
  'y3-l47-g002': ['ようだ', 'ようです', 'ようだった', 'ようでした'],
  'y4-l5-g004': [...action, 'して', 'しても', 'したとき', 'したら'].map(form => 'ようと' + form),
  'y4-l6-g001': quoteVariants('って', [...quotation, ...reportedQuote]),
  'y4-l6-g002': ['つもりだった', 'つもりでした', 'つもりはない', 'つもりはなかった', 'つもりはありません', 'つもりはありませんでした'],
  'y4-l6-g006': ['てくる', 'てきた', 'てきます', 'てきました']
};
const grammarInflections = new Map(Object.entries(grammarVariants).map(([id, forms]) => [id, new Set(forms)]));
const decisionTrailInflections = new Set(['y2-l31-g004', 'y3-l3-g002', 'y3-l3-g003', 'y4-l5-g004', 'y4-l6-g002']
  .flatMap(id => grammarVariants[id]));
const formSources = {
  dictionary: ['y1-l18-g001'], nai: ['y1-l17-g001'], nakatta: ['y1-l20-g001'],
  te: ['y1-l14-g002'], ta: ['y1-l19-g001'], potential: ['y2-l27-g001'],
  passive: ['y2-l37-g001'], conditional: ['y2-l35-g001'], conditionalNegative: ['y2-l35-g001'],
  volitional: ['y2-l31-g001'], imperative: ['y2-l33-g001'], prohibitive: ['y2-l33-g001'],
  causative: ['y3-l48-g001'], causativePassive: ['y3-l4-g004']
};
const negativePast = term => term.replace(/る$/u, 'なかった');
const preparation = term => term + 'おいた';
const regionalQuery = query => String(query ?? '').replace(/聽講|唔使|落雨/g,
  term => ({ 聽講: '聽說', 唔使: '不必', 落雨: '下雨' }[term]));

export function normalizeDiscovery(text) {
  return String(text ?? '').normalize('NFKC').toLowerCase()
    .replace(/[ァ-ヶ説譲听条]/g, letter => characterAliases[letter] || String.fromCharCode(letter.charCodeAt(0) - 96))
    .replace(/[\p{P}\p{Z}\s~～〜＋+]+/gu, '');
}

const normalized = values => [...new Set(values.map(normalizeDiscovery).filter(Boolean))];
const words = text => String(text ?? '').trim().split(/\s+/u);
const plainLine = text => String(text ?? '').replace(/\s+/gu, ' ').trim();

const verbKey = (written, reading) => `${normalizeDiscovery(written)}/${normalizeDiscovery(reading)}`;
const referenceVerbForms = new Map(verbs.flatMap(verb => {
  const forms = { ...verb.forms, masu: verb.masu };
  return [verb.masu, verb.forms.dictionary].map(pair => [verbKey(...pair), forms]);
}));
const formsBySource = new Map();
for (const verb of verbs) {
  for (const [form, values] of Object.entries(verb.forms)) {
    for (const id of formSources[form] || []) {
      const extensions = ['potential', 'passive'].includes(form) ? values.map(negativePast) : [];
      formsBySource.set(id, [...(formsBySource.get(id) || []), ...normalized([...values, ...extensions])]);
    }
  }
}

const verbHeadword = value => String(value ?? '').normalize('NFKC').replace(/\[[^\]]*\]|\s/gu, '');
const politeEndings = ['ません', 'ました', 'ませんでした'];
const politeVariants = masu => masu.endsWith('ます') ? politeEndings.map(ending => masu.slice(0, -2) + ending) : [];

function sourceVerbForms(item, category, written, kana) {
  if (typeof item.notes !== 'string') return null;
  const notes = item.notes.trim().normalize('NFKC');
  const group = /^(I{1,3})(?=[\s;]|$)/u.exec(notes)?.[1]
    || /^動詞\s+(I{1,3})(?=[\s;]|$)/u.exec(category.normalize('NFKC'))?.[1];
  if (!group || ![written, kana].every(word => /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々]+$/u.test(word))) return null;
  if (group === 'II' && written.endsWith('ます') && kana.endsWith('ます')) {
    return pairedCourseVerbForms(written.slice(0, -2) + 'る', kana.slice(0, -2) + 'る', group);
  }
  // Check regular conjugation against the school's polite forms, including both spellings when provided.
  const documentedPoliteForms = notes.startsWith('辞書形:')
    ? notes.split(/[;。]/u).map(segment => segment.split('/')[1]?.replace(/^ます形\s*:/u, ''))
    : /ます形\s*:\s*([^;。\n]+)/u.exec(notes)?.[1].split('/');
  if (!documentedPoliteForms) return null;
  const forms = pairedCourseVerbForms(written, kana, group);
  if (!forms) return null;
  const documented = new Set(documentedPoliteForms.map(verbHeadword).map(normalizeDiscovery));
  return forms.masu.every(masu => documented.has(normalizeDiscovery(masu))) ? forms : null;
}

function schoolVerbForms(item) {
  const category = sourceCategory(item);
  if (!category?.includes('動詞')) return null;
  const kana = verbHeadword(sourceReading(item));
  const written = verbHeadword(sourceSpelling(item)) || kana;
  const reference = referenceVerbForms.get(verbKey(written, kana));
  const forms = reference || reviewedCourseVerbForms(item.id) || sourceVerbForms(item, category, written, kana);
  if (!forms) {
    const masu = normalized([written, kana]).filter(form => form.endsWith('ます'));
    return masu.length ? { masu, inflections: new Set(masu.flatMap(politeVariants)) } : null;
  }
  // Normalize each base form once, then append the already normalized endings.
  const base = Object.fromEntries(Object.entries(forms).map(([name, values]) => [name, normalized(values)]));
  const inflections = new Set([
    ...Object.values(base).flat(), ...base.masu.flatMap(politeVariants),
    ...base.nai.map(nai => nai.replace(/ない$/u, 'なかった')),
    ...base.te.flatMap(te => [preparation(te), ...ongoing.map(ending => te + ending)]),
    ...(base.potential || []).map(negativePast), ...(base.passive || []).map(negativePast)
  ]);
  return { masu: base.masu, te: base.te, inflections };
}

// Match only complete suffixes against an attested polite or て-form. Larger
// families such as ～てしまう do not need additional entries for every verb.
function verbFamilyQuery(term) {
  const desire = desireEndings.find(ending => term.length > ending.length && term.endsWith(ending));
  if (desire) return { form: 'masu', base: term.slice(0, -desire.length) + 'ます' };
  const auxiliary = teAuxiliaries.find(ending => term.endsWith(ending));
  if (auxiliary) {
    const base = term.slice(0, -auxiliary.length);
    if (base.length > 1 && /[てで]$/u.test(base)) return { form: 'te', base };
  }
  const contraction = conversationalCompletion.find(([ending]) => term.length > ending.length && term.endsWith(ending));
  if (contraction) return { form: 'te', base: term.slice(0, -contraction[0].length) + contraction[1] };
  return null;
}

function titleReading(lesson, key) {
  if (!isIntermediateBook(lesson)) return beginnerTitleReadings[lesson.lesson - 1];
  if (lesson.schoolYear === 3) return year3IntermediateReadings[lesson.lesson - 1];
  return getIntermediateReadingLesson(key)?.titleTokens?.map(token =>
    typeof token === 'string' ? token : token.reading ?? token.text).join('');
}

export const discoveryTypes = {
  all: '全部', lesson: '課次', vocabulary: '生字', grammar: '文法', reference: '補充資料', trail: '句型辨析'
};

function lessonRow(lesson) {
  const key = lessonKey(lesson);
  const title = lessonTitleFor({ ...lesson, key });
  const reading = titleReading(lesson, key);
  const lessonNumber = '第 ' + lesson.lesson + ' 課';
  const metadata = '第 ' + lesson.schoolYear + ' 學年 · ' + lesson.book + ' · ' + lessonNumber;
  const context = getIntermediateReadingLesson(key)?.listening?.title;
  return {
    id: key, kind: 'lesson', title: title || lessonNumber, lang: 'ja', reading, metadata,
    schoolYear: lesson.schoolYear, lesson: lesson.lesson,
    href: lessonUrl(key, isIntermediateBook(lesson) ? 'reading' : 'vocabulary'),
    primary: normalized([title, reading, lessonNumber, key]),
    aliases: normalized([lesson.book, ...words(courseAliases[lesson.book]), ...words(courseAliases[lesson.book]).map(alias => alias + lessonNumber)]),
    secondary: normalized([metadata, context, 'year ' + lesson.schoolYear + ' lesson ' + lesson.lesson,
      '第 ' + lesson.schoolYear + ' 學年第 ' + lesson.lesson + ' 課', lesson.book + lessonNumber,
      'Y' + lesson.schoolYear + ' L' + lesson.lesson, '課 ' + lesson.lesson, 'lesson ' + lesson.lesson])
  };
}

function materialRow(item, deferContext) {
  const kind = item.type;
  const heading = sourcePatternClarification(item) || sourceSpellingClarification(item);
  const title = plainLine(item.title || sourcePattern(item) || sourceSpelling(item) || item.kana);
  const correction = heading ? sourceClarificationLabel + ' · 原文「' + heading.original + '」' : null;
  const reading = item.kanji && sourceReading(item) !== sourceSpelling(item) ? sourceReading(item) : '';
  const meaning = plainLine(sourceMeaning(item) || item.explanationZh);
  const examples = (item.examples || []).flatMap(example => {
    const revised = clarifiedSourceExample(item, example);
    return ['ja', 'zh'].filter(key => revised[key]).map(key => ({
      text: revised[key], lang: key === 'ja' ? 'ja' : 'zh-HK', clarified: revised[key] !== example[key]
    }));
  });
  const metadata = '第 ' + item.schoolYear + ' 學年 · ' + item.book + ' · 第 ' + item.lesson + ' 課';
  const topics = grammarTopics[item.id] || [];
  const verb = kind === 'vocabulary' ? schoolVerbForms(item) : null;
  const inflections = verb?.inflections || grammarInflections.get(item.id);
  return {
    id: item.id, kind, title, lang: 'ja', reading, meaning, metadata, examples, correction, href: materialUrl(item), record: item,
    primary: normalized([title, reading, item.id]),
    aliases: normalized([...words(grammarAliases[item.id]), heading?.original]),
    inflections, verb,
    secondary: normalized([meaning, sourceCategory(item), item.explanationZh, ...topics,
      ...topics.flatMap(topic => words(grammarTopicReadings[topic])), ...(formsBySource.get(item.id) || [])]),
    ...(deferContext ? { contextRecord: item } : { body: normalizeDiscovery(studySearchText(item)) })
  };
}

function trailRow(trail) {
  const years = trailYears(trail);
  return {
    id: trail.id, kind: 'trail', title: trail.title, reading: '', meaning: trail.description,
    metadata: '第 ' + years.join('、') + ' 學年', href: trailUrl(trail.id),
    primary: normalized([trail.title, trail.forms]), aliases: normalized(words(trail.keywords)),
    inflections: trail.id === 'decide' ? decisionTrailInflections : null,
    secondary: normalized([trail.description])
  };
}

const trailRows = contrastTrails.map(trailRow);

export function* discoveryRecordRows(records, references, { deferContext = false } = {}) {
  for (const item of records) yield materialRow(item, deferContext);
  for (const item of references) yield materialRow({ ...item, type: 'reference' }, deferContext);
}

export function createDiscoveryIndex(lessons, records, references = [], { deferContext = false } = {}) {
  return [
    ...lessons.map(lessonRow),
    ...discoveryRecordRows(records, references, { deferContext }),
    ...trailRows
  ];
}

export function indexDiscoveryContext(row) {
  row.body = normalizeDiscovery(studySearchText(row.contextRecord));
  delete row.contextRecord;
}

function score(row, term, tokens, family = null) {
  if (row.primary.includes(term)) return 0;
  if (row.aliases.includes(term) || row.inflections?.has(term)) return 1;
  if (family && row.verb?.[family.form]?.includes(family.base)) return 1;
  if (row.primary.some(value => value.startsWith(term))) return 2;
  if (row.id === 'y2-l30-g003' && /[てで]おいた$/u.test(term)) return 3;
  if (row.secondary.includes(term)) return 3;
  if (row.primary.some(value => value.includes(term))) return 4;
  if (row.aliases.some(value => value.includes(term) && term.length > 1)) return 5;
  if (row.secondary.some(value => value.includes(term))) return 6;
  if (tokens.length > 1 && tokens.every(token => [...row.primary, ...row.aliases, ...row.secondary]
    .some(value => value.includes(token)))) return 7;
  if (row.body?.includes(term)) return 8;
  return -1;
}

function matchLabel(row, rank, example) {
  if ([0, 2, 4].includes(rank)) return '名稱或讀音';
  if ([1, 5].includes(rank)) {
    if (row.kind === 'vocabulary') return '詞形變化';
    return row.kind === 'lesson' ? '教材名稱' : '相關寫法';
  }
  if (rank === 7) return '多個關鍵字';
  if (rank < 8) return row.kind === 'lesson' ? '課堂資料' : '解釋或主題';
  return example ? '例句' : '教材全文';
}

export function searchDiscovery(index, query, kind = 'all', limit = 12, accepts = null) {
  const expanded = regionalQuery(query);
  const term = normalizeDiscovery(expanded);
  if (!term) return { total: 0, results: [] };
  const tokens = normalized(words(expanded));
  const family = kind === 'all' || kind === 'vocabulary' ? verbFamilyQuery(term) : null;
  const hits = [];
  for (const row of index) {
    if ((kind !== 'all' && row.kind !== kind) || (accepts && !accepts(row))) continue;
    const rank = score(row, term, tokens, family);
    if (rank >= 0) hits.push({ row, rank });
  }
  hits.sort((a, b) => a.rank - b.rank);
  const results = hits.slice(0, limit).map(({ row, rank }) => {
    const example = rank >= 8 ? row.examples?.find(entry => normalizeDiscovery(entry.text).includes(term)) : null;
    return {
      ...row,
      matchLabel: matchLabel(row, rank, example),
      context: example?.text || '',
      contextLang: example?.lang || '',
      contextClarified: Boolean(example?.clarified),
      correction: row.correction || (example?.clarified ? sourceClarificationLabel : null)
    };
  });
  return { total: hits.length, results };
}

export function matchingTrails(query, { sourceIds = [], limit = 3 } = {}) {
  const expanded = regionalQuery(query);
  const term = normalizeDiscovery(expanded);
  if (!term && !sourceIds.length) return [];
  const sourceSet = new Set(sourceIds);
  const tokens = normalized(words(expanded));
  return trailRows.flatMap(row => {
    const trail = contrastTrails.find(trail => trail.id === row.id);
    const rank = term ? score(row, term, tokens) : -1;
    const sharesSource = trail.questions.some(question => sourceSet.has(question.source));
    const matches = rank >= 0 && (term.length > 1 || rank <= 1);
    return matches || sharesSource ? [{ trail, rank: matches ? rank : 20 }] : [];
  }).sort((a, b) => a.rank - b.rank).slice(0, limit).map(hit => hit.trail);
}
