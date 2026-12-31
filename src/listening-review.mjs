import { escapeHtml as html } from './study-content.mjs';
import { balancedListeningOrders } from './listening-order.mjs';
import { requiresListeningRetry } from './listening-review-store.mjs';

export function mountListeningReview(panel, { signal, source, questions, read, record, play, replayRanges, playRange, transcriptHtml }) {
  let queue = [];
  let order;
  let index = 0;
  let stage = 'retell';
  let selected = null;
  let correctCount = 0;
  let saveFailed = false;
  let round = 0;

  function start() {
    round++;
    const saved = read();
    queue = questions.filter(question => requiresListeningRetry(saved[question.id]));
    order = balancedListeningOrders(queue);
    index = 0;
    stage = 'retell';
    selected = null;
    correctCount = 0;
    saveFailed = false;
    render();
  }

  function render(focus) {
    const question = queue[index];
    const ranges = question ? replayRanges(question) : [];
    const pending = Object.values(read()).filter(requiresListeningRetry).length;
    panel.innerHTML = `<article class="jpy5-question-card listening-retry-card">
      <h2 tabindex="-1" data-listening-retry-title>課堂聽力重聽</h2><p>${html(source)}</p>
      ${question ? `<p>第 ${index + 1}／${queue.length} 題</p>
        <p class="jpy5-question-prompt" lang="ja">${html(question.prompt)}</p>
        ${question.promptZh ? `<p>${html(question.promptZh)}</p>` : ''}
        <div class="listening-review-playback">
          ${ranges.map((_, part) => `<button type="button" class="jpy5-primary-btn" data-listening-retry-range="${part}">播放相關片段${ranges.length > 1 ? ` ${part + 1}` : ''}</button>`).join('')}
          <button type="button" class="jpy5-secondary-btn" data-listening-retry-play>從頭播放課本原聲</button>
        </div>
        ${stage === 'retell' ? `<p>先聽課本原聲。用一兩句日語覆述和題目有關的內容，或者說出你聽到的關鍵詞。</p>
          <button type="button" class="jpy5-primary-btn" data-listening-retry-retold>我已覆述，查看選項</button>` : `<div class="jpy5-choice-grid">
          ${order[question.id].map(option => stage === 'feedback'
            ? `<p class="jpy5-choice-btn${option === question.answer ? ' is-correct' : option === selected ? ' is-wrong' : ''}" lang="ja">${html(question.options[option])}</p>`
            : `<button type="button" class="jpy5-choice-btn" lang="ja" data-listening-retry-choice="${option}">${html(question.options[option])}</button>`).join('')}
        </div>`}
        ${stage === 'feedback' ? `<div class="jpy5-feedback-box${selected === question.answer ? '' : ' is-wrong'}" tabindex="-1" data-listening-retry-feedback>
          <strong>${selected === question.answer ? '答對了' : '仍待重聽'}</strong>
          <p><span>課本活動答案：</span><span lang="ja">${html(question.options[question.answer])}</span></p>
          ${question.explain ? `<p>${html(question.explain)}</p>` : ''}
        </div>
        <details><summary>查看完整會話原文</summary><div data-listening-retry-transcript></div></details>
        <button type="button" class="jpy5-primary-btn" data-listening-retry-next>${index + 1 === queue.length ? '查看重聽紀錄' : '下一題'}</button>` : ''}`
      : `<p tabindex="-1" data-listening-retry-result>${queue.length
        ? `這輪重聽答對 ${correctCount}／${queue.length} 題。本課仍有 ${pending} 題待重聽。`
        : pending ? '目前載入的課本活動沒有對應題目，可回到課程首頁查看紀錄。' : '本課目前沒有待重聽的課本活動。'}</p>
        ${pending && queue.length ? '<button type="button" class="jpy5-secondary-btn" data-listening-retry-restart>再聽仍待重練的題目</button>' : ''}
        <a href="#/courses">回課程首頁</a>`}
      ${saveFailed ? '<p role="status">這次重聽未能更新本機紀錄，待重聽清單以已儲存的結果為準。</p>' : ''}
    </article>`;
    if (focus) panel.querySelector(focus)?.focus();
  }

  panel.addEventListener('toggle', event => {
    if (event.target.open) {
      const transcript = event.target.querySelector('[data-listening-retry-transcript]');
      if (transcript && !transcript.hasChildNodes()) transcript.innerHTML = transcriptHtml();
    }
  }, { signal, capture:true });

  panel.addEventListener('click', async event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.matches('[data-listening-retry-range]')) {
      const question = queue[index];
      const part = Number(button.dataset.listeningRetryRange);
      const range = replayRanges(question)[part];
      if (range) playRange(question.id, part, range);
    }
    if (button.matches('[data-listening-retry-play]')) play();
    if (button.matches('[data-listening-retry-restart]')) {
      start();
      panel.querySelector('[data-listening-retry-title]')?.focus();
    }
    if (button.matches('[data-listening-retry-retold]') && stage === 'retell') {
      stage = 'choices';
      render('[data-listening-retry-choice]');
    }
    if (button.matches('[data-listening-retry-choice]') && stage === 'choices') {
      const question = queue[index];
      selected = Number(button.dataset.listeningRetryChoice);
      const correct = selected === question.answer;
      if (correct) correctCount++;
      stage = 'saving';
      const currentRound = round;
      panel.querySelectorAll('[data-listening-retry-choice]').forEach(option => { option.disabled = true; });
      const saved = await record(question.id, correct);
      if (signal.aborted || round !== currentRound) return;
      saveFailed ||= !saved;
      stage = 'feedback';
      render('[data-listening-retry-feedback]');
    }
    if (button.matches('[data-listening-retry-next]') && stage === 'feedback') {
      index++;
      stage = 'retell';
      selected = null;
      render(index === queue.length ? '[data-listening-retry-result]' : '[data-listening-retry-title]');
    }
  }, { signal });

  start();
  return { start };
}
