import { lessonKey, lessonUrl, materialUrl, parseCourseRoute } from './course-catalog.mjs';
import { clarifiedSourceExample, sourceClarificationLabel, sourceExampleClarification } from './source-clarifications.mjs';
import { readingDisplay } from './reading-corrections.mjs';

export const clean = value => typeof value === 'string' ? value.trim() : '';
const sentence = value => clean(value).replace(/^\d+\s*[)）]\s*/u, '');
const wrongExample = /[×✕✖✗❌△]|(?:^|[\s{｛／/（(])[xXｘＸ](?=[\s)）:：\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])/u;
// Discard notation and known extraction debris before using a pair as a model.
const annotation = /[□＿_⟶⇒→＝=≠｛｝{}［］\[\]／/○〇]|(?:^|\n)\s*[a-dA-DＡ-Ｄ][.．:：]/u;
const knownTranscriptionErrors = /ゲームー|食事ながら|研究室媽|遊游泳/u;
const excludedSchoolExamples = {
  'y4-l6-g004': '今日のテストは「難しい」とか「問題が多すぎる」とか思った学生が多いようです。',
  'y4-l10-g005': '階段の前に1週間から赤い自転車が置いてある。ワットさんが赤い自転車を持っているが、今修理に出してある。だからこの自転車はワットさんの自転車のはずがない。',
  'y4-l11-g004': '春らしい色のバックですね。'
};

function validPair(ja, zh) {
  return ja && zh && ja.length <= 200 && zh.length <= 180 && !wrongExample.test(ja)
    && !annotation.test(ja) && !wrongExample.test(zh) && !/原文未提供|無中文翻譯/u.test(zh)
    && !knownTranscriptionErrors.test(ja) && !knownTranscriptionErrors.test(zh);
}

function* suppliedExamples(item, sourceId) {
  for (const example of item.examples || []) {
    if (sentence(example.ja) === excludedSchoolExamples[sourceId]) continue;
    const clarification = sourceExampleClarification(sourceId, example);
    const display = clarifiedSourceExample(sourceId, example);
    const ja = sentence(display.ja);
    const zh = clean(display.zh);
    if (validPair(ja, zh)) yield { ja, zh, ...(clarification ? { clarification } : {}) };
  }
  for (const node of [...item.subpatterns || [], ...item.children || []]) yield* suppliedExamples(node, sourceId);
}

export function schoolExamples(item) {
  const unique = new Map();
  for (const example of suppliedExamples(item, item.id)) {
    if (!unique.has(example.ja)) unique.set(example.ja, {
      ...example, source: materialUrl(item), sourceLabel: example.clarification ? sourceClarificationLabel : '學校教材例句'
    });
  }
  return [...unique.values()];
}

export const dailySourceItems = items => items.filter(item => item.source?.type === 'school_pdf'
  && ['vocabulary', 'grammar'].includes(item.type));

function publicReadingExample(lesson, data, index) {
  const display = readingDisplay(data);
  const paragraph = display.paragraphs[index];
  const ja = clean(paragraph?.ja);
  const zh = clean(paragraph?.zh);
  if (!validPair(ja, zh)) return null;
  return {
    ja, zh, tokens: paragraph.tokens,
    source: `${lessonUrl(lesson.key, 'reading', `paragraph${index + 1}`)}&mode=extension`,
    sourceLabel: `App 原創延伸閱讀 · ${clean(display.title)} · 第 ${index + 1} 段`,
    ...(display.correction?.index === index ? { clarification: display.correction } : {})
  };
}

function* publicReadingExamples(lesson, data) {
  if (data?.key !== lesson.key || !Array.isArray(data.paragraphs)) return;
  for (const index of data.paragraphs.keys()) {
    const example = publicReadingExample(lesson, data, index);
    if (example) yield example;
  }
}

function words(segmenter, value) {
  return new Set([...segmenter.segment(value.normalize('NFKC'))]
    .filter(token => token.isWordLike).map(token => token.segment));
}

function japaneseWords(segmenter, input) {
  const words = new Set();
  for (const { segment, index, input: text, isWordLike } of segmenter.segment(input.normalize('NFKC'))) {
    if (!isWordLike) continue;
    const before = text[index - 1] || '';
    const after = text[index + segment.length] || '';
    if ([/\p{Script=Han}|[々〆]/u, /\p{Script=Katakana}|ー/u].some(script =>
      script.test(before) && script.test(segment[0]) || script.test(after) && script.test(segment.at(-1)))) continue;
    words.add(segment);
  }
  return words;
}

const foldKana = value => value.normalize('NFKC').replace(/[ァ-ヶ]/gu,
  char => String.fromCodePoint(char.codePointAt(0) - 0x60));

// Reuse a context only when a standalone Japanese word AND a whole Chinese
// gloss agree. Ruby provides extra corroboration; unknown senses stay out.
function candidateHeadword(item) {
  const spelling = clean(item.kanji || item.kana).normalize('NFKC');
  const reading = foldKana(clean(item.kana));
  if (!/^(?:[\p{Script=Han}々〆][\p{Script=Han}々〆\p{Script=Hiragana}ー]+|[\p{Script=Katakana}ー]{2,})$/u.test(spelling)) return null;
  const glosses = clean(item.meaningZh).normalize('NFKC').split(/[、；;\/／，,]/u)
    .map(gloss => gloss.trim()).filter(gloss => /^[\p{Script=Han}]{2,8}$/u.test(gloss));
  return { spelling, reading, glosses };
}

const maxVocabularyExamples = 4;

function rankedContexts(vocabularyKey, contexts) {
  return contexts.sort((left, right) => (left.key !== vocabularyKey) - (right.key !== vocabularyKey)
    || (left.example.sourceLabel !== '學校教材例句') - (right.example.sourceLabel !== '學校教材例句')
    || left.example.ja.length - right.example.ja.length);
}

function preferredExamples(contexts) {
  const unique = new Map();
  for (const { example } of contexts) {
    if (!unique.has(example.ja)) unique.set(example.ja, example);
    if (unique.size === maxVocabularyExamples) break;
  }
  return [...unique.values()];
}

function matchedContexts(catalog, items, examplesByItem, getReading) {
  const jaSegmenter = new Intl.Segmenter('ja', { granularity: 'word' });
  const zhSegmenter = new Intl.Segmenter('zh-Hant-HK', { granularity: 'word' });
  const headwords = new Map();
  const headwordLesson = new Map();
  for (const item of items) {
    if (item.type !== 'vocabulary' || item.source?.type !== 'school_pdf') continue;
    const headword = candidateHeadword(item);
    if (!headword) continue;
    const entry = { id: item.id, key: lessonKey(item), ...headword };
    if (!headwords.has(entry.spelling)) headwords.set(entry.spelling, []);
    headwords.get(entry.spelling).push(entry);
    headwordLesson.set(entry.id, entry.key);
  }

  const result = new Map();
  function index(example, key) {
    const zh = words(zhSegmenter, example.zh);
    const readings = new Map();
    for (const token of example.tokens || []) {
      if (typeof token?.text === 'string' && typeof token?.reading === 'string') {
        const spelling = token.text.normalize('NFKC');
        if (!readings.has(spelling)) readings.set(spelling, new Set());
        readings.get(spelling).add(foldKana(token.reading));
      }
    }
    for (const spelling of japaneseWords(jaSegmenter, example.ja)) {
      const entries = headwords.get(spelling);
      if (!entries) continue;
      const ruby = readings.get(spelling);
      const hasMultipleReadings = new Set(entries.map(entry => entry.reading)).size > 1;
      const senses = entries.filter(entry => (ruby ? ruby.size === 1 && ruby.has(entry.reading) : !hasMultipleReadings)
        && entry.glosses.some(gloss => zh.has(gloss)));
      // If the surrounding translation admits multiple entries with distinct
      // glosses, leave the word for a curated example.
      if (new Set(senses.map(entry => [...entry.glosses].sort().join('／'))).size !== 1) continue;
      for (const entry of senses) {
        const { tokens, ...pair } = example;
        if (!result.has(entry.id)) result.set(entry.id, []);
        result.get(entry.id).push({ key, example: pair });
      }
    }
  }

  for (const item of items) {
    if (item.type === 'grammar') for (const example of examplesByItem.get(item.id) || []) index(example, lessonKey(item));
  }
  if (typeof getReading === 'function') for (const lesson of catalog) {
    if (lesson.reading) for (const example of publicReadingExamples(lesson, getReading(lesson.reading))) index(example, lesson.key);
  }
  return new Map([...result].map(([id, contexts]) =>
    [id, rankedContexts(headwordLesson.get(id), contexts)]));
}

export function vocabularyContexts(catalog, items, examplesByItem, getReading) {
  if (typeof Intl.Segmenter !== 'function') return new Map();
  const matches = matchedContexts(catalog, items, examplesByItem, getReading);
  return new Map([...matches].map(([id, contexts]) => [id, preferredExamples(contexts)]));
}

// The build stores only offsets and content fingerprints. Read the displayed
// text from the current public records, and skip a pointer if the data differs.
function fingerprint(fields) {
  const input = JSON.stringify(fields);
  let value = 2166136261;
  for (let index = 0; index < input.length; index++) {
    value = Math.imul(value ^ input.charCodeAt(index), 16777619);
  }
  return value >>> 0;
}

const wordFingerprint = item => fingerprint([item.kanji, item.kana, item.meaningZh, lessonKey(item)]);
const exampleFingerprint = example => fingerprint([example.ja, example.zh, example.source, example.tokens]);

function pointedExample(lessons, examplesByItem, getReading, kind, id, index) {
  if (kind === 'school') return examplesByItem.get(id)?.[index];
  const lesson = lessons.get(id);
  const data = lesson?.reading && getReading?.(lesson.reading);
  if (data?.key !== id || !Array.isArray(data.paragraphs)) return null;
  return publicReadingExample(lesson, data, index);
}

export function buildVocabularyContextIndex(catalog, items, examplesByItem, getReading) {
  if (typeof Intl.Segmenter !== 'function') throw new Error('Building vocabulary contexts requires Intl.Segmenter.');
  const lessons = new Map(catalog.map(lesson => [lesson.key, lesson]));
  const words = new Map(items.filter(item => item.type === 'vocabulary').map(item => [item.id, item]));
  const contexts = matchedContexts(catalog, items, examplesByItem, getReading);
  const sources = [];
  const sourceIndices = new Map();
  const pointers = [];
  const pointerIndices = new Map();
  const vocabulary = [...contexts].map(([id, matches]) => [id, wordFingerprint(words.get(id)), matches.map(({ example }) => {
    const route = parseCourseRoute(example.source);
    const reading = route.module === 'reading';
    const kind = reading ? 'reading' : 'school';
    const sourceId = reading ? route.key : route.itemId;
    const index = reading ? Number(route.itemId?.slice('paragraph'.length)) - 1
      : examplesByItem.get(sourceId)?.findIndex(candidate => candidate.ja === example.ja && candidate.zh === example.zh);
    const source = pointedExample(lessons, examplesByItem, getReading, kind, sourceId, index);
    if (!source || source.source !== example.source || source.ja !== example.ja || source.zh !== example.zh) {
      throw new Error(`Invalid vocabulary context for ${id}: ${example.source}`);
    }
    if (!sourceIndices.has(sourceId)) {
      sourceIndices.set(sourceId, sources.length);
      sources.push([kind, sourceId]);
    }
    const sourceIndex = sourceIndices.get(sourceId);
    const pointerKey = `${sourceIndex}:${index}`;
    if (!pointerIndices.has(pointerKey)) {
      pointerIndices.set(pointerKey, pointers.length);
      pointers.push([sourceIndex, index, exampleFingerprint(source)]);
    }
    return pointerIndices.get(pointerKey);
  })]);
  return { sources, pointers, vocabulary };
}

export function readVocabularyContextIndex(index, catalog, items, examplesByItem, getReading) {
  const lessons = new Map(catalog.map(lesson => [lesson.key, lesson]));
  const words = new Map(items.filter(item => item.type === 'vocabulary').map(item => [item.id, item]));
  const contexts = new Map();
  const checkedPointers = new Map();
  for (const [id, expectedWord, pointers] of index.vocabulary) {
    const item = words.get(id);
    if (!item || wordFingerprint(item) !== expectedWord) continue;
    const examples = new Map();
    for (const pointer of pointers) {
      if (!checkedPointers.has(pointer)) {
        const [sourceIndex, offset, expected] = index.pointers[pointer];
        const [kind, sourceId] = index.sources[sourceIndex];
        const source = pointedExample(lessons, examplesByItem, getReading, kind, sourceId, offset);
        if (source && exampleFingerprint(source) === expected) {
          const { tokens, ...pair } = source;
          checkedPointers.set(pointer, pair);
        } else {
          checkedPointers.set(pointer, null);
        }
      }
      const pair = checkedPointers.get(pointer);
      if (!pair || examples.has(pair.ja)) continue;
      examples.set(pair.ja, pair);
      if (examples.size === maxVocabularyExamples) break;
    }
    if (examples.size) contexts.set(id, [...examples.values()]);
  }
  return contexts;
}
