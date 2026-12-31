import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { publicVocabularyContextIndex } from './build-vocabulary-contexts.mjs';
import { buildCatalog } from '../src/course-catalog.mjs';
import { dailySourceItems, readVocabularyContextIndex, schoolExamples, vocabularyContexts } from '../src/daily-context.mjs';

const boot = JSON.parse(await readFile(new URL('../data/course-boot.json', import.meta.url), 'utf8'));
const items = dailySourceItems(boot.manifest.lessons.flatMap(lesson => ['vocabulary', 'grammar'].flatMap(type =>
  boot.groups[lesson[type]].map(item => ({ ...item, type })))));
const catalog = buildCatalog(boot.manifest, items);
const examples = new Map(items.map(item => [item.id, schoolExamples(item)]));
const reading = path => boot.groups[path];
const index = publicVocabularyContextIndex(boot);
const decodedPointers = index.vocabulary.map(([id, , refs]) => [id, refs.map(ref => {
  const [source, offset] = index.pointers[ref];
  return [...index.sources[source], offset];
})]);
assert(index.vocabulary.length > 100, 'the build contains real public vocabulary matches');
assert.deepEqual(readVocabularyContextIndex(index, catalog, items, examples, reading),
  vocabularyContexts(catalog, items, examples, reading), 'every example and its ordering survives precomputation');
assert.deepEqual(readVocabularyContextIndex(index, catalog, items, examples),
  vocabularyContexts(catalog, items, examples), 'the separate lesson data fallback keeps school examples');

const [wordWithReading, readingPointers] = decodedPointers.find(([, pointers]) => pointers.some(([kind]) => kind === 'reading'));
const [, lessonKey, paragraphIndex] = readingPointers.find(([kind]) => kind === 'reading');
const lesson = catalog.find(lesson => lesson.key === lessonKey);
const changedReading = structuredClone(reading(lesson.reading));
changedReading.paragraphs[paragraphIndex].zh += '（更新）';
const resolveWithChangedReading = readVocabularyContextIndex(index, catalog, items, examples,
  path => path === lesson.reading ? changedReading : reading(path));
const paragraphLink = `#/lesson/${lessonKey}/reading?item=paragraph${paragraphIndex + 1}&mode=extension`;
assert(!resolveWithChangedReading.get(wordWithReading)?.some(example => example.source === paragraphLink),
  'a revised paragraph is not associated with a word using the old match');

const revisedVocabulary = items.map(item => item.id === wordWithReading
  ? { ...item, meaningZh: item.meaningZh + '（更新）' } : item);
assert(!readVocabularyContextIndex(index, catalog, revisedVocabulary, examples, reading).has(wordWithReading),
  'a changed headword gloss cannot inherit the old matches');

const [wordWithSchoolExample, schoolPointers] = decodedPointers.find(([, pointers]) => pointers.some(([kind]) => kind === 'school'));
const [, schoolId, schoolOffset] = schoolPointers.find(([kind]) => kind === 'school');
const changedExamples = new Map(examples);
const original = examples.get(schoolId)[schoolOffset];
changedExamples.set(schoolId, examples.get(schoolId).map((example, offset) =>
  offset === schoolOffset ? { ...example, ja: example.ja + '？' } : example));
assert(!readVocabularyContextIndex(index, catalog, items, changedExamples, reading).get(wordWithSchoolExample)
  ?.some(example => example.ja === original.ja + '？'), 'a shifted or changed school example is rejected');

console.log(`Precomputed public vocabulary contexts match the source for ${index.vocabulary.length} words.`);
