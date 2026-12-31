import { clarifiedSourceExample, questionExplanationText, sourceCategoryClarification, sourceClarificationLabel, sourceClarificationSearchText, sourceEditorialNotes, sourceExampleClarification, sourceMeaningClarification, sourceNoteClarification, sourcePatternClarification, sourceSpellingClarification, visibleSourceNotes } from './source-clarifications.mjs';

export const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

const labels={category:'分類',ko:'こ',so:'そ',a:'あ',do:'ど',counter:'量詞',question:'疑問詞',usage:'用法',notes:'注意',ja:'日文',zh:'中文',title:'標題',content:'內容',pattern:'句型',meaningZh:'中文意思',explanationZh:'解說',examples:'例句',headers:'欄目',rows:'內容',kind:'類別',scale:'程度',affirmative:'肯定',negative:'否定',table:'表格',sections:'分類',subpatterns:'相關句型',comparison:'比較',transformations:'變化',reference:'參考',section:'分類',from:'原形',to:'變化後',note:'注意',form:'詞形'};
Object.assign(labels,{explanation:'解說',reading:'讀音',group:'組別',masu:'ます形',te:'て形',example:'例子',exampleTe:'例子的て形',verbs:'動詞',illustrations:'圖例',children:'細項',number:'編號'});
const labelFor=key=>labels[key]||key;

// Preserve nested school tables and reference sections without inventing content.
export function renderStudyValue(value, item){
  if(value===null||value===undefined)return '';
  if(typeof value!=='object')return escapeHtml(value);
  if(Array.isArray(value)){
    if(!value.length)return '';
    if(value.every(row=>Array.isArray(row)))return tableHtml([],value,item);
    if(item && value.some(example=>sourceExampleClarification(item,example))){
      const tag=value.every(example=>Number.isInteger(example.number)) ? 'ol' : 'ul';
      return `<${tag} class="study-list">${value.map(example=>`<li>${studyExampleHtml(item,example,{context:'example'})}</li>`).join('')}</${tag}>`;
    }
    if(value.every(row=>row&&typeof row==='object'&&!Array.isArray(row))&&!value.some(row=>row.headers||row.rows||row.table||row.sections)){
      const keys=[...new Set(value.flatMap(row=>Object.keys(row)))];
      return tableHtml(keys.map(labelFor),value.map(row=>keys.map(key=>row[key])),item);
    }
    return `<ul class="study-list">${value.map(entry=>`<li>${sourceNoteClarification(item,entry) ? studyNoteHtml(item,entry) : renderStudyValue(entry,item)}</li>`).join('')}</ul>`;
  }
  if(Array.isArray(value.headers)&&Array.isArray(value.rows))return tableHtml(value.headers,value.rows,item);
  return `<dl class="study-fields">${Object.entries(value).map(([key,entry])=>`<dt>${escapeHtml(labelFor(key))}</dt><dd>${renderStudyValue(entry,item)}</dd>`).join('')}</dl>`;
}
function tableHtml(headers,rows,item){
  return `<div class="study-table-wrap" tabindex="0" aria-label="教材表格"><table>${headers.length?`<thead><tr>${headers.map(header=>`<th scope="col">${escapeHtml(header)}</th>`).join('')}</tr></thead>`:''}<tbody>${rows.map(row=>`<tr>${row.map((cell,i)=>`<td${headers[i] === '日文' ? ' lang="ja" data-grammar-context="example"' : ''}>${renderStudyValue(cell,item)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

export function studyCorrectionHtml({ja, zh, title, explanation, label = sourceClarificationLabel, originalLabel = '學校教材原文'}, {showOriginal = true} = {}) {
  return `<div class="source-clarification">
    <strong>${escapeHtml(label)}</strong>
    ${explanation ? `<p>${escapeHtml(explanation)}</p>` : ''}
    ${showOriginal ? `<details class="source-clarification-original">
      <summary>${escapeHtml(originalLabel)}</summary>
      ${title ? `<p lang="ja">${escapeHtml(title)}</p>` : ''}
      ${ja ? `<p lang="ja">${escapeHtml(ja.original)}</p>` : ''}
      ${zh ? `<p>${escapeHtml(zh.original)}</p>` : ''}
    </details>` : ''}
  </div>`;
}

export function studyPatternClarificationHtml(item, options) {
  const clarification = sourcePatternClarification(item);
  return clarification ? studyCorrectionHtml({ja:clarification}, options) : '';
}

export function studyCategoryClarificationHtml(item) {
  const clarification = sourceCategoryClarification(item);
  return clarification ? studyCorrectionHtml({zh:clarification, explanation:`${clarification.corrected}。${clarification.explanation}`}) : '';
}

export function studySpellingClarificationHtml(item, options) {
  const clarification = sourceSpellingClarification(item);
  return clarification ? studyCorrectionHtml({ja:clarification, zh:sourceMeaningClarification(item), title:clarification.reading?.original, explanation:clarification.explanation}, options) : '';
}

export function studyEditorialNotesHtml(item) {
  const notes = sourceEditorialNotes(item);
  return notes.length ? `<details class="study-original"><summary>查看來源校訂紀錄</summary>
    <ul>${notes.map(note => `<li>${escapeHtml(note)}</li>`).join('')}</ul></details>` : '';
}

export function studyNoteHtml(item, note, options){
  const clarification = sourceNoteClarification(item, note);
  if (!clarification) return escapeHtml(note);
  const reference = clarification.reference;
  return `<p>${escapeHtml(clarification.corrected)}</p>
    ${reference ? `<p><a${options?.lessonLink ? ' data-lesson-grammar-link' : ''} href="${escapeHtml(reference.href)}">${escapeHtml(reference.label)}</a></p>` : ''}
    ${studyCorrectionHtml({zh:clarification}, options)}`;
}

export function studyExampleHtml(itemOrId, original, {
  jaClass = '', zhClass = '', hideZh = false, showZh = true, context = '', showOriginal = true
} = {}) {
  const example = clarifiedSourceExample(itemOrId, original);
  const clarification = sourceExampleClarification(itemOrId, original);
  const id = typeof itemOrId === 'string' ? itemOrId : itemOrId?.id;
  const visibleZh = showZh && !hideZh;
  const correction = clarification && (clarification.ja || (visibleZh && clarification.zh));
  return `${example?.ja ? `<p lang="ja"${jaClass ? ` class="${escapeHtml(jaClass)}"` : ''}${context ? ` data-grammar-context="${escapeHtml(context)}" data-grammar-source-id="${escapeHtml(id)}"` : ''}>${escapeHtml(example.ja)}</p>` : ''}
    ${showZh && example?.zh ? `<p${zhClass ? ` class="${escapeHtml(zhClass)}"` : ''}${hideZh ? ' hidden' : ''}>${hideZh ? '' : escapeHtml(example.zh)}</p>` : ''}
    ${correction ? studyCorrectionHtml({ja:clarification.ja, zh:visibleZh ? clarification.zh : undefined,
      explanation:visibleZh ? clarification.explanation : undefined},{showOriginal}) : ''}`;
}

export function studyQuestionExampleHtml(question) {
  return studyExampleHtml(question.exampleSourceId, question.example, {context:'example'});
}

export function studyQuestionExplanationHtml(question) {
  const explanation = questionExplanationText(question);
  return explanation ? `<p data-grammar-context="feedback">${escapeHtml(explanation)}</p>` : '';
}

export function studySupplement(item) {
  if (!item.supplementary) return undefined;
  const fields = Object.entries(item.supplementary).filter(([key]) => key !== 'contentSource'
    && !(item.id === 'y4-l12-g008' && ['explanationZh', '例4參考譯文'].includes(key)));
  return fields.length ? Object.fromEntries(fields) : undefined;
}

// Retain the original line. Keep translated cards distinct from school translations.
export function cardExample(item, example = item?.examples?.[0]) {
  if (example?.zh !== '原文未提供中文翻譯。' || item.supplementary?.contentSource !== 'ai_derived') return example;
  const position = item.examples.indexOf(example) + 1;
  const translation = item.supplementary[`例${position}譯文`];
  return translation ? {...example, zh:'AI 補充說明 · ' + translation} : example;
}

function uniqueSchoolExamples(item) {
  if (!item.subpatterns?.length || !item.examples?.length) return item;
  const collect = node => [...(node.examples || []), ...(node.children || []).flatMap(collect)];
  const nested = new Set(item.subpatterns.flatMap(collect).map(ex => JSON.stringify(ex)));
  return {...item, examples:item.examples.filter(ex => !nested.has(JSON.stringify(ex)))};
}

export function studyDetailsHtml(record, {inline = false, additionalExampleHtml = '', showSource = true} = {}){
  const item = {...uniqueSchoolExamples(record), notes:visibleSourceNotes(record)};
  const fields=['notes','examples','table','subpatterns','comparison','transformations','reference','sections','content'];
  const content=studyPatternClarificationHtml(item)+studyCategoryClarificationHtml(item)+studySpellingClarificationHtml(item)+fields.filter(key=>item[key]?.length||item[key]&&typeof item[key]==='object').map(key=>`<section><h3>${escapeHtml(labelFor(key))}</h3>${renderStudyValue(item[key],item)}</section>`).join('');
  const source=showSource&&item.source?.filename?`<p class="source-note">來源：${escapeHtml(item.source.filename)}${item.source.page?` · 第 ${escapeHtml(item.source.page)} 頁`:''}</p>`:'';
  const original=(item.sourceText?`<details class="study-original"><summary>學校教材原文</summary><p>${escapeHtml(item.sourceText)}</p></details>`:'')+studyEditorialNotesHtml(record);
  const supplement=studySupplement(item);
  const supplementary=(supplement?`<section><h3>AI 補充說明</h3>${renderStudyValue(supplement)}</section>`:'')
    +additionalExampleHtml;
  if (inline) return content + original + supplementary + source;
  return content||original||supplementary?`<details class="library-details"><summary>查看完整內容</summary>${content}${original}${supplementary}${source}</details>`:source;
}
export function studySearchText(item){
  const values=['kana','kanji','title','meaningZh','pattern','explanationZh','sourceText','notes','supplementary','category','examples','table','subpatterns','comparison','transformations','reference','sections','content','book','schoolYear','lesson'];
  const flatten=value=>value&&typeof value==='object'?Object.values(value).flatMap(flatten):[value??''];
  return [...values.flatMap(key=>flatten(key==='notes'?visibleSourceNotes(item):item[key])),sourceClarificationSearchText(item)].join(' ');
}
