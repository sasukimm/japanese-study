import { lessonKey } from './course-catalog.mjs';
import { shuffledSequence } from './flashcard-review.mjs';
import { yearFourClozes, yearFourRecallForms, yearFourVocabularyClozes } from './remedial-year4.mjs';
import { yearsOneToThreeClozes } from './remedial-years1-3.mjs';
import { matchesStudyBlanks } from './study-answers.mjs';
import { questionOptionText } from './source-clarifications.mjs';

export const REMEDIAL_KEY = 'jp-study-remedial-v1';
const normalize = value => String(value ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();
const compact = value => normalize(value).replace(/ /g, '');
const entries = value => value && typeof value === 'object' && !Array.isArray(value)
  ? Object.entries(value) : [];
const validId = value => typeof value === 'string' && /^[a-z0-9-]+$/i.test(value);

// Keep school wording and original array positions intact for saved question IDs.
function quizExample(source, example, index) {
  const extra = source.supplementary;
  const alternative = extra?.contentSource === 'ai_derived' && extra[`例${index+1}參考譯文`];
  if (alternative) return {...example, zh: alternative, translated: true, source};
  const translation = extra?.contentSource === 'ai_derived' && extra[`例${index+1}譯文`];
  if (translation && example.zh === '原文未提供中文翻譯。') {
    return {...example, zh: translation, translated: true, source};
  }
  return {...example, source};
}

function isTranslatedSentence(example) {
  if (example?.zh === '原文未提供中文翻譯。') return false;
  return /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(example?.ja ?? '')
    && /[。?!]$/.test(normalize(example.ja))
    && /\p{Script=Han}/u.test(example?.zh ?? '');
}

// Each blank is tied to one exact school example, including its translation.
const blanks = [
  ['y1-l01-g003', 'わたしは教師じゃありません。', 'じゃありません', 'でした', 'です', 'でしょう', '否定自己的職業時用「じゃありません」。'],
  ['y1-l15-g002', '教室に入ってもいいです。', 'って', 'った', 'る', 'らない', '許可的句型用て形。「入る」變成「入って」。'],
  ['y1-l19-g002', 'スキーをしたことがあります。', 'した', 'する', 'して', 'します', '談過往經驗，用動詞た形＋ことがあります。'],
  ['y2-l25-g001', '雨が降ったら、出かけません。', '降ったら', '降りますら', '降るら', '降ってら', '假設條件用た形＋ら。「降る」變成「降ったら」。'],
  ['y2-l25-g003', '雨が降っても、釣りに行きます。', '降っても', '降りも', '降るも', '降ったも', '讓步用て形＋も，表示即使下雨仍會去釣魚。'],
  ['y2-l29-g004', 'どこかで財布を落としてしまいました。', '落として', '落ちて', '落とした', '落とす', '「財布を」接他動詞「落とす」，用て形接しまいました。'],
  ['y2-l30-g001', 'カレンダーに今月の予定が書いてあります。', '書いて', '書く', '書き', '書いた', '他動詞て形＋あります，表示有意做過的動作留下的狀態。'],
  ['y2-l32-g001', '毎日運動したほうがいいです。', 'した', 'して', 'します', 'しよう', '正面建議用た形＋ほうがいいです。'],
  ['y2-l35-g002', 'このひもを引けば、カーテンが閉まります。', '引けば', '引くば', '引きば', '引いてば', '「引く」的條件形是「引けば」。'],
  ['y2-l39-g001', '地震のニュースを聞いて、びっくりしました。', '聞いて', '聞くて', '聞きて', '聞いたて', '「聞く」的て形是「聞いて」，後句表示自然產生的感受。'],
  ['y2-l40-g002', '田中さんは今うちにいるかどうか、わかりません。', 'かどうか', 'だかどうか', 'のどうか', 'かどうだ', '沒有疑問詞的間接疑問句，可用普通形＋かどうか。'],
  ['y3-l43-g001', '今にも雨が降りそうです。', '降り', '降って', '降ると', '降ったと', '從眼前狀況推測快要下雨，用「降ります」去ます再加そうです。'],
  ['y3-l48-g004', 'ちょっとこのパソコンを使わせていただけませんか。', '使わせて', '使わせた', '使わさせて', '使わせる', '請求准許自己使用，用使役て形「使わせて」接いただけませんか。'],
  ['y3-l49-g002', '先生はもう帰られました。', '帰られました', '帰りられました', '帰らせました', '帰りされました', '老師是動作的主體，這裡用尊敬語「帰られました」。'],
  ['y3-l50-g001', '先生にはもうお話ししました。', 'お話ししました', 'ご話ししました', 'お話しになりました', 'お話すしました', '自己向老師說話，用謙譲語「お＋話し＋します」。'],
  ['y3-l50-g001', '私ができるだけ早くご連絡します。', 'ご連絡します', 'ご連絡になります', '連絡なさいます', 'お連絡します', '自己向對方聯絡，謙譲語用「ご連絡します」。'],
  ['y3-l50-g002', '私はミラーと申します。', '申します', 'おっしゃいます', '召し上がります', 'いらっしゃいます', '自我介紹用「言います」的謙譲語Ⅱ「申します」。']
];

const sentenceKey = line => compact(line.ja).replace(/^\d+\)/, '');
const nestedLines = node => [
  ...(node.examples || []), ...(node.subpatterns || []).flatMap(nestedLines),
  ...(node.children || []).flatMap(nestedLines)
];

function stableCode(text) {
  let hash = 2166136261;
  for (const char of text) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
  return (hash >>> 0).toString(36);
}

export function validQuestion(question) {
  return Boolean(question?.id && question.lessonKey && question.sourceId
    && question.exampleSourceId && question.explanationZh
    && (question.evidenceType === 'word'
      ? question.module === 'vocabulary' && question.exampleSourceId === question.sourceId
        && normalize(question.example?.ja) && normalize(question.example?.zh)
      : isTranslatedSentence(question.exerciseType === 'context-cloze'
        ? { ...question.example, ja: question.example?.ja?.replace(/[」』]+$/, '') } : question.example))
    && question.options?.length >= 3
    && new Set(question.options.map(option => normalize(option.text))).size === question.options.length
    && question.options.filter(option => option.id === question.answerId).length === 1);
}

// Glosses can differ only in a politeness note, or share one of several senses.
// Do not offer another translation of the right answer as a distractor.
function glosses(value) {
  return compact(value).replace(/\([^()]*\)|\[[^\]]*\]|【[^】]*】|[。!?~〜]/g, '')
    .split(/[、,/]/).filter(Boolean);
}

function optionsFor(answer, alternatives, checkMeanings = false) {
  const options = new Map();
  const senses = checkMeanings ? new Set(glosses(answer)) : null;
  for (const value of [answer, ...alternatives]) {
    const key = normalize(value);
    if (!key || options.has(key)) continue;
    if (options.size && senses && glosses(value).some(s => senses.has(s))) continue;
    options.set(key, value);
    if (options.size === 4) break;
  }
  return [...options.values()].map((text, index) => ({ id: `o${index}`, text }));
}

export function buildQuestionBank(catalog, items) {
  const bank = [];
  for (const lesson of catalog) {
    const records = items.filter(item => lessonKey(item) === lesson.key);
    const vocabulary = records.filter(item => item.type === 'vocabulary' && item.meaningZh && (item.kanji || item.kana));
    const grammar = records.filter(item => item.type === 'grammar');
    // Keep the original flat order for saved IDs. Only append new nested sentences.
    const examples = records.flatMap(source => (source.examples ?? []).map((example, i) => quizExample(source, example, i)));
    const beginner = lesson.book.startsWith('初級');
    const flatCount = examples.length;
    const seen = new Set(examples.map(sentenceKey));
    for (const source of beginner ? grammar : []) {
      for (const line of nestedLines(source)) {
        if (!isTranslatedSentence(line) || seen.has(sentenceKey(line)) || line.ja.includes('×')) continue;
        seen.add(sentenceKey(line));
        examples.push({ ...line, source });
      }
    }
    const sentences = examples.filter(isTranslatedSentence);
    const lessonStart = bank.length;

    function add(source, example, { id, prompt, options, explanationZh }) {
      // The printed heading and example 4 disagree with the standard forms in the body.
      if (source.id === 'y4-l12-g008') {
        prompt = prompt.replaceAll('どちらかというば', 'どちらかといえば').replace('食事ながら','食事をしながら');
        explanationZh = 'AI 補充說明 · ' + source.supplementary.explanationZh;
      }
      if (example.translated && source.id !== 'y4-l12-g008') explanationZh = 'AI 補充說明 · 例句譯文由 AI 補上。' + explanationZh;
      const question = {
        id, lessonKey: lesson.key, schoolYear: lesson.schoolYear, sourceId: source.id,
        exampleSourceId: example.source.id, exampleModule: example.source.type,
        module: source.type, contentSource: 'ai_derived', prompt, options, answerId: 'o0',
        explanationZh: example.ja.includes('×')
          ? '例句中的 × 是錯誤示範，請對照正確說法。' + explanationZh : explanationZh,
        evidenceType: example.word ? 'word' : 'sentence',
        example: { ja: example.ja, zh: example.zh },
        ...(example.translated ? { translationSource: 'ai_derived' } : {})
      };
      if (!validQuestion(question)) return;

      const offset = [...id].reduce((sum, char) => sum + char.charCodeAt(0), 0) % options.length;
      question.options = [...options.slice(offset), ...options.slice(0, offset)];
      bank.push(question);
    }

    for (const item of vocabulary) {
      const term = item.kanji || item.kana;
      const meaning = normalize(item.meaningZh);
      const sameMeaning = vocabulary.filter(other => normalize(other.meaningZh) === meaning);
      const sameTerm = vocabulary.filter(other => compact(other.kanji || other.kana) === compact(term));
      if (sameMeaning.length !== 1 || sameTerm.length !== 1) continue;
      // Keep the intermediate pool at its existing size. This test is only
      // for legacy ID eligibility, never for selecting the feedback sentence.
      if (!beginner && !sentences.some(line => line.source === item || compact(line.ja).includes(compact(term)))) continue;
      const cue = compact(term) === compact(meaning) && item.kana ? item.kana : term;
      // Never infer a word sense from a substring (社員 ≠ 会社員).
      const example = sentences.find(line => line.source === item && !line.ja.includes('×'))
        || (item.id === 'y2-l30-v040' && sentences.find(line =>
          line.source.id === 'y2-l30-g004' && line.ja === '雨がまだ降っています。'))
        || { word: true, source: item, ja: term, zh: item.meaningZh };
      add(item, example, {
        id: `original-v1-${item.id}`,
        prompt: `「${cue}」在本課詞彙表中的中文意思是甚麼？`,
        options: optionsFor(item.meaningZh, vocabulary.slice(vocabulary.indexOf(item) + 1)
          .concat(vocabulary).map(other => other.meaningZh), true),
        explanationZh: `本課詞彙表把「${term}」列作「${item.meaningZh}」。`
          + (item.kana && item.kana !== term ? `讀作「${item.kana}」。` : '')
          + (item.id === 'y2-l30-v040' ? '例句是肯定句，意思是雨還在下。' : '')
      });
    }

    for (const [index, example] of examples.entries()) {
      if (!isTranslatedSentence(example)) continue;
      const item = example.source;
      if (sentences.filter(line => compact(line.ja) === compact(example.ja)).length !== 1
        || sentences.filter(line => compact(line.zh) === compact(example.zh)).length !== 1) continue;
      add(item, example, {
        id: index < flatCount ? `original-example-v1-${item.id}-${index}`
          : `nested-v1-${item.id}-${stableCode(sentenceKey(example))}`,
        prompt: `依本課例句${example.ja.includes('×') ? '（× 為錯誤示範，只看正確說法）' : ''}，「${example.ja}」的中文意思是甚麼？`,
        options: optionsFor(example.zh, sentences.map(line => line.zh)),
        explanationZh: item.explanationZh
          || `本課用這句示範「${item.pattern || item.kanji || item.kana}」。${item.meaningZh ?? ''}請對照日文和教材譯文。`
      });
    }

    for (const item of grammar) {
      if (!item.meaningZh || grammar.filter(other => normalize(other.pattern) === normalize(item.pattern)).length !== 1) continue;
      const example = sentences.find(line => line.source === item && !line.ja.includes('×'))
        || sentences.find(line => line.source === item);
      if (!example) continue;
      add(item, example, {
        id: `original-v1-${item.id}`,
        prompt: `依本課文法說明，「${item.pattern}」應配對哪個意思或用法？`,
        options: optionsFor(item.meaningZh, grammar.map(other => other.meaningZh)),
        explanationZh: item.explanationZh || `本課將此句型用於「${item.meaningZh}」。請對照下方例句。`
      });
    }

    if (!beginner) continue;
    for (const [sourceId, ja, answer, b, c, d, explanationZh] of blanks) {
      const line = sentences.find(ex => ex.source.id === sourceId && sentenceKey(ex) === compact(ja));
      if (!line) continue;
      add(line.source, line, {
        id: `cloze-v1-${sourceId}-${stableCode(ja)}`,
        prompt: `依教材原句填空。${ja.replace(answer, '（　）')}\n${line.zh}`,
        options: optionsFor(answer, [b, c, d]), explanationZh
      });
    }

    const readings = vocabulary.filter(v => /\p{Script=Han}/u.test(v.kanji || '')
      && /^[\p{Script=Hiragana}ー]+$/u.test(compact(v.kana))
      && vocabulary.filter(other => compact(other.kanji) === compact(v.kanji)).length === 1);
    for (const [i, item] of readings.entries()) {
      if (i >= 5 && bank.length - lessonStart >= 50) break;
      const kana = compact(item.kana);
      add(item, { source: item, word: true, ja: item.kanji, zh: item.meaningZh }, {
        id: `kana-v1-${item.id}`,
        prompt: `「${item.kanji}」${item.kanji === item.meaningZh ? '' : `（${item.meaningZh}）`}在本課怎樣讀？`,
        options: optionsFor(kana, readings.slice(i + 1).concat(readings).map(v => compact(v.kana))),
        explanationZh: `「${item.kanji}」讀作「${kana}」。`
      });
    }
  }
  return bank;
}

const clozeId = sourceId => `context-v1-${sourceId}`;
const originalMode = 'original';
const practiceMode = 'practice';
const contextualCloze = question => question.exerciseType === 'context-cloze' || question.exerciseType === 'context-vocabulary';
const gradeKinds = ['recall', 'recognition', 'incorrect'];

export function buildRemedialBank(catalog, items, legacy = buildQuestionBank(catalog, items)) {
  const lessons = new Map(catalog.map(lesson => [lesson.key, lesson]));
  const practice = [];
  for (const source of items) {
    const yearFour = yearFourClozes[source.id] || yearFourVocabularyClozes[source.id];
    const exercises = yearFour ? [yearFour] : yearsOneToThreeClozes.get(source.id);
    const lesson = exercises && lessons.get(lessonKey(source));
    if (!lesson) continue;
    for (const [number, exercise] of exercises.entries()) {
      const [sentence, cue, answer, first, second, explanationZh, transfer, acceptedRecall = yearFourRecallForms[source.id]] = exercise;
      const answers = answer.split('／');
      let index = 0;
      const question = {
        id: `${clozeId(source.id)}${number ? `-${number + 1}` : ''}`, lessonKey: lesson.key, schoolYear: lesson.schoolYear,
        sourceId: source.id, exampleSourceId: source.id, exampleModule: source.type, module: source.type,
        contentSource: 'ai_derived', evidenceType: 'sentence',
        exerciseType: source.type === 'vocabulary' ? 'context-vocabulary' : 'context-cloze',
        prompt: `${sentence.replaceAll('□', '（　）')}\n${cue}`,
        sentence: sentence.replaceAll('□', '（　）'), blankCount: sentence.split('□').length - 1, cue, transfer, acceptedRecall,
        example: { ja: sentence.replaceAll('□', () => answers.length === 1 ? answer : answers[index++]), zh: cue },
        options: optionsFor(answer, [first, second]), answerId: 'o0', explanationZh
      };
      if (validQuestion(question)) practice.push(question);
    }
  }
  return [...legacy, ...practice];
}

const correctedTranslationChoices = {
  'original-example-v1-y4-l6-g004-22': [
    '似乎有不少學生覺得今天的測驗既不難，題目也不多。',
    '老師說今天的測驗太難，而且所有學生都做不完。',
    '今天的測驗似乎只有少數學生覺得難，其他人都覺得題目太多。'
  ],
  'original-example-v1-y4-l12-g008-30': [
    '你吃飯時會喝酒嗎？……嗯，我每一餐都一定會喝酒。',
    '你吃飯時會喝酒嗎？……嗯，我不常喝，不過酒量很大。',
    '你吃飯時會喝酒嗎？……嗯，我雖然也會喝，但算是較少喝的。'
  ]
};

const correctedTranslationExplanations = {
  'original-example-v1-y4-l6-g004-22': '「難しい」とか「問題が多すぎる」とか舉出學生的幾種看法。「学生が多いようです」表示看來有不少學生這樣想，沒有斷言全班都做不完。',
  'original-example-v1-y4-l12-g008-30': '「いつもではありません」排除了每一餐都喝。「どちらかと言えば、飲むほう」表示在喝與不喝之間，說話人傾向會喝。句中的「飲む」說的是習慣。'
};

function practiceFamily(question) {
  if (contextualCloze(question) || question.id.startsWith('cloze-')) return 'cloze';
  if (question.id.startsWith('kana-')) return 'reading';
  if (!question.id.startsWith('original-v1-')) return 'translation';
  return question.module;
}

function optionShape(text) {
  const stripped = compact(text);
  const punctuation = (stripped.match(/[。?!]/g) || []).length;
  return { length: [...stripped].length, dialogue: punctuation > 1 || /[「」…]/.test(stripped) };
}

function practiceOptions(question, pool, random) {
  const family = practiceFamily(question);
  if (family === 'cloze') return shuffledSequence(question.options, random);
  const correct = question.options.find(option => option.id === question.answerId);
  const text = questionOptionText(question, correct);
  const targeted = correctedTranslationChoices[question.id];
  if (targeted) return shuffledSequence(optionsFor(text, targeted), random);
  const shape = optionShape(text);
  const nearby = [];
  for (const candidate of pool) {
    if (candidate.sourceId === question.sourceId || candidate.lessonKey !== question.lessonKey
      || practiceFamily(candidate) !== family) continue;
    const other = candidate.options.find(option => option.id === candidate.answerId);
    const choice = questionOptionText(candidate, other);
    const comparison = optionShape(choice);
    const distance = Math.abs(comparison.length - shape.length) / Math.max(5, shape.length)
      + (comparison.dialogue !== shape.dialogue ? 0.6 : 0);
    nearby.push({ choice, distance });
  }
  nearby.sort((a, b) => a.distance - b.distance);
  const best = nearby[0]?.distance || 0;
  const similar = nearby.filter((candidate, index) => index < 8 || candidate.distance <= best + 0.4);
  const alternatives = shuffledSequence(similar, random).map(candidate => candidate.choice);
  const fallback = question.options.filter(option => option.id !== correct.id)
    .map(option => questionOptionText(question, option));
  return shuffledSequence(optionsFor(text, [...alternatives, ...fallback], family === 'vocabulary'), random);
}

export function adaptPracticeQuestion(question, pool, random = Math.random) {
  return {
    ...question, options: practiceOptions(question, pool, random),
    contrastZh: correctedTranslationExplanations[question.id]
  };
}

export function sessionQuestion(question, session) {
  const options = session?.choices?.[question.id];
  if (!options?.some(option => option.id === question.answerId)) return question;
  return { ...question, options, contrastZh: correctedTranslationExplanations[question.id] };
}

function savedOptions(value) {
  if (!Array.isArray(value) || value.length < 3 || value.length > 4
    || value.some(option => !/^o[0-3]$/.test(option?.id) || typeof option.text !== 'string'
      || !normalize(option.text) || option.text.length > 2000)) return null;
  const ids = new Set(value.map(option => option.id));
  if (ids.size !== value.length || !ids.has('o0')
    || new Set(value.map(option => normalize(option.text))).size !== value.length) return null;
  return value.map(({ id, text }) => ({ id, text }));
}

export function normalizeRemedial(value) {
  const state = { version: 1, wrong: {}, correctedCards: {}, session: null, completed: 0 };
  if (value?.version !== 1) return state;
  state.wrong = Object.fromEntries(entries(value.wrong).filter(([id, flag]) => validId(id) && flag === true));
  state.correctedCards = Object.fromEntries(entries(value.correctedCards)
    .filter(([id, stamp]) => validId(id) && typeof stamp === 'string'));
  state.completed = Number.isSafeInteger(value.completed) && value.completed >= 0 ? value.completed : 0;

  const current = value.session;
  if (!Array.isArray(current?.ids) || current.ids.length !== 5 || !current.ids.every(validId)
    || new Set(current.ids).size !== 5 || !Number.isInteger(current.index)
    || current.index < 0 || current.index > 5 || (current.index === 5) !== (current.finished === true)) return state;
  const allowedAnswers = current.ids.slice(0, current.index + 1);
  const answers = Object.fromEntries(entries(current.answers).flatMap(([id, answer]) => {
    if (!allowedAnswers.includes(id) || !/^o[0-3]$/.test(answer?.answerId)
      || typeof answer.correct !== 'boolean') return [];
    const { answerId, correct, kind, selfChecked } = answer;
    const hasKind = gradeKinds.includes(kind) && correct === (kind !== 'incorrect');
    return [[id, { answerId, correct, ...(hasKind ? { kind } : {}),
      ...(hasKind && kind !== 'recall' && selfChecked === true ? { selfChecked } : {}) }]];
  }));
  if (!current.ids.slice(0, current.index).every(id => Object.hasOwn(answers, id))) return state;
  state.session = {
    ids: [...current.ids], index: current.index, answers, finished: current.index === 5,
    lessonKey: validId(current.lessonKey) ? current.lessonKey : null,
    wrongOnly: current.wrongOnly === true,
    supplementIds: Array.isArray(current.supplementIds)
      ? current.supplementIds.filter(id => current.ids.includes(id)) : []
  };
  if (current.mode === practiceMode || current.mode === originalMode) state.session.mode = current.mode;
  if (current.mode === practiceMode) {
    state.session.choices = Object.fromEntries(entries(current.choices).flatMap(([id, value]) => {
      const options = current.ids.includes(id) && savedOptions(value);
      return options ? [[id, options]] : [];
    }));
    state.session.attempts = Object.fromEntries(entries(current.attempts)
      .filter(([id, attempt]) => allowedAnswers.includes(id) && typeof attempt === 'string')
      .map(([id, attempt]) => [id, attempt.slice(0, 300)]));
  }
  return state;
}

export function revealRemedialChoices(value, attempt = '') {
  const state = normalizeRemedial(value);
  const active = state.session;
  const id = active?.ids[active.index];
  if (id && active.mode === practiceMode && !Object.hasOwn(active.attempts, id)) {
    active.attempts[id] = String(attempt).trim().slice(0, 300);
  }
  return state;
}

function matchesRecall(question, attempt) {
  const option = question.options.find(option => option.id === question.answerId);
  const model = questionOptionText(question, option);
  // Meaning and vocabulary tasks may contain separate dictionary senses.
  const senses = question.id.startsWith('original-v1-') && question.module === 'vocabulary'
    ? glosses(model) : [];
  return matchesStudyBlanks(attempt, [model, ...(question.acceptedRecall || []), ...senses], question.blankCount ?? 1);
}

export function submitRecall(value, bank, attempt, reviewCards = {}) {
  const state = normalizeRemedial(value);
  const active = state.session;
  const source = active && bank.find(question => question.id === active.ids[active.index]);
  if (active?.mode !== practiceMode || !source || active.answers[source.id]
    || Object.hasOwn(active.attempts, source.id)) return state;

  const question = sessionQuestion(source, active);
  const typed = String(attempt ?? '').trim().slice(0, 300);
  active.attempts[question.id] = typed;
  if (matchesRecall(question, typed)) {
    recordGrade(state, question, question.answerId, 'recall', reviewCards);
  }
  return state;
}

export function confirmRemedialComparison(value) {
  const state = normalizeRemedial(value);
  const session = state.session;
  const id = session?.ids[session.index];
  const grade = session?.answers[id];
  if (grade?.kind && grade.kind !== 'recall' && session.attempts?.[id]) grade.selfChecked = true;
  return state;
}

function acrossYears(questions, random) {
  const shuffled = shuffledSequence(questions, random);
  const years = [...new Set(shuffled.map(question => question.schoolYear))];
  const buckets = years.map(year => shuffled.filter(question => question.schoolYear === year));
  const result = [];
  for (let row = 0; result.length < shuffled.length; row++) {
    for (const bucket of buckets) {
      if (bucket[row]) result.push(bucket[row]);
    }
  }
  return result;
}

export function startSession(value, bank, {
  lessonKey: selectedLesson = null, wrongOnly = false, reviewCards = {}, random = Math.random, mode
} = {}) {
  const state = normalizeRemedial(value);
  const practice = mode === practiceMode;
  const pool = bank.filter(question => (!selectedLesson || question.lessonKey === selectedLesson)
    && (practice || !contextualCloze(question)));
  if (pool.length < 5) throw new Error('可核實的題目不足五題，暫不能開始。');

  const sampled = acrossYears(pool, random);
  const contexts = practice ? sampled.filter(question => question.exerciseType === 'context-cloze') : [];
  const contextsBySource = new Map(contexts.map(question => [question.sourceId, question]));
  const ordered = practice ? sampled.map(question => contextsBySource.get(question.sourceId) || question) : sampled;
  // Prefer a contextual test for a missed flashcard, while retrying exact saved mistakes by ID.
  const wrong = wrongOnly ? sampled.filter(question => state.wrong[question.id]) : [];
  if (wrongOnly) {
    const represented = new Set(wrong.map(question => question.sourceId));
    for (const question of [...contexts, ...ordered]) {
      const id = question.sourceId;
      const card = reviewCards[id];
      if (card?.status !== 'incorrect' || represented.has(id)
        || state.correctedCards[id] === (card.lastReviewed || '')) continue;
      wrong.push(question);
      represented.add(id);
    }
  }
  const wrongIds = new Set(wrong.map(question => question.id));
  const previous = new Set(state.session?.ids);
  const fresh = [...new Set(ordered)].filter(q => !wrongIds.has(q.id) && !previous.has(q.id));
  // In a single-lesson review, include both vocabulary and grammar when possible.
  const chosen = [...wrong].slice(0, 5);
  if (selectedLesson && !wrongOnly) {
    for (const type of ['grammar', 'vocabulary']) {
      const candidate = fresh.find(question => question.module === type && contextualCloze(question))
        || fresh.find(question => question.module === type);
      if (candidate) chosen.push(candidate);
    }
  }
  // Use the new contexts in lesson reviews and represent each available year in cross-year reviews.
  if (selectedLesson && contexts.length) {
    const contextTarget = Math.min(contexts.length, contexts[0].schoolYear === 4 ? 4 : 3);
    for (const question of [...contexts.filter(question => !previous.has(question.id)), ...contexts]) {
      if (chosen.length === 5 || chosen.filter(q => q.exerciseType === 'context-cloze').length >= contextTarget) break;
      if (!chosen.includes(question)) chosen.push(question);
    }
  } else if (contexts.length) {
    for (const year of new Set(contexts.map(question => question.schoolYear))) {
      if (chosen.length === 5) break;
      if (chosen.some(question => question.schoolYear === year)) continue;
      const related = contexts.filter(question => question.schoolYear === year);
      chosen.push(related.find(question => !previous.has(question.id)) || related[0]);
    }
  }
  const used = new Set(chosen.map(q => q.example.ja));
  for (const candidates of [fresh, ordered]) {
    for (const question of candidates) {
      if (chosen.length === 5) break;
      if (chosen.includes(question) || (candidates === fresh && used.has(question.example.ja))) continue;
      chosen.push(question);
      used.add(question.example.ja);
    }
  }
  const selected = {
    ...state,
    session: {
      ids: chosen.map(question => question.id), index: 0, answers: {}, lessonKey: selectedLesson,
      wrongOnly, supplementIds: wrongOnly
        ? chosen.filter(question => !wrongIds.has(question.id)).map(question => question.id) : [],
      finished: false
    }
  };
  if (practice) {
    const choices = Object.fromEntries(chosen.map(question => [question.id, practiceOptions(question, pool, random)]));
    Object.assign(selected.session, { mode: practiceMode, choices, attempts: {} });
  } else if (mode === originalMode) {
    selected.session.mode = originalMode;
  }
  return selected;
}

function recordGrade(state, question, answerId, kind, reviewCards) {
  const correct = answerId === question.answerId;
  if (kind ? kind === 'recall' : correct) {
    delete state.wrong[question.id];
    const card = reviewCards[question.sourceId];
    if (card?.status === 'incorrect') state.correctedCards[question.sourceId] = card.lastReviewed || '';
  } else {
    state.wrong[question.id] = true;
    if (kind) delete state.correctedCards[question.sourceId];
  }
  state.session.answers[question.id] = { answerId, correct, ...(kind ? { kind } : {}) };
}

export function submitAnswer(value, bank, answerId, reviewCards = {}, { recallRequired = false } = {}) {
  const state = normalizeRemedial(value);
  const session = state.session;
  const source = session && bank.find(item => item.id === session.ids[session.index]);
  if (!source || session.answers[source.id]
    || (session.mode === practiceMode && !Object.hasOwn(session.attempts, source.id))) return state;
  const question = sessionQuestion(source, session);
  if (!question.options.some(option => option.id === answerId)) return state;

  const kind = recallRequired || session.mode
    ? (answerId === question.answerId ? 'recognition' : 'incorrect') : undefined;
  recordGrade(state, question, answerId, kind, reviewCards);
  return state;
}

export function nextQuestion(value) {
  const state = normalizeRemedial(value);
  const session = state.session;
  if (!session || !session.answers[session.ids[session.index]]) return state;
  session.index++;
  session.finished = session.index === 5;
  if (session.finished) state.completed++;
  return state;
}
