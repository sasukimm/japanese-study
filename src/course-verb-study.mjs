import { advancedFormSources, advancedPracticeScene, canPracticeConjugation, checkConjugation, conjugationExplanation, practiceVerbForms } from './course-verbs.mjs';
import { escapeHtml as html } from './study-content.mjs';

const sceneFocus = {
  potential: '用標準可能形表達有能力或有條件做到。', passive: '從受這個動作影響的人或事物出發。',
  causative: '從作出安排或給予許可的人出發。', causativePassive: '從被要求做這件事的人出發。'
};
const sourceLabels = { potential: '可能', passive: '受身', causative: '使役', causativePassive: '使役受身' };

function answerHtml(values, revealed, label = '') {
  return `<div class="conjugation-answer${revealed ? ' revealed' : ''}">
    ${label ? `<small>${label}</small>` : ''}
    <h2 lang="ja">${revealed ? html(values[0]) : '？'}</h2>
    ${revealed && values[1] !== values[0] ? `<p lang="ja">${html(values[1])}</p>` : ''}
  </div>`;
}

function practiceHtml(verb, form, practice) {
  if (practice?.id !== verb.id) return '';
  const scene = advancedPracticeScene(verb, form);
  return `<form class="verb-transform" data-verb-practice="${html(verb.id)}" id="verb-practice-${html(verb.id)}">
    <label for="verb-transform-input">改成 <span lang="ja">${html(practiceVerbForms[form])}</span></label>
    ${scene ? `<p>${html(scene)} ${sceneFocus[form]} 輸入這個動詞的非過去普通形。</p>` : ''}
    <div class="verb-transform-input">
      <input id="verb-transform-input" name="answer" type="text" lang="ja" autocomplete="off"
        autocapitalize="off" spellcheck="false" maxlength="48" value="${html(practice.draft)}">
      <button type="submit">核對</button>
    </div>
    <button type="button" data-verb-reveal aria-expanded="${practice.revealed ? 'true' : 'false'}"
      aria-controls="verb-transform-model">${practice.revealed ? '收起參考' : '查看參考'}</button>
    <div id="verb-transform-feedback" role="status" aria-atomic="true">${practiceFeedbackHtml(verb, form, practice.draft, practice.checked)}</div>
    <div class="verb-transform-model" id="verb-transform-model" ${practice.revealed ? '' : 'hidden'}>${practice.revealed ? practiceModelHtml(verb, form) : ''}</div>
  </form>`;
}

export function practiceFeedbackHtml(verb, form, draft, checked) {
  if (!checked) return '';
  const { result, explanation } = checkConjugation(verb, form, draft);
  if (result === 'blank') return '<p>先輸入這個動詞的詞形。可以用漢字或假名。</p>';
  if (result === 'match') return `<p><strong>詞形吻合。</strong> ${html(explanation)}</p>`;
  return `<p><strong>試按變化規則再改一次。</strong> ${html(explanation)}</p>`;
}

export function practiceModelHtml(verb, form) {
  const [written, kana] = verb.forms[form];
  const advanced = form === 'causativePassive' && verb.causativePassivePractice;
  const [, short, example, translation] = advanced || [];
  return `<span class="verb-study-label">App 補充解說</span>
    <p><b lang="ja">${html(written)}</b>${written === kana ? '' : ` <span lang="ja">${html(kana)}</span>`}</p>
    ${short ? `<p>口語縮短形 <b lang="ja">${html(short[0])}</b> <span lang="ja">${html(short[1])}</span></p>` : ''}
    <p>${html(conjugationExplanation(verb, form))}</p>
    ${advanced ? `<p lang="ja">${html(example)}</p><p>${html(translation)}</p>` : ''}
    ${Object.hasOwn(advancedFormSources, form) ? `<a href="${html(advancedFormSources[form])}">查看${sourceLabels[form]}的原課例句</a>` : ''}`;
}

export function courseVerbCardHtml(verb, form, globallyRevealed, practice) {
  const values = verb.forms[form];
  const canPractice = canPracticeConjugation(verb, form);
  const opened = canPractice && practice?.id === verb.id;
  const [given, kana] = form === 'masu' ? verb.forms.dictionary : verb.masu;
  const model = values ? answerHtml(values, globallyRevealed, form === 'conditional' ? '肯定' : '') : '';
  const negative = form === 'conditional' && verb.forms.conditionalNegative
    ? answerHtml(verb.forms.conditionalNegative, globallyRevealed, '否定') : '';
  return `<article class="conjugation-verb${form === 'conditional' ? ' conditional-verb' : ''}" data-course-verb="${html(verb.id)}">
    <div><span class="type-badge">${html(verb.group)}組</span><h2 lang="ja">${html(given)}</h2>
      ${given === kana ? '' : `<p lang="ja">${html(kana)}</p>`}<small>${html(verb.meaning)}</small></div>
    <div aria-hidden="true" class="conjugation-arrow">→</div>
    <div class="conjugation-results">${model}${negative}
      ${values ? '' : `<button type="button" class="verb-transform-trigger" data-verb-basic="${html(verb.id)}">轉練て形</button>`}</div>
    ${canPractice || verb.source ? `<div class="verb-study-actions">
      ${canPractice ? `<button type="button" class="verb-transform-trigger" data-verb-start="${html(verb.id)}" aria-expanded="${opened}"${opened ? ` aria-controls="verb-practice-${html(verb.id)}"` : ''}>${opened ? '收起練習' : '輸入變化'}</button>` : ''}
      ${verb.supplemental && values ? '<span class="verb-study-label">App 補充詞形</span>' : ''}
      ${verb.source ? `<a href="${html(verb.source)}">查看原課${verb.year && verb.lesson ? ` · 第 ${verb.year} 學年第 ${verb.lesson} 課` : ''}</a>` : ''}
    </div>` : ''}
    ${opened ? practiceHtml(verb, form, practice) : ''}
  </article>`;
}
