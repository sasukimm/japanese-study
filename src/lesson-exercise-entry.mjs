export function lessonExerciseChoices({ available, originalCount, quickCount = null }) {
  const inLesson = quickCount !== null;
  const count = inLesson ? quickCount : originalCount;
  const original = `<button type="button" id="start-lesson-original" data-lesson-exercise-launch="original" class="lesson-exercise-button" ${originalCount >= 5 ? '' : 'disabled'}>
    ${inLesson ? '用五題補弱做原有選擇題' : '開始五道選擇題'}
  </button>`;
  const counts = [...new Set([Math.min(5, count), Math.min(10, count)])].filter(Boolean);
  return `<section class="lesson-exercise-chooser" data-lesson-exercise-choices aria-labelledby="lesson-exercise-title">
    <h2 id="lesson-exercise-title">選擇練習方式</h2>
    <div class="lesson-exercise-options">
      <article class="lesson-exercise-choice lesson-exercise-recall">
        <p class="lesson-exercise-count">每組 5 題</p>
        <h3>先回想，再核對</h3>
        <p>先自己用日文答，卡住時才看選項。獨立答中和看選項後答中會分開記錄。</p>
        <button type="button" id="start-lesson-exercises" data-lesson-exercise-launch="practice" class="lesson-exercise-button course-primary" ${available ? '' : 'disabled'}>開始五題回想</button>
      </article>
      <article class="lesson-exercise-choice">
        <p class="lesson-exercise-count">本課 ${count} 題可選</p>
        <h3>選擇題</h3>
        <p>答完一題即看解說。${inLesson ? '可自選題數，成績和錯題會留在本課測驗紀錄。' : '每組抽五題，可回原課查看例句。'}</p>
        ${inLesson && count ? `<details data-lesson-choice-quick>
          <summary class="lesson-exercise-button">選題數</summary>
          <div class="lesson-exercise-quick-settings">
            <div class="jpy5-exercise-pills" role="group" aria-label="題數選擇">
              ${counts.map((size, index) => `<button type="button" class="jpy5-pill-toggle" data-quick-count="${size}" aria-pressed="${index === 0}">${size} 題</button>`).join('')}
            </div>
            <button type="button" class="lesson-exercise-button course-primary" data-begin-lesson-quiz>開始選擇題</button>
            ${originalCount >= 5 ? original : ''}
          </div>
        </details>` : original}
      </article>
    </div>
  </section>`;
}

export function bindLessonExerciseLaunches(root, start, signal) {
  for (const button of root.querySelectorAll('[data-lesson-exercise-launch]')) {
    button.addEventListener('click', () => start?.(button.dataset.lessonExerciseLaunch, button), { signal });
  }
}
