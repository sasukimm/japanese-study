import { lessonUrl } from './course-catalog.mjs';
import { studyDay } from './daily-plan.mjs';
import { intermediateChallenges } from './intermediate-challenge-content.mjs';
import { challengeFollowup, challengeSceneOutcome, completeIntermediateChallenge, newChallengeRound, readIntermediateChallenge,
  readIntermediateChallengeOverview, savedChallengeFollowup, saveIntermediateChallenge, submitChallengeFollowup } from './intermediate-challenge-store.mjs';
import { challengeFollowupHistory, challengeFollowupList, challengeHome, challengePreviousText, challengeReadingText,
  renderChallengeFollowup, savedChallengeAnswer } from './intermediate-challenge-followup.mjs';
import { escapeHtml as html } from './study-content.mjs';

const listeningSource = data => lessonUrl(data.lesson, 'listening');
const stageFor = round => round.checked ? 3 : round.listen === null ? 0 : round.read === null ? 1 : 2;

function languageAssessment(speaking) {
  return `<fieldset><legend>日語表達自評（選做）</legend>
    ${speaking.languageChecks.map(([goal, tip], index) => `<label>
      <span><span id="challenge-language-${index}">${html(goal)}</span><small>${html(tip)}</small></span>
      <select data-challenge-language aria-labelledby="challenge-language-${index}">
        <option value="">未自評</option><option value="met">做到</option><option value="practice">可再練</option>
      </select></label>`).join('')}</fieldset>`;
}

function languageResult(data, round) {
  const labels = { true:'做到', false:'可再練', null:'未自評' };
  return round.languageAssessments
    ? `<details class="intermediate-challenge-history"><summary>日語表達自評</summary>
        <ul>${data.speaking.languageChecks.map(([goal], index) => `<li>${labels[round.languageAssessments[index]]} · ${html(goal)}</li>`).join('')}</ul></details>`
    : '';
}

function roleShift(data, id) {
  const role = data.speaking.roleShift;
  return `<details class="intermediate-challenge-history" data-challenge-role-shift>
    <summary>換個對象再說一次</summary><h3>${html(role.title)}</h3><p>${html(role.cue)}</p>
    <button type="button" data-challenge-action="role-model" data-challenge-scene="${html(id)}">我已試說，查看參考</button>
    <div data-challenge-role-model hidden></div></details>`;
}

export function mountIntermediateChallenge(host, { getAccountId, isReady, getAudio }) {
  const scope = getAccountId();
  const storage = () => window.localStorage;
  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  const query = new URLSearchParams(window.location.hash.split('?')[1]);
  const requestedFollowup = query.get('followup');
  const requestedResult = query.get('results');
  const current = () => !signal.aborted && isReady() && scope === getAccountId();
  const root = document.createElement('section');
  root.className = 'intermediate-challenge';
  root.dataset.intermediateChallenge = '';
  host.replaceChildren(root);

  let state;
  let message = '';
  let saving = false;
  let heard = false;
  let audioRequest;
  let audio = null;
  let end = null;
  let playbackTimer = null;
  let followupRubric = false;
  let followupFeedback = null;
  let shownFollowup = null;

  try { if (current()) state = readIntermediateChallenge(storage(), scope); }
  catch { message = '本機的綜合挑戰紀錄暫時無法讀取。'; }

  function updatePlayback() {
    const control = root.querySelector('[data-challenge-action="play"]');
    if (control) {
      control.disabled = !audio?.element || Boolean(audio.element.error);
      control.textContent = audio?.element && !audio.element.paused ? '暫停原聲' : '播放原聲片段';
    }
    const progress = root.querySelector('[data-challenge-audio-progress]');
    if (progress && audio) {
      progress.hidden = false;
      progress.max = audio.range.end - audio.range.start;
      progress.value = Math.max(0, Math.min(progress.max, audio.element.currentTime - audio.range.start));
    }
    const choices = root.querySelector('[data-challenge-listen-choices]');
    if (heard && choices && !choices.hasChildNodes()) {
      const followup = requestedFollowup && challengeFollowup(state,requestedFollowup);
      const round = followup ? state.history[followup.scene].round : state.round;
      choices.innerHTML = options(intermediateChallenges[round.id].listening, followup ? 'followup-listening' : 'listen', round.listenOrder);
      root.querySelector('[data-challenge-audio-status]').textContent = '聽完後，選出你聽到的意思。也可以再聽一次。';
    }
  }

  function disposeAudio() {
    clearInterval(playbackTimer);
    playbackTimer = null;
    audioRequest?.abort();
    audioRequest = undefined;
    audio?.element?.pause();
    if (audio?.url?.startsWith('blob:')) URL.revokeObjectURL(audio.url);
    audio = null;
    heard = false;
    end = null;
  }

  async function prepareAudio(data) {
    disposeAudio();
    audioRequest = new AbortController();
    const request = audioRequest;
    const player = await getAudio(data, request.signal).catch(() => null);
    if (request.signal.aborted) {
      if (player?.url?.startsWith('blob:')) URL.revokeObjectURL(player.url);
      return;
    }
    if (player) {
      const element = document.createElement('audio');
      element.src = player.url;
      element.preload = 'auto';
      audio = { ...player, element };
      root.querySelector('[data-challenge-audio-node]')?.append(element);
      element.addEventListener('playing', updatePlayback, { signal:request.signal });
      element.addEventListener('pause', updatePlayback, { signal:request.signal });
      element.addEventListener('timeupdate', updatePlayback, { signal:request.signal });
      element.addEventListener('error', () => {
        root.querySelector('[data-challenge-audio-status]').textContent = requestedFollowup
          ? '未能播放原聲。這項補聽會保留，下次可再試。' : '未能播放原聲。可以略過聆聽，再做其餘兩部分。';
        updatePlayback();
      }, { signal:request.signal });
      element.addEventListener('ended', () => {
        if (element.currentTime >= end) heard = true;
        updatePlayback();
      }, { signal:request.signal });
    }
    const status = root.querySelector('[data-challenge-audio-status]');
    if (status) status.textContent = player ? '可重播。聽過後再選答案。' : requestedFollowup
      ? '原聲暫時未能載入。這項補聽會保留，下次可再試。' : '原聲暫時未能載入。可以略過聆聽，再做其餘兩部分。';
    updatePlayback();
  }

  function togglePlayback() {
    const element = audio?.element;
    if (!element) return;
    if (!element.paused) { element.pause(); return; }
    if (!end || element.currentTime >= end - .05 || element.currentTime < audio.range.start) {
      element.currentTime = audio.range.start;
    }
    end = audio.range.end;
    clearInterval(playbackTimer);
    void element.play().then(() => {
      if (audio?.element !== element || signal.aborted) return;
      playbackTimer = setInterval(() => {
        if (!element.paused && element.currentTime < end) return;
        if (element.currentTime >= end) heard = true;
        element.pause();
        clearInterval(playbackTimer);
        updatePlayback();
      }, 35);
    }).catch(() => {
      const status = root.querySelector('[data-challenge-audio-status]');
      if (status) status.textContent = requestedFollowup ? '未能開始播放。可稍後再試。' : '未能開始播放。可再試一次，或略過聆聽。';
    });
  }

  function options(item, type, order) {
    return `<div class="intermediate-challenge-choices">${order.map(choice =>
      `<button type="button" data-challenge-action="${type}" data-choice="${choice}">${html(item.choices[choice])}</button>`).join('')}</div>`;
  }

  function audioTask(item, canSkip) {
    return `<p>${html(item.prompt)}</p><div class="intermediate-challenge-audio">
      <div data-challenge-audio-node hidden></div>
      <button class="primary" type="button" data-challenge-action="play" disabled>播放原聲片段</button>
      <progress data-challenge-audio-progress aria-label="片段播放進度" value="0" hidden></progress>
      <p role="status" data-challenge-audio-status>正在準備已授權的原聲…</p>
    </div><div data-challenge-listen-choices></div>
    ${canSkip ? '<button type="button" data-challenge-action="skip">略過聆聽</button>' : ''}`;
  }

  function results(data, round) {
    const status = challengeSceneOutcome(state,round.id);
    const followup = challengeFollowup(state,`${round.id}-listening`);
    const reviewDetails = (skill, label, options = {}) => {
      const saved = savedChallengeFollowup(state,`${round.id}-${skill}`);
      if (!saved || (options.pending && options.pending.variant === saved.review.variant)) return '';
      return `<details class="intermediate-challenge-history"><summary>${label}</summary>${savedChallengeAnswer(saved)}</details>`;
    };
    const readingReview = state.history[round.id]?.readingReview;
    const speakingReview = state.history[round.id]?.speakingReview;
    return `<div class="intermediate-challenge-results">
      <article><h3>聆聽 · ${html(status.listening)}</h3>
        ${status.currentListening ? `<p>首次聆聽 · ${html(status.initially.listening)}</p>` : round.listen === 'skipped'
          ? '<p>原聲可用時可以補聽。</p>' : `<p>${html(data.listening.reason)}</p>`}
        ${reviewDetails('listening','查看最近補聽作答')}
        ${followup ? `<a href="${html(followup.href)}">${followup.reason === 'audio-skipped' ? '補做原聲聆聽' : '重聽並核對答案'}</a> ` : ''}
        <a href="${listeningSource(data)}">查看原課會話</a></article>
      <article><h3>閱讀推論 · ${html(status.reading)}</h3>${readingReview ? `<p>首次閱讀 · ${html(status.initially.reading)}</p>` : ''}
        <p>${html(data.reading.reason)}</p>
        <blockquote lang="ja">${data.reading.evidence.map(line => `<p>${html(line)}</p>`).join('')}</blockquote>
        ${challengePreviousText(data.reading)}
        ${reviewDetails('reading','查看最近閱讀補練',{pending:status.readingPending})}
        <a href="${lessonUrl(data.lesson, 'reading')}?mode=extension">查看原課延伸閱讀</a></article>
      <article><h3>口說 · ${html(status.speaking)}</h3>
        ${speakingReview ? `<p>首次口說 · ${html(status.initially.speaking)}</p>` : ''}
        <ul>${data.speaking.checks.map(([goal], index) => `<li>${round.checked[index] ? '首次已做到' : '首次未勾選'} · ${html(goal)}</li>`).join('')}</ul>
        ${languageResult(data,round)}
        ${reviewDetails('speaking','查看最近口說補練',{pending:status.speakingPending})}
        <a href="${listeningSource(data)}?mode=application">${status.speakingPending ? html(data.practice) : '查看原課情境口說'}</a>
        ${roleShift(data,round.id)}</article>
    </div>`;
  }

  function header() {
    return `<header class="intermediate-challenge-header"><a href="#/courses">← 課程首頁</a>
      <div><h1 tabindex="-1">中級綜合挑戰</h1><p>用同一個主題串連聆聽、推論和口說。</p></div></header>
      <p class="intermediate-challenge-status" role="status" data-challenge-status>${html(message)}</p>`;
  }

  function renderExtra(focus, overview) {
    const day = studyDay();
    if (requestedFollowup) {
      const pending = challengeFollowup(state,requestedFollowup);
      const saved = (!pending || followupFeedback) && savedChallengeFollowup(state,requestedFollowup);
      const followup = shownFollowup || pending || saved?.followup;
      const feedback = followupFeedback || saved?.feedback;
      const data = followup && intermediateChallenges[followup.scene];
      const transfer = followup?.transfer;
      const transferOrder = transfer?.choices.map((_,index) => index) || [];
      root.innerHTML = header() + renderChallengeFollowup({ followup, day, feedback, rubric:followupRubric,
        audioTask:followup?.skill === 'listening' ? audioTask(data.listening,false) : '',
        options:transfer ? options(transfer,'followup-reading',transferOrder) : '', saved });
      if (followup?.skill === 'listening' && !feedback && followup.dueDay <= day) void prepareAudio(data);
    } else {
      const row = Object.hasOwn(state.history,requestedResult) ? state.history[requestedResult] : null;
      root.innerHTML = `${header()}<section class="intermediate-challenge-task"><h2 tabindex="-1" data-challenge-heading>綜合挑戰紀錄</h2>
        ${row ? `<p>${html(intermediateChallenges[row.round.id].title)} · <time>${html(studyDay(row.at))}</time></p>
          ${results(intermediateChallenges[row.round.id],row.round)}` : '<p>這個情境暫未有已完成紀錄。</p>'}
        <a href="${challengeHome}">返回綜合挑戰</a></section>${challengeFollowupList(overview)}${challengeFollowupHistory(overview)}`;
    }
    (root.querySelector(focus || '[data-challenge-heading]') || root.querySelector('h1'))?.focus();
  }

  function render(focus) {
    const overview = state && readIntermediateChallengeOverview(storage(),scope);
    if (state && (requestedFollowup || requestedResult)) { renderExtra(focus,overview); return; }
    const round = state?.round;
    const data = round && intermediateChallenges[round.id];
    const stage = round && stageFor(round);
    const labels = ['原聲聆聽', '閱讀推論', '情境口說'];
    const status = stage === 3 ? challengeSceneOutcome(state,round.id) : null;
    const item = stage === 0 ? data.listening : stage === 1 ? data.reading : null;
    root.innerHTML = `${header()}
    ${!data ? state ? `<div class="intermediate-challenge-task"><h2>${html(intermediateChallenges.route.title)}</h2>
      <p>${html(intermediateChallenges.route.introduction)}</p><p>約 4–6 分鐘。建議用耳機或喇叭，原聲可重播，也可以稍後補聽。口說只需自己開口，毋須開咪。</p>
      <button type="button" class="primary" data-challenge-action="start">開始挑戰</button></div>`
      : message ? '' : '<p>帳戶範圍確認後，便可開始或繼續。</p>' : `<ol class="intermediate-challenge-steps" aria-label="挑戰進度">${labels.map((label,index) =>
      `<li${stage === index ? ' aria-current="step"' : ''}>${index === 0 && status?.currentListening ? `${label} · ${html(status.listening)}`
        : index === 0 && round.listen === 'skipped' ? `${label} · 已略過` : `${label}${index < stage ? (index === 2 ? ' · 已自評' : ' · 已作答') : ''}`}</li>`).join('')}</ol>
    <section class="intermediate-challenge-task">
      <h2 tabindex="-1" data-challenge-heading>${stage === 3 ? '綜合挑戰結果' : `${stage + 1} · ${labels[stage]}`} <small>${html(data.title)}</small></h2>
      ${stage === 0 ? `<p>來源 · 第 4 學年 中級 I 第 ${Number(data.lesson.slice(-2))} 課課本原聲</p>${audioTask(item,true)}` : ''}
      ${stage === 1 ? `<p>App 原創短文</p>${challengeReadingText(item)}<p>${html(item.prompt)}</p>${options(item,'read',round.readOrder)}` : ''}
      ${stage === 2 ? `<p>App 原創口說情境</p><p>${html(data.speaking.cue)}</p>${challengePreviousText(data.reading)}
        ${!round.rubric ? '<button class="primary" type="button" data-challenge-action="reveal">我已說完，查看核對要點</button>' :
          `<h3 tabindex="-1" data-challenge-rubric>參考說法與核對要點</h3><p lang="ja" class="intermediate-challenge-reading">${html(data.speaking.model)}</p>
          <p>勾選你在情境中有做到的項目。其他合適說法亦可。</p><fieldset><legend>口說情境自評</legend>
          ${data.speaking.checks.map(([goal, note], index) => `<label><input type="checkbox" value="${index}" data-challenge-goal><span>${html(goal)}<small>${html(note)}</small></span></label>`).join('')}
          </fieldset>${languageAssessment(data.speaking)}
          <button class="primary" type="button" data-challenge-action="finish">儲存自評並查看結果</button>${roleShift(data,round.id)}`}` : ''}
      ${stage === 3 ? `${results(data, round)}<div class="intermediate-challenge-next">
          <button type="button" class="primary" data-challenge-action="next">挑戰另一個情境</button><a href="#/courses">回課程首頁</a></div>` : ''}
    </section>
    ${Object.keys(state.history).length ? `<details class="intermediate-challenge-history"><summary>最近完成的綜合挑戰</summary>
      <ul>${Object.values(state.history).sort((a,b) => b.at - a.at).map(({ round, at }) => {
        const scene = intermediateChallenges[round.id];
        const status = challengeSceneOutcome(state,round.id);
        return `<li><time datetime="${html(studyDay(at))}">${html(studyDay(at))}</time> · <a href="${challengeHome}&amp;results=${round.id}">${html(scene.title)}</a> · 聆聽 ${html(status.listening)}、閱讀 ${html(status.reading)}、口說 ${html(status.speaking)}</li>`;
      }).join('')}</ul></details>` : ''}${challengeFollowupList(overview)}${challengeFollowupHistory(overview)}`}`;
    root.querySelector(focus || 'h1')?.focus({ preventScroll:!focus });
    if (stage === 0) void prepareAudio(data);
  }

  root.addEventListener('click', async event => {
    const button = event.target.closest('[data-challenge-action]');
    if (!button || !state || saving || !current()) return;
    const action = button.dataset.challengeAction;
    if (action === 'play') { togglePlayback(); return; }
    if (action === 'role-model') {
      const scene = button.dataset.challengeScene;
      if (!Object.hasOwn(intermediateChallenges,scene)) return;
      const model = button.parentElement.querySelector('[data-challenge-role-model]');
      model.innerHTML = `<h4 tabindex="-1">換個對象的參考說法</h4><p lang="ja">${html(intermediateChallenges[scene].speaking.roleShift.model)}</p>`;
      model.hidden = false;
      button.hidden = true;
      model.querySelector('h4').focus();
      return;
    }
    const before = state;
    const updated = structuredClone(state);
    const round = updated.round;
    const stage = round ? stageFor(round) : -1;
    let focus = '[data-challenge-heading]';
    let feedback = null;
    let followup = null;
    if (requestedResult) return;
    if (requestedFollowup) {
      followup = challengeFollowup(state,requestedFollowup);
      if (followupFeedback || !followup || followup.dueDay > studyDay()) return;
      if (action === 'followup-reveal' && followup.skill === 'speaking') {
        followupRubric = true;
        render('[data-challenge-rubric]');
        return;
      }
      if (action !== `followup-${followup.skill}` || (followup.skill === 'listening' && !heard)
        || (followup.skill === 'speaking' && !followupRubric)) return;
      const answer = followup.skill === 'speaking'
        ? [...root.querySelectorAll('[data-challenge-goal]')].map(input => input.checked) : Number(button.dataset.choice);
      feedback = submitChallengeFollowup(updated,requestedFollowup,answer);
      if (!feedback) return;
      focus = '[data-challenge-followup-feedback]';
    } else if (!round && action === 'start') updated.round = newChallengeRound('route');
    else if (stage === 0 && (action === 'skip' || action === 'listen' && heard)) round.listen = action === 'skip' ? 'skipped' : Number(button.dataset.choice);
    else if (stage === 1 && action === 'read') round.read = Number(button.dataset.choice);
    else if (stage === 2 && !round.rubric && action === 'reveal') { round.rubric = true; focus = '[data-challenge-rubric]'; }
    else if (stage === 2 && round.rubric && action === 'finish') {
      completeIntermediateChallenge(updated,[...root.querySelectorAll('[data-challenge-goal]')].map(input => input.checked));
      const language = [...root.querySelectorAll('[data-challenge-language]')].map(input => input.value === '' ? null : input.value === 'met');
      if (language.some(value => value !== null)) round.languageAssessments = language;
    } else if (stage === 3 && action === 'next') {
      updated.round = newChallengeRound(round.id === 'route' ? 'schedule' : 'route');
    } else return;
    saving = true;
    const saved = await saveIntermediateChallenge(storage, scope, before, updated, current);
    saving = false;
    if (!current()) return;
    if (!saved) {
      root.querySelector('[data-challenge-status]').textContent = '未能儲存進度。若你在另一分頁有新紀錄，請重新載入。';
      return;
    }
    if (stage === 0 || followup?.skill === 'listening') disposeAudio();
    state = updated;
    if (followup) { shownFollowup = followup; followupFeedback = feedback; }
    message = '';
    render(focus);
    window.dispatchEvent(new Event('jp-study-intermediate-challenge-updated'));
  }, { signal });

  render();
  return { dispose() { lifecycle.abort(); disposeAudio(); } };
}
