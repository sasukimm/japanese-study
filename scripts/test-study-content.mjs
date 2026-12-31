import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {sourceEditorialNotes} from '../src/source-clarifications.mjs';
import {studyDetailsHtml,studySearchText} from '../src/study-content.mjs';
import {studyVocabularyExampleHtml} from '../src/study-vocabulary-examples.mjs';
import {vocabularyExamples} from '../src/daily-context-exercises.mjs';

const root=resolve(import.meta.dirname,'..');
const manifest=JSON.parse(await readFile(resolve(root,'data/manifest.json'),'utf8'));
const fields=['notes','examples','table','subpatterns','comparison','transformations','reference','sections','content'];
const strings=value=>typeof value==='string'?[value]:value&&typeof value==='object'?Object.values(value).flatMap(strings):[];
const escaped=value=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
let checked=0;
for(const lesson of manifest.lessons)for(const type of ['vocabulary','grammar','reference']){
  if(!lesson[type])continue;
  for(const item of JSON.parse(await readFile(resolve(root,lesson[type]),'utf8'))){
    const html=studyDetailsHtml(item),search=studySearchText(item);
    const editorialNotes=sourceEditorialNotes(item);
    for(const field of fields)for(const text of strings(item[field])){
      assert.ok(html.includes(escaped(text)),`${item.id}: ${field} text is available in details`);
      const editorial=field==='notes'&&editorialNotes.includes(text);
      assert.equal(search.includes(text),!editorial,`${item.id}: ${field} search visibility`);
    }
    checked++;
  }
}
const unsafe=studyDetailsHtml({notes:['<img src=x onerror="alert(1)">'],source:{filename:'<school>.pdf'}});
assert.ok(!unsafe.includes('<img'),'source content cannot become executable HTML');
assert.ok(unsafe.includes('&lt;school&gt;.pdf'),'source attribution is escaped');
for (const id of ['y1-l01-v015','y2-l21-v001','y3-l1-v005','y4-l5-v004']) {
  const [ja, zh] = vocabularyExamples[id];
  const record = {id, notes:['學校教材備註']};
  const details = studyDetailsHtml(record, {additionalExampleHtml:studyVocabularyExampleHtml(record)});
  assert.ok(details.includes('學校教材備註') && details.includes('AI 補充例句'));
  assert.ok(details.includes(`<p lang="ja">${ja}</p>`) && details.includes(`<p lang="zh-HK">${zh}</p>`));
  assert.match(studyVocabularyExampleHtml(record,{collapsible:true}), /^<details/);
  assert.equal(studyVocabularyExampleHtml({...record,examples:[{ja,zh}]}), '', 'the school example takes precedence for a duplicate sentence');
}
console.log(`Study content tests passed: ${checked} records retain searchable notes, examples, tables, and nested reference content.`);
