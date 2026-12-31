import { escapeHtml as html } from './study-content.mjs';

const notes = {
  'y4-l7-v049': {
    explanation: '「せっかく」着重難得的機會。可以提議趁機做某事，也可用「せっかく～のに」表示可惜。「わざわざ」着重有人特地花了時間或工夫。',
    ja: 'せっかくここまで来たんだから、展覧会を見ていきませんか。',
    zh: '難得來到這裏，要不要趁機看看展覽？'
  },
  'y3-l3-v036': {
    explanation: '「わざわざ」着重某人特地花工夫去做一件事，常用來感謝對方的心意。「せっかく」可以着重機會難得，提議把握機會，或表示機會落空很可惜。',
    ja: '資料をわざわざ届けてくださって、ありがとうございます。',
    zh: '謝謝您特地送資料過來。'
  },
  'y3-l3-v050': {
    explanation: '「わざわざ～ていただいたのに」先承認對方特地花了工夫，再交代事情未能如願。「せっかく～のに」也可表達可惜，並常用於難得的機會落空。',
    ja: 'わざわざ来ていただいたのに、お会いできず、申し訳ありませんでした。',
    zh: '您特地來了一趟，我卻未能見到您，實在不好意思。'
  }
};

export const hasVocabularyContrast = id => Object.hasOwn(notes, id);

export function vocabularyContrastHtml(item, { origin = 'cards' } = {}) {
  if (!hasVocabularyContrast(item?.id)) return '';
  const note = notes[item.id];
  const inList = origin === 'list';
  return `<aside class="vocab-card-contrast" aria-label="用法辨析 · App 補充說明">
    <strong>用法辨析 · App 補充說明</strong>
    <p>${html(note.explanation)}</p>
    ${inList ? '' : `<p lang="ja">${html(note.ja)}</p><p lang="zh-HK">${html(note.zh)}</p>`}
    <a href="#/courses?trail=opportunity-effort" data-lesson-grammar-trail data-vocabulary-contrast-link="${html(item.id)}"${inList ? ' data-vocabulary-contrast-origin="list"' : ''}>練習分辨「せっかく」與「わざわざ」</a>
  </aside>`;
}

export function rememberVocabularyContrastReturn(event, lessonKey, query = '') {
  const link = event.target.closest('a[data-vocabulary-contrast-link]');
  if (!link || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const view = link.ownerDocument.defaultView;
  const { vocabularyContrastLink:itemId, vocabularyContrastOrigin:origin } = link.dataset;
  const entry = { lessonKey, itemId, url:view.location.href };
  if (origin === 'list') Object.assign(entry, { origin, query });
  try {
    view.history.replaceState({ ...view.history.state, jpVocabularyContrastReturn:entry }, '');
  } catch { /* The trail remains available when history state cannot be written. */ }
}

export function vocabularyContrastReturn(root, lessonKey) {
  const view = root.ownerDocument.defaultView;
  const entry = view.history.state?.jpVocabularyContrastReturn;
  return entry?.lessonKey === lessonKey && entry.url === view.location.href && hasVocabularyContrast(entry.itemId) ? entry : null;
}

export function returningVocabularyContrast(root, lessonKey) {
  const entry = vocabularyContrastReturn(root, lessonKey);
  return entry && entry.origin !== 'list' ? entry.itemId : null;
}
