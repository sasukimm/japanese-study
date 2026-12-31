import { dailyDiagnosticReason, dailyMaterialEntries, canDailyRecast, chooseMode, dailyPrompt, evaluateDailyDraft, evaluateDailyRecast, normalizeTyped } from './daily-material.mjs';
import {
  addStudyDays, changeDailyQueue, currentTurn, dailyBacklogLimit, dailyCandidates, dailyOutcomes, dailyQueueBatchLimit, dailySkill, dailyStrategies, dailyStreak, dailySummary, dailyTurnToken, followUpTurns, gradeDaily,
  noteCueExposure, noteDailyFlash, noteDailySignal, noteRemedialAttempt, orderedDailyQueue, planDaily, planDiagnosis, planDiagnosisProbe, planDiagnosisRecovery, planDueTask, planExtra, planQueuedBatch, planQueuedTask, planWeakTask, relatedDailyExposure, resumableSession,
  recordDailyExposure, showDailyRecoveryPrompt, signalVariant, studyDay, turnMatches, unpractisedDailyQueue, weakTaskAvailable, weeklyDailyActivity
} from './daily-plan.mjs';
import { createDailyStore, dailyStorageKey } from './daily-store.mjs';
import { createDailyDraft, dailyDraftAttempt, dailyDraftLifetime } from './daily-draft.mjs';
import { escapeHtml as html, studyCorrectionHtml } from './study-content.mjs';
import { lessonTitleFor } from './y13-study.mjs';
import { lessonUrl } from './course-catalog.mjs';
import { diagnosticCoverage, historyActivityLabels, relatedStudyTrails, studyOverview, studyOrigins, studySkills as skills } from './study-overview.mjs';
import { contrastScope, contrastStorageKey, createContrastReview } from './discover-review.mjs';
import { contrastTrailById } from './discover-trails.mjs';
import { clozeFollowups } from './daily-cloze-followups.mjs';
import { foldKana } from './study-answers.mjs';
import { grammarTopic } from './daily-topics.mjs';
import { dailyReasonLabel, validDailyReason } from './daily-reasons.mjs';
import { intermediateChallengeKey, readIntermediateChallengeOverview } from './intermediate-challenge-store.mjs';

const icon = (path, width = 20) => `<svg aria-hidden="true" width="${width}" height="${width}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
const arrow = icon('M4 12h15m-6-6 6 6-6 6');
const check = icon('m5 12 4 4L19 6');
const closeIcon = icon('m6 6 12 12M18 6 6 18');
const speaker = icon('M4 9v6h4l5 4V5L8 9H4m12 0a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12');
const storageNote = '<p class="daily-storage" role="status">瀏覽器暫時無法儲存每日練習。重新載入後，今次進度可能會遺失。</p>';
const deviceNote = '<p class="daily-device">練習記錄保存在此瀏覽器。</p>';
const clearDraft = (visible = true) => `<button type="button" class="daily-draft-clear" data-daily-clear-draft aria-label="清除暫存作答"${visible ? '' : ' hidden'}>清除</button>`;
const draftNotice = `<small class="daily-draft-notice" id="daily-draft-notice">作答在此分頁暫存 ${dailyDraftLifetime / 60_000} 分鐘，評分後清除。</small>`;

function draftInput(id, name, value, { visible = Boolean(value), required = false } = {}) {
  return `<div class="daily-draft-input"><input type="text" id="${id}" name="${name}" lang="ja" value="${html(value)}"
    maxlength="180" aria-describedby="daily-draft-notice" autocomplete="off" autocapitalize="off" spellcheck="false"${required ? ' required' : ''}>
    ${clearDraft(visible)}</div>${draftNotice}`;
}

function draftAnswer(value, { rewrite = false, canClear = true } = {}) {
  if (!value) return '';
  return `<div class="daily-note daily-draft" ${rewrite ? 'data-daily-recast-draft' : 'data-daily-draft'}>
    <div><span class="daily-note-label">${rewrite ? '你的改寫' : '你的作答'}</span><p lang="ja">${html(value)}</p></div>
    ${canClear ? clearDraft() : ''}</div>`;
}

// This link is available before all lesson cards finish loading. Record an
// actual trip from review even when Daily has not mounted yet.
let queueOrigin;
let queueAccount;
let overviewForAccount;
export const readDailyStudyOverview = account => overviewForAccount?.(account);
globalThis.document?.addEventListener('click', event => {
  const link = event.target.closest('[data-review-daily-link], [data-remedial-daily-link]');
  if (!link || !/^#\/(?:review|remedial)(?:\?|$)/.test(location.hash) || event.button !== 0
    || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  queueOrigin = { url: location.href, destination: link.href, scroll: window.scrollY, trigger: link.id,
    account: queueAccount?.(), scoped: Boolean(queueAccount), entered: false };
}, true);
globalThis.window?.addEventListener('hashchange', event => {
  if (!queueOrigin) return;
  if (queueOrigin.url === event.oldURL && queueOrigin.destination === event.newURL) {
    queueOrigin.entered = true;
    try { history.replaceState({ ...history.state, jpReviewDailyVisit: queueOrigin }, ''); } catch {}
  } else queueOrigin = undefined;
});

function displayDay(day) {
  const [, month, date] = day.split('-');
  return `${Number(month)} 月 ${Number(date)} 日`;
}

const sourceLabel = material => `第 ${material.year} 學年 · ${material.book} 第 ${material.lesson} 課`;
const cueHtml = cue => html(cue).replace(/＿＿[。？！、！？」』]*/u, blank => `<span class="daily-blank">${blank}</span>`);
const feedbackReturnLink = '[data-daily-history-trail], [data-daily-form-practice], [data-daily-source-reveal], [data-daily-challenge], .daily-feedback .daily-source';
const challengeLink = '<a class="daily-next-link" data-daily-challenge href="#/courses?challenge=intermediate">中級聽讀口說</a>';
const isReadingQuestion = (turn, prompt) => turn.mode === 'reading' && Boolean(prompt.answers?.length);

function renderReadingDifference(value, answers) {
  const normalizeKana = text => foldKana(normalizeTyped(text));
  const actual = normalizeKana(value);
  if (/[\p{Script=Han}\p{Nd}]/u.test(actual)) {
    return '<p class="daily-mistake">這次輸入有漢字或數字。請用平假名或片假名寫出完整讀音，再練一次。</p>';
  }
  if (!/^[ぁ-ゖー・]+$/u.test(actual)) return '';
  const observed = [...actual];
  const near = [...new Set(answers.map(normalizeKana))].flatMap(answer => {
    const accepted = [...answer];
    const differences = accepted.flatMap((char, index) => char === observed[index] ? [] : [index]);
    return accepted.length === observed.length && differences.length === 1 ? [{ answer, index: differences[0] }] : [];
  });
  if (near.length !== 1) return '';
  const { answer, index } = near[0];
  const highlight = text => `${html(text.slice(0, index))}<mark>${html(text[index])}</mark>${html(text.slice(index + 1))}`;
  return `<p class="daily-reading-difference" data-daily-draft-feedback><span class="daily-note-label">核對假名</span>
    <span lang="ja">${highlight(actual)}</span> → <span lang="ja">${highlight(answer)}</span></p>`;
}

function sourceLink(material, label = '查看原課') {
  return `<a class="daily-source" href="${html(material.source)}"${material.id ? ` data-daily-source-reveal="${html(material.id)}"` : ''}>${html(label)}${arrow}</a>`;
}

function previewTask(material, mode, variant, state, day) {
  const prompt = mode && dailyPrompt(material, mode, variant);
  const production = state && dailySkill(state, material.id, 'produce');
  const queuedProduction = [state?.session, state?.parked].some(session =>
    session?.turns.some(turn => !turn.result && turn.id === material.id && turn.mode === 'produce'));
  const safeKanji = state && mode === 'reading' && prompt.answers?.length && /\p{Script=Han}/u.test(prompt.cue)
    && !production?.weak && !(production?.due <= day) && !queuedProduction
    && prompt.answers.every(answer => !normalizeTyped(prompt.cue).replace(/[ァ-ヶ]/gu, foldKana)
      .includes(normalizeTyped(answer).replace(/[ァ-ヶ]/gu, foldKana)));
  const safeChinese = prompt?.language?.startsWith('zh') && !/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(prompt.cue);
  const cue = (safeKanji || safeChinese) && prompt.cue.length <= 65 ? prompt.cue : '';
  const topic = grammarTopic(material);
  return { label: cue || topic || skills[mode] || '重溫本課用法', skill: cue ? topic || skills[mode] : '', lang: safeKanji && cue ? 'ja' : undefined };
}

function previewLabel(preview) {
  return `<b${preview.lang ? ` lang="${preview.lang}"` : ''}>${html(preview.label)}</b>`;
}

function revealArchived(material, content, label = '查看已練內容') {
  return `<details class="daily-task-explanation" data-daily-archive="${html(material.id)}">
    <summary>${label}（會顯示答案）</summary><div data-daily-archive-content></div><template>${content}</template></details>`;
}

function weaknessSkill(weaknesses) {
  const counts = new Map();
  for (const { mode, material } of weaknesses) {
    const skill = grammarTopic(material) || skills[mode || chooseMode(material)];
    counts.set(skill, (counts.get(skill) || 0) + 1);
  }
  const [main] = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  return main?.[0];
}

const challengeReason = {
  inference: '換篇短文再練推論', 'speaking-goals': '換個情境再試口說',
  'audio-skipped': '補聽上次略過的原聲', 'audio-missed': '重聽原聲再答'
};

function challengeAction(task, label = challengeReason[task.reason] || '繼續跟進') {
  return `<a class="daily-next-link" data-daily-challenge href="${html(task.href)}">${html(label)}${arrow}</a>`;
}

function renderChallengeHome(challenge, tomorrow) {
  if (!challenge) return '';
  const [due] = challenge.due;
  if (challenge.due.length > 1) return `<aside class="daily-challenge-home" data-challenge-due>
    <details data-daily-challenge-list>
      <summary><b>中級綜合挑戰</b><span>今日待跟進 ${challenge.due.length} 項</span></summary>
      <ul class="daily-challenge-due-list">${challenge.due.map(task => `<li><span>${html(task.title)}</span>${challengeAction(task)}</li>`).join('')}</ul>
    </details></aside>`;
  if (due) return `<aside class="daily-challenge-home" data-challenge-due><div><b>中級綜合挑戰</b><small>今日待跟進 ${challenge.due.length} 項</small></div>
    ${challengeAction(due)}</aside>`;
  if (challenge.todayCompleted && challenge.latest) return `<aside class="daily-challenge-home"><div><b>今日完成 ${challenge.todayCompleted} 輪綜合挑戰</b>
    ${challenge.nextDueDay ? `<small>${challenge.nextDueDay === tomorrow ? '明日' : displayDay(challenge.nextDueDay)}起可跟進</small>` : ''}</div>
    ${challengeAction(challenge.latest, '查看小結')}</aside>`;
  if (challenge.todayFollowups) return `<aside class="daily-challenge-home"><div><b>中級綜合挑戰</b>
    <small>今日跟進作答 ${challenge.todayFollowups} 次</small></div></aside>`;
  return '';
}

const hasContrastReview = item => item?.origin === 'trail' && Boolean(item.reviewUrl);

function contrastSchedule(overview, eligible = () => true) {
  const recognition = new Map();
  for (const item of overview.pending) {
    if (!hasContrastReview(item) || !eligible(item.due)) continue;
    const previous = recognition.get(item.reviewUrl);
    if (!previous || item.due < previous.due) recognition.set(item.reviewUrl, item);
  }
  return {
    recognition: [...recognition.values()],
    expression: [...new Map(overview.contrastTransfer.filter(item => eligible(item.due)).map(item => [item.href, item])).values()]
  };
}

const contrastCounts = ({ recognition, expression }) =>
  [recognition.length && `辨認 ${recognition.length} 題`, expression.length && `情境表達 ${expression.length} 項`].filter(Boolean).join(' · ');

function renderContrastDueHome(due) {
  const counts = contrastCounts(due);
  if (!counts) return '';
  return `<aside class="daily-contrast-due">
    <div><b>句型辨析待重練</b><small>${counts}</small></div>
    <div class="daily-contrast-actions">
      ${due.recognition.length ? `<a class="daily-next-link" href="${html(due.recognition[0].reviewUrl)}">做辨認${arrow}</a>` : ''}
      ${due.expression.length ? `<a class="daily-next-link" href="${html(due.expression[0].href)}">做情境重練${arrow}</a>` : ''}
      ${due.recognition.length > 1 || due.expression.length > 1
        ? '<button type="button" class="daily-next-link" data-daily-contrast-due>查看全部</button>' : ''}
    </div>
  </aside>`;
}

function diagnosisPendingText(pending) {
  return pending.length ? `尚有 ${pending.length} 項待再測` : '這批抽查暫無待重練錯題';
}

function renderHome(day, entry, plan, candidate, materials, overview) {
  const { state, available } = entry;
  const session = resumableSession(state);
  const turn = currentTurn(session);
  const done = state.days[day];
  const streak = dailyStreak(state, day);
  const initial = session?.turns.filter(item => !item.retry) || [];
  const finishedCount = initial.filter(item => item.result).length;
  const contrastDue = contrastSchedule(overview, date => date <= day);
  const weaknesses = contrastCounts(contrastDue) ? candidate.weaknesses.filter(row => row.signal?.origin !== 'trail') : candidate.weaknesses;
  const relevantSkill = weaknessSkill(weaknesses);
  const dueWeakCount = weaknesses.filter(row => row.dueDay <= day).length;
  const recoveryPrompt = showDailyRecoveryPrompt(state, candidate, day);
  const backlog = candidate.due.length >= dailyBacklogLimit;
  const dueModes = new Map(candidate.due.map(task => [task.material.id, task]));
  const toDo = turn ? initial.filter(item => !item.result) : plan;
  const dueInRound = toDo.filter(item => {
    const due = dueModes.get(item.id);
    return due && !item.early && item.mode === due.mode
      && (item.mode !== 'reading' || !due.material.counters || (item.variant ?? 0) === (due.variant ?? 0));
  }).length;
  const canStartDueOnly = backlog && !turn && plan.length > dueInRound;
  const suggested = overview.pending[0];
  const { diagnosisPending } = overview;
  const diagnosis = state.diagnosis?.day <= day && (state.diagnosis.day >= addStudyDays(day, -1) || diagnosisPending.length) && state.diagnosis;
  const diagnosisDate = diagnosisPending.map(item => item.due).sort()[0];
  const diagnosticSample = diagnosisPending.find(item => item.due === diagnosisDate);
  const diagnosisToday = diagnosis && diagnosis.day === day;
  const diagnosisTurns = diagnosis ? planDiagnosisRecovery(materials, state, day) : [];
  const recoveryFirst = diagnosisTurns.length > 0 && (diagnosisToday || diagnosisDate <= day) && !session?.diagnosisRecovery;
  const nextStep = !diagnosis && !backlog && (suggested?.date === day || done) && (!hasContrastReview(suggested) || !contrastCounts(contrastDue))
    ? suggested : null;
  const newLearner = !Object.keys(state.cards).length && !session;
  const diagnosisButton = '<button type="button" data-daily-diagnose>四題抽查 · 生字和文法</button>';
  const intermediateButton = '<button type="button" class="daily-secondary daily-intermediate-entry" data-daily-intermediate>中級文法抽查 <small>第 4 學年</small></button>';
  const next = turn || plan[0];
  const material = materials.get(next?.id);
  const prompt = material && dailyPrompt(material, next.mode, next.variant);
  const preview = prompt && prompt.cue.length <= 32 && !/[\r\n]/u.test(prompt.cue);
  const title = recoveryFirst ? '先重練抽查錯題' : done && !turn ? '今日練習完成' : preview ? prompt.cue : prompt?.question || '今日練習';
  const language = !recoveryFirst && (!done || turn) && preview ? `lang="${prompt.language}"` : '';
  let detail = preview ? (next.mode === 'gap' ? `按「${prompt.context}」的意思填空。` : prompt.question)
    : (prompt ? `${prompt.label} · 第 ${material.year} 學年` : '');
  let count = plan.length ? `${newLearner && state.strategy !== 'intermediate' && new Set(plan.map(item => materials.get(item.id)?.year)).size === 4
    ? '第 1–4 學年混合 · ' : ''}${plan.length} 題 · 約 ${plan.length > 3 ? '4' : '2'} 分鐘` : '';
  let action = '開始今日練習';
  if (turn) {
    action = session.kind === 'diagnosis' ? '繼續程度檢查' : session.diagnosisProbe ? '繼續另一技能小測' : session.kind === 'focus' ? '繼續弱項重練'
      : session.kind === 'queue' ? (initial.length > 1 ? '繼續連練清單' : '繼續單項練習')
      : session.kind === 'extra' ? '繼續額外練習' : session.day === day ? '繼續練習' : '繼續上次練習';
    count = `已練 ${finishedCount} / ${initial.length} 題`;
    if (turn.retry) {
      count = `${finishedCount} 題本輪初答完成 · ${retryProgress(session)}`;
      detail = '回想剛才卡住的地方，試多一次。';
    }
  } else if (done) {
    action = '查看今日小結';
    count = `${done.total} 題已完成`;
    detail = done.outcomes ? `${roundStatus(done.outcomes)}${retryStatus(done.outcomes) ? `。${retryStatus(done.outcomes)}` : ''}`
      : `本輪 ${done.firstPass} / ${done.total} 題首次無提示想起。`;
  } else if (!plan.length) {
    detail = '目前沒有需要溫習的題目。';
  } else if (backlog && !canStartDueOnly) {
    action = '開始到期重溫';
  }
  if (recoveryFirst) {
    const topics = [...new Set(diagnosisTurns.map(task => grammarTopic(materials.get(task.id)) || skills[task.mode]).filter(Boolean))];
    detail = topics.slice(0, 2).join('、');
    count = '';
  }
  return `<div class="daily-kicker"><time datetime="${day}">${displayDay(day)}</time>${streak ? `<span>連續 ${streak} 天</span>` : ''}</div>
    <h1 class="daily-home-title" id="daily-home-title" ${language}>${cueHtml(title)}</h1>
    <p class="daily-home-description">${html(detail)}</p>
    ${count ? `<p class="daily-home-count">${html(count)}</p>` : ''}
    <div class="daily-home-actions">
      ${recoveryFirst ? `<button type="button" class="daily-primary" data-daily-diagnosis-recovery>${diagnosisRecoveryText(state, diagnosisTurns, true)}${arrow}</button>` : ''}
      ${plan.length || turn || done ? `<button type="button" class="${recoveryFirst ? 'daily-secondary' : 'daily-primary'}" data-daily-open>${recoveryFirst && !turn && !done ? `今日練習 · ${plan.length} 題` : action}${done ? check : arrow}</button>` : ''}
      ${newLearner ? intermediateButton : ''}
    </div>
    ${renderChallengeHome(overview.challenge, overview.tomorrow)}
    ${renderContrastDueHome(contrastDue)}
    ${backlog ? `<div class="daily-home-backlog"><small>每日練習有 ${candidate.due.length} 項到期${toDo.length
      ? `。${turn ? '本輪餘下' : '本輪安排'} ${dueInRound} 題到期重溫、${toDo.length - dueInRound} 題其他練習。` : '。'}</small>
      ${canStartDueOnly || done && !turn ? '<button type="button" class="daily-next-link" data-daily-start-due>先練到期題目</button>' : ''}</div>` : ''}
    ${nextStep ? `<div class="daily-next-step">
      <div><span>先練甚麼</span><b>${html(nextStep.topic || (nextStep.origin === 'trail' ? '分辨句型用法' : '重溫本課用法'))}</b>
      <small>${html(studyOrigins[nextStep.origin])} · ${html(sourceLabel(nextStep.task.material))} · ${nextStep.due > day ? `${displayDay(nextStep.due)} 起重溫` : '可重練'}</small></div>
      ${nextStep.reviewUrl && nextStep.origin === 'trail'
        ? `<a class="daily-next-link" href="${html(nextStep.reviewUrl)}">再辨析${arrow}</a>`
        : `<button type="button" class="daily-next-link" data-daily-next-history>查看安排${arrow}</button>`}
    </div>` : ''}
    ${diagnosis ? `<div class="daily-recent-diagnosis"><b>${diagnosisToday ? '今日程度檢查' : '上次程度檢查'}</b>
      <span>${diagnosisToday ? html(roundStatus(diagnosis.outcomes)) : diagnosisPendingText(diagnosisPending)}</span>
      ${overview.diagnosisRecovery ? `<span class="daily-diagnosis-progress">同日重練 · ${overview.diagnosisRecovery.total} 項無提示想起
        <small>${overview.diagnosisRecovery.exact} 項輸入核對 · ${overview.diagnosisRecovery.total - overview.diagnosisRecovery.exact} 項口答或自評</small></span>` : ''}
      ${diagnosisDate ? `<small>${html(diagnosticSample.topic || '抽查錯題')} · ${diagnosisDate <= day ? '今天可再測'
        : diagnosisDate === overview.tomorrow ? '明日再測' : `${displayDay(diagnosisDate)} 起再測`}</small>` : ''}
      <div class="daily-diagnosis-actions">
        ${!recoveryFirst && diagnosisDate === overview.tomorrow ? '<button type="button" class="daily-next-link" data-daily-next-due>查看明日重溫</button>' : ''}
        <button type="button" class="daily-next-link" data-daily-diagnosis-result>查看小結${arrow}</button>
      </div></div>` : ''}
    ${renderOvernight(overview.overnight, materials, true)}
    ${!diagnosis && !backlog && !nextStep && relevantSkill ? `<div class="daily-home-weak"><button type="button" data-daily-weak>${recoveryPrompt ? '先重練一項弱點'
      : dueWeakCount ? `${dueWeakCount} 項待加練` : '下次加練'}</button><span>${html(relevantSkill)}</span></div>` : ''}
    <div class="daily-home-tools">
      <div>${newLearner ? diagnosisButton : '<button type="button" data-daily-intermediate>中級文法抽查</button><button type="button" data-daily-diagnose>檢查程度</button>'}${challengeLink}</div>
      <div class="daily-home-record-tools"><button type="button" data-daily-strategy>排程設定</button><button type="button" data-daily-history>練習記錄</button></div>
    </div>
    ${!available ? storageNote : ''}`;
}

function renderTrack(session, turn) {
  const original = session.turns.filter(entry => !entry.retry);
  const current = original.filter(entry => entry.result).length;
  return `<div class="daily-progress" aria-label="${turn.retry ? retryProgress(session) : `本輪第 ${current + 1} 題，共 ${original.length} 題`}">
    <span>${turn.retry ? retryProgress(session) : `${current + 1} / ${original.length}`}</span>
    <div class="daily-track" aria-hidden="true">${original.map((entry, index) => `<i class="${entry.result ? 'daily-passed' : index === current ? 'daily-current' : ''}"></i>`).join('')}</div>
  </div>`;
}

function retryProgress(session) {
  const retries = session.turns.filter(turn => turn.retry);
  return `加練 ${retries.filter(turn => turn.result).length + 1}/${retries.length}`;
}

function noteHtml(prompt, material) {
  const stretch = prompt.stretch;
  const another = stretch?.another;
  const stretchHtml = !stretch ? '' : `<div class="daily-note"><span class="daily-note-label">${html(stretch.label || '換個情境試講')}</span><p>${html(stretch.task)}</p>
        ${another ? `<p>${html(another.task)}</p>` : ''}
        <details><summary>查看延伸例句</summary><span class="daily-note-label">AI 補充例句</span>
          <p lang="ja">${html(stretch.ja)}</p><p>${html(stretch.zh)}</p>${stretch.explanation ? `<p>${html(stretch.explanation)}</p>` : ''}
          ${another ? `${another.ja.map(line => `<p lang="ja">${html(line)}</p>`).join('')}<p>${html(another.zh)}</p><p>${html(another.explanation)}</p>` : ''}</details></div>`;
  if (prompt.lessonTopic) {
    return `<p class="daily-note"><span class="daily-note-label">課堂主題</span><span lang="ja">${html(prompt.lessonTopic)}</span></p>
      ${stretchHtml}`;
  }
  const rule = material.type === 'grammar' && material.meaning !== prompt.answer ? material.meaning : '';
  const note = prompt.explanation || material.explanation || rule;
  const editorial = Boolean(note && prompt.editorial);
  const body = !note ? '' : note.length > 100
    ? `<details class="daily-note"><summary>${editorial ? '查看完整補充' : '查看教材解說'}</summary><p>${html(note)}</p></details>`
    : `<p class="daily-note">${!editorial && material.type === 'grammar' ? '<span class="daily-note-label">學校教材解說</span>' : ''}${html(note)}</p>`;
  const transfer = prompt.transfer || material.transfer;
  const followup = prompt.transfer && clozeFollowups[material.id];
  const model = followup ? `<details data-daily-transfer-model><summary>查看參考說法與核對要點</summary>
    <span class="daily-note-label">App 補充示範</span><p lang="ja">${html(followup[0])}</p>
    <ul>${followup.slice(1).map(check => `<li>${html(check)}</li>`).join('')}</ul>
    <p>可以用其他自然說法，按要點自行核對。</p></details>` : '';
  const transferHtml = transfer
    ? `<details class="daily-note"><summary>換個情境試講${editorial ? '' : ' · AI 補充說明'}</summary><p class="daily-transfer">${html(transfer)}</p>${model}</details>`
    : '';
  return editorial ? `<div><span class="daily-note-label">AI 補充說明</span>${body}${transferHtml}</div>` : `${body}${stretchHtml}${transferHtml}`;
}

function renderQuestion(turn, material, speak, record, draft, probe = false, related = false) {
  const prompt = dailyPrompt(material, turn.mode, turn.variant);
  const hint = prompt.form || prompt.hint && (turn.mode === 'gap' || turn.retry || record?.weak || turn.hinted);
  const relearning = !prompt.form && record?.weak && (record.lapses || 0) >= 2;
  const needsModel = relearning && turn.mode !== 'gap';
  const allowTyping = prompt.answers || prompt.answerModel && prompt.answerLanguage === 'ja';
  const answerGuide = isReadingQuestion(turn, prompt) ? '可用平假名或片假名輸入完整讀音，或先讀出來再核對。'
    : prompt.form ? '這題練習本課一個指定句型。先試着回想，可輸入日文或口答。'
    : prompt.answerModel ? '可以用自己的說法。可輸入日文，或先口答再自行核對。'
    : '可輸入日文自動核對，或先口答。';
  return `<p class="daily-lesson">${html(sourceLabel(material))}</p>
    <p class="daily-mode">${html(prompt.label)}${prompt.form ? ' · 指定句型' : ''}</p>
    ${related ? '<p class="daily-guide daily-exposure-note">同日已接觸 · 作答照常計入練習。</p>' : ''}
    ${probe ? '<p class="daily-guide">這題測另一項技能，原有弱項和重溫日期照常。</p>'
      : turn.early ? '<p class="daily-guide">這次是提早練習，原定重溫日期照常。</p>' : ''}
    <h2 class="daily-question" id="daily-dialog-title" tabindex="-1">${html(prompt.question)}</h2>
    <p class="daily-cue" lang="${prompt.language}">${cueHtml(prompt.cue)}</p>
    ${prompt.context && normalizeTyped(prompt.context) !== normalizeTyped(prompt.cue)
      ? `<p class="daily-cue-context" lang="${prompt.contextLanguage || 'zh-HK'}">${html(prompt.context)}</p>` : ''}
    ${!turn.reveal && (hint || needsModel) ? (turn.hinted ? (needsModel ? renderRelearningModel(prompt, material)
      : `<div class="daily-hint" role="status">${prompt.hint ? `<p>${html(prompt.hint)}</p>` : ''}
        ${prompt.form ? `<p><span class="daily-note-label">指定句型</span><b lang="ja">${html(prompt.form)}</b></p>` : ''}
        <p>這題會記為提示後作答。</p>
        ${relearning ? renderRelearningModel({ ...prompt, hint: '' }, material, false) : ''}</div>`)
      : `<button type="button" class="daily-secondary daily-hint-trigger" data-daily-hint>${needsModel ? '先跟參考答案練一遍' : prompt.form ? '顯示指定句型' : '給我一點提示'}</button>`) : ''}
    ${turn.reveal ? renderFeedback(turn, prompt, material, speak, draft) : `<form class="daily-form" data-daily-answer>
      ${allowTyping ? `<label for="daily-answer">${html(answerGuide)}</label>${draftInput('daily-answer', 'answer', draft?.value)}`
      : '<p>先口答或在心裏說一遍，再對照教材。</p>'}
      <button type="submit" class="daily-primary">查看答案${arrow}</button>
    </form>`}`;
}

function renderRelearningModel(prompt, material, expanded = true) {
  const example = prompt.example;
  return `<details class="daily-model"${expanded ? ' open' : ''}><summary>跟參考答案練習</summary>
    ${prompt.hint ? `<p>${html(prompt.hint)}</p>` : ''}
    <p lang="${prompt.answerLanguage}"><b>${html(prompt.answer)}</b></p>
    ${example?.ja && example.ja !== prompt.answer && example.ja !== prompt.cue ? `<p lang="ja">${html(example.ja)}</p>` : ''}
    <p>對照提示讀一遍，收起這格再試。下次重溫會再試無提示作答。</p>
    ${sourceLink(material, '查看原課用法')}</details>`;
}

const semanticRatingCheckpoint = (turn, prompt) => ['blank', 'self', 'compare'].includes(turn.reveal) ? prompt?.semanticCheckpoint : '';
const canMarkMeaningOnly = (turn, prompt) => Boolean(prompt?.form && !turn.recast
  && ['blank', 'compare', 'self', 'missing'].includes(turn.reveal));

function renderFeedback(turn, prompt, material, speak, draft) {
  const { term, reading } = material;
  const example = prompt.referenceType ? prompt.example : prompt.example || material.example;
  const say = prompt.audio ?? (prompt.answerLanguage === 'ja' && material.type === 'vocabulary' ? term : example?.ja || term);
  const exampleLabel = example && !example.clarification ? `<span class="daily-note-label">${html(example.sourceLabel || (example.editorial ? 'AI 補充例句' : '教材例句'))}</span>` : '';
  const exampleLink = example?.source && example.source !== material.source ? sourceLink(example, '查看例句出處') : '';
  const repeatsExample = ['context', 'apply'].includes(turn.mode) || prompt.referenceType === 'example';
  const context = !example || repeatsExample ? '' : `<blockquote class="daily-example">${exampleLabel}<p lang="ja">${html(example.ja)}</p><p>${html(example.zh)}</p>${exampleLink}</blockquote>`;
  const readingNote = reading && reading !== term && turn.mode !== 'reading' && !prompt.referenceType
    ? `<p class="daily-answer-reading" lang="ja">${html(reading)}</p>` : '';
  const mistake = turn.reveal === 'mistake' ? (prompt.mistakes || prompt.production?.mistakes)?.[turn.mistake] : null;
  const missing = turn.reveal === 'missing' ? prompt.features?.[turn.mistake] : null;
  const alternative = turn.reveal === 'alternative' ? prompt.production : null;
  const showRecast = canDailyRecast(prompt, turn.reveal);
  const freeTranslation = turn.mode === 'apply' && !prompt.form;
  const readingQuestion = isReadingQuestion(turn, prompt);
  const readingMismatch = readingQuestion && ['mistake', 'compare'].includes(turn.reveal);
  const trails = ['compare', 'mistake', 'missing', 'alternative'].includes(turn.reveal) ? relatedStudyTrails(material.id) : [];
  const checkpoint = semanticRatingCheckpoint(turn, prompt);
  const remainingCriteria = prompt.criteria?.filter(criterion => criterion !== checkpoint);
  const previousReason = dailyReasonLabel(turn.previousReason);
  const notes = {
    match: readingQuestion ? '你輸入的假名讀音與參考讀音吻合。'
      : freeTranslation ? '你輸入的說法與參考例句吻合。這題核對的是意思和語氣。'
        : prompt.answerModel ? '你輸入的說法與參考例句吻合。' : '你輸入的寫法與可核對的答案吻合。',
    compare: readingQuestion ? '' : '未能自動核對這次作答。只有在原來的答案已表達相同意思時，才選擇自評相符。',
    self: prompt.form ? '請按下方問題自行核對是否用到指定句型，以及意思和語氣。'
      : freeTranslation ? '這題核對意思和語氣，可以用不同說法。' : '這題可有不同說法。請自行核對意思和語氣。',
    blank: readingQuestion ? '請核對揭曉前讀出的完整讀音。' : '請按揭曉前的口答或心中答案自行判斷。'
  };
  return `<section class="daily-feedback" aria-labelledby="daily-feedback-title">
    <div class="daily-answer-row"><h3 tabindex="-1" id="daily-feedback-title">${readingQuestion ? '參考讀音'
      : prompt.referenceType === 'pattern' ? '參考用法' : prompt.answerModel ? '參考說法' : '參考答案'}</h3>
      ${speak && say ? `<button type="button" class="daily-play" data-daily-speak="${html(say)}" aria-label="聽日文讀音">${speaker}</button>` : ''}</div>
    ${repeatsExample && example ? exampleLabel : ''}
    <p class="daily-answer-text" lang="${prompt.answerLanguage}">${html(prompt.answer)}</p>
    ${prompt.referenceType === 'example' && example.zh !== prompt.cue ? `<p class="daily-note">${html(example.zh)}</p>` : ''}
    ${readingNote}
    ${repeatsExample && example ? exampleLink : ''}
    ${previousReason ? `<p class="daily-previous-reason">上次卡在 · ${previousReason}</p>` : ''}
    ${draftAnswer(draft?.value, { canClear: !(turn.recast && draft?.rewrite) })}
    ${alternative ? `<p class="daily-check"><span class="daily-note-label">另一種自然說法</span>${html(alternative.explanation)}</p>` : ''}
    ${alternative && !turn.recast ? '<p class="daily-check">意思相符、未用指定句型</p>' : ''}
    ${turn.hinted && !turn.recast ? '<p class="daily-check">提示後作答</p>' : ''}
    ${notes[turn.reveal] ? `<p class="daily-check">${notes[turn.reveal]}</p>` : ''}
    ${readingMismatch ? renderReadingDifference(draft?.value, prompt.answers) || (!mistake
      ? '<p class="daily-mistake">輸入的讀音與可核對的讀音不同。請對照參考讀音，用假名重練一次。</p>' : '') : ''}
    ${mistake ? `<p class="daily-mistake"><span class="daily-note-label">${readingQuestion ? '讀音提示' : prompt.production ? '對照題意' : '試改這個位置'}</span>${html(mistake.explanation)}</p>` : ''}
    ${turn.reveal === 'missing' ? `<p class="daily-mistake"><span class="daily-note-label">再試指定句型</span>${missing ? `這次作答未找到${html(missing.label)}。試用下面的句型再說一遍。` : '試按參考說法，把指定句型用在這個情境。'}</p>` : ''}
    ${trails.length || prompt.formPractice && turn.reveal === 'mistake' ? `<div class="daily-feedback-links">
      ${trails.map(trail => `<a class="daily-source" href="${html(trail.url)}" data-daily-history-trail>句型辨析 · ${html(trail.title)}${arrow}</a>`).join('')}
      ${prompt.formPractice && turn.reveal === 'mistake' ? `<a class="daily-source" data-daily-form-practice href="${html(prompt.formPractice.source)}">${html(prompt.formPractice.label)}${arrow}</a>` : ''}</div>` : ''}
    ${prompt.form ? `<p class="daily-note"><span class="daily-note-label">指定句型</span><span lang="ja">${html(prompt.form)}</span></p>` : ''}
    ${turn.recast ? `<p class="daily-check" role="status" tabindex="-1" data-daily-recast-result>改寫與本課句型吻合，會記為看過參考後改寫。</p>
      ${draftAnswer(draft?.rewrite, { rewrite: true })}`
      : showRecast ? `<form class="daily-form" data-daily-recast>
        <label for="daily-recast-answer">${html(prompt.production?.recastInstruction || '用指定句型表達題目的意思。')}</label>
        ${draftInput('daily-recast-answer', 'recast', draft?.rewrite, { visible: Boolean(!draft?.value && draft?.rewrite), required: true })}
        ${draft?.recastFailed ? '<p class="daily-check" role="status" tabindex="-1" data-daily-recast-result data-daily-temporary-result>未能核對這次改寫。請參考例句再試一次，也可以安排重練。</p>' : ''}
        <button type="submit" class="daily-secondary">核對改寫</button>
      </form>` : ''}
    ${remainingCriteria?.length ? `<ul class="daily-criteria">${remainingCriteria.map(criterion => `<li>${html(criterion)}</li>`).join('')}</ul>` : ''}
    ${context}
    ${example?.clarification ? studyCorrectionHtml(example.clarification) : ''}
    ${noteHtml(prompt, material)}
    ${prompt.vocabularyContrast ? `<details class="daily-note"><summary>${html(prompt.vocabularyContrast[0])}</summary>
      <span class="daily-note-label">AI 補充例句</span><p lang="ja">${html(prompt.vocabularyContrast[1])}</p><p>${html(prompt.vocabularyContrast[2])}</p></details>` : ''}
    ${sourceLink(material)}
  </section>`;
}

function renderGrade(turn, readingQuestion, prompt) {
  const mismatch = turn.reveal === 'compare' || turn.reveal === 'self';
  const comparison = turn.reveal === 'compare';
  const alternative = turn.reveal === 'alternative';
  const mistake = !turn.recast && (turn.reveal === 'mistake' || turn.reveal === 'missing' || alternative || readingQuestion && comparison);
  const checkpoint = semanticRatingCheckpoint(turn, prompt);
  const meaningOnly = canMarkMeaningOnly(turn, prompt);
  const retryLabel = alternative && !turn.recast ? '意思相符、未用指定句型' : mistake ? '安排再練' : '要再練';
  return `<div class="daily-grade" role="group" aria-label="${readingQuestion ? '核對讀音' : alternative ? '處理指定句型改寫' : '按你揭曉前的答案選擇'}"${checkpoint ? ' aria-describedby="daily-grade-checkpoint"' : ''}>
    ${checkpoint ? `<p id="daily-grade-checkpoint"><b>核對原答</b> ${html(checkpoint)}</p>` : `<p>${readingQuestion ? (mistake ? '再練時試讀出或寫出完整讀音。' : turn.reveal === 'match' ? '記錄已核對的讀音。' : '揭曉前讀出的假名是否完全相符？')
      : turn.recast ? '下次可再練無提示回想。' : alternative ? '可先核對改寫，或安排再練指定句型。' : mistake ? '重練時，試用參考形式再說一遍。' : comparison ? '原答意思不同或不肯定，可以安排再練。' : mismatch ? '按揭曉前的作答自行評估。' : turn.hinted ? '按看過提示後的作答評估。' : '揭曉前，你有想起答案嗎？'}</p>
    `}<div><button type="button" class="${mistake || comparison ? 'daily-primary' : 'daily-secondary'}" data-daily-grade="again">${retryLabel}</button>
      ${mistake ? '' : `<button type="button" class="${mismatch || checkpoint ? 'daily-secondary' : 'daily-primary'}" data-daily-grade="remembered">${readingQuestion ? (turn.hinted ? '提示後讀對' : '讀音相符') : turn.recast ? '記錄改寫' : mismatch || checkpoint ? '自評相符' : turn.hinted ? '提示後想起' : '想起了'}${mismatch || checkpoint || readingQuestion && turn.reveal === 'blank' ? '' : check}</button>`}
      ${meaningOnly ? '<button type="button" class="daily-secondary" data-daily-meaning-only>意思相符、未用指定句型</button>' : ''}</div>
  </div>`;
}

function followupList(ids, materials, note) {
  return `<ul class="daily-followup">${ids.map(id => {
    const material = materials.get(id);
    return `<li><div><b>${html(skills[chooseMode(material)])}</b><small>${html(sourceLabel(material))}${note ? ` · ${html(note(id))}` : ''}</small>
      ${revealArchived(material, `<p lang="ja">${html(material.term)}</p>`)}</div>${sourceLink(material)}</li>`;
  }).join('')}</ul>`;
}

function renderExtras(state, day, candidate) {
  if (!state.days[day]) return '';
  const { due, fresh, requested } = candidate;
  const tally = state.extras[day];
  const extraFresh = planExtra(candidate, 'fresh', 0, 0).length;
  if (!due.length && !extraFresh && !tally) return '';
  const years = [...new Set([...due, ...(extraFresh ? [...fresh, ...requested] : [])].map(row => row.material.year))].sort();
  return `<section class="daily-extra" aria-labelledby="daily-extra-title"><h3 id="daily-extra-title">想多練幾題？</h3>
    ${tally ? `<p>今日額外完成 ${tally.rounds} 輪，共 ${tally.total} 題。</p>` : ''}
    ${due.length || extraFresh ? `<form data-daily-extra class="daily-extra-settings">
      <label>學年 <select name="year" id="daily-extra-year"><option value="0">所有學年</option>${years.map(year => `<option value="${year}">第 ${year} 學年</option>`).join('')}</select></label>
      <label>題數 <select name="size"><option value="4">4 題</option><option value="6">6 題</option><option value="12">12 題</option></select></label>
      <label>內容 <select name="mode">${extraFresh ? '<option value="fresh">多練新題</option>' : ''}${due.length ? '<option value="due">補練到期題目</option>' : ''}</select></label>
      <p data-daily-extra-forecast role="status">${due.length} 題待重溫 · 本輪 ${extraFresh || Math.min(due.length, 4)} 題</p>
      <button type="submit" class="daily-secondary">開始額外練習</button></form>` : ''}
    ${due.length >= dailyBacklogLimit ? '<p>先補練到期的題目，再加新題。</p>' : ''}
  </section>`;
}

const outcomeLabels = {
  exact: '無提示輸入吻合', self: '自行評核想起', helpedExact: '提示後輸入吻合', helpedSelf: '提示後自行想起',
  recast: '看過參考後改寫吻合', miss: '未想起', meaningOnly: '意思相符、指定句型待重練'
};

function roundBreakdown(outcomes) {
  const count = labels => outcomes.filter(row => !row.relatedExposure && labels.includes(row.first)).length;
  const exposure = outcomes.filter(row => row.relatedExposure).length;
  return [['輸入吻合', count(['exact'])], ['自評想起', count(['self'])],
    ['提示後想起', count(['helpedExact', 'helpedSelf', 'recast'])], ['未想起', count(['miss'])],
    ...(count(['meaningOnly']) ? [['意思相符、句型待重練', count(['meaningOnly'])]] : []),
    ...(exposure ? [['同日已接觸 · 練習', exposure]] : [])];
}

function outcomeText(result, exposed) {
  if (!exposed) return outcomeLabels[result];
  const practice = { exact: '輸入吻合', self: '自評想起' };
  return `同日已接觸 · ${practice[result] || outcomeLabels[result]}（只計練習）`;
}

function roundStatus(outcomes) {
  return roundBreakdown(outcomes).filter(([, count]) => count).map(([label, count]) => `${count} 題${label}`).join(' · ');
}

function retryStatus(outcomes) {
  const tried = outcomes.filter(row => row.retry);
  if (!tried.length) return '';
  const unaided = tried.filter(row => !row.retryExposed && ['exact', 'self'].includes(row.retry)).length;
  const helped = tried.filter(row => !row.retryExposed && ['helpedExact', 'helpedSelf', 'recast'].includes(row.retry)).length;
  const exposure = tried.filter(row => row.retryExposed).length;
  return `加練 ${tried.length} 題 · ${unaided} 題無提示想起${helped ? ` · ${helped} 題靠提示` : ''}${exposure ? ` · ${exposure} 題同日已接觸（只計練習）` : ''}`;
}

function renderOvernight(rows, materials, home = false) {
  if (!rows?.length) return '';
  const sample = rows.find(row => grammarTopic(materials.get(row.id))) || rows[0];
  const material = materials.get(sample.id);
  const namedTopics = [...new Set(rows.map(row => grammarTopic(materials.get(row.id))).filter(Boolean))];
  const examples = namedTopics.length ? namedTopics.slice(0, 2).join('、') + (namedTopics.length > 2 ? '等' : '') : skills[sample.mode];
  const lessons = new Set(rows.map(row => materials.get(row.id)?.lessonKey).filter(Boolean));
  const exact = rows.filter(row => row.method === 'exact').length;
  const self = rows.filter(row => row.method === 'self').length;
  const evidence = [exact && `${exact} 項輸入吻合`, self && `${self} 項自評想起`].filter(Boolean);
  return `<div class="daily-overnight"><b>昨天卡住，今天無提示想起 ${rows.length} 項</b>
    <span>涉及 ${lessons.size} 課 · 例如 ${html(examples)}${evidence.length ? ` · ${evidence.join(' · ')}` : ''}</span>
    ${home ? '<button type="button" class="daily-next-link" data-daily-overnight-history>查看回想記錄</button>' : sourceLink(material)}</div>`;
}

function renderRound(outcomes, materials, { state, candidate, day, queued, probe, diagnosis, compact = diagnosis } = {}) {
  const retryCount = outcomes.filter(row => row.retry).length;
  const earlyCount = outcomes.filter(row => row.early).length;
  return `<p class="daily-guide daily-first-count">${earlyCount || probe ? '本輪作答' : '首次作答'} ${outcomes.length} 題${earlyCount && !probe ? ` · 提早練習 ${earlyCount} 題` : ''}${retryCount ? ` · 另有 ${retryCount} 次加練` : ''}</p>
    <dl class="daily-results daily-results-outcomes">${roundBreakdown(outcomes).filter(([, count]) => !compact || count).map(([label, count]) =>
    `<div><dd>${count}</dd><dt>${label}</dt></div>`).join('')}</dl>
    <ul class="daily-followup daily-round-outcomes">${outcomes.map(({ id, mode, variant, first, retry, early, relatedExposure, retryExposed, reason, previousReason, retryReason }) => {
      const material = materials.get(id);
      if (!material) return '';
      const title = mode === 'reading' && material.counters ? dailyPrompt(material, mode, variant).cue : material.term;
      const preview = previewTask(material, mode, variant, state, day);
      const weak = candidate?.weaknesses.find(row => row.material.id === id && row.mode === mode
        && (mode !== 'reading' || !material.counters || (row.variant || 0) === (variant || 0)));
      const reviewDate = queued && state?.queued[id] || (weak && weak.dueDay);
      const next = reviewDate ? (reviewDate <= day ? '今天可重練' : diagnosis ? `${displayDay(reviewDate)} 起隔日驗證` : `${displayDay(reviewDate)} 起重溫`) : '';
      const launch = weak && weakTaskAvailable(state, weak, day);
      const alternate = state.diagnosis?.probeResults?.[id];
      const relatedProbe = alternate && alternate.mode !== mode && state.diagnosis.outcomes.some(row => row.id === id && row.mode === mode);
      const original = probe && state.diagnosis?.outcomes.find(row => row.id === id && row.mode !== mode);
      const detail = [previousReason && `上次 · ${dailyReasonLabel(previousReason)}`, reason && reason !== 'meaning' && `這次 · ${dailyReasonLabel(reason)}`,
        retryReason && retryReason !== 'meaning' && `加練 · ${dailyReasonLabel(retryReason)}`].filter(Boolean).join('　');
      return `<li><div>${previewLabel(preview)}<small>${html([preview.skill, sourceLabel(material)].filter(Boolean).join(' · '))}</small>
        <small>${probe ? '另一技能' : early ? '提早練習' : '本輪首次'} · ${outcomeText(first, relatedExposure)}${retry ? ` → 加練 · ${outcomeText(retry, retryExposed)}` : ''}</small>
        ${detail ? `<small class="daily-error-reason">${html(detail)}</small>` : ''}
        ${relatedProbe ? `<small>${displayDay(alternate.day)} 另一技能 · ${html(skills[alternate.mode])} · ${html(outcomeText(alternate.result, alternate.exposed))}${alternate.reason ? ` · ${html(dailyReasonLabel(alternate.reason))}` : ''}</small>` : ''}
        ${original ? `<small>原有弱項 · ${html(skills[original.mode])} · ${html(outcomeText(original.first, original.relatedExposure))}${original.reason ? ` · ${html(dailyReasonLabel(original.reason))}` : ''}</small>` : ''}
        ${next ? `<small class="daily-round-next">${html(next)}</small>` : ''}
        ${revealArchived(material, `<p lang="ja">${html(title)}</p>`)}</div>
        <div class="daily-history-actions">${launch ? `<button class="daily-secondary" type="button" data-daily-focus="${html(weak.key)}">重練一題</button>` : ''}
        ${sourceLink(material, next ? '重溫原課' : '查看原課')}</div></li>`;
    }).join('')}</ul>`;
}

function diagnosisObservation(outcomes, materials, state, day) {
  const grouped = new Map();
  for (const row of outcomes) {
    if (!['miss', 'meaningOnly'].includes(row.first)) continue;
    const material = materials.get(row.id);
    if (!material) continue;
    const topic = grammarTopic(material) || skills[row.mode];
    grouped.set(topic, (grouped.get(topic) || 0) + 1);
  }
  if (!grouped.size) {
    const verified = outcomes.filter(row => !row.relatedExposure && row.first === 'exact').length;
    const observation = verified ? `${verified} 題首次輸入吻合。` : '這輪沒有記錄需要重練的題目。';
    return `<p class="daily-diagnosis-observation">${observation}這輪只抽查 ${outcomes.length} 題。可換一個範疇，試另一種技能。</p>`;
  }
  const representative = [...grouped].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([topic, count]) => `${topic} ${count} 題`);
  const size = [...grouped.values()].reduce((sum, count) => sum + count, 0);
  const follows = planDiagnosisRecovery(materials, state, day).length ? '可先重練錯題，再按日期隔日驗證。' : '可按下列日期再試原本的技能。';
  return `<p class="daily-diagnosis-observation">首次抽查有 ${size} / ${outcomes.length} 題需要重練，${grouped.size > 2 ? '包括' : '涉及'}${html(representative.join('、'))}。${follows}</p>`;
}

function recoveryIsFormOnly(state, turns) {
  return turns.length > 0 && turns.every(turn => state.diagnosis?.outcomes.some(row =>
    row.id === turn.id && row.mode === turn.mode && row.first === 'meaningOnly'));
}

function diagnosisRecoveryText(state, turns, home = false) {
  const formOnly = recoveryIsFormOnly(state, turns);
  if (state.session?.diagnosisRecovery && currentTurn(state.session)) return formOnly ? '繼續重練指定句型' : '繼續重練抽查錯題';
  const action = formOnly ? '重練指定句型' : home ? '立即重練' : '重練抽查題';
  return `${action} ${turns.length} 項`;
}

function renderDiagnosisRecoveryAction(state, materials, day) {
  const turns = planDiagnosisRecovery(materials, state, day);
  const probe = planDiagnosisProbe(materials, state, day);
  if (!turns.length && !probe.length) return '';
  return `<div class="daily-summary-action daily-diagnosis-actions">
    ${turns.length ? `<button type="button" class="daily-primary" data-daily-diagnosis-recovery>${diagnosisRecoveryText(state, turns)}${arrow}</button>` : ''}
    ${probe.length ? `<button type="button" class="daily-secondary" data-daily-diagnosis-probe>試另一種技能（${probe.length} 題）</button>` : ''}
    ${probe.length ? '<small>用同一個詞試讀音或詞義，原有弱項和重溫日期照常。</small>' : ''}</div>`;
}

function renderSummary(state, session, materials, candidate, today, overview) {
  const result = session ? dailySummary(session) : state.days[today];
  if (!result) return '';
  const extra = session?.kind === 'extra';
  const diagnosis = session?.kind === 'diagnosis';
  const focus = session?.kind === 'focus';
  const probe = session?.diagnosisProbe;
  const queued = session?.kind === 'queue';
  const earlyUnaided = result.earlyUnaided || 0;
  const unaided = result.firstPass + earlyUnaided;
  const outcomes = session ? dailyOutcomes(session) : result.outcomes;
  const earlyUnexposed = outcomes ? outcomes.filter(row => row.early && !row.relatedExposure && ['exact', 'self'].includes(row.first)).length : earlyUnaided;
  const includesEarly = earlyUnaided > 0 || outcomes?.some(row => row.early);
  const previous = session && session.day !== today;
  const ids = session ? followUpTurns(session).map(turn => turn.id) : result.followUps || [];
  const title = queued ? (result.total > 1 ? '連練清單小結' : '單項練習小結') : session?.diagnosisRecovery ? '抽查錯題重練小結' : probe ? '另一技能小測小結' : focus ? '弱項重練小結'
    : diagnosis ? '程度檢查小結' : extra ? '額外練習小結' : previous ? `${displayDay(session.day)} 練習小結` : '今日練習完成';
  const recoveryOrigin = (history.state?.jpReviewDailyVisit || queueOrigin)?.trigger;
  const closeLabel = session?.diagnosisRecovery && location.hash === '#/courses?daily=diagnosis-recovery'
    ? ({ 'review-diagnosis-recovery': '返回溫習', 'remedial-diagnosis-recovery': '返回補弱' })[recoveryOrigin] || '返回課程'
    : '返回課程';
  return `<div class="daily-summary">
    <div class="daily-complete-mark">${check}</div>
    <h2 id="daily-dialog-title" tabindex="-1">${title}</h2>
    ${renderOvernight(overview?.overnight, materials)}
    ${diagnosis && outcomes ? diagnosisObservation(outcomes, materials, state, today) : ''}
    ${diagnosis ? renderDiagnosisRecoveryAction(state, materials, today) : ''}
    ${outcomes ? renderRound(outcomes, materials, { state, candidate, day: today, queued, probe, diagnosis, compact: diagnosis || focus }) : `<p class="daily-guide daily-first-count">首次作答 ${result.total} 題</p><dl class="daily-results">
      <div><dd>${unaided}</dd><dt>首次無提示想起</dt></div>
      <div><dd>${result.total - unaided}</dd><dt>其餘首次作答</dt></div>
      <div><dd>${result.recovered}</dd><dt>另計加練想起</dt></div></dl>`}
    ${previous ? '<p>這輪由較早一天開始。各題按實際作答日計入練習記錄。</p>' : ''}
    ${probe ? '<p class="daily-guide">兩輪測試不同技能。即使認得詞義或讀音，也值得隔天再試原來卡住的技能。原有弱項及重溫日期會保留。同日已見過答案的題目另作記錄。</p>'
      : includesEarly ? `<p class="daily-early-summary">${earlyUnexposed ? `無提示想起的題目中，${earlyUnexposed} 題來自提早練習。` : ''}提早練習的題目沿用原定重溫日期，與隔日重答分開記錄。</p>` : ''}
    ${outcomes && retryStatus(outcomes) ? `<p>${html(retryStatus(outcomes))}</p>` : ''}
    ${!outcomes && ids.length ? `<h3>往後重溫</h3>${followupList(ids, materials, id => {
      if (queued && state.queued[id]) return `${displayDay(state.queued[id])} 起安排`;
      const record = state.cards[id];
      const due = candidate.weaknesses.find(row => row.material.id === id)?.dueDay || record?.due;
      return record?.weak ? (due <= today ? '待重溫' : `${displayDay(due)} 起重溫`) : '已加練';
    })}` : ''}
    <p class="daily-guide" role="status" data-daily-focus-status></p>
    ${(previous || diagnosis || focus) && !state.days[today] ? '<button type="button" class="daily-secondary" data-daily-today>前往今日練習</button>' : ''}
    ${queued ? `<button type="button" class="daily-primary" data-daily-return-queue>返回練習清單${arrow}</button>`
      : `<button type="button" class="daily-primary" data-daily-close>${closeLabel}${arrow}</button>`}
    ${deviceNote}
  </div>${!diagnosis && !focus && !queued ? renderExtras(state, today, candidate) : ''}`;
}

function renderDiagnosisCoverage(state, materials, lessons, year, focus) {
  const coverage = diagnosticCoverage(materials, state, year, focus);
  const label = { vocabulary: '生字', grammar: '文法', produce: '看中文說日文', reading: '漢字讀音', apply: '文法應用及回譯' }[focus] || '生字和文法';
  const untested = coverage.untested.map(key => lessons.get(key)).filter(Boolean);
  const byBook = new Map();
  if (year === 3) for (const lesson of untested) {
    const group = byBook.get(lesson.book) || [];
    group.push(lesson.lesson);
    byBook.set(lesson.book, group);
  }
  return `<p class="daily-guide" role="status">${year ? `第 ${year} 學年` : '第 1–4 學年'} · ${label}已練 ${coverage.tested} / ${coverage.total} 課。</p>
    ${coverage.untested.length ? `<details class="daily-history-detail"><summary>${coverage.untested.length} 課尚未練過這項技能</summary>
      ${byBook.size ? [...byBook].map(([book, numbers]) => `<p><b>${html(book)}</b> · ${numbers.map(lesson => `第 ${lesson} 課`).join('、')}</p>`).join('')
        : `<p>${untested.map(lesson => `${year ? '' : `第 ${lesson.schoolYear} 學年 `}第 ${lesson.lesson} 課`).join('、')}</p>`}</details>` : ''}`;
}

function renderDiagnosis(state, preferredYear = 0, intermediate = false, materials, lessons) {
  const active = resumableSession(state);
  if (active?.kind === 'diagnosis') return `<h2 id="daily-dialog-title" tabindex="-1">檢查程度</h2>
    <p class="daily-guide">上次抽查的進度已保留。</p>
    <form class="daily-diagnosis-form" data-daily-diagnosis><button type="submit" class="daily-primary">繼續抽查${arrow}</button></form>${deviceNote}`;
  return `<h2 id="daily-dialog-title" tabindex="-1">${intermediate ? '中級文法抽查' : '檢查程度'}</h2>
    <p class="daily-guide">${intermediate ? '從第 4 學年文法開始，按情境用日文表達。預設抽查 4 題，可更改範疇和題數。' : '預設從不同課堂抽查 4 題生字和文法，例如看中文說日文或按情境填句型。可改選學年、範疇或題數。'}</p>
    ${active && active.kind !== 'diagnosis' ? '<p class="daily-guide">目前一輪會保留，完成抽查後可繼續。</p>' : ''}
    <form class="daily-diagnosis-form" data-daily-diagnosis>
      <label>學年 <select name="year"><option value="0">第 1–4 學年</option>${[1, 2, 3, 4].map(year => `<option value="${year}"${year === preferredYear ? ' selected' : ''}>第 ${year} 學年</option>`).join('')}</select></label>
      <label>題數上限 <select name="size"><option value="4">4 題</option><option value="8">8 題</option><option value="12">12 題</option></select></label>
      <label>範疇 <select name="focus"><option value="">生字和文法</option><option value="vocabulary">生字</option><option value="grammar">文法</option>
        <option value="produce">看中文說日文</option><option value="reading">漢字讀音</option><option value="apply"${intermediate ? ' selected' : ''}>文法應用及回譯</option></select></label>
      <div data-daily-diagnosis-coverage>${renderDiagnosisCoverage(state, materials, lessons, preferredYear, intermediate ? 'apply' : '')}</div>
      <button type="submit" class="daily-primary">開始抽查${arrow}</button>
      <p class="daily-guide" role="status" data-daily-diagnosis-status></p>
    </form>${intermediate ? `<p class="daily-guide">想一起試聆聽、閱讀和口說？ ${challengeLink}</p>` : ''}${deviceNote}`;
}

function renderQueue(state, day, materials, candidate) {
  const entries = orderedDailyQueue(state);
  const activeQueue = state.session?.kind === 'queue' && currentTurn(state.session);
  const batchCount = Math.min(unpractisedDailyQueue(state, day).length, dailyQueueBatchLimit);
  const scheduled = new Map([...candidate.weaknesses].reverse().concat([...candidate.due].reverse())
    .map(task => [task.material.id, task]));
  return `<p class="daily-guide" role="status" data-daily-queue-status></p>
    ${activeQueue || batchCount > 1 ? `<div class="daily-queue-batch">
      <button type="button" class="daily-secondary" data-daily-queue-batch>${activeQueue
        ? '繼續清單練習' : `連練清單（最多 ${batchCount} 題）`}</button>
      <p class="daily-guide">${activeQueue ? '由原來停下的位置繼續。'
        : '先練今天未試過的項目，按排程日期由早至晚。提早練過，原定重溫日期照常。'}</p></div>` : ''}
    <ul class="daily-followup">${entries.map(([id, date]) => {
    const material = materials.get(id);
    const attempt = state.queuePractice[id];
    const task = scheduled.get(id);
    const preview = previewTask(material, task?.mode || chooseMode(material, state.cards[id]?.mode), task?.variant, state, day);
    return `<li><div>${previewLabel(preview)}<small>${html([preview.skill, sourceLabel(material)].filter(Boolean).join(' · '))}</small>
      <small>${displayDay(date)} 起安排</small>
      ${attempt ? `<small>${displayDay(attempt.day)} ${attempt.outcome === 'early' ? '提早無提示答對'
        : attempt.outcome === 'assisted' ? '用提示後答對' : '已試過'}</small>` : ''}
      ${revealArchived(material, `<p lang="ja">${html(material.term)}</p>`, '查看清單原詞')}</div>
      <div class="daily-history-actions"><button type="button" class="daily-secondary" data-daily-queue-practise="${html(id)}">現在練</button>
        ${sourceLink(material)}<button type="button" class="daily-secondary" data-daily-unqueue="${html(id)}">移除</button></div></li>`;
  }).join('')}</ul>`;
}

function renderCoverage(state, lessons, materials) {
  const evidence = new Set(Object.values(state.activity).flatMap(row => row.evidenceLessons || []));
  const rows = Array.from({ length: 4 }, () => ({ total: 0, attempted: 0, testedLessons: new Set(), credited: 0, scope: 0 }));
  for (const material of materials.values()) {
    const tally = rows[material.year - 1];
    tally.total++;
    if (state.cards[material.id]) {
      tally.attempted++;
      tally.testedLessons.add(material.lessonKey);
    }
  }
  for (const lesson of lessons.values()) {
    const tally = rows[lesson.schoolYear - 1];
    tally.scope++;
    if (evidence.has(lesson.key)) tally.credited++;
  }
  return `<section class="daily-history-detail" aria-labelledby="daily-coverage-title">
    <h3 id="daily-coverage-title">累計正式作答範圍</h3>
    <p class="daily-guide">正式答過 ${rows.reduce((count, row) => count + row.attempted, 0)} / ${materials.size} 項教材。每項只計一次。</p>
    <ul class="daily-coverage-list">${rows.map((row, index) => `<li><b>第 ${index + 1} 學年</b>
      <span>${row.attempted} / ${row.total} 項 · ${row.testedLessons.size} / ${row.scope} 課有正式作答記錄</span>
      <small>${row.credited} 課有隔日無提示想起同一技能的記錄</small>
      ${row.scope > row.testedLessons.size ? `<button type="button" class="daily-next-link" data-daily-diagnosis-year="${index + 1}">探索第 ${index + 1} 學年未抽查課堂${arrow}</button>` : ''}</li>`).join('')}</ul>
    <button type="button" class="daily-secondary" data-daily-history-reading>抽查漢字讀音（4 題）</button>
    <button type="button" class="daily-secondary" data-daily-history-diagnose>選學年或技能</button>
  </section>`;
}

function renderStudyTasks(tasks, state, day, { limit = 5, actions = true, dueList = false } = {}) {
  if (!tasks.length) return '';
  const list = rows => `<ul class="daily-followup daily-study-tasks">${rows.map(item => {
    const { task, date, due, origin, title, titleLang, initialMiss, cue, scene, explanation, reviewUrl, exact } = item;
    const preview = origin === 'trail' ? { label: scene && !/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(scene) ? scene : '分辨句型用法' }
      : previewTask(task.material, task.mode, task.variant, state, day);
    const guidance = origin === 'remedial' ? '未獨立答中' : origin === 'flash' || origin === 'trail' ? '早前答錯' : preview.skill;
    const schedule = due > day ? `${displayDay(due)} 起重溫` : '可重練';
    return `<li><div><small>${html([studyOrigins[origin], date && displayDay(date), guidance].filter(Boolean).join(' · '))}</small>
      ${previewLabel(preview)}
      <small>${initialMiss ? `${initialMiss === 'meaningOnly' ? '首答意思相符，待重練句型' : '首答未想起'} · 待隔日驗證 · ` : ''}${html(schedule)} · ${html(sourceLabel(task.material))}</small>
      ${revealArchived(task.material, `<p lang="${titleLang}">${html(title)}</p>${task.record?.reason ? `<p>上次卡在 · ${html(dailyReasonLabel(task.record.reason))}</p>` : ''}${cue ? `<p lang="ja">${html(cue)}</p>` : ''}${explanation ? `<p>${html(explanation)}</p>` : ''}`, '查看原題線索')}</div>
      <div class="daily-history-actions">${actions && reviewUrl ? `<a class="daily-secondary daily-study-action" href="${html(reviewUrl)}"${origin === 'trail' ? ' data-daily-history-trail' : ''}>${origin === 'remedial' ? '前往五題補弱' : exact ? '重練這一題' : '再做辨析'}</a>`
        : actions && task.key && weakTaskAvailable(state, task, day) ? `<button type="button" class="daily-secondary" data-daily-focus="${html(task.key)}"${dueList ? ' data-daily-due-task' : ''}>重練一題</button>` : ''}
      ${sourceLink(task.material)}</div></li>`;
  }).join('')}</ul>`;
  return `${list(tasks.slice(0, limit))}${tasks.length > limit ? `<details class="daily-history-detail"><summary>其餘 ${tasks.length - limit} 項</summary>${list(tasks.slice(limit))}</details>` : ''}`;
}

function renderDue(state, day, overview) {
  const practice = overview.due.filter(item => !hasContrastReview(item));
  const contrast = contrastSchedule(overview, date => date <= day);
  return `<h2 id="daily-dialog-title" tabindex="-1">今日待重溫</h2>
    <p class="daily-guide" role="status" data-daily-focus-status></p>
    ${practice.length ? `<p class="daily-guide">教材重溫 · ${practice.length} 項</p>${renderStudyTasks(practice, state, day, { dueList: true })}` : ''}
    ${renderContrastSchedule(contrast, state, day)}
    ${!practice.length && !contrastCounts(contrast) ? '<p class="daily-guide">今天暫無到期項目。</p>' : ''}
    <button type="button" class="daily-secondary" data-daily-panel="next">查看明日重溫${arrow}</button>${deviceNote}`;
}

function renderTomorrow(state, day, overview) {
  const practice = overview.upcoming.filter(item => !hasContrastReview(item));
  const contrast = contrastSchedule(overview, date => date === overview.tomorrow);
  return `<h2 id="daily-dialog-title" tabindex="-1">明日重溫</h2>
    <p class="daily-guide">${displayDay(overview.tomorrow)} 起重溫。</p>
    ${practice.length ? `<p class="daily-guide">教材重溫 · ${practice.length} 項</p>${renderStudyTasks(practice, state, day, { actions: false })}` : ''}
    ${renderContrastSchedule(contrast, state, day, { actions: false })}
    ${!practice.length && !contrastCounts(contrast) ? '<p class="daily-guide">暫時沒有排到明日的重溫項目。</p>' : ''}
    <button type="button" class="daily-secondary" data-daily-panel="due">查看今日待重溫${arrow}</button>${deviceNote}`;
}

function renderWeeklyGoal(overview, lessons) {
  const { kind, count, target, panel } = overview.goal;
  const missing = [1, 2, 3, 4].filter(year => !overview.years.has(year));
  const lesson = kind === 'explore' && ([...lessons.values()].find(lesson => missing.includes(lesson.schoolYear))
    || [...lessons.values()].find(lesson => !overview.lessons.has(lesson.key)));
  const [unit, result] = kind === 'recovery' ? ['項', '隔日想起早前的弱項'] : kind === 'recall' ? ['課', '隔日無提示想起'] : ['課', '已重訪'];
  const link = lesson && lessonUrl(lesson.key, lesson.modules.vocabulary.available ? 'vocabulary' : 'grammar');
  const action = panel === 'weak' ? '查看補弱題目' : panel === 'due' ? '重溫到期題目' : panel === 'next' ? '查看明日安排' : '抽查程度';
  return `<section class="daily-history-detail daily-study-goals"><h3>近 7 日練習目標</h3>
    <div><p><b>${overview.years.size} / 4 個學年</b>已重訪${missing.length ? ` · 可重訪第 ${missing.join('、')} 學年` : ''}</p>
      <p>${overview.challenge?.lastSevenCompleted || overview.challenge?.lastSevenFollowups ? '學年重訪包括第 4 學年的綜合挑戰及跟進。課堂目標計每日練習、辨析和五題補弱。隔日回想只計每日練習的重答。'
        : '按每日練習、句型辨析及五題補弱已作答的題目計。'}</p>
      <p>${count >= target ? `<b>已達標</b>${count} ${unit}${result}，目標 ${target} ${unit}`
        : `<b>目標 ${target} ${unit} · 已完成 ${count} ${unit}</b>${result}`}</p></div>
    ${link ? sourceLink({ source: link }, `探索第 ${lesson.schoolYear} 學年 · 第 ${lesson.lesson} 課`) : panel
      ? `<button type="button" class="daily-secondary" data-daily-panel="${panel}">${action}${arrow}</button>` : ''}</section>`;
}

function renderChallengeHistory(challenge, day) {
  if (!challenge || !challenge.active && !challenge.latest && !challenge.lastSevenFollowups && !challenge.due.length && !challenge.upcoming.length) return '';
  const tasks = [...challenge.due, ...challenge.upcoming];
  const latest = challenge.latest;
  return `<section class="daily-challenge-record daily-history-detail" aria-labelledby="daily-challenge-title">
    <h3 id="daily-challenge-title">中級綜合挑戰</h3>
    <p>第 4 學年 · 今日完成 ${challenge.todayCompleted} 輪 · 近 7 日 ${challenge.lastSevenCompleted} 輪</p>
    ${challenge.lastSevenFollowups ? `<p>跟進作答 · 今日 ${challenge.todayFollowups} 次 · 近 7 日 ${challenge.lastSevenFollowups} 次</p>` : ''}
    ${challenge.skippedListening ? `<p>${challenge.skippedListening} 項聆聽待補做</p>` : ''}
    <div class="daily-challenge-record-links">
      ${latest ? challengeAction(latest, '查看最近小結') : ''}
      ${challenge.active ? challengeAction(challenge.active, '繼續挑戰') : ''}
    </div>
    ${tasks.length ? `<ul class="daily-followup">${tasks.map(task => `<li><div><b>${html(task.title)}</b>
      <small>${task.dueDay <= day ? '今日可做' : `${displayDay(task.dueDay)} 起可做`}</small></div>
      ${challengeAction(task)}</li>`).join('')}</ul>` : ''}
  </section>`;
}

function renderContrastSchedule(schedule, state, day, { actions = true } = {}) {
  const { recognition, expression } = schedule;
  if (!recognition.length && !expression.length) return '';
  const due = { recognition: recognition.filter(task => task.due <= day), expression: expression.filter(task => task.due <= day) };
  const future = { recognition: recognition.filter(task => task.due > day), expression: expression.filter(task => task.due > day) };
  const status = [contrastCounts(due) && `已到期 · ${contrastCounts(due)}`, contrastCounts(future) && `稍後 · ${contrastCounts(future)}`].filter(Boolean);
  return `<section class="daily-history-detail" aria-labelledby="daily-transfer-title">
    <h3 id="daily-transfer-title">句型辨析 · 重溫安排</h3>
    ${status.map(line => `<p class="daily-guide">${line}</p>`).join('')}
    ${recognition.length ? `<h4 class="daily-contrast-kind">辨認題</h4>${renderStudyTasks(recognition, state, day, { actions })}` : ''}
    ${expression.length ? `<h4 class="daily-contrast-kind">情境表達</h4><ul class="daily-followup">${expression.map(task => `<li><div><b>${html(contrastTrailById.get(task.trailId)?.title || '句型辨析')}</b>
      <small>${html(task.label)} · ${task.due <= day ? '已到期' : `${displayDay(task.due)} 起重練`}</small></div>
      ${actions && task.due <= day ? `<a class="daily-next-link" href="${html(task.href)}" data-daily-history-trail>做情境重練${arrow}</a>` : ''}</li>`).join('')}</ul>` : ''}
  </section>`;
}

function renderHistory(state, day, lessons, materials, speak, overview, candidate, listeningRevisits) {
  const weekly = weeklyDailyActivity(state, day);
  const recent = [...weekly.lessons].map(key => lessons.get(key)).filter(Boolean);
  const { totals: practice, detail: rounds } = historyActivityLabels(overview);
  const separateActivities = [overview.trail && `句型辨析 ${overview.trail} 題`, overview.remedial && `五題補弱 ${overview.remedial} 題`,
    overview.flashcards && `閃卡已答 ${overview.flashcards} 張`].filter(Boolean);
  const { challenge } = overview;
  const practiceDue = overview.due.filter(item => !hasContrastReview(item)).length;
  const practiceTomorrow = overview.upcoming.filter(item => !hasContrastReview(item)).length;
  const pending = overview.pending.filter(item => !hasContrastReview(item));
  const contrast = contrastSchedule(overview);
  const contrastTomorrow = [...contrast.recognition, ...contrast.expression].some(item => item.due === overview.tomorrow);
  const otherPractice = separateActivities.length || challenge?.todayCompleted || challenge?.todayFollowups || challenge?.active;
  return `<h2 id="daily-dialog-title" tabindex="-1">練習記錄</h2>
    <div class="daily-study-today"><div><b>${overview.trail || overview.remedial ? `今日作答 · ${overview.totalAttempts} 項` : '今日練習'}</b><small>${practice.length
      ? html(practice.join(' · ')) : otherPractice ? '未做每日練習' : '今日還未作答'}${overview.completed ? ' · 今日一輪已完成' : ''}</small>
      ${rounds.length ? `<small>按輪次查看（包括提早練習） · ${html(rounds.join(' · '))}</small>` : ''}
      ${separateActivities.length ? `<small class="daily-other-activity">${html(separateActivities.join(' · '))}</small>` : ''}</div>
      <button type="button" class="daily-secondary" data-daily-today>${overview.completed ? '今日小結' : '做每日練習'}</button></div>
    ${renderChallengeHistory(challenge, day)}
    ${renderContrastSchedule(contrast, state, day)}
    ${state.diagnosis ? `<button type="button" class="daily-secondary daily-study-tomorrow" data-daily-diagnosis-result>${state.diagnosis.day === day ? '今日' : '上次'}程度檢查小結</button>` : ''}
    ${renderOvernight(overview.overnight, materials)}
    ${practiceDue ? `<button type="button" class="daily-secondary daily-study-tomorrow" data-daily-panel="due">教材待重溫 · ${practiceDue} 項${arrow}</button>` : ''}
    ${pending.length ? `<section class="daily-history-detail"><h3>下一步 · 先練這些題目</h3>
      <p class="daily-guide" role="status" data-daily-focus-status></p>${renderStudyTasks(pending, state, day)}</section>` : ''}
    ${practiceTomorrow || contrastTomorrow ? `<button type="button" class="daily-secondary daily-study-tomorrow" data-daily-panel="next">查看明日重溫${arrow}</button>` : ''}
    ${renderWeeklyGoal(overview, lessons)}
    ${Object.keys(state.queued).length || state.session?.kind === 'queue' && currentTurn(state.session)
      ? `<section class="daily-history-detail"><h3>自行排入練習</h3>${renderQueue(state, day, materials, candidate)}</section>` : ''}
    <details class="daily-history-detail"><summary>作答與回想統計</summary><dl class="daily-history">
      <div><dt>近 7 日練過的課堂</dt><dd>${weekly.lessons.size} 課</dd></div>
      ${listeningRevisits?.visited ? `<div><dt>近 7 日聽力重訪</dt><dd>${listeningRevisits.visited} 課${listeningRevisits.retried
        ? `（其中 ${listeningRevisits.retried} 課重聽重答）` : ''}</dd></div>` : ''}
      <div><dt>其中有隔日同技能想起記錄</dt><dd>${weekly.evidenceLessons.size} 課</dd></div>
      <div><dt>近 7 日隔日無提示重答</dt><dd>${weekly.delayed ? `${weekly.delayedRemembered} / ${weekly.delayed} 題想起` : '暫無記錄'}</dd></div>
      <div><dt>相隔至少 7 日後無提示重答</dt><dd>${weekly.weekLater ? `${weekly.weekRemembered} / ${weekly.weekLater} 題想起` : '暫無記錄'}</dd></div>
    </dl>
    <p class="daily-guide">重答數字只計近 7 日各輪的首次作答。${weekly.delayedExact || weekly.delayedSelf
      ? `隔日想起中，${weekly.delayedExact} 題輸入吻合，${weekly.delayedSelf} 題自評想起。${weekly.delayedRemembered > weekly.delayedExact + weekly.delayedSelf ? '較舊紀錄沒有分類。' : ''}`
      : '包括可核對的輸入和自評結果。'}</p>
    ${weekly.relatedExposure ? `<p class="daily-guide">另有 ${weekly.relatedExposure} 次同日已接觸題目。作答照常保留，與隔日回想分開記錄。</p>` : ''}
    ${renderCoverage(state, lessons, materials)}</details>
    ${weekly.recovered.length ? `<section class="daily-history-detail"><h3>早前未能無提示想起，今次想起了</h3><ul class="daily-followup">${weekly.recovered.map(({ id, mode, variant, days, date }) => {
      const material = materials.get(id);
      const prompt = dailyPrompt(material, mode, variant);
      const say = mode === 'reading' ? prompt.answers?.[0] : material.type === 'grammar' ? prompt.example?.ja : (material.reading || material.term);
      const label = mode === 'reading' && material.counters ? prompt.cue : material.term;
      return `<li><div><b>${html(grammarTopic(material) || skills[mode])}</b><small>${displayDay(date)} · 相隔 ${days} 日 · ${html(sourceLabel(material))}</small>
        ${revealArchived(material, `<p lang="ja">${html(label)}</p>${speak && say ? `<button type="button" class="daily-play" data-daily-speak="${html(say)}" aria-label="聽日文讀音">${speaker}</button>` : ''}`)}</div>
        <div class="daily-history-actions">${sourceLink(material)}</div></li>`;
    }).join('')}</ul></section>` : ''}
    ${recent.length ? `<details class="daily-history-detail"><summary>重訪這週練過的課堂</summary><ul class="daily-followup">${recent.map(lesson => {
      const title = lessonTitleFor(lesson);
      return `<li><div><small>第 ${lesson.schoolYear} 學年 · ${html(lesson.book)} 第 ${lesson.lesson} 課</small>${title ? `<b lang="ja">${html(title)}</b>` : ''}</div>
        ${weekly.evidenceLessons.has(lesson.key) ? '<small>有隔日同技能想起記錄</small>' : ''}
        ${sourceLink({ source: lessonUrl(lesson.key, lesson.modules.vocabulary.available ? 'vocabulary' : 'grammar') })}</li>`;
    }).join('')}</ul></details>` : ''}
    ${deviceNote}`;
}

function renderWeaknesses(candidate, state, day, limit) {
  const { weaknesses } = candidate;
  return `<h2 id="daily-dialog-title" tabindex="-1">加練項目</h2>
    <p class="daily-weak-guide">按技能重練。讀音、意思和日文表達各有自己的複習記錄。</p>
    <p class="daily-guide" role="status" data-daily-focus-status></p>
    ${weaknesses.length ? `<ul class="daily-followup daily-weak-list">${weaknesses.slice(0, limit).map(task => {
      const { material, mode, record, dueDay } = task;
      const skill = skills[mode];
      const preview = previewTask(material, mode, task.variant, state, day);
      const recalled = record?.lastUnaided ? `${displayDay(record.lastUnaided)} 曾無提示想起` : '尚未記錄無提示想起';
      const schedule = dueDay > day ? `${displayDay(dueDay)} 起重練` : '已到期';
      const guided = dueDay > day && (record?.lapses || 0) >= 4;
      return `<li><div>${previewLabel(preview)}<small>${html(skill)} · ${html(schedule)}</small>
        <small>${html(recalled)} · ${html(sourceLabel(material))}</small>
        ${guided ? '<small>這題反覆卡住，可以先看原課，再重練一遍。</small>' : ''}
        ${revealArchived(material, `<p lang="ja">${html(material.term)}</p>${record?.reason ? `<p>上次卡在 · ${html(dailyReasonLabel(record.reason))}</p>` : ''}`, '查看原詞')}</div>
        <div class="daily-history-actions">${weakTaskAvailable(state, task, day, guided)
          ? `<button type="button" class="daily-secondary" data-daily-focus="${html(task.key)}" ${guided ? 'data-daily-guided' : ''}
            aria-label="${guided ? '提早重練' : '重練一題'} · ${html(preview.label)} · ${html(sourceLabel(material))}">${guided ? '提早重練' : '重練一題'}</button>` : ''}
          ${sourceLink(material, guided ? '先看原課' : '查看原課')}</div></li>`;
    }).join('')}</ul>` : '<p>目前沒有加練項目。</p>'}
    ${weaknesses.length > limit ? '<button type="button" class="daily-secondary daily-more" data-daily-weak-more>顯示更多</button>' : ''}`;
}

function renderStrategy(state, candidate) {
  return `<h2 id="daily-dialog-title" tabindex="-1">每日六題安排</h2>
    <p class="daily-guide">由下一輪起使用。</p>
    <div class="daily-strategy-options" aria-label="選擇題目安排" role="group">
      <button type="button" class="daily-secondary" data-daily-strategy-choice="balanced" aria-pressed="${state.strategy === 'balanced'}">
        <b>均衡練習 ${state.strategy === 'balanced' ? check : ''}</b><span>到期題目多時，先集中重溫。</span></button>
      <button type="button" class="daily-secondary" data-daily-strategy-choice="breadth" aria-pressed="${state.strategy === 'breadth'}">
        <b>探索更多課堂 ${state.strategy === 'breadth' ? check : ''}</b><span>每週留位置給未練過的教材，並繼續重溫到期題目。</span></button>
      <button type="button" class="daily-secondary" data-daily-strategy-choice="intermediate" aria-pressed="${state.strategy === 'intermediate'}">
        <b>中級為主 ${state.strategy === 'intermediate' ? check : ''}</b><span>新題多練中級文法和詞彙表達，並抽查基礎。到期題目沿用原有技能。</span></button>
    </div>
    <p class="daily-guide">${candidate.due.length} 項已到期${candidate.due.length >= dailyBacklogLimit ? '，這幾天會多做重溫。' : '。'}</p>${deviceNote}`;
}

const yieldToBrowser = () => globalThis.scheduler?.yield?.() ?? new Promise(resolve => setTimeout(resolve, 0));

async function prepareMaterials(materials, catalog, items, getReading) {
  // Let the home directory and search paint while the daily cards are built.
  await yieldToBrowser();
  let started = performance.now();
  for (const [id, material] of dailyMaterialEntries(catalog, items, getReading)) {
    materials.set(id, material);
    if (performance.now() - started >= 8) {
      await yieldToBrowser();
      started = performance.now();
    }
  }
}

export function readDailyQueueCount(account, getStorage = () => localStorage) {
  try {
    const value = JSON.parse(getStorage().getItem(dailyStorageKey(account)));
    if (value?.version !== 1 || !value.queued || Array.isArray(value.queued) || typeof value.queued !== 'object') return 0;
    return Object.entries(value.queued).filter(([id, day]) => /^[a-z0-9-]+$/iu.test(id) && typeof day === 'string'
      && /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day))).length;
  } catch {
    return 0;
  }
}

export function createDailyReview({ catalog, items, getAccountId, getDailyFlashcards, getFlashcardToday, getRecentYear, getCorrections, getReading, getListeningRevisitCount, isChallengeScopeReady, speak }) {
  queueAccount = getAccountId;
  const materials = new Map();
  const lessons = new Map(catalog.map(lesson => [lesson.key, lesson]));
  const store = createDailyStore(materials);
  const turnActions = new WeakMap();
  let host;
  let surface;
  let dialog;
  let scope;
  let busy = false;
  let displayedDay;
  let timer;
  let showing = '';
  let modalTab = '';
  let weakLimit = 8;
  let diagnosisYear = 0;
  let intermediate = false;
  let heroOutput = '';
  let modalTrigger = '[data-daily-open]';
  let returnFromQueue;
  const drafts = createDailyDraft({ onExpire: scrubDraftView });
  let materialStatus = 'loading';
  const materialReady = prepareMaterials(materials, catalog, items, getReading).then(() => {
    materialStatus = 'ready';
    render();
    window.dispatchEvent(new Event('jp-study-daily-materials-ready'));
  }, error => {
    console.error(error);
    materialStatus = 'error';
    render();
  });

  function scrubDraftView() {
    showing = '';
    dialog?.querySelectorAll('[data-daily-draft], [data-daily-recast-draft], [data-daily-draft-feedback], [data-daily-temporary-result]')
      .forEach(element => element.remove());
    dialog?.querySelectorAll('[data-daily-clear-draft]').forEach(button => { button.hidden = true; });
    dialog?.querySelectorAll('#daily-answer, #daily-recast-answer').forEach(input => {
      input.value = '';
      input.removeAttribute('value');
    });
  }

  const planning = (state, day) => ({
    materials, state, day, cards: getDailyFlashcards?.() || {}, corrections: getCorrections?.() || {}, recentYear: getRecentYear?.()
  });

  const validScope = account => (account ?? null) === (getAccountId() ?? null);
  function challengeOverview(account, day) {
    if (isChallengeScopeReady?.() === false) return null;
    try { return readIntermediateChallengeOverview(localStorage, account, day); }
    catch { return null; }
  }
  function projectOverview(state, day, candidate, account) {
    const contrast = createContrastReview(contrastScope(account));
    const { records, activity } = contrast.snapshot();
    return { ...studyOverview({ state, day, candidate, materials, contrast: records, contrastActivity: activity,
      flashcards: getFlashcardToday?.() || 0, challenge: challengeOverview(account, day) }),
    contrastTransfer: isChallengeScopeReady?.() === false ? [] : contrast.transferQueue() };
  }
  overviewForAccount = account => {
    if (!validScope(account) || materialStatus !== 'ready') return null;
    const day = studyDay();
    const { state } = store.read(account);
    const { cards, corrections } = planning(state, day);
    const { first, retries, early, retried, unclassified, trail, remedial, totalAttempts, upcoming, due } = projectOverview(state, day, dailyCandidates(materials, state, day, cards, corrections), account);
    return { first, retries, early, retried, unclassified, trail, remedial, totalAttempts, due: due.length, tomorrow: upcoming.length, queued: Object.keys(state.queued).length };
  };
  const notifyQueue = (account, id) => window.dispatchEvent(new CustomEvent('jp-study-daily-queue-changed', {
    detail: { account: account ?? null, id }
  }));
  function queueStatus(id, account) {
    if (materialStatus !== 'ready' || !validScope(account) || !materials.has(id)) return null;
    const entry = store.read(account);
    return { day: entry.state.queued[id] || null, available: entry.available };
  }

  function diagnosisRecovery(account) {
    if (materialStatus !== 'ready' || !validScope(account)) return null;
    const { state } = store.read(account);
    const day = studyDay();
    const turns = planDiagnosisRecovery(materials, state, day);
    return turns.length ? { count: turns.length, today: state.diagnosis?.day === day,
      resume: state.session?.diagnosisRecovery && Boolean(currentTurn(state.session)),
      actionLabel: diagnosisRecoveryText(state, turns), formOnly: recoveryIsFormOnly(state, turns),
      items: turns.map(turn => ({ skill: grammarTopic(materials.get(turn.id)) || skills[turn.mode] || '重溫本課用法', lesson: sourceLabel(materials.get(turn.id)) })) } : null;
  }

  async function setQueued(id, account, queued, isCurrent = () => true) {
    if (!isCurrent() || !queueStatus(id, account)) return null;
    const entry = await store.change(account, state => {
      if (!validScope(account) || !isCurrent()) return false;
      changeDailyQueue(state, id, studyDay(), queued);
    });
    if (!validScope(account) || !isCurrent()) return null;
    notifyQueue(account, id);
    if (['history', 'due', 'next', 'queue'].includes(modalTab)) showing = '';
    render();
    return { day: entry.state.queued[id] || null, available: entry.available };
  }

  function extraForecast(form) {
    const fields = new FormData(form);
    const day = studyDay();
    const input = planning(store.read(scope).state, day);
    const candidate = dailyCandidates(materials, input.state, day, input.cards, input.corrections);
    const year = Number(fields.get('year'));
    const choices = planExtra(candidate, fields.get('mode'), year, 0, Number(fields.get('size')));
    const due = candidate.due.filter(row => !year || row.material.year === year).length;
    form.querySelector('[data-daily-extra-forecast]').textContent = `${due} 題待重溫 · ${choices.length ? `本輪 ${choices.length} 題` : '目前沒有這類題目'}`;
    form.querySelector('button[type="submit"]').disabled = !choices.length;
  }

  function render(focus = false) {
    if (!host?.isConnected || scope !== getAccountId()) return;
    if (materialStatus !== 'ready') {
      const message = materialStatus === 'error' ? '今日練習未能載入，請重新整理。' : '正在準備今日練習…';
      if (heroOutput !== message) {
        surface.innerHTML = `<p class="journey-loading" role="status">${message}</p>`;
        heroOutput = message;
      }
      return;
    }
    const day = studyDay();
    displayedDay = day;
    const entry = store.read(scope);
    const { state } = entry;
    const input = planning(state, day);
    const candidate = dailyCandidates(materials, state, day, input.cards, input.corrections);
    const plan = planDaily({ ...input, candidates: candidate });
    const overview = projectOverview(state, day, candidate, scope);
    const output = renderHome(day, entry, plan, candidate, materials, overview);
    if (heroOutput !== output) {
      const activeTrigger = surface.contains(document.activeElement) ? document.activeElement.dataset : null;
      const challengeList = surface.querySelector('[data-daily-challenge-list]');
      const challengeOpen = challengeList?.open;
      const challengeFocused = challengeList?.contains(document.activeElement);
      surface.innerHTML = output;
      heroOutput = output;
      const updatedChallengeList = surface.querySelector('[data-daily-challenge-list]');
      if (challengeOpen && updatedChallengeList) updatedChallengeList.open = true;
      const focusTarget = challengeFocused && updatedChallengeList ? updatedChallengeList.querySelector('summary')
        : activeTrigger ? surface.querySelector('dailyWeak' in activeTrigger ? '[data-daily-weak]' : '[data-daily-open]') : null;
      focusTarget?.focus({ preventScroll: true });
    }
    const activeAttempt = dailyTurnToken(state.session, scope);
    if (entry.readable) drafts.discardOther(scope, activeAttempt);
    if (!modalTab) return;
    const session = modalTab === 'practice' ? state.session : null;
    const turn = currentTurn(session);
    const gradingPrompt = turn?.reveal ? dailyPrompt(materials.get(turn.id), turn.mode, turn.variant) : undefined;
    const readingQuestion = turn?.mode === 'reading' && gradingPrompt && isReadingQuestion(turn, gradingPrompt);
    const displayed = session && activeAttempt;
    const draft = drafts.read(displayed);
    const signature = `${modalTab}:${weakLimit}:${scope || ''}:${session?.id}:${turn?.id}:${turn?.mode}:${turn?.variant}:${turn?.retry}:${turn?.reveal}:${turn?.revealedOn}:${turn?.hinted}:${turn?.recast}:${day}:${entry.available}`;
    if (signature === showing) return;
    showing = signature;
    const close = `<button type="button" class="daily-close" aria-label="關閉練習" data-daily-close>${closeIcon}</button>`;
    const panel = modalTab === 'weak' ? renderWeaknesses(candidate, state, day, weakLimit)
      : modalTab === 'strategy' ? renderStrategy(state, candidate)
      : modalTab === 'diagnosis' ? renderDiagnosis(state, diagnosisYear, intermediate, materials, lessons)
      : modalTab === 'recovery-unavailable' ? '<h2 id="daily-dialog-title" tabindex="-1">抽查錯題重練</h2><p class="daily-guide">這批錯題已練過，或有另一輪練習待完成。</p><button type="button" class="daily-secondary" data-daily-close>返回</button>'
      : modalTab === 'probe-unavailable' ? '<h2 id="daily-dialog-title" tabindex="-1">另一技能小測</h2><p class="daily-guide">目前沒有可小測的題目，或有另一輪練習待完成。</p><button type="button" class="daily-secondary" data-daily-close>返回</button>'
      : modalTab === 'history' ? renderHistory(state, day, lessons, materials, speak, overview, candidate, getListeningRevisitCount?.(day))
      : modalTab === 'due' ? renderDue(state, day, overview)
      : modalTab === 'next' ? renderTomorrow(state, day, overview)
      : modalTab === 'diagnosis-result' && state.diagnosis ? `<h2 id="daily-dialog-title" tabindex="-1">程度檢查小結</h2>
        ${state.diagnosis.day < day ? `<p class="daily-guide">${diagnosisPendingText(overview.diagnosisPending)}</p>` : ''}
        ${renderOvernight(overview.overnight, materials)}${diagnosisObservation(state.diagnosis.outcomes, materials, state, day)}
        ${renderDiagnosisRecoveryAction(state, materials, day)}${renderRound(state.diagnosis.outcomes, materials, { state, candidate, day, diagnosis: true })}`
      : modalTab === 'queue' ? `<h2 id="daily-dialog-title" tabindex="-1">練習清單</h2>${Object.keys(state.queued).length
        || state.session?.kind === 'queue' && currentTurn(state.session)
        ? renderQueue(state, day, materials, candidate) : '<p class="daily-guide">目前沒有排入練習的項目。</p>'}`
      : turn ? renderQuestion(turn, materials.get(turn.id), speak, dailySkill(state, turn.id, turn.mode, turn.variant), draft, session.diagnosisProbe,
        turn.relatedExposure || !turn.reveal && relatedDailyExposure(state, turn, materials.get(turn.id), day))
      : renderSummary(state, session, materials, candidate, day, overview);
    dialog.innerHTML = `<div class="daily-dialog-shell"><div class="daily-dialog-bar">
        ${turn ? renderTrack(session, turn) : `<span>${modalTab === 'weak' ? '溫習安排' : '每日練習'}</span>`}${close}</div>
      <div class="daily-dialog-content">${panel}
        ${!entry.available ? storageNote : ''}</div>${turn?.reveal ? renderGrade(turn, readingQuestion, gradingPrompt) : ''}</div>`;
    for (const control of dialog.querySelectorAll('[data-daily-answer], [data-daily-recast], [data-daily-grade], [data-daily-meaning-only], [data-daily-hint], [data-daily-clear-draft]')) {
      turnActions.set(control, displayed);
    }
    if (turn && !turn.reveal) rememberVisibleCue(dialog.querySelector('.daily-cue'), turn.id, turn);
    if (turn?.revealedOn && turn.revealedOn < day) rememberVisibleCue(dialog.querySelector('.daily-answer-text'), turn.id);
    const target = dialog.querySelector(turn?.reveal ? '#daily-feedback-title' : '#daily-dialog-title');
    if (focus) {
      dialog.querySelector('.daily-dialog-content').scrollTop = 0;
      target?.focus();
    }
  }

  function show(tab, trigger = modalTrigger) {
    modalTab = tab;
    modalTrigger = trigger;
    showing = '';
    render();
    if (!dialog.open) dialog.showModal();
    dialog.querySelector('.daily-dialog-content').scrollTop = 0;
    (dialog.querySelector('#daily-feedback-title') || dialog.querySelector('#daily-dialog-title'))?.focus();
  }

  function rememberSource(id, day, turn) {
    if (!materials.has(id)) return Promise.resolve();
    const account = scope;
    return store.change(account, state => validScope(account) && noteCueExposure(state, day, id, turn));
  }

  function rememberVisibleCue(cue, id, turn) {
    const panel = dialog;
    requestAnimationFrame(() => {
      if (!cue?.isConnected || panel !== dialog || !panel.open || document.hidden) return;
      const bounds = cue.getBoundingClientRect();
      const viewport = panel.querySelector('.daily-dialog-content').getBoundingClientRect();
      if (bounds.bottom <= viewport.top || bounds.top >= viewport.bottom) return;
      void rememberSource(id, studyDay(), turn);
    });
  }

  async function open(mode, year, focus, size) {
    if (busy || scope !== getAccountId()) return;
    busy = true;
    const target = dialog;
    const inside = target.open;
    const account = scope;
    const recovery = mode === 'recovery';
    const probe = mode === 'probe';
    const dueOnly = mode === 'due-only';
    const independent = ['diagnosis', 'focus', 'queue', 'recovery', 'probe'].includes(mode);
    const batch = mode === 'queue' && focus === null;
    try {
      const { state } = await store.change(account, state => {
        if (target !== dialog || account !== getAccountId() || inside && !target.open) return false;
        const day = studyDay();
        const active = resumableSession(state);
        if (!independent && active) {
          if (active === state.session) return false;
          state.session = active;
          state.parked = null;
          return;
        }
        if ((recovery && state.session?.diagnosisRecovery || probe && state.session?.diagnosisProbe) && currentTurn(state.session)) return false;
        const chainingQueue = mode === 'queue' && state.session?.kind === 'queue' && state.session.finished;
        if (independent && (state.parked && !chainingQueue && !recovery && !probe || active?.kind === 'queue'
          || mode !== 'queue' && ['diagnosis', 'focus'].includes(active?.kind))) return false;
        const input = planning(state, day);
        const candidate = dailyCandidates(materials, state, day, input.cards, input.corrections);
        const turns = mode === 'diagnosis' ? planDiagnosis(input, year, focus, size)
          : recovery ? planDiagnosisRecovery(materials, state, day)
          : probe ? planDiagnosisProbe(materials, state, day)
          : mode === 'focus' ? (focus.due ? planDueTask(candidate, state, day, focus.key) : planWeakTask(candidate, state, day, focus.key, focus.guided))
          : mode === 'queue' ? (batch ? planQueuedBatch(materials, candidate, state, day, active)
            : planQueuedTask(materials, candidate, state, day, focus, active))
          : dueOnly ? planExtra(candidate, 'due', 0, 0, 6)
          : mode ? state.days[day] && planExtra(candidate, mode, year,
            Math.floor(Date.now() / 86_400_000) + (state.extras[day]?.rounds || 0) * 17, size)
          : planDaily({ ...input, candidates: candidate });
        if (!turns?.length) return false;
        if (independent && active) state.parked = active;
        const core = !mode || dueOnly && !state.days[day];
        state.session = { id: Math.max(Date.now(), (state.session?.id || 0) + 1), day, strategy: state.strategy,
          kind: recovery || probe ? 'focus' : independent ? mode : core ? 'core' : 'extra', turns, finished: null,
          ...(recovery ? { diagnosisRecovery: true } : {}),
          ...(probe ? { diagnosisProbe: true } : {}),
          ...(core ? { dueAtOpen: candidate.due.length } : {}) };
      });
      if (target !== dialog || account !== getAccountId() || inside && !target.open) return;
      if (recovery) {
        show(state.session?.diagnosisRecovery && currentTurn(state.session) ? 'practice' : 'recovery-unavailable');
        return;
      }
      if (probe) {
        show(state.session?.diagnosisProbe && currentTurn(state.session) ? 'practice' : 'probe-unavailable');
        return;
      }
      if (mode === 'queue' && (state.session?.kind !== 'queue' || !currentTurn(state.session)
        || !batch && currentTurn(state.session).id !== focus)) {
        const status = target.querySelector('[data-daily-queue-status]');
        if (status) status.textContent = batch || state.queued[focus] ? '目前一輪仍待完成。完成後可回來練清單。' : '這項已從清單移除。';
        return;
      }
      if (independent && state.session?.kind !== mode) {
        const status = target.querySelector(mode === 'focus' ? '[data-daily-focus-status]' : '[data-daily-diagnosis-status]');
        if (status) status.textContent = mode === 'focus' ? '這一題的排程已更新。' : '目前這個組合沒有可抽查的題目。';
        return;
      }
      if (!currentTurn(state.session) && !state.days[studyDay()]) return;
      show(currentTurn(state.session) ? 'practice' : 'overview');
    } finally {
      if (target === dialog) busy = false;
    }
  }

  async function changeTurn(control, update) {
    const expected = turnActions.get(control);
    if (busy || !expected || expected.account !== scope || scope !== getAccountId()) return;
    const target = dialog;
    const account = scope;
    busy = true;
    try {
      let queueChanged = false;
      await store.change(account, state => {
        if (target !== dialog || account !== getAccountId() || !target.open || !turnMatches(state.session, account, expected)) return false;
        const before = state.queued[expected.id];
        const result = update(state, currentTurn(state.session));
        if (result !== false) drafts.advance(expected, dailyTurnToken(state.session, account));
        queueChanged = result !== false && before !== state.queued[expected.id];
        return result;
      });
      if (queueChanged) notifyQueue(account, expected.id);
      if (target === dialog) render(true);
    } finally {
      if (target === dialog) busy = false;
    }
  }

  function mount(target) {
    unmount();
    if (!target) return;
    host = target;
    scope = getAccountId();
    host.innerHTML = '<section class="daily-home" aria-labelledby="daily-home-title"></section><dialog class="daily-dialog" aria-labelledby="daily-dialog-title"></dialog>';
    surface = host.querySelector('.daily-home');
    dialog = host.querySelector('dialog');
    const ownDialog = dialog;
    surface.addEventListener('click', event => {
      if (event.target.closest('[data-daily-open]')) {
        modalTrigger = '[data-daily-open]';
        void open();
      }
      if (event.target.closest('[data-daily-start-due]')) {
        modalTrigger = '[data-daily-start-due]';
        void open('due-only');
      }
      if (event.target.closest('[data-daily-weak]')) {
        weakLimit = 8;
        show('weak', '[data-daily-weak]');
      }
      if (event.target.closest('[data-daily-strategy]')) show('strategy', '[data-daily-strategy]');
      if (event.target.closest('[data-daily-diagnose]')) {
        diagnosisYear = 0;
        intermediate = false;
        show('diagnosis', '[data-daily-diagnose]');
      }
      if (event.target.closest('[data-daily-intermediate]')) {
        diagnosisYear = 4;
        intermediate = true;
        show('diagnosis', '[data-daily-intermediate]');
      }
      if (event.target.closest('[data-daily-diagnosis-recovery]')) {
        modalTrigger = '[data-daily-diagnosis-recovery]';
        void open('recovery');
      }
      if (event.target.closest('[data-daily-next-due]')) show('next', '[data-daily-next-due]');
      if (event.target.closest('[data-daily-contrast-due]')) show('due', '[data-daily-contrast-due]');
      if (event.target.closest('[data-daily-history]')) show('history', '[data-daily-history]');
      if (event.target.closest('[data-daily-next-history]')) show('history', '[data-daily-next-history]');
      if (event.target.closest('[data-daily-overnight-history]')) show('history', '[data-daily-overnight-history]');
      if (event.target.closest('[data-daily-diagnosis-result]')) show('diagnosis-result', '[data-daily-diagnosis-result]');
    });
    dialog.addEventListener('click', event => {
      if (event.target.closest('[data-daily-close]')) dialog.close();
      const clear = event.target.closest('[data-daily-clear-draft]');
      if (clear && !busy && validScope(scope)) {
        const current = store.read(scope).state.session;
        if (turnMatches(current, scope, turnActions.get(clear))) {
          drafts.clear();
          scrubDraftView();
          (dialog.querySelector('#daily-answer, #daily-recast-answer') || dialog.querySelector('#daily-feedback-title'))?.focus();
        }
      }
      const grade = event.target.closest('[data-daily-grade]');
      if (grade) {
        const gradedAt = Date.now();
        void changeTurn(grade, (state, turn) => gradeDaily(state, grade.dataset.dailyGrade, studyDay(gradedAt), gradedAt, materials.get(turn.id)));
      }
      const meaningOnly = event.target.closest('[data-daily-meaning-only]');
      if (meaningOnly) {
        const gradedAt = Date.now();
        void changeTurn(meaningOnly, (state, turn) => {
          const material = materials.get(turn.id);
          if (!canMarkMeaningOnly(turn, dailyPrompt(material, turn.mode, turn.variant))) return false;
          turn.reveal = 'alternative';
          turn.reason = 'meaning';
          delete turn.mistake;
          return gradeDaily(state, 'again', studyDay(gradedAt), gradedAt, material);
        });
      }
      const hint = event.target.closest('[data-daily-hint]');
      if (hint) {
        const hintedOn = studyDay();
        void changeTurn(hint, (state, turn) => {
          turn.hinted = true;
          recordDailyExposure(state, turn, materials.get(turn.id), hintedOn);
        });
      }
      const audio = event.target.closest('[data-daily-speak]');
      if (audio) speak(audio.dataset.dailySpeak);
      const remove = event.target.closest('[data-daily-unqueue]');
      if (remove) {
        const currentDialog = dialog;
        void setQueued(remove.dataset.dailyUnqueue, scope, false).then(() => {
          if (dialog === currentDialog && currentDialog.open) {
            (currentDialog.querySelector('[data-daily-unqueue]') || currentDialog.querySelector('#daily-dialog-title'))?.focus();
          }
        });
      }
      const feedbackLink = event.target.closest(feedbackReturnLink);
      if (event.button === 0 && feedbackLink?.dataset.dailySourceReveal) void rememberSource(feedbackLink.dataset.dailySourceReveal, studyDay());
      if (feedbackLink && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
        const turn = modalTab === 'practice' ? dailyDraftAttempt(dailyTurnToken(store.read(scope).state.session, scope)) : undefined;
        const setup = feedbackLink.hasAttribute('data-daily-challenge') && dialog.querySelector('[data-daily-diagnosis]');
        try { history.replaceState({ ...history.state, jpDailyHistory: { account: scope ?? null, url: location.href,
          panel: modalTab, turn, trigger: modalTrigger, focusLink: feedbackLink.getAttribute('href'),
          ...(setup ? { diagnosisSetup: Object.fromEntries(new FormData(setup)) } : {}) } }, ''); } catch {}
      }
      const practice = event.target.closest('[data-daily-focus]');
      if (practice) void open('focus', undefined, { key: practice.dataset.dailyFocus, guided: practice.hasAttribute('data-daily-guided'),
        due: practice.hasAttribute('data-daily-due-task') });
      const queued = event.target.closest('[data-daily-queue-practise]');
      if (queued) void open('queue', undefined, queued.dataset.dailyQueuePractise);
      if (event.target.closest('[data-daily-queue-batch]')) void open('queue', undefined, null);
      if (event.target.closest('[data-daily-return-queue]')) {
        show(location.hash === '#/courses?daily=queue' ? 'queue' : 'history');
      }
      if (event.target.closest('[data-daily-history-reading]')) void open('diagnosis', 0, 'reading');
      if (event.target.closest('[data-daily-history-diagnose]')) { diagnosisYear = 0; intermediate = false; show('diagnosis'); }
      if (event.target.closest('[data-daily-diagnosis-recovery]')) void open('recovery');
      if (event.target.closest('[data-daily-diagnosis-probe]')) void open('probe');
      const exploreYear = event.target.closest('[data-daily-diagnosis-year]');
      if (exploreYear) { diagnosisYear = Number(exploreYear.dataset.dailyDiagnosisYear); intermediate = false; show('diagnosis'); }
      const panel = event.target.closest('[data-daily-panel]')?.dataset.dailyPanel;
      if (panel === 'diagnosis') { diagnosisYear = 0; intermediate = false; }
      if (['history', 'due', 'next', 'weak', 'diagnosis'].includes(panel)) show(panel);
      if (event.target.closest('[data-daily-diagnosis-result]')) show('diagnosis-result');
      const strategy = event.target.closest('[data-daily-strategy-choice]');
      if (strategy) {
        const currentDialog = dialog;
        const account = scope;
        const choice = strategy.dataset.dailyStrategyChoice;
        void store.change(account, state => {
          if (dialog !== currentDialog || !currentDialog.open || !validScope(account) || !dailyStrategies.includes(choice)) return false;
          state.strategy = choice;
        }).then(() => {
          if (dialog !== currentDialog || !currentDialog.open || !validScope(account) || modalTab !== 'strategy') return;
          showing = '';
          render();
          currentDialog.querySelector('[data-daily-strategy-choice][aria-pressed="true"]')?.focus();
        });
      }
      if (event.target.closest('[data-daily-today]')) void open();
      if (event.target.closest('[data-daily-weak-more]')) {
        weakLimit += 8;
        render();
        dialog.querySelector('.daily-followup li:nth-child(' + (weakLimit - 7) + ') a')?.focus();
      }
    });
    dialog.addEventListener('toggle', async event => {
      const details = event.target;
      if (!details.matches('[data-daily-archive]')) return;
      const content = details.querySelector('[data-daily-archive-content]');
      if (!details.open) { content.replaceChildren(); return; }
      await rememberSource(details.dataset.dailyArchive, studyDay());
      if (details.isConnected && details.open) content.replaceChildren(details.querySelector('template').content.cloneNode(true));
    }, true);
    dialog.addEventListener('change', event => {
      const form = event.target.closest('[data-daily-extra]');
      if (form) extraForecast(form);
      const diagnosis = event.target.closest('[data-daily-diagnosis]');
      if (diagnosis && ['year', 'focus'].includes(event.target.name)) {
        const { state } = store.read(scope);
        const values = new FormData(diagnosis);
        diagnosis.querySelector('[data-daily-diagnosis-coverage]').innerHTML = renderDiagnosisCoverage(state, materials, lessons,
          Number(values.get('year')), values.get('focus'));
      }
    });
    dialog.addEventListener('submit', event => {
      if (event.target.matches('[data-daily-diagnosis]')) {
        event.preventDefault();
        const fields = new FormData(event.target);
        void open('diagnosis', Number(fields.get('year')), fields.get('focus'), Number(fields.get('size')));
        return;
      }
      if (event.target.matches('[data-daily-extra]')) {
        event.preventDefault();
        const fields = new FormData(event.target);
        void open(fields.get('mode'), Number(fields.get('year')), undefined, Number(fields.get('size')));
        return;
      }
      if (event.target.matches('[data-daily-recast]')) {
        event.preventDefault();
        const ownDialog = dialog;
        const rewrite = String(new FormData(event.target).get('recast') || '').trim();
        void changeTurn(event.target, (state, turn) => {
          const prompt = dailyPrompt(materials.get(turn.id), turn.mode, turn.variant);
          if (!canDailyRecast(prompt, turn.reveal) || turn.recast || !rewrite) return false;
          const checked = evaluateDailyRecast(prompt, rewrite);
          drafts.write(turnActions.get(event.target), { rewrite, recastFailed: !checked });
          if (!checked) {
            showing = '';
            return false;
          }
          turn.hinted = true;
          turn.recast = true;
        }).then(() => {
          if (dialog === ownDialog && ownDialog.open) ownDialog.querySelector('[data-daily-recast-result]')?.focus();
        });
        return;
      }
      if (!event.target.matches('[data-daily-answer]')) return;
      event.preventDefault();
      const value = new FormData(event.target).get('answer');
      const answer = typeof value === 'string' ? value.trim() : '';
      const answeredOn = studyDay();
      void changeTurn(event.target, (state, turn) => {
        if (turn.reveal) return false;
        drafts.write(turnActions.get(event.target), { value: answer });
        const prompt = dailyPrompt(materials.get(turn.id), turn.mode, turn.variant);
        const evaluated = evaluateDailyDraft(prompt, answer);
        const reason = dailyDiagnosticReason(prompt, answer, evaluated);
        if (isReadingQuestion(turn, prompt) && evaluated.reveal === 'compare') evaluated.reveal = 'mistake';
        Object.assign(turn, evaluated);
        if (validDailyReason(reason)) turn.reason = reason;
        turn.revealedOn = answeredOn;
        recordDailyExposure(state, turn, materials.get(turn.id), answeredOn);
      });
    });
    dialog.addEventListener('input', event => {
      if (!validScope(scope)) return;
      const { name, value, form } = event.target;
      const attempt = turnActions.get(form);
      if (name === 'answer') drafts.write(attempt, { value });
      if (name === 'recast') drafts.write(attempt, { rewrite: value, recastFailed: false });
      if (attempt && ['answer', 'recast'].includes(name)) {
        const clear = form.querySelector('[data-daily-clear-draft]');
        if (clear) clear.hidden = !value || name === 'recast' && Boolean(dialog.querySelector('[data-daily-draft] [data-daily-clear-draft]'));
      }
    });
    dialog.addEventListener('close', () => {
      if (dialog !== ownDialog || ownDialog.open) return;
      const queueExercise = modalTab === 'practice' && store.read(scope).state.session?.kind === 'queue';
      const visit = history.state?.jpReviewDailyVisit || queueOrigin;
      const origin = visit?.entered && visit.destination === location.href
        && (visit.trigger !== 'review-queue' || modalTab === 'queue' || queueExercise)
        && (!visit.scoped || validScope(visit.account)) ? visit : null;
      modalTab = '';
      showing = '';
      ownDialog.replaceChildren();
      render();
      if (origin) {
        queueOrigin = undefined;
        returnFromQueue = origin;
        history.back();
        return;
      }
      (surface.querySelector(modalTrigger) || surface.querySelector('[data-daily-open], [data-daily-history]'))?.focus({ preventScroll: true });
    });
    render();
    const route = location.hash;
    const parameters = new URLSearchParams(route.split('?')[1]);
    const previousHistory = history.state?.jpDailyHistory;
    const returnToHistory = previousHistory?.url === location.href && validScope(previousHistory.account);
    if (returnToHistory) {
      try { history.replaceState({ ...history.state, jpDailyHistory: undefined }, ''); } catch {}
    }
    const panel = returnToHistory ? (previousHistory.panel || 'history') : parameters.get('daily');
    const availablePanel = ['queue', 'history', 'due', 'next', 'weak', 'practice', 'diagnosis-result', 'diagnosis-recovery'].includes(panel)
      || returnToHistory && panel === 'diagnosis';
    if (availablePanel && (returnToHistory || !parameters.has('trail'))) void materialReady.then(() => {
      requestAnimationFrame(() => {
        if (materialStatus === 'ready' && dialog === ownDialog && !ownDialog.open && location.hash === route && host?.isConnected) {
          if (panel === 'diagnosis-recovery' && !returnToHistory) { void open('recovery'); return; }
          if (panel === 'practice' && (!returnToHistory || !previousHistory.turn
            || previousHistory.turn !== dailyDraftAttempt(dailyTurnToken(store.read(scope).state.session, scope)))) return;
          const trigger = returnToHistory && /^\[data-daily-[a-z-]+\]$/u.test(previousHistory.trigger)
            ? previousHistory.trigger : '[data-daily-history]';
          if (panel === 'diagnosis') { diagnosisYear = 4; intermediate = true; }
          show(panel, trigger);
          if (panel === 'diagnosis' && previousHistory.diagnosisSetup) {
            for (const field of dialog.querySelectorAll('[data-daily-diagnosis] select')) {
              const value = previousHistory.diagnosisSetup[field.name];
              if ([...field.options].some(option => option.value === value)) field.value = value;
              if (field.name === 'focus') field.dispatchEvent(new Event('change', { bubbles: true }));
            }
          }
          if (returnToHistory && previousHistory.focusLink) [...dialog.querySelectorAll(feedbackReturnLink)]
            .find(link => link.getAttribute('href') === previousHistory.focusLink)?.focus();
        }
      });
    });
    timer = setInterval(() => { if (displayedDay !== studyDay()) render(); }, 30_000);
  }

  function unmount() {
    clearInterval(timer);
    if (dialog?.open) dialog.close();
    host = surface = dialog = undefined;
    busy = false;
    modalTab = '';
    showing = '';
    heroOutput = '';
  }

  window.addEventListener('storage', event => {
    const account = getAccountId();
    const backupScope = account == null ? 'guest' : `account:${encodeURIComponent(account)}`;
    if (event.key === null || event.key === `jp-study-backup-before-v1:${backupScope}`
      || event.key === `jp-study-backup-damaged-v1:${backupScope}`) {
      drafts.clear();
      scrubDraftView();
    } else if (event.key === dailyStorageKey(account) && materialStatus === 'ready') {
      const entry = store.read(account);
      if (entry.readable) drafts.discardOther(account, dailyTurnToken(entry.state.session, account));
    }
    if (event.key === null || event.key === dailyStorageKey(scope) || event.key === contrastStorageKey(scope)
      || event.key === intermediateChallengeKey(scope)) {
      if (['history', 'due', 'next', 'queue', 'weak'].includes(modalTab)) showing = '';
      render(true);
    }
  });
  window.addEventListener('jp-study-account-changed', () => {
    drafts.switchAccount(getAccountId());
    if (!validScope(scope)) scrubDraftView();
  });
  function refreshChallenge() {
    if (modalTab === 'history') showing = '';
    render();
  }
  window.addEventListener('jp-study-intermediate-challenge-updated', event => {
    if (!event.detail || validScope(event.detail.account)) refreshChallenge();
  });
  window.addEventListener('jp-study-contrast-transfer-changed', event => {
    if (modalTab === 'history' && validScope(event.detail?.account)) { showing = ''; render(); }
  });
  window.addEventListener('jp-study-backup-scope-ready', refreshChallenge);
  window.addEventListener('jp-study-backup-restored', () => { drafts.clear(); scrubDraftView(); refreshChallenge(); });
  window.addEventListener('hashchange', event => {
    if (!returnFromQueue) return;
    const origin = returnFromQueue;
    returnFromQueue = undefined;
    if (event.newURL !== origin.url || (origin.scoped && !validScope(origin.account))) return;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (location.href !== origin.url || (origin.scoped && !validScope(origin.account))) return;
      window.scrollTo(0, origin.scroll);
      const fallback = { 'remedial-diagnosis-recovery': '#remedial-view h1',
        'review-diagnosis-recovery': '#review-view [data-sub-view="review"]' }[origin.trigger];
      (document.getElementById(origin.trigger) || (fallback && document.querySelector(fallback)))?.focus({ preventScroll: true });
    }));
  });
  window.addEventListener('pageshow', () => render());
  window.addEventListener('pagehide', scrubDraftView);
  window.addEventListener('focus', () => render());
  window.addEventListener('jp-study-daily-flashcards-ready', () => render());
  window.addEventListener('jp-study-daily-flashcard-grade', async event => {
    const { id, status, account, lastReviewed } = event.detail;
    if (account !== getAccountId() || !getDailyFlashcards?.()) return;
    if (materialStatus === 'loading') await materialReady;
    if (materialStatus !== 'ready' || account !== getAccountId() || !materials.has(id)) return;
    await store.change(account, state => {
      if (account !== getAccountId()) return false;
      noteDailyFlash(state, id, status, lastReviewed || '');
    });
    if (!validScope(account)) return;
    render();
    window.dispatchEvent(new CustomEvent('jp-study-daily-overview-changed', { detail: { account: account ?? null } }));
  });
  async function recordSignal({ account, sourceId, correct, at, hint, questionId, trailId, reviewExample }, origin) {
    if (!validScope(account)) return;
    if (materialStatus === 'loading') await materialReady;
    if (materialStatus !== 'ready' || !validScope(account) || !materials.has(sourceId)) return;
    const variant = correct ? undefined : signalVariant(materials.get(sourceId), hint, reviewExample);
    await store.change(account, state => {
      if ((account ?? null) !== (getAccountId() ?? null)) return false;
      return noteDailySignal(state, sourceId, { correct, at, origin, variant, questionId, trailId });
    });
    render();
  }
  window.addEventListener('jp-study-daily-trail-grade', event => void recordSignal(event.detail, 'trail'));
  window.addEventListener('jp-study-daily-remedial-grade', event => void recordSignal(event.detail, 'remedial'));
  window.addEventListener('jp-study-daily-source-exposed', async ({ detail }) => {
    const { account, sourceId, at } = detail || {};
    if (!validScope(account) || typeof at !== 'number' || !Number.isFinite(new Date(at).valueOf())) return;
    const day = studyDay(at);
    if (materialStatus === 'loading') await materialReady;
    if (materialStatus !== 'ready' || !validScope(account) || !materials.has(sourceId)) return;
    await store.change(account, state => validScope(account) && noteCueExposure(state, day, sourceId));
  });
  window.addEventListener('jp-study-remedial-attempt', async ({ detail: { account, questionId, sourceId, at } }) => {
    if (!validScope(account)) return;
    if (materialStatus === 'loading') await materialReady;
    if (materialStatus !== 'ready' || !validScope(account) || !materials.has(sourceId)) return;
    await store.change(account, state => validScope(account) && noteRemedialAttempt(state, studyDay(at), questionId, sourceId));
    render();
  });
  return { mount, unmount, queueStatus, setQueued, diagnosisRecovery };
}
