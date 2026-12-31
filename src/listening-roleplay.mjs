import { escapeHtml as html } from './study-content.mjs';
import { createListeningOrder, readListeningAnswers, writeListeningAnswers } from './listening-order.mjs';
import { speakingAdvice, speakingGoals } from './listening-speaking-goals.mjs';
import { readSpeakingReviews, updateSpeakingReview } from './listening-speaking-store.mjs';
import { addStudyDays, studyDay } from './daily-plan.mjs';

export function mountListeningApplication(host, application, { key, lineNumbers, signal, onOpenEvidence, getAccountId = () => null }) {
  const activityKey = `${key}:application`;
  const { item, situation, turns, retell } = application;
  const goals = speakingGoals(key);
  const view = host.ownerDocument.defaultView;
  const storage = () => view.localStorage;
  const answers = readListeningAnswers(activityKey);
  const order = createListeningOrder(activityKey);
  order.load([item], answers);

  host.innerHTML = `<p class="listening-application-source">App 原創練習 · 依本課會話設計</p>
    <h2 tabindex="-1">${html(application.title)}</h2>
    <div><a href="#/courses" class="jpy5-secondary-btn">返回課堂首頁</a></div>
    <section class="jpy5-question-card listening-application-question" data-listening-application-question></section>
    <section class="jpy5-question-card listening-roleplay" data-listening-roleplay></section>`;
  const question = host.querySelector('[data-listening-application-question]');
  const roleplay = host.querySelector('[data-listening-roleplay]');
  const steps = [...turns, ['', ...retell]];
  const drafts = steps.map(() => '');
  const selfChecks = new Map();
  let scope = getAccountId() ?? null;
  let step = 0;
  let revealed = false;
  let saving = false;
  let savedMessage = '';

  function evidence() {
    return `<div class="listening-application-actions" role="group" aria-label="本課會話依據">${application.evidence.map(evidenceButton).join('')}</div>`;
  }

  function evidenceButton(id) {
    const number = lineNumbers.get(id);
    return number ? `<button type="button" class="jpy5-secondary-btn" data-listening-evidence="${html(id)}">回看會話第 ${number} 句</button>` : '';
  }

  function pendingReview() {
    const review = readSpeakingReviews(storage, scope)[key];
    if (!review || revealed) return '';
    const names = goals.filter(goal => review.missed.includes(goal.id));
    return `<div class="listening-speaking-due"><p><strong>口說重練 · <time datetime="${html(review.due)}">${html(review.due)}</time></strong></p>
      <ul>${names.map(goal => `<li>${html(goal.check)}</li>`).join('')}</ul>
      <button type="button" class="jpy5-secondary-btn" data-roleplay-reset>現在重練</button></div>`;
  }

  function selfCheckForm() {
    const advice = speakingAdvice(key, drafts);
    return `<form data-speaking-self-check>
      <p>逐項核對你剛才的說法。可用其他自然說法，以自己的自評安排重練。</p>
      ${goals.map(goal => `<fieldset class="listening-speaking-goal">
        <legend>${goal.stage === turns.length ? '日文覆述' : `第 ${goal.stage + 1} 輪`} · <span>${html(goal.check)}</span></legend>
        ${advice.has(goal.id) ? `<p class="listening-speaking-advice" data-speaking-advice="${html(goal.id)}"><strong>按輸入文字可核對</strong> ${html(advice.get(goal.id))}</p>` : ''}
        <div class="listening-speaking-choices">
          <label><input type="radio" name="${html(goal.id)}" value="met" required${selfChecks.get(goal.id) === 'met' ? ' checked' : ''}> 有做到</label>
          <label><input type="radio" name="${html(goal.id)}" value="retry" required${selfChecks.get(goal.id) === 'retry' ? ' checked' : ''}> 要再練</label>
        </div>
        ${evidenceButton(goal.evidence)}
      </fieldset>`).join('')}
      <p>選了「要再練」的要點會安排在下一個學習日，並在課堂首頁顯示。紀錄保存在此瀏覽器。</p>
      <button type="submit" class="jpy5-primary-btn"${saving ? ' disabled' : ''}>儲存重練安排</button>
      <p tabindex="-1" role="status" data-speaking-save-status>${html(savedMessage)}</p>
    </form>`;
  }

  function renderEvidenceQuestion(focus) {
    const chosen = answers.get(item.id);
    const answered = item.options[chosen] !== undefined;
    question.innerHTML = `<h3>聽力應用</h3>
      <p>${html(item.prompt)}</p>
      <div class="jpy5-choice-grid">${order.choices(item).map(({text,index}, slot) => {
        const status = answered && index === item.answer ? ' is-correct' : answered && index === chosen ? ' is-wrong' : '';
        return `<${answered ? 'div' : 'button'} class="jpy5-choice-btn${status}"${answered ? '' : ` type="button" data-application-option="${index}"`}>
          <span class="jpy5-choice-letter" aria-hidden="true">${String.fromCharCode(65 + slot)}</span><span>${html(text)}</span>
        </${answered ? 'div' : 'button'}>`;
      }).join('')}</div>
      ${answered ? `<div class="jpy5-feedback-box${chosen === item.answer ? '' : ' is-wrong'}"><h4 tabindex="-1">${chosen === item.answer ? '答對了' : '再核對會話'}</h4>
      <p>${html(application.explanation)}</p>${evidence()}
      <button type="button" class="jpy5-secondary-btn" data-application-reset>重新作答</button></div>` : ''}`;
    if (focus) question.querySelector(focus)?.focus();
  }

  function renderRoleplay(focus) {
    const [partner, instruction] = steps[step];
    roleplay.innerHTML = `<h3>情境口說</h3>${pendingReview()}<p>${html(situation)}</p>
      ${revealed ? `<section class="jpy5-feedback-box listening-roleplay-feedback">
        <h4 tabindex="-1">參考說法與核對要點</h4>
        <ol>${steps.map(([, , model], index) => `<li>
          ${drafts[index].trim() ? `<p>你的說法</p><p lang="ja">${html(drafts[index])}</p>` : ''}
          <p lang="ja">${html(model)}</p>
        </li>`).join('')}</ol>
        ${selfCheckForm()}
        <button type="button" class="jpy5-secondary-btn" data-roleplay-reset>再練一次</button>
      </section>` : `<form data-roleplay-form>
        <h4 tabindex="-1">${partner ? `第 ${step + 1} 輪` : '日文覆述'}</h4>
        ${partner ? `<p class="listening-roleplay-partner" lang="ja">${html(partner)}</p>` : ''}
        <p>${html(instruction)}</p>
        <label>可先口答，也可寫下日文回答。
          <textarea lang="ja" rows="3" maxlength="350" spellcheck="false" autocomplete="off" data-roleplay-answer>${html(drafts[step])}</textarea>
        </label>
        <div class="listening-application-actions">
          ${step > 0 ? '<button type="button" class="jpy5-secondary-btn" data-roleplay-back>上一步</button>' : ''}
          <button type="submit" class="jpy5-primary-btn">${step + 1 === steps.length ? '查看參考說法' : step + 1 === turns.length ? '開始覆述' : '下一輪'}</button>
        </div>
      </form>`}`;
    if (focus) roleplay.querySelector(typeof focus === 'string' ? focus : 'h4')?.focus();
  }

  host.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-application-option') && !answers.has(item.id)) {
      answers.set(item.id, Number(button.dataset.applicationOption));
      writeListeningAnswers(activityKey, answers);
      renderEvidenceQuestion('h4');
    } else if (button.hasAttribute('data-application-reset')) {
      answers.clear();
      writeListeningAnswers(activityKey, answers);
      order.reset([item]);
      renderEvidenceQuestion('[data-application-option]');
    } else if (button.hasAttribute('data-roleplay-back')) {
      step -= 1;
      renderRoleplay(true);
    } else if (button.hasAttribute('data-roleplay-reset')) {
      drafts.fill('');
      selfChecks.clear();
      savedMessage = '';
      step = 0;
      revealed = false;
      renderRoleplay(true);
    } else if (button.dataset.listeningEvidence) {
      onOpenEvidence(button.dataset.listeningEvidence);
    }
  }, {signal});
  roleplay.addEventListener('input', event => {
    if (event.target.matches('[data-roleplay-answer]')) drafts[step] = event.target.value;
    if (event.target.matches('[data-speaking-self-check] input[type="radio"]')) selfChecks.set(event.target.name, event.target.value);
  }, {signal});
  roleplay.addEventListener('submit', async event => {
    if (event.target.matches('[data-speaking-self-check]')) {
      event.preventDefault();
      if (saving || selfChecks.size !== goals.length) return;
      const account = scope;
      const form = event.target;
      const missed = goals.filter(goal => selfChecks.get(goal.id) === 'retry').map(goal => goal.id);
      const due = addStudyDays(studyDay(), 1);
      const current = () => form.isConnected && !signal.aborted && scope === account && (getAccountId() ?? null) === account;
      saving = true;
      const button = form.querySelector('button[type="submit"]');
      if (button) button.disabled = true;
      const saved = await updateSpeakingReview(storage, account, key, missed.length ? {due, missed} : null, {isCurrent:current});
      saving = false;
      if (!current()) return;
      savedMessage = saved ? (missed.length ? `已安排 ${due} 重練 ${missed.length} 個要點。` : '這課暫時沒有待重練的要點。')
        : '暫時未能儲存重練安排。請檢查瀏覽器儲存設定後重試。';
      renderRoleplay('[data-speaking-save-status]');
      return;
    }
    if (!event.target.matches('[data-roleplay-form]')) return;
    event.preventDefault();
    if (step + 1 === steps.length) revealed = true;
    else step += 1;
    renderRoleplay(true);
  }, {signal});

  view.addEventListener('jp-study-account-changed', () => {
    const account = getAccountId() ?? null;
    if (scope === account) return;
    scope = account;
    drafts.fill('');
    selfChecks.clear();
    savedMessage = '';
    step = 0;
    revealed = false;
    renderRoleplay();
  }, {signal});

  renderEvidenceQuestion();
  renderRoleplay();
}
