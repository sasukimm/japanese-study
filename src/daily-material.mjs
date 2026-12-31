import { lessonKey, materialUrl } from './course-catalog.mjs';
import { clean, dailySourceItems, schoolExamples } from './daily-context.mjs';
import { resolveVocabularyContexts } from './daily-context-index.mjs';
import { alternateGaps, clozeSituations, clozeTransfers, gaps, grammarHints, grammarModels, grammarTransfers, targetedSchoolExamples, vocabularyClues, vocabularyExamples, vocabularyFrameGlosses, vocabularyProductionContexts, vocabularyTransfers } from './daily-context-exercises.mjs';
import { actorReversalPractice, grammarFeatures, grammarRecall, openTranslationStretches, productionChecks, productionRecasts } from './daily-context-recall.mjs';
import { yearFourExampleReviews, yearFourOffTopicReplies, yearFourReviewPoints } from './daily-context-year4-review.mjs';
import { clozeFormPractice, clozeHints, clozeMistakes, counterReadings, openCriteria, vocabularyHeadwordDisplay, vocabularyProductionMistakes, vocabularyReadingMistakes, vocabularyReadingVariants, vocabularyWrittenAlternatives } from './daily-context-targeting.mjs';
import { sourceCategory, sourcePattern, sourcePronunciation, sourceReading as vocabularyReading, sourceSpelling, visibleSourceNotes } from './source-clarifications.mjs';
import { foldKana, matchesStudyAnswer, normalizeTyped } from './study-answers.mjs';
import { conjugationPracticeUrl } from './course-verbs.mjs';
export { matchesStudyAnswer as matchesDailyAnswer, normalizeTyped } from './study-answers.mjs';

const starter = new Set([
  'y1-l15-g002', 'y2-l25-g001', 'y3-l43-g001', 'y4-l6-g002', 'y2-l21-v001', 'y4-l6-v002',
  'y1-l01-g003', 'y1-l19-g002', 'y2-l30-g001', 'y2-l32-g001', 'y3-l47-g001'
]);

const supplement = 'AI 補充說明';
const sharedSpellings = [
  [['y1-l03-v013', 'y1-l03-v025'], ['お手洗い', 'おてあらい', 'トイレ'], 'お手洗い／トイレ'],
  [['y1-l06-v025', 'y1-l06-v026'], ['牛乳', 'ぎゅうにゅう', 'ミルク'], '牛乳／ミルク'],
  [['y1-l11-v025', 'y1-l11-v026'], ['エアメール', '航空便', 'こうくうびん'], 'エアメール／航空便'],
  [['y3-l3-v068', 'y4-l11-v038'], ['やはり', 'やっぱり'], 'やはり／やっぱり'],
  [['y2-l26-v028'], ['具合が悪い', 'ぐあいがわるい'], '気分が悪い／具合が悪い',
    '身體不適時，「気分が悪い」和「具合が悪い」都自然。「気分が悪い」常用於噁心、想吐，也可指因某件事而感到不愉快。「具合が悪い」可以泛指身體狀況欠佳。']
];
const equivalentWords = new Map(sharedSpellings.flatMap(([ids, forms, model, note]) => ids.map(id => [id, { forms, model, note }])));

function spellingText(value) {
  return value.normalize('NFKC').replace(/\[([^\[\]」\n]+)」/gu, '[$1]');
}

function writtenForms(value, reference = value) {
  const text = spellingText(value);
  const parts = [...text.matchAll(/\[([^\[\]]+)\]/gu)];
  const references = [...spellingText(reference).matchAll(/\[([^\[\]]+)\]/gu)];
  // Optional wording can be included independently. The headword can also
  // show the ～ marker for an example frame which was dropped in the kana.
  let forms = [''];
  let end = 0;
  for (const [index, part] of parts.entries()) {
    const base = text.slice(end, part.index);
    const source = references.length === parts.length ? references[index][1] : '';
    const frame = /[~〜]/u.test(part[1] + source);
    forms = forms.flatMap(form => frame ? [form + base] : [form + base, form + base + part[1]]);
    end = part.index + part[0].length;
  }
  return forms.map(form => form + text.slice(end));
}

const isJapanese = value => /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(value);
const hasOpenSlot = value => /^-|[~〜…⋯]|[.・_]{2,}/u.test(value.normalize('NFKC').trim());
const hasStudyMarkup = value => /[\[\]()*／/〔〕]/u.test(value.normalize('NFKC'));
const completeForm = value => isJapanese(value) && !hasOpenSlot(value) && !hasStudyMarkup(value);

function splitReference(value) {
  const reference = value.match(/\s*[［\[][＊*]\s*([^\]］]+)[\]］]\s*$/u);
  return reference ? [value.slice(0, reference.index).trim(), reference[1].trim()] : [value];
}

const verbGroupNotes = {
  I: '第 I 類動詞（五段動詞）。',
  II: '第 II 類動詞（一段動詞）。',
  III: '第 III 類動詞（する、来る及相關動詞）。'
};

function vocabularyNote(item, display) {
  if (display?.note) return display.note;
  const note = clean(visibleSourceNotes(item));
  if (/^(?:來源字形註記|學校 PDF 的品詞欄)/u.test(note)) return '';
  return verbGroupNotes[note.normalize('NFKC')] || note;
}

function transferActivity(item, vocabulary, frame) {
  if (!vocabulary) return grammarTransfers[item.id]
    || '想一個你可能遇到的情況，試用這個句型在該情況說一句。最後檢查前後接續和語氣。';
  if (vocabularyTransfers[item.id]) return vocabularyTransfers[item.id];
  if (frame) return '換一個情境，填入不同的人物、事物、數量或動作，試用這個說法講一句完整的話。';
  const category = clean(sourceCategory(item));
  if (category.startsWith('動詞')) return '想一個昨天發生或明天可能出現的情況，用這個動詞說一句。留意動詞形式，以及人物、事物和助詞的搭配。';
  if (/形容|^[いな]形/u.test(category)) return '想一個符合這個形容詞的情況，用它描述事物、狀態或感受。留意修飾名詞和放在句尾時的形式。';
  if (/名詞/u.test(category)) return '想像和朋友交談時會在哪種情況提起它，用這個詞說一句。試加上人物、地點或動作。';
  return '想一個在生活中會用到這個詞的情況，先說一遍，再試換一個人物或時間。';
}

function prepareGap(lines, definition) {
  if (!definition) return null;
  const [ja, answer, tip, alternatives = [], hint] = definition;
  const example = lines.find(line => line.ja === ja);
  if (!example || ja.split(answer).length !== 2) return null;
  const cue = ja.replace(answer, '＿＿');
  if ([answer, ...alternatives].some(form => normalizeTyped(cue).includes(normalizeTyped(form)))) return null;
  return { answer, alternatives, cue, tip, formHint: hint, example };
}

function prepareAlternateGap(gap, alternate) {
  if (!gap || !alternate) return null;
  const example = { ja: alternate.ja, zh: alternate.zh, editorial: true, sourceLabel: supplement };
  const prepared = prepareGap([example], [alternate.ja, alternate.answer || gap.answer, alternate.tip || gap.tip,
    alternate.alternatives || gap.alternatives, alternate.hint]);
  return prepared ? { ...prepared, situation: alternate.situation, mistakes: alternate.mistakes, practice: alternate.practice } : null;
}

export function* dailyMaterialEntries(catalog, items, getReading) {
  const lessons = new Map(catalog.map(lesson => [lesson.key, lesson]));
  const eligibleItems = dailySourceItems(items);
  const examplesByItem = new Map(eligibleItems.filter(item => item.type === 'grammar')
    .map(item => [item.id, schoolExamples(item)]));
  const contexts = resolveVocabularyContexts(catalog, eligibleItems, examplesByItem, getReading);
  for (const item of eligibleItems) {
    const lesson = lessons.get(lessonKey(item));
    const vocabulary = item.type === 'vocabulary';
    const display = vocabulary ? vocabularyHeadwordDisplay[item.id] : null;
    const sourceSpellingText = clean(display?.term || sourcePattern(item) || sourceSpelling(item) || item.kana);
    const [sourceTerm, relatedTerm] = vocabulary ? splitReference(sourceSpellingText) : [sourceSpellingText];
    if (!lesson || !item.id || !sourceTerm || !isJapanese(sourceTerm)) continue;
    const sourceMeaning = clean(display?.meaning || vocabularyFrameGlosses[item.id] || item.meaningZh);
    const [meaning, relatedMeaning] = vocabulary ? splitReference(sourceMeaning) : [sourceMeaning];
    const [sourceReading, relatedReading] = splitReference(clean(vocabularyReading(item)));
    const reading = vocabularyReadingVariants[item.id]?.[0]
      || (item.id === 'y4-l10-v002' ? sourceReading.replace(/\.{2,}$/u, '') : sourceReading);
    const termForms = vocabulary ? writtenForms(sourceTerm) : [];
    // A bracketed collocation may be the entire kanji field, with the
    // actual word already supplied in kana.
    const term = vocabulary && !termForms.some(isJapanese) && writtenForms(reading, sourceTerm).some(completeForm)
      ? `${reading}${sourceTerm}` : sourceTerm;
    const frame = vocabulary && hasOpenSlot(term) && !writtenForms(term).some(completeForm);
    const spelling = normalizeTyped(term);
    const gloss = normalizeTyped(meaning);
    const pronunciation = normalizeTyped(reading);
    if (vocabulary && (!meaning || spelling === gloss && (!pronunciation || pronunciation === spelling))) continue;
    const equivalent = equivalentWords.get(item.id);
    const counters = counterReadings.get(item.id);
    const written = vocabulary && !frame ? writtenForms(term).filter(completeForm) : [];
    const read = vocabulary && !frame && !counters ? (vocabularyReadingVariants[item.id]
      || writtenForms(reading, term).filter(completeForm)) : [];
    const spellings = vocabulary && !frame ? [...new Set(vocabularyWrittenAlternatives[item.id]
      || [...written, ...read, ...equivalent?.forms || []])] : [];

    const reviewedSentences = targetedSchoolExamples[item.id] || [];
    const lines = vocabulary ? schoolExamples(item) : examplesByItem.get(item.id).map(line => ({
      ...line, target: line.ja === gaps[item.id]?.[0] || reviewedSentences.includes(line.ja)
    }));
    const gap = prepareGap(lines, gaps[item.id]);
    const alternateGap = prepareAlternateGap(gap, alternateGaps[item.id]);
    const extra = vocabulary ? vocabularyExamples[item.id] : grammarModels[item.id];
    const supplementalExample = extra ? [{
      ja: extra[0], zh: extra[1], question: extra[2], target: !vocabulary, editorial: true, sourceLabel: supplement
    }] : [];
    const examples = [...lines, ...contexts.get(item.id) || [], ...supplementalExample];
    const example = gap?.example || examples.find(line => line.ja.length <= 140 && line.zh.length <= 100) || examples[0];
    const applyExamples = vocabulary ? [] : examples.filter(line => line.question || /[。！!？?][」』]?$/u.test(line.ja))
      .sort((first, second) => Number(second.target) - Number(first.target));
    const related = display?.related || (relatedTerm
      ? `相關詞「${relatedTerm}${relatedReading ? `（${relatedReading}）` : ''}」${relatedMeaning ? `指${relatedMeaning}` : ''}。` : '');
    const explanation = [clean(item.explanationZh) || (vocabulary ? vocabularyNote(item, display) : ''), related, equivalent?.note].filter(Boolean).join('\n');
    if (!vocabulary && !example && !meaning) continue;
    yield [item.id, {
      id: item.id, year: lesson.schoolYear, book: lesson.book, lesson: lesson.lesson, lessonKey: lesson.key,
      type: item.type, term, meaning, reading: counters ? '' : reading, read, counters, example, examples, applyExamples, explanation, source: materialUrl(item),
      speech: vocabulary && !frame ? normalizeTyped(counters?.[0]?.[2] || sourcePronunciation(item) || read[0] || written[0] || '') : undefined,
      featured: starter.has(item.id), clue: vocabularyClues[item.id],
      production: vocabulary && (frame ? spelling !== gloss : spellings.length > 0
        && spellings.every(variant => !gloss.includes(normalizeTyped(variant)))),
      spellings, equivalent, frame, gap, alternateGap, transfer: transferActivity(item, vocabulary, frame)
    }];
  }
}

export function buildDailyMaterials(catalog, items, getReading) {
  return new Map(dailyMaterialEntries(catalog, items, getReading));
}

export function dailyModes(material) {
  if (material.type === 'grammar') {
    return [...(material.gap ? ['gap'] : []), ...(material.applyExamples.length ? ['apply'] : []),
      material.example ? 'context' : 'meaning'];
  }
  const readings = material.read;
  const canRead = material.counters || !material.frame && readings.length && safeHint(material.term, readings);
  return [...(material.production ? ['produce'] : []), ...(canRead ? ['reading'] : []), 'meaning'];
}

export function chooseMode(material, lastMode, modeHint) {
  const modes = dailyModes(material);
  if (!lastMode && modes.includes(modeHint)) return modeHint;
  const index = modes.indexOf(lastMode);
  return modes[(index + 1) % modes.length];
}

export function dailyVariantCount(material, mode) {
  if (mode === 'gap' && material.alternateGap) return 2;
  if (mode === 'produce' && vocabularyProductionContexts[material.id]) return vocabularyProductionContexts[material.id].length;
  if (mode === 'reading' && material.counters) return material.counters.length;
  if (mode === 'apply') return Math.max(1, material.applyExamples.length);
  if (mode === 'context') return Math.max(1, material.examples.length);
  return 1;
}

function safeHint(hint, answers) {
  const normalized = normalizeTyped(hint).replace(/[ァ-ヶ]/gu, foldKana);
  return answers.some(answer => normalized.includes(normalizeTyped(answer).replace(/[ァ-ヶ]/gu, foldKana))) ? undefined : hint;
}

function translationInstruction(example, id) {
  const exchange = /[。！？!?]\s*(?:…|[ABＡＢ][:：])/u.test(example.ja);
  const passage = (example.ja.match(/[。！!？?]+/gu)?.length || 0) > 1;
  const content = exchange ? '這段對話' : passage ? '這段內容' : '這個意思';
  const goal = example.target && grammarRecall[id];
  if (goal) return exchange || passage ? `${goal}用日文把${content}說完整。` : goal;
  return example.target ? `先回想這課的用法，再用日文表達${content}。` : `試用日文表達${content}。`;
}

const missingTranslation = {
  pattern: /^(?:|[\p{P}\p{S}\p{N}]+|[ぁあ]{3,}|あいうえお|asdf|qwerty|xyz|唔知|唔識|不知道|未作答)$/iu,
  explanation: '輸入欄未見對題意的日文作答。可以安排再練。下次若選擇先口答，可留空再自行核對。', reason: 'blank'
};

const translationFragment = {
  pattern: /^(?:です(?:か|ね|よ)?|でした(?:か)?|でしょう(?:か)?|だ|だった|ます(?:か)?|ました(?:か)?|ません(?:か|でした)?|ください|下さい|ように)$/u,
  explanation: '這裏只有句尾。請補上題目要求表達的內容，再用相應的語氣收句。', reason: 'form'
};

const emptyCloze = { answers: [], explanation: '句子的前後文已寫出來。請在中間補上空格所需的形式。', reason: 'form' };
const clozeContextSpellings = {
  'わたしは教師': ['私は教師', 'わたしはきょうし', '私はきょうし', '私は、教師', 'わたしは、教師'],
  'わたしは看護師': ['私は看護師', 'わたしはかんごし', '私はかんごし', '私は、看護師', 'わたしは、看護師'],
  '教室に': ['きょうしつに'],
  'もいいです。': ['も良いです。', 'もよいです。']
};

const compactClozeContext = value => value.normalize('NFKC').replace(/\s+/gu, '');
const normalizeClozeContext = value => compactClozeContext(value).replace(/[。.!]+$/gu, '');
function clozeSlot(cue) {
  const [before, after] = cue.split('＿＿');
  const spellings = value => [value, ...clozeContextSpellings[value] || []];
  return { prefixes: spellings(before).map(compactClozeContext), suffixes: spellings(after).map(normalizeClozeContext) };
}

function answerInCloze(slot, draft) {
  const text = normalizeClozeContext(draft);
  const prefix = slot.prefixes.find(variant => text.startsWith(variant));
  const suffix = slot.suffixes.find(variant => text.endsWith(variant));
  if (prefix === undefined || suffix === undefined || text.length < prefix.length + suffix.length || !prefix && !suffix) return undefined;
  if (text.endsWith('?') && !suffix.endsWith('?')) return undefined;
  return text.slice(prefix.length, text.length - suffix.length);
}

export function evaluateDailyDraft(prompt, draft) {
  const answer = normalizeTyped(draft);
  if (!answer && (!prompt.semanticCheckpoint || typeof draft !== 'string' || !draft.trim())) return { reveal: 'blank' };
  if (prompt.answers) {
    if (prompt.katakana && answer !== prompt.katakana && matchesStudyAnswer(answer, [prompt.katakana])) {
      return { reveal: 'mistake', mistake: prompt.mistakes.length - 1 };
    }
    const exact = matchesStudyAnswer(answer, prompt.answers);
    if (exact) return { reveal: 'match' };
    const inside = prompt.cloze ? answerInCloze(prompt.cloze, draft) : undefined;
    if (inside === '') return { reveal: 'mistake', mistake: prompt.mistakes.length - 1 };
    if (inside && matchesStudyAnswer(inside, prompt.answers)) return { reveal: 'match' };
    const mistake = prompt.mistakes?.findIndex(entry => matchesStudyAnswer(inside ?? answer, entry.answers)) ?? -1;
    return mistake < 0 ? { reveal: 'compare' } : { reveal: 'mistake', mistake };
  }
  if (prompt.answerModel && prompt.answerLanguage === 'ja' && prompt.referenceType !== 'pattern'
    && (matchesStudyAnswer(answer, [prompt.answer]) || prompt.production?.knownEquivalent?.test(answer))) return { reveal: 'match' };
  if (prompt.production?.alternative?.test(answer)) return { reveal: 'alternative' };
  const knownMistake = prompt.production?.mistakes?.findIndex(({ pattern }) => pattern.test(answer)) ?? -1;
  if (knownMistake >= 0) return { reveal: 'mistake', mistake: knownMistake };
  const text = draft.normalize('NFKC').replace(/\s+/gu, '');
  const mistake = prompt.features?.findIndex(({ pattern }) => !pattern.test(text)) ?? -1;
  return mistake < 0 ? { reveal: 'self' } : { reveal: 'missing', mistake };
}

export function dailyDiagnosticReason(prompt, draft, evaluated = evaluateDailyDraft(prompt, draft)) {
  if (evaluated.reveal === 'blank') return 'blank';
  if (evaluated.reveal === 'alternative') return 'meaning';
  if (evaluated.reveal === 'missing') return 'form';
  if (evaluated.reveal === 'mistake') {
    const known = (prompt.mistakes || prompt.production?.mistakes)?.[evaluated.mistake];
    return known?.reason || (known && prompt.cloze ? 'form' : undefined);
  }
}

export function evaluateDailyRecast(prompt, draft) {
  const answer = normalizeTyped(draft);
  return Boolean(prompt.form && answer && (matchesStudyAnswer(answer, [prompt.answer]) || prompt.production?.recast?.test(answer)));
}

export function canDailyRecast(prompt, reveal) {
  return Boolean(prompt.form && ['alternative', 'missing', 'mistake'].includes(reveal));
}

export function dailyPrompt(material, mode, variant = 0) {
  const { term, meaning, reading, clue } = material;
  const gap = variant % dailyVariantCount(material, 'gap') ? material.alternateGap : material.gap;
  const examples = mode === 'apply' ? material.applyExamples : material.examples;
  const example = examples[variant % dailyVariantCount(material, mode)] || material.example;
  if (mode === 'gap' && gap) {
    const answers = [gap.answer, ...gap.alternatives];
    const practice = gap.practice || (gap.answer === material.gap.answer ? clozeFormPractice[material.id] : undefined);
    const formPractice = practice ? { source: conjugationPracticeUrl(practice[0], practice[1]), label: practice[2] } : undefined;
    return {
      label: '文法填空', question: gap.situation || clozeSituations[material.id], cue: gap.cue, language: 'ja', context: gap.example.zh,
      answers, answer: gap.answer, answerLanguage: 'ja', explanation: gap.tip, editorial: true,
      mistakes: [...gap.mistakes || clozeMistakes[material.id], emptyCloze], formPractice, cloze: clozeSlot(gap.cue),
      hint: safeHint(gap.situation ? gap.formHint || clozeHints[material.id] : clozeHints[material.id] || gap.formHint, answers),
      example: gap.example, transfer: clozeTransfers[material.id]
    };
  }
  if (mode === 'apply' && example) {
    const exactReview = material.year === 4 ? yearFourExampleReviews[example.ja] : undefined;
    const targeted = example.target || exactReview?.targeted;
    const reviewedProduction = productionRecasts[material.id];
    const recast = targeted && reviewedProduction?.model === example.ja ? reviewedProduction : exactReview;
    const checks = productionChecks[material.id]?.[example.ja] || [];
    const fallback = material.year === 4 ? yearFourOffTopicReplies : [];
    const production = { ...recast, mistakes: [...recast?.mistakes || [], ...checks, ...fallback, missingTranslation, translationFragment] };
    const review = !targeted && openTranslationStretches[material.id];
    const stretch = actorReversalPractice[example.ja] || (review?.model === example.ja ? review : undefined);
    const itemPoint = yearFourReviewPoints[material.id];
    const checklist = production?.criteria || (itemPoint ? [itemPoint] : targeted ? openCriteria.targeted : openCriteria.translation);
    const criteria = checklist.length > 1 ? checklist : [...checklist, targeted
      ? '有用到這課指定的形式嗎？' : '有保留原意的時間和語氣嗎？'];
    return {
      label: targeted ? '文法回想' : '日文回譯', question: exactReview?.question || translationInstruction(example, material.id), cue: example.zh, language: 'zh-HK',
      ...(targeted ? {
        form: term,
        features: exactReview?.features || grammarFeatures[material.id]?.filter(({ pattern }) => pattern.test(example.ja.normalize('NFKC').replace(/\s+/gu, '')))
      } : { lessonTopic: term }),
      answer: example.ja, answerLanguage: 'ja', answerModel: true,
      example: targeted && !example.target ? { ...example, target: true } : example, production, stretch, criteria,
      semanticCheckpoint: production.criteria?.[0] || itemPoint || example.zh,
      hint: targeted ? grammarHints[material.id] || '先找出誰做了甚麼，再按句型決定動詞形式和語氣。'
        : '先找出人物、動作和時間，再想用甚麼語氣表達。'
    };
  }
  if (mode === 'context' && example) return {
    label: '文法理解', question: '試用自己的話說出這段日文的意思。', cue: example.ja, language: 'ja',
    answer: example.zh, answerLanguage: 'zh-HK', answerModel: true, example,
    criteria: openCriteria.interpretation,
    ...(example.target ? {} : { lessonTopic: term }),
    hint: example.target ? '先找出句子的主語和動作，再說說這個句型加上了甚麼意思。'
      : '先找出句子的主語和動作，再留意整段說話的語氣。'
  };
  if (mode === 'reading' && material.counters) {
    const [cue, sampleMeaning, ...answers] = material.counters[variant % material.counters.length];
    const number = /^(110|119)番$/u.test(cue);
    return {
      label: number ? '號碼讀音' : '數量讀音',
      question: number ? '試讀出這個號碼。' : '試讀出數字連同量詞的完整讀音。',
      cue, language: 'ja', context: sampleMeaning,
      answers, answer: answers.join('／'), answerLanguage: 'ja', audio: answers[0], referenceType: 'reading',
      hint: number ? '想想在日語中通常怎樣稱呼這個緊急通報號碼。' : '留意數字放在量詞前時，兩者的讀音會不會變。'
    };
  }
  if (material.frame && ['produce', 'reading'].includes(mode)) {
    const model = material.examples.find(line => !hasOpenSlot(line.ja) && /[。！？!?][」』]?$/u.test(line.ja));
    return {
      label: '日文應用', question: '想一個情境，用本課這個說法講或寫一句完整的日文。', cue: meaning, language: 'zh-HK',
      answer: model?.ja || term, answerLanguage: 'ja', answerModel: true,
      criteria: openCriteria.frame,
      referenceType: model ? 'example' : 'pattern', audio: model?.ja || '', example: model,
      hint: '先想想這個說法可以用在甚麼情況，再決定要加上哪些內容。'
    };
  }
  if (mode === 'produce') {
    const context = vocabularyProductionContexts[material.id]?.[variant % dailyVariantCount(material, mode)];
    const katakana = /^[ァ-ヺー・]+$/u.test(term) ? normalizeTyped(term) : undefined;
    const mistakes = vocabularyProductionMistakes[material.id] || [];
    const [ja, zh] = context?.model || [];
    return {
      label: '中 → 日', question: material.equivalent ? '這個意思有幾種說法。試答其中一個。' : '這個意思在本課用哪個詞？',
      cue: context?.sentence || meaning, language: 'zh-HK', context: context?.sentence ? undefined : safeHint(context?.cue || clue, material.spellings),
      answers: material.spellings, answer: material.equivalent?.model || term, answerLanguage: 'ja', audio: material.speech,
      example: ja ? { ja, zh, editorial: true, sourceLabel: supplement } : example,
      explanation: context?.explanation || material.equivalent?.note, vocabularyContrast: context?.contrast,
      ...(katakana ? { katakana, mistakes: [...mistakes, { answers: [], explanation: `讀音吻合。這個詞慣用片假名，寫作「${katakana}」。請按參考寫一遍。` }] } : { mistakes }),
      hint: safeHint('想像在甚麼場合會用到這個詞，再試着說出它。', material.spellings)
    };
  }
  if (mode === 'reading') {
    const answers = material.read;
    if (!answers.length) return dailyPrompt(material, 'meaning');
    return {
      label: '漢字讀音', question: '試讀出這個詞。', cue: term, language: 'ja', context: safeHint(meaning, answers),
      answers, answer: vocabularyReadingVariants[material.id] ? answers.join('／') : hasOpenSlot(reading) ? answers[0] || reading : reading,
      answerLanguage: 'ja', audio: material.speech, mistakes: vocabularyReadingMistakes[material.id], example,
      hint: safeHint('留意這個詞的漢字組合和送假名，再逐部分讀。', answers)
    };
  }
  const opinion = material.id === 'y2-l21-v001' && mode === 'meaning';
  return {
    label: material.type === 'grammar' ? '文法理解' : '日 → 中',
    question: material.type === 'grammar' ? '這個句型可以用來表達甚麼？' : material.frame
      ? '試說出這個說法在本課的意思。' : '試說出這個詞在本課的意思。',
    cue: term !== meaning ? term : reading || term, language: 'ja', answer: meaning, answerLanguage: 'zh-HK', example,
    criteria: openCriteria.gloss,
    ...(opinion ? {
      question: '試說明這個詞在下面的句子中表達甚麼。', context: '明日は晴れると思います。', contextLanguage: 'ja',
      semanticCheckpoint: '原答有說出這是說話者對明天天氣的看法或估計嗎？'
    } : {}),
    ...(material.type === 'vocabulary' ? {
      audio: example && !hasOpenSlot(example.ja) && !hasStudyMarkup(example.ja) ? example.ja : material.speech || ''
    } : {}),
    hint: safeHint('想一個可能用到它的情況，再用自己的話說明。', [meaning])
  };
}
