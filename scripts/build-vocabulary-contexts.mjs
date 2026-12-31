import { buildCatalog } from '../src/course-catalog.mjs';
import { buildVocabularyContextIndex, dailySourceItems, schoolExamples } from '../src/daily-context.mjs';

export function publicVocabularyContextIndex({ manifest, groups }) {
  const items = manifest.lessons.flatMap(lesson => ['vocabulary', 'grammar'].flatMap(type =>
    (groups[lesson[type]] || []).map(item => ({ ...item, type }))));
  const eligibleItems = dailySourceItems(items);
  const catalog = buildCatalog(manifest, items);
  const examplesByItem = new Map(eligibleItems.filter(item => item.type === 'grammar')
    .map(item => [item.id, schoolExamples(item)]));
  return buildVocabularyContextIndex(catalog, eligibleItems, examplesByItem, path => groups[path]);
}
