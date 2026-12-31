import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {advancedFormSources, advancedPracticeScene, basicVerbForms, buildCourseVerbs, canPracticeConjugation, causativePassiveSource, checkConjugation, findCourseVerbs} from '../src/course-verbs.mjs';
import {buildCatalog, parseCourseRoute} from '../src/course-catalog.mjs';
import {buildDailyMaterials, dailyPrompt, evaluateDailyDraft} from '../src/daily-material.mjs';
import {clozeFormPractice} from '../src/daily-context-targeting.mjs';

const root=resolve(import.meta.dirname,'..');
const read=async path=>JSON.parse(await readFile(resolve(root,path),'utf8'));
const verbs=await read('data/conjugation/verbs.json');
const endings={う:['わ','い','え','お','って','った'],く:['か','き','け','こ','いて','いた'],ぐ:['が','ぎ','げ','ご','いで','いだ'],す:['さ','し','せ','そ','して','した'],つ:['た','ち','て','と','って','った'],ぬ:['な','に','ね','の','んで','んだ'],ぶ:['ば','び','べ','ぼ','んで','んだ'],む:['ま','み','め','も','んで','んだ'],る:['ら','り','れ','ろ','って','った']};
function expectedForms(dictionary,group){
  const stem=dictionary.slice(0,-1);
  if(group==='I'){
    const [a,i,e,o,te,ta]=endings[dictionary.at(-1)];
    return {masu:stem+i+'ます',dictionary,nai:stem+a+'ない',nakatta:stem+a+'なかった',te:dictionary==='行く'||dictionary==='いく'?stem+'って':stem+te,ta:dictionary==='行く'||dictionary==='いく'?stem+'った':stem+ta,potential:stem+e+'る',volitional:stem+o+'う',imperative:stem+e,prohibitive:dictionary+'な',conditional:stem+e+'ば',conditionalNegative:stem+a+'なければ',passive:stem+a+'れる',causative:stem+a+'せる',causativePassive:stem+a+'せられる'};
  }
  if(group==='II')return {masu:stem+'ます',dictionary,nai:stem+'ない',nakatta:stem+'なかった',te:stem+'て',ta:stem+'た',potential:stem+'られる',volitional:stem+'よう',imperative:stem+'ろ',prohibitive:dictionary+'な',conditional:stem+'れば',conditionalNegative:stem+'なければ',passive:stem+'られる',causative:stem+'させる',causativePassive:stem+'させられる'};
  if(dictionary==='する')return {masu:'します',dictionary,nai:'しない',nakatta:'しなかった',te:'して',ta:'した',potential:'できる',volitional:'しよう',imperative:'しろ',prohibitive:'するな',conditional:'すれば',conditionalNegative:'しなければ',passive:'される',causative:'させる',causativePassive:'させられる'};
  const written=dictionary==='来る',ku=written?'来':'く',ki=written?'来':'き',ko=written?'来':'こ';
  return {masu:ki+'ます',dictionary,nai:ko+'ない',nakatta:ko+'なかった',te:ki+'て',ta:ki+'た',potential:ko+'られる',volitional:ko+'よう',imperative:ko+'い',prohibitive:dictionary+'な',conditional:ku+'れば',conditionalNegative:ko+'なければ',passive:ko+'られる',causative:ko+'させる',causativePassive:ko+'させられる'};
}
let checked=0;
for(const verb of verbs)for(const index of [0,1]){
  const expected=expectedForms(verb.forms.dictionary[index],verb.group);
  assert.equal(verb.masu[index],expected.masu,`${verb.id} ます形`);
  for(const [form,value] of Object.entries(verb.forms)){assert.equal(value[index],expected[form],`${verb.id} ${form} ${index?'reading':'written form'}`);checked++;}
}
const quick=await read('data/conjugation/quick-reference.json');
for(const verb of quick.groupI){
  const expected=expectedForms(verb.forms.dictionary,'I');
  for(const [form,value] of Object.entries(verb.forms))assert.equal(value,form.endsWith('Polite')?expected[form.slice(0,-6)].slice(0,-1)+'ます':expected[form],`${verb.masu}: quick ${form}`);
}
const adjective=await read('data/year1/lesson12/grammar.json');
assert.ok(adjective[0].explanationZh.includes('～かったです'));
assert.ok(adjective[0].explanationZh.includes('～くないです'));
assert.ok(adjective[0].explanationZh.includes('～くなかったです'));
assert.ok(!adjective[0].explanationZh.includes('～いかった'));
const honorific=(await read('data/year4/lesson9/grammar.json'))[0];
assert.equal(honorific.pattern,'お～（ますを削除）です');
assert.ok(honorific.notes.some(note=>note.includes('刪除線')));
const stem=(await read('data/year1/lesson13/grammar.json')).find(item=>item.id==='y1-l13-g002');
assert.equal(stem.pattern,'｢ます形｣：Ｖ（ますを削除）');
assert.equal(stem.meaningZh,undefined,'the generated stem summary is not a school meaning');
assert.equal(stem.supplementary.contentSource,'ai_derived');

const {manifest,groups}=await read('data/course-boot.json');
const items=manifest.lessons.flatMap(lesson=>['vocabulary','grammar'].flatMap(type=>
  groups[lesson[type]].map(item=>({...item,type}))));
const sourceById=new Map(items.map(item=>[item.id,item]));
const courseVerbs=buildCourseVerbs(items,verbs);
const surfaceForms=value=>String(value??'').normalize('NFKC').replace(/\[[^\]]*\]|\s+/gu,'').split(/[、/]/u);
assert(courseVerbs.length>=140);
assert.equal(new Set(courseVerbs.map(verb=>verb.id)).size,courseVerbs.length);
assert.deepEqual([...new Set(courseVerbs.map(verb=>verb.year))].sort(),[1,2,3,4]);
for(const verb of courseVerbs){
  const item=sourceById.get(verb.id);
  assert.equal(item?.type,'vocabulary',verb.id);
  assert.match(verb.source,new RegExp(`/vocabulary\\?item=${verb.id}$`));
  assert(surfaceForms(item.kana).some(value=>[verb.masu[1],verb.forms.dictionary[1]].includes(value)),verb.id);
  if(surfaceForms(item.kanji).some(value=>/\p{Script=Han}/u.test(value))){
    assert(surfaceForms(item.kanji).some(value=>[verb.masu[0],verb.forms.dictionary[0]].includes(value)),verb.id);
  }
  const sourceGroup=`${item.category} ${item.notes??''}`.normalize('NFKC').match(/(?:^|\s)(III|II|I)(?=\s|;|$)/u)?.[1];
  if(sourceGroup)assert.equal(verb.group,sourceGroup,verb.id);
  for(const form of Object.keys(basicVerbForms)){
    const [written,kana]=verb.forms[form];
    const suffix={masu:/ます$/u,dictionary:/[うくぐすつぬぶむる]$/u,nai:/ない$/u,te:/[てで]$/u,ta:/[ただ]$/u}[form];
    assert.match(written,suffix,verb.id);
    assert.match(kana,suffix,verb.id);
    assert.equal(checkConjugation(verb,form,written).result,'match',verb.id);
    assert.equal(checkConjugation(verb,form,kana).result,'match',verb.id);
  }
  if(verb.supplemental)assert.equal(verb.forms.imperative,undefined,verb.id);
}
for(const [index,original] of verbs.entries()){
  const runtime=courseVerbs[index];
  assert.equal(runtime.supplemental,false);
  assert.deepEqual(runtime.masu,original.masu);
  for(const [form,values] of Object.entries(original.forms))assert.deepEqual(runtime.forms[form],values,original.id);
}
const named=new Map(courseVerbs.map(verb=>[verb.forms.dictionary[0],verb]));
const advanced = courseVerbs.filter(verb => canPracticeConjugation(verb, 'causativePassive'));
assert.deepEqual(advanced.map(verb => verb.forms.dictionary[0]).sort(),
  ['勉強する', '待つ', '話す', '読む', '走る', '起きる', '運ぶ', '飲む', '書く', '泳ぐ', '帰る', '行く', '食べる', '見る', '来る', 'する'].sort());
assert.equal(sourceById.get(new URL(causativePassiveSource.slice(1), 'http://test.invalid').searchParams.get('item')).type, 'grammar');
for (const verb of advanced) {
  const [long, short, example, zh] = verb.causativePassivePractice;
  assert.deepEqual(verb.forms.causativePassive, long, verb.id);
  assert([long, short].filter(Boolean).some(pair => example.includes(pair[0].slice(0, -1) + 'ました')), verb.id);
  assert(zh.length > 10, verb.id);
  for (const word of [...long, ...short || []]) {
    assert.equal(checkConjugation(verb, 'causativePassive', word).result, 'match', verb.id);
    assert.equal(findCourseVerbs(courseVerbs, word)[0].id, verb.id);
  }
}
const speaking = named.get('話す');
for (const draft of ['話さされる', 'はなさされる']) {
  const check = checkConjugation(speaking, 'causativePassive', draft);
  assert.equal(check.result, 'retry', draft);
  assert.match(check.explanation, /「す」結尾.*「せられる」/u);
}
assert.match(checkConjugation(speaking, 'causativePassive', '話される').explanation, /受身.*使役/u);
assert.match(checkConjugation(speaking, 'causativePassive', 'はなさせる').explanation, /使役形.*受身/u);
assert.equal(checkConjugation(named.get('起きる'), 'causativePassive', '起きさされる').result, 'retry');
assert.equal(checkConjugation(named.get('勉強する'), 'causativePassive', '勉強する').result, 'retry');
assert.equal(checkConjugation(named.get('落ちる'), 'causativePassive', '落ちさせられる').result, 'unavailable');
for (const form of ['potential', 'passive', 'causative']) {
  const target = parseCourseRoute(advancedFormSources[form]);
  assert.equal(sourceById.get(target.itemId).type, 'grammar');
  const chart = courseVerbs.filter(verb => canPracticeConjugation(verb, form));
  assert.equal(chart.length, form === 'passive' ? 7 : 8);
  for (const verb of chart) {
    assert(advancedPracticeScene(verb, form));
    for (const spelling of verb.forms[form]) assert.equal(checkConjugation(verb, form, spelling).result, 'match');
  }
}
assert.match(checkConjugation(named.get('来る'), 'causativePassive', '来られる').explanation, /受身.*使役/u);
assert.equal(checkConjugation(named.get('行く'), 'causativePassive', 'いかされる').result, 'match');
assert.equal(checkConjugation(named.get('書く'), 'causativePassive', '書かされる').result, 'match');
assert.equal(checkConjugation(named.get('書く'), 'passive', '書かされる').result, 'retry');
assert.match(checkConjugation(named.get('食べる'), 'potential', '食べれる').explanation, /会話|會話.*標準形/u);
assert.deepEqual(findCourseVerbs(courseVerbs,'きる').slice(0,2).map(verb=>verb.forms.dictionary[0]),['切る','着る']);
assert.equal(findCourseVerbs(courseVerbs,'ｷﾙ','II')[0].forms.dictionary[0],'着る');
for(const query of ['入る','はいる','入ります','はいります','入って','はいって','入った','はいった','入らない','はいらない','enter'])
  assert.equal(findCourseVerbs(courseVerbs,query)[0].forms.dictionary[0],'入る',query);
for(const [word,group,te,ta,nai] of [
  ['入る','I','入って','入った','入らない'],['帰る','I','帰って','帰った','帰らない'],
  ['切る','I','切って','切った','切らない'],['着る','II','着て','着た','着ない'],
  ['見る','II','見て','見た','見ない'],['借りる','II','借りて','借りた','借りない'],
  ['行く','I','行って','行った','行かない'],['生きる','II','生きて','生きた','生きない'],
  ['ある','I','あって','あった','ない'],['死ぬ','I','死んで','死んだ','死なない'],
  ['来る','III','来て','来た','来ない'],['延期する','III','延期して','延期した','延期しない']
]){
  const verb=named.get(word);
  assert.equal(verb.group,group,word);
  assert.deepEqual([verb.forms.te[0],verb.forms.ta[0],verb.forms.nai[0]],[te,ta,nai],word);
}
for(const draft of ['入りて','はいりて']){
  const check=checkConjugation(named.get('入る'),'te',draft);
  assert.equal(check.result,'retry',draft);
  assert.match(check.explanation,/第 I 組.*「り」.*「って」/u);
}
assert.match(checkConjugation(named.get('行く'),'te','行いて').explanation,/特別的音變/u);
assert.match(checkConjugation(named.get('見る'),'te','見って').explanation,/第 II 組.*直接接「て」/u);
assert.match(checkConjugation(named.get('切る'),'te','切た').explanation,/第 I 組.*「り」換成「って」/u);
const materials=buildDailyMaterials(buildCatalog(manifest,items),items,path=>groups[path]);
for(const [id,[verbId,form]] of Object.entries(clozeFormPractice)){
  assert(Object.hasOwn(basicVerbForms,form),id);
  assert(courseVerbs.some(verb=>verb.id===verbId),id);
  assert.equal(dailyPrompt(materials.get(id),'gap').formPractice.source,`#/conjugation?section=basic&verb=${verbId}&form=${form}`,id);
}
const entering=dailyPrompt(materials.get('y1-l15-g002'),'gap');
for(const draft of ['入りて','はいりて']){
  const result=evaluateDailyDraft(entering,draft);
  assert.equal(result.reveal,'mistake');
  assert.match(entering.mistakes[result.mistake].explanation,/入る（はいる）.*「り」換成「って」/u);
}
assert.equal(dailyPrompt(materials.get('y2-l21-g001'),'gap',1).formPractice.label,'練習「来る」的辭書形');
console.log(`Verified ${courseVerbs.length} source-linked verbs and ${Object.keys(clozeFormPractice).length} Daily practice links.`);
console.log(`Conjugation content tests passed: ${checked} written/read forms, quick references, and source deletion-mark corrections.`);
