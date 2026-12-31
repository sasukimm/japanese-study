import { escapeHtml as html } from './study-content.mjs';

export const challengeHome = '#/courses?challenge=intermediate';
export const challengeSkillLabels = { reading:'閱讀推論', speaking:'情境口說', listening:'原聲聆聽' };

export function challengeReadingText({title, paragraphs}, className = 'intermediate-challenge-reading') {
  return `<article class="${className}" lang="ja">${title ? `<h3>${html(title)}</h3>` : ''}${paragraphs.map(line => `<p>${html(line)}</p>`).join('')}</article>`;
}

export function challengePreviousText(reading) {
  return `<details class="intermediate-challenge-history"><summary>重讀情境短文</summary>${challengeReadingText(reading)}</details>`;
}

export function challengeFollowupList(overview) {
  const items = [...overview.due,...overview.upcoming];
  if (!items.length) return '';
  return `<details class="intermediate-challenge-history"><summary>補練安排 · ${overview.due.length} 項可做${overview.upcoming.length ? `，${overview.upcoming.length} 項待到期` : ''}</summary>
    <ul>${items.map(item => `<li><a href="${html(item.href)}">${challengeSkillLabels[item.skill]} · ${html(item.title)}</a>
    <time datetime="${html(item.dueDay)}">${html(item.dueDay)}</time></li>`).join('')}</ul></details>`;
}

export function challengeFollowupHistory(overview) {
  if (!overview.lastSevenFollowups) return '';
  return `<details class="intermediate-challenge-history"><summary>近 7 日補練紀錄 · ${overview.lastSevenFollowups} 次作答</summary>
    <ul>${overview.recentFollowupDays.map(({day,skills}) => `<li><time datetime="${html(day)}">${html(day)}</time> · ${Object.entries(skills)
      .map(([skill,[attempted,completed]]) => `${challengeSkillLabels[skill]} ${completed}／${attempted} ${skill === 'speaking' ? '次做到指定要點' : '次答對'}`).join(' · ')}</li>`).join('')}</ul></details>`;
}

export function savedChallengeAnswer(saved) {
  const { followup, feedback, review } = saved;
  const item = followup.transfer;
  if (followup.skill === 'speaking') return `<p>補練自評 · <time datetime="${html(feedback.day)}">${html(feedback.day)}</time></p>
    <ul>${review.goals.map((goal,index) => `<li>${review.checked[index] ? '已做到' : '尚未做到'} · ${html(item.checks[goal])}</li>`).join('')}</ul>
    <p lang="ja" class="intermediate-challenge-reading">${html(item.model)}</p>`;
  return `<p>補練作答 · <time datetime="${html(feedback.day)}">${html(feedback.day)}</time></p>
    ${followup.skill === 'reading' ? challengeReadingText({ paragraphs:item.paragraphs }) : ''}
    <p>${html(item.prompt)}</p><p>你的選擇 · ${html(item.choices[review.answer])}</p>
    ${feedback.correct ? '' : `<p>參考答案 · ${html(item.choices[item.answer])}</p>`}<p>${html(item.reason)}</p>`;
}

export function renderChallengeFollowup({ followup, day, feedback, rubric, audioTask, options, saved }) {
  if (!followup) return `<p>這個補練項目已完成或已不在目前紀錄。</p><a href="${challengeHome}">返回綜合挑戰</a>`;
  const label = `${challengeSkillLabels[followup.skill]}補練`;
  const returnLink = `<a href="${challengeHome}">返回綜合挑戰</a>`;
  let task;
  if (feedback) {
    const status = feedback.correct ? followup.skill === 'speaking' ? '這次自評已做到所有指定要點' : '這次答對了'
      : followup.skill === 'speaking' ? '還有口說要點待練' : '這次仍未答對';
    task = `<h3 tabindex="-1" data-challenge-followup-feedback>${status}</h3>
      ${saved ? savedChallengeAnswer(saved) : ''}
      ${feedback.nextDueDay ? `<p>下次可在 <time datetime="${html(feedback.nextDueDay)}">${html(feedback.nextDueDay)}</time> 換個情境再練。</p>` : ''}
      ${returnLink}`;
  } else if (followup.dueDay > day) {
    task = `<p>可於 <time datetime="${html(followup.dueDay)}">${html(followup.dueDay)}</time> 開始補練。</p>${returnLink}`;
  } else if (followup.skill === 'listening') {
    task = `<p>${followup.reason === 'audio-skipped' ? '上次略過了原聲。補聽後可完成這一部分。' : '上次這題答錯。再聽同一段，留意能支持答案的關鍵句。'}</p>
      ${audioTask}${returnLink}`;
  } else if (followup.skill === 'reading') {
    const item = followup.transfer;
    task = `<p>App 原創短文 · 換個情境再做推論</p>
      ${challengeReadingText({paragraphs:item.paragraphs})}<p>${html(item.prompt)}</p>${options}${returnLink}`;
  } else {
    const item = followup.transfer;
    task = `<p>App 原創情境 · 用日語回應新對象</p>
      <details class="intermediate-challenge-history" open><summary>這次的情境資料</summary>${challengeReadingText({paragraphs:item.paragraphs})}</details>
      <p>${html(item.cue)}</p>
      ${rubric ? `<h3 tabindex="-1" data-challenge-rubric>參考說法與核對要點</h3><p lang="ja" class="intermediate-challenge-reading">${html(item.model)}</p>
        <fieldset><legend>核對上次未做到的要點</legend>
        ${followup.missed.map(index => `<label><input type="checkbox" data-challenge-goal><span>${html(item.checks[index])}</span></label>`).join('')}</fieldset>
        <button class="primary" type="button" data-challenge-action="followup-speaking">儲存口說自評</button>`
        : '<button class="primary" type="button" data-challenge-action="followup-reveal">我已說完，查看核對要點</button>'}${returnLink}`;
  }
  return `<section class="intermediate-challenge-task"><h2 tabindex="-1" data-challenge-heading>${label}<small>${html(followup.title)}</small></h2>${task}</section>`;
}
