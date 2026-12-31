import { addStudyDays, dailySkill, studyDay, weeklyDailyActivity } from './daily-plan.mjs';
import { contrastTrailById, contrastTrails } from './discover-trails.mjs';
import { dailyModes, dailyPrompt } from './daily-material.mjs';
import { grammarTopic } from './daily-topics.mjs';

export const studySkills = {
  gap: '在句子中用對詞形', context: '用自己的話解釋日文句子', produce: '看中文想出日文',
  reading: '讀出日文漢字', meaning: '憑記憶說出意思', apply: '看中文組織日文表達'
};

export const studyOrigins = { trail: '句型辨析', remedial: '五題補弱', flash: '閃卡', diagnosis: '程度檢查', daily: '每日練習' };

export function diagnosticCoverage(materials, state, year, focus) {
  const eligible = new Set();
  const tested = new Set();
  for (const material of materials.values()) {
    if (year && material.year !== year) continue;
    const byType = focus === 'grammar' || focus === 'vocabulary';
    if (focus && (byType ? material.type !== focus : !dailyModes(material).includes(focus))) continue;
    eligible.add(material.lessonKey);
    const card = state.cards[material.id];
    if (focus && !byType ? dailySkill(state, material.id, focus) || Object.values(card?.skills || {}).some(row => row.mode === focus) : card) {
      tested.add(material.lessonKey);
    }
  }
  return { total: eligible.size, tested: tested.size, untested: [...eligible].filter(key => !tested.has(key)) };
}

const trailLink = (trail, question) => `#/courses?${new URLSearchParams({ trail: trail.id, question: question.id })}`;
export function relatedStudyTrails(sourceId) {
  return contrastTrails.flatMap(trail => {
    const question = trail.questions.find(question => question.source === sourceId);
    return question ? [{ id: trail.id, title: trail.title, url: trailLink(trail, question) }] : [];
  });
}

export function dailyActivityLabels({ first, early, retried, unclassified }) {
  return [first && `正常練習 ${first} 題`, early && `提早練習 ${early} 次`, retried && `加練 ${retried} 次`,
    unclassified && `其他作答 ${unclassified} 次`].filter(Boolean);
}

export function historyActivityLabels(overview) {
  const roundNames = { core: '每日一輪', diagnosis: '程度檢查', extra: '額外練習', focus: '單項重練', probe: '另一技能小測', queue: '清單練習' };
  const rounds = Object.entries(roundNames).filter(([kind]) => overview.rounds[kind]);
  const named = rounds.reduce((count, [kind]) => count + overview.rounds[kind], 0);
  const labels = rounds.map(([kind, label]) => `${label} ${overview.rounds[kind]} 題`);
  // Older rows can count an early attempt as both a round turn and an extra
  // attempt. Only split the main total when the mode counts are unambiguous.
  if (!named || overview.early || overview.unclassified || named > overview.first) {
    return { totals: dailyActivityLabels(overview), detail: labels };
  }
  const remaining = overview.first - named;
  return { totals: [...labels, ...(remaining ? [`其餘正常練習 ${remaining} 題`] : []),
    ...dailyActivityLabels({ ...overview, first: 0 })], detail: [] };
}

export function sameDayDiagnosisRecovery(diagnosis, day) {
  if (diagnosis?.day !== day) return null;
  const independent = diagnosis.outcomes.flatMap(({ id, first }) => {
    if (!['miss', 'meaningOnly'].includes(first) || diagnosis.practice?.[id] !== day || diagnosis.practiceExposed?.includes(id)) return [];
    const result = diagnosis.practiceResults?.[id];
    return result === 'exact' || result === 'self' ? [result] : [];
  });
  return independent.length ? { total: independent.length, exact: independent.filter(result => result === 'exact').length } : null;
}

export function studyTask(task, state) {
  const { material, mode, variant, signal, record } = task;
  const diagnosed = task.weak && state.diagnosis?.outcomes.find(row => ['miss', 'meaningOnly'].includes(row.first) && row.id === material.id && row.mode === mode
    && (mode !== 'reading' || !material.counters || (row.variant ?? 0) === (variant ?? 0)));
  const origin = signal?.origin || (task.key?.startsWith('flash:') ? 'flash' : diagnosed ? 'diagnosis' : 'daily');
  const trail = origin === 'trail' ? contrastTrailById.get(signal.trailId) : undefined;
  const question = trail?.questions.find(item => item.id === signal.questionId && item.source === material.id);
  const reviewUrl = question ? trailLink(trail, question)
    : trail ? `#/courses?trail=${encodeURIComponent(trail.id)}` : origin === 'remedial' ? '#/remedial' : '';
  const date = signal ? (signal.at === undefined ? undefined : studyDay(signal.at)) : origin === 'flash' && state.flash[material.id]
    ? studyDay(state.flash[material.id].at) : record?.lastDay;
  return { task, origin, date, due: task.dueDay, title: trail?.title || (mode === 'reading' && material.counters
    ? dailyPrompt(material, mode, variant).cue : material.term), titleLang: trail ? 'zh-Hant' : 'ja',
  topic: grammarTopic(material) || studySkills[mode], initialMiss: diagnosed?.first, scene: question?.context,
  cue: question?.sentence, explanation: question?.explanation, reviewUrl, exact: Boolean(question) };
}

export function studyOverview({ state, day, candidate, materials, contrast, contrastActivity = {}, flashcards = 0, challenge }) {
  const today = state.activity[day];
  const weekly = weeklyDailyActivity(state, day);
  const lessons = new Set(weekly.lessons);
  const start = addStudyDays(day, -6);
  const recent = ([date]) => date >= start && date <= day;
  const trailSources = (trails = {}) => contrastTrails.flatMap(trail => trail.questions
    .filter(question => trails[trail.id]?.includes(question.id)).map(question => question.source));
  const revisit = id => { const lesson = materials.get(id)?.lessonKey; if (lesson) lessons.add(lesson); };
  for (const [, trails] of Object.entries(contrastActivity).filter(recent)) trailSources(trails).forEach(revisit);
  for (const [, row] of Object.entries(state.activity).filter(recent)) Object.values(row.remedial || {}).forEach(revisit);
  const skill = (id, mode, variant = 0) => `${id}:${mode}:${mode === 'reading' && materials.get(id)?.counters?.length ? variant : ''}`;
  const recovered = new Set(weekly.recovered.map(({ id, mode, variant }) => skill(id, mode, variant)));
  const reachable = candidate.weaknesses.filter(task => task.record?.weak && task.record.lastDay && !task.signal
    && task.dueDay <= addStudyDays(day, 6));
  const recoverable = new Set([...recovered, ...reachable.map(task => skill(task.material.id, task.mode, task.variant))]);
  const recallDue = candidate.due.some(task => task.record?.lastDay);
  const recallTomorrow = candidate.upcoming.some(task => task.record?.lastDay);
  const goal = recoverable.size >= 3 ? { kind: 'recovery', count: recovered.size, target: 3, panel: 'weak' }
    : weekly.evidenceLessons.size || recallDue || recallTomorrow
      ? { kind: 'recall', count: weekly.evidenceLessons.size, target: 1, panel: recallDue ? 'due' : recallTomorrow ? 'next' : 'diagnosis' }
      : { kind: 'explore', count: lessons.size, target: 2 };
  const priorities = { trail: 0, remedial: 1, flash: 2, diagnosis: 3, daily: 4 };
  const independentTrails = contrast ? contrastTrails.flatMap(trail => trail.questions.flatMap(question => {
    const dueDay = contrast[trail.id]?.[question.id];
    const material = materials.get(question.source);
    if (!material || typeof dueDay !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dueDay)) return [];
    const signal = state.signals[`trail:${trail.id}:${question.source}:${question.id}`];
    return [{ material, dueDay, signal: { origin: 'trail', trailId: trail.id, questionId: question.id, at: signal?.at } }];
  })) : [];
  const weak = contrast ? candidate.weaknesses.filter(task => task.signal?.origin !== 'trail' || task.signal.trailId === 'legacy')
    : candidate.weaknesses;
  const pending = [...weak, ...independentTrails].map(task => studyTask(task, state)).sort((a, b) =>
    Number(b.date === day) - Number(a.date === day) || Number(a.due > day) - Number(b.due > day)
    || priorities[a.origin] - priorities[b.origin] || a.due.localeCompare(b.due));
  const tomorrow = addStudyDays(day, 1);
  const upcomingBySource = new Map([...candidate.upcoming, ...independentTrails.filter(task => task.dueDay === tomorrow)]
    .map(task => [task.material.id, task]));
  const dueBySource = new Map([...candidate.due, ...independentTrails.filter(task => task.dueDay <= day)]
    .map(task => [task.material.id, task]));
  const retries = today?.retries || 0;
  const early = today?.earlyAttempts || 0;
  const retried = today?.retryAttempts || 0;
  const first = today?.first || 0;
  const trail = trailSources(contrastActivity[day]).length;
  const remedial = Object.keys(today?.remedial || {}).length;
  const overnight = weekly.recovered.filter(row => row.date === day && row.previousDay === addStudyDays(day, -1));
  const years = new Set([...lessons].map(key => Number(key[1])).filter(year => year >= 1 && year <= 4));
  if (challenge?.lastSevenCompleted || challenge?.lastSevenFollowups) years.add(4);
  return {
    day, tomorrow, first, retries, early, retried, unclassified: retries - early - retried,
    trail, remedial, totalAttempts: first + retries + trail + remedial, flashcards,
    rounds: today?.rounds || {},
    completed: state.days[day], lessons, years, challenge,
    goal, overnight, diagnosisRecovery: sameDayDiagnosisRecovery(state.diagnosis, day), diagnosisPending: pending.filter(item => item.origin === 'diagnosis'),
    due: [...dueBySource.values()].map(task => studyTask(task, state)),
    upcoming: [...upcomingBySource.values()].map(task => studyTask(task, state)), pending
  };
}
