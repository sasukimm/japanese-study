import { vocabularyExamples } from './daily-context-exercises.mjs';
import { clarifiedSourceExample } from './source-clarifications.mjs';
import { escapeHtml } from './study-content.mjs';

const sentenceKey = text => String(text ?? '').normalize('NFKC').replace(/[\p{P}\s]+/gu, '');

export function studyVocabularyExampleHtml(item, { collapsible = false } = {}) {
  if (!Object.hasOwn(vocabularyExamples, item.id)) return '';
  const [ja, zh] = vocabularyExamples[item.id];
  const target = sentenceKey(ja);
  if (item.examples?.some(example => sentenceKey(clarifiedSourceExample(item, example)?.ja) === target)) return '';
  const pair = `<p lang="ja">${escapeHtml(ja)}</p><p lang="zh-HK">${escapeHtml(zh)}</p>`;
  return collapsible
    ? `<details class="study-vocabulary-example"><summary>AI 補充例句</summary>${pair}</details>`
    : `<section class="study-vocabulary-example"><h3>AI 補充例句</h3>${pair}</section>`;
}
