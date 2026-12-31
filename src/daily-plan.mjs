import { chooseMode, dailyModes, dailyPrompt, dailyVariantCount, normalizeTyped } from './daily-material.mjs';
import { foldKana } from './study-answers.mjs';
import { validDailyReason } from './daily-reasons.mjs';

const dayMillis = 86_400_000;
const dailyLimit = 6;
const extraLimit = 4;
export const dailyQueueBatchLimit = 4;
export const dailyBacklogLimit = dailyLimit * 2;
const extraSizes = new Set([4, 6, 12]);
const diagnosisSizes = new Set([4, 8, 12]);
const retryLimit = 2;
const intervals = [2, 5, 12, 28, 60, 120, 240];
const breadthRecallIntervals = [3, 7, 16, 36, 75, 150, 280];
const relearningIntervals = [1, 2, 3, 5, 7];
const breadthIntervals = [1, 2, 4, 7, 14, 21, 35, 56, 84, 126];
export const dailyStrategies = ['balanced', 'breadth', 'intermediate'];
const reviewBreadth = strategy => strategy === 'breadth' || strategy === 'intermediate';
const intermediateProduction = ({ material }) => material.book === '中級 I'
  && (material.type === 'grammar' ? dailyModes(material).includes('apply') : dailyModes(material).includes('produce'));
const modes = new Set(['gap', 'context', 'produce', 'reading', 'meaning', 'apply']);
const reveals = new Set(['match', 'compare', 'self', 'blank', 'mistake', 'missing', 'alternative']);
const recastChecked = turn => turn.recast === true && turn.hinted === true && (turn.reveal === 'alternative'
  || turn.mode === 'apply' && ['mistake', 'missing'].includes(turn.reveal));
const requiresRetry = turn => ['mistake', 'missing', 'alternative'].includes(turn.reveal) && !recastChecked(turn);
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hong_Kong', year: 'numeric', month: '2-digit', day: '2-digit' });
const validDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && addStudyDays(value, 0) === value;
const entries = value => value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value) : [];
const whole = (value, max = Number.MAX_SAFE_INTEGER) => Number.isInteger(value) && value >= 0 && value <= max;
const validTimestamp = value => whole(value, Date.UTC(9998, 11, 31));
const earlyTurn = turn => turn.early === true || turn.guided === true;
const resultLabels = new Set(['exact', 'self', 'helpedExact', 'helpedSelf', 'recast', 'meaningOnly', 'miss']);
const needsTargetReview = result => result === 'miss' || result === 'meaningOnly';
const roundKinds = ['core', 'extra', 'diagnosis', 'focus', 'probe', 'queue'];
const cueExposureKey = value => value === 'source' || /^(?:gap|context|produce|reading|meaning|apply):(?:0|[1-9]\d?|[1-4]\d\d|500)$/u.test(value);
const normalizeCue = value => normalizeTyped(value).replace(/[ァ-ヶ]/gu, foldKana);
const normaliseQuestionId = value => typeof value === 'string' && /^[a-z0-9-]{1,120}$/iu.test(value) ? value : 'legacy';

function cleanOutcomes(value, materials, limit) {
  if (!Array.isArray(value) || !value.length || value.length > limit) return undefined;
  const unique = new Set(value.map(row => row?.id));
  return unique.size === value.length && value.every(row => row && materials.has(row.id) && modes.has(row.mode)
    && resultLabels.has(row.first) && (row.retry === undefined || resultLabels.has(row.retry)))
    ? value.map(({ id, mode, variant, first, retry, early, relatedExposure, retryExposed, reason, previousReason, retryReason }) => ({ id, mode, first,
      ...(whole(variant, 500) ? { variant } : {}), ...(retry ? { retry } : {}), ...(early === true ? { early } : {}),
      ...(validDailyReason(reason) ? { reason } : {}), ...(validDailyReason(previousReason) ? { previousReason } : {}),
      ...(retry && validDailyReason(retryReason) ? { retryReason } : {}),
      ...(relatedExposure === true ? { relatedExposure } : {}), ...(retryExposed === true && retry ? { retryExposed } : {}) })) : undefined;
}
const signalKey = (origin, sourceId, questionId, trailId) => origin === 'trail'
  ? `trail:${trailId}:${sourceId}:${questionId}` : `remedial:${sourceId}:${questionId}`;

function restoredSignalKey(key) {
  const parts = key.split(':');
  return parts[0] === 'trail' && parts.length === 3 ? signalKey('trail', parts[1], parts[2], 'legacy') : key;
}

export function studyDay(now = Date.now()) {
  const parts = Object.fromEntries(dayFormat.formatToParts(now).map(part => [part.type, part.value]));
  return `${parts.year.padStart(4, '0')}-${parts.month}-${parts.day}`;
}

export function addStudyDays(day, count) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + count * dayMillis).toISOString().slice(0, 10);
}

const preciseCounter = (material, mode) => mode === 'reading' && Boolean(material?.counters?.length);
const skillKeyFor = (material, mode, variant = 0) => preciseCounter(material, mode)
  ? `reading:${variant % material.counters.length}` : mode;

function isExposureKey(material, key) {
  const [mode, quantity] = key.split(':');
  if (!modes.has(mode)) return false;
  if (!preciseCounter(material, mode)) return key === mode;
  return /^reading:\d+$/.test(key) && Number(quantity) < material.counters.length;
}

function cleanSkill(record, mode) {
  if (!record || !validDay(record.due) || !validTimestamp(record.last) || !whole(record.streak, intervals.length)
    || !modes.has(mode) || typeof record.weak !== 'boolean') return null;
  return {
    due: record.due, last: record.last, streak: record.streak, mode, weak: record.weak,
    ...(validDay(record.lastDay) ? { lastDay: record.lastDay } : {}),
    ...(validDay(record.lastUnaided) ? { lastUnaided: record.lastUnaided } : {}),
    ...(record.missed === true ? { missed: true } : {}),
    ...(record.weak && validDailyReason(record.reason) ? { reason: record.reason } : {}),
    ...(whole(record.lapses, 20) ? { lapses: record.lapses } : {}),
    ...(whole(record.variant, 500) ? { variant: record.variant } : {})
  };
}

function modeRecords(card) {
  return card?.skills || (card && modes.has(card.mode) ? { [card.mode]: card } : {});
}

export function dailySkill(state, id, mode, variant = 0) {
  const records = modeRecords(state.cards[id]);
  return records[`${mode}:${variant}`] || records[mode];
}

function aggregateCard(record, skills) {
  return { ...record, weak: Object.values(skills).some(skill => skill.weak), skills };
}

function cleanCard(record, material) {
  const skills = Object.fromEntries(entries(record?.skills).flatMap(([key, skill]) => {
    const [mode, quantity] = key.split(':');
    const clean = cleanSkill(skill, mode);
    if (!clean) return [];
    if (quantity !== undefined && (!preciseCounter(material, mode) || !/^\d+$/.test(quantity)
      || Number(quantity) >= material.counters.length)) return [];
    const variant = quantity === undefined ? (clean.variant || 0) : Number(quantity);
    const canonicalKey = skillKeyFor(material, mode, variant);
    return [[canonicalKey, { ...clean, variant: preciseCounter(material, mode) ? variant % material.counters.length : variant }]];
  }));
  if (Object.keys(skills).length) return aggregateCard(skills[skillKeyFor(material, record.mode, record.variant)]
    || Object.values(skills).sort((a, b) => b.last - a.last)[0], skills);
  const legacy = cleanSkill(record, record?.mode);
  if (!legacy) return null;
  if (!legacy.weak && validDay(legacy.lastDay)) legacy.lastUnaided = legacy.lastDay;
  const variant = preciseCounter(material, legacy.mode) ? (legacy.variant || 0) % material.counters.length : legacy.variant;
  return aggregateCard(legacy, { [skillKeyFor(material, legacy.mode, variant)]: { ...legacy, variant } });
}

export function normaliseDaily(value, materials) {
  const state = { version: 1, strategy: 'breadth', cards: {}, exposure: {}, flash: {}, signals: {}, queued: {}, queuePractice: {}, days: {}, extras: {}, activity: {}, session: null, parked: null };
  if (value?.version !== 1) return state;
  state.strategy = dailyStrategies.includes(value.strategy) ? value.strategy : 'balanced';
  state.cards = Object.fromEntries(entries(value.cards).flatMap(([id, record]) => {
    const card = materials.has(id) && cleanCard(record, materials.get(id));
    return card ? [[id, card]] : [];
  }));
  state.exposure = Object.fromEntries(entries(value.exposure).flatMap(([id, skills]) => {
    const material = materials.get(id);
    if (!material) return [];
    const dates = entries(skills).filter(([key, date]) => isExposureKey(material, key) && validDay(date));
    return dates.length ? [[id, Object.fromEntries(dates)]] : [];
  }));
  state.cueExposure = Object.fromEntries(entries(value.cueExposure).filter(([day]) => validDay(day)).sort(([a], [b]) => b.localeCompare(a))
    .slice(0, 2).map(([day, sources]) => [day, Object.fromEntries(entries(sources).filter(([id, keys]) => materials.has(id) && Array.isArray(keys))
      .slice(0, 500).map(([id, keys]) => [id, [...new Set(keys.filter(key => typeof key === 'string' && cueExposureKey(key)))].slice(0, 30)]))]));
  state.flash = Object.fromEntries(entries(value.flash).filter(([id, record]) => materials.has(id)
    && record && validTimestamp(record.at) && typeof record.stamp === 'string').map(([id, record]) => [id, {
    at: record.at, stamp: record.stamp, status: record.status === 'correct' ? 'correct' : 'incorrect'
  }]));
  state.signals = Object.fromEntries(entries(value.signals).flatMap(([id, signal]) => {
    const sourceId = signal?.sourceId || id;
    if (!materials.has(sourceId) || !validTimestamp(signal?.at) || !validDay(signal.due)
      || typeof signal.correct !== 'boolean' || !['trail', 'remedial'].includes(signal.origin)) return [];
    const questionId = normaliseQuestionId(signal.questionId);
    const trailId = signal.origin === 'trail' ? normaliseQuestionId(signal.trailId) : undefined;
    return [[signalKey(signal.origin, sourceId, questionId, trailId), {
      sourceId, questionId, at: signal.at, due: signal.due, correct: signal.correct, origin: signal.origin,
      ...(trailId ? { trailId } : {}),
      ...(whole(signal.variant, 500) ? { variant: signal.variant } : {}),
      ...(validTimestamp(signal.resolvedAt) ? { resolvedAt: signal.resolvedAt } : {})
    }]];
  }));
  state.queued = Object.fromEntries(entries(value.queued).filter(([id, date]) => materials.has(id) && validDay(date)));
  state.queuePractice = Object.fromEntries(entries(value.queuePractice).flatMap(([id, attempt]) =>
    state.queued[id] && validDay(attempt?.day) && ['early', 'assisted', 'attempted'].includes(attempt.outcome)
      ? [[id, { day: attempt.day, outcome: attempt.outcome }]] : []));
  state.days = Object.fromEntries(entries(value.days).filter(([day, result]) => validDay(day) && result
    && whole(result.total, dailyLimit) && whole(result.firstPass, result.total)
    && whole(result.recovered, result.total - result.firstPass)).map(([day, result]) => [day, {
    total: result.total, firstPass: result.firstPass, recovered: result.recovered,
    ...(result.outcomes?.length === result.total && cleanOutcomes(result.outcomes, materials, dailyLimit)
      ? { outcomes: cleanOutcomes(result.outcomes, materials, dailyLimit) } : {}),
    ...(Array.isArray(result.followUps) ? { followUps: [...new Set(result.followUps.filter(id => materials.has(id)))].slice(0, dailyLimit) } : {}),
    ...(validDay(result.finished) ? { finished: result.finished } : {}),
    ...(whole(result.typed, result.total) ? { typed: result.typed } : {}),
    // Earlier totals could not separate an early answer from a hint.
    ...(whole(result.earlyUnaided, result.total - result.firstPass)
      && whole(result.assisted, result.total - result.firstPass) ? { assisted: result.assisted } : {}),
    ...(whole(result.assisted, result.total) && whole(result.checkedWithHelp, result.assisted)
      ? { checkedWithHelp: result.checkedWithHelp } : {}),
    ...(whole(result.earlyUnaided, result.total - result.firstPass) ? { earlyUnaided: result.earlyUnaided } : {}),
    ...(whole(result.dueAtOpen, materials.size) ? { dueAtOpen: result.dueAtOpen } : {}),
    ...(whole(result.selfCompared, result.firstPass) ? { selfCompared: result.selfCompared } : {}),
    ...(whole(result.selfReported, result.firstPass + (result.earlyUnaided || 0)) ? { selfReported: result.selfReported } : {})
  }]));
  const latest = value.diagnosis;
  const diagnosticOutcomes = cleanOutcomes(latest?.outcomes, materials, 12);
  if (validDay(latest?.day) && diagnosticOutcomes) state.diagnosis = { day: latest.day, outcomes: diagnosticOutcomes,
    ...(latest.practice ? { practice: Object.fromEntries(entries(latest.practice).filter(([id, date]) =>
      diagnosticOutcomes.some(row => row.id === id) && validDay(date))) } : {}),
    ...(latest.practiceResults ? { practiceResults: Object.fromEntries(entries(latest.practiceResults).filter(([id, result]) =>
      diagnosticOutcomes.some(row => row.id === id && needsTargetReview(row.first)) && validDay(latest.practice?.[id]) && resultLabels.has(result))) } : {}),
    ...(latest.probeResults ? { probeResults: Object.fromEntries(entries(latest.probeResults).flatMap(([id, row]) =>
      validDay(row?.day) && resultLabels.has(row.result) && modes.has(row.mode)
        && diagnosticOutcomes.some(outcome => outcome.id === id && outcome.mode !== row.mode && needsTargetReview(outcome.first))
        ? [[id, { day: row.day, mode: row.mode, result: row.result,
          ...(validDailyReason(row.reason) ? { reason: row.reason } : {}), ...(row.exposed === true ? { exposed: true } : {}) }]] : [])) } : {}),
    ...(Array.isArray(latest.practiceExposed) ? { practiceExposed: [...new Set(latest.practiceExposed.filter(id =>
      diagnosticOutcomes.some(row => row.id === id) && validDay(latest.practice?.[id])))] } : {}) };
  state.extras = Object.fromEntries(entries(value.extras).filter(([day, result]) => validDay(day) && result
    && whole(result.rounds) && whole(result.total) && whole(result.firstPass, result.total)
    && whole(result.recovered, result.total - result.firstPass)).map(([day, result]) => [day, {
    rounds: result.rounds, total: result.total, firstPass: result.firstPass, recovered: result.recovered
  }]));
  const lessons = new Set([...materials.values()].map(material => material.lessonKey));
  state.activity = Object.fromEntries(entries(value.activity).filter(([day, row]) => validDay(day) && row
    && whole(row.first) && whole(row.retries) && whole(row.delayed, row.first) && whole(row.delayedRemembered, row.delayed))
    .map(([day, row]) => [day, { first: row.first, retries: row.retries,
      ...(whole(row.relatedExposure, row.first + row.retries) ? { relatedExposure: row.relatedExposure } : {}),
      ...(whole(row.earlyAttempts, row.retries) ? { earlyAttempts: row.earlyAttempts } : {}),
      ...(whole(row.retryAttempts, row.retries - (whole(row.earlyAttempts, row.retries) ? row.earlyAttempts : 0))
        ? { retryAttempts: row.retryAttempts } : {}),
      ...(row.rounds ? { rounds: Object.fromEntries(entries(row.rounds).filter(([kind, count]) => roundKinds.includes(kind)
        && whole(count, row.first + row.retries))) } : {}),
      ...(row.remedial ? { remedial: Object.fromEntries(entries(row.remedial).filter(([question, item]) =>
        normaliseQuestionId(question) === question && materials.has(item)).slice(0, 500)) } : {}),
      // Older rows did not distinguish skills, so keep their practice totals
      // and lesson coverage without treating their recall figures as same-mode evidence.
      delayed: Array.isArray(row.evidenceLessons) ? row.delayed : 0,
      delayedRemembered: Array.isArray(row.evidenceLessons) ? row.delayedRemembered : 0,
      ...(Array.isArray(row.evidenceLessons) && whole(row.delayedExact, row.delayedRemembered) ? { delayedExact: row.delayedExact } : {}),
      ...(Array.isArray(row.evidenceLessons) && whole(row.delayedSelf, row.delayedRemembered - (whole(row.delayedExact, row.delayedRemembered) ? row.delayedExact : 0))
        ? { delayedSelf: row.delayedSelf } : {}),
      weekLater: Array.isArray(row.evidenceLessons) && whole(row.weekLater, row.delayed) ? row.weekLater : 0,
      weekRemembered: Array.isArray(row.evidenceLessons) && whole(row.weekRemembered, row.weekLater)
        && row.weekRemembered <= row.delayedRemembered ? row.weekRemembered : 0,
      lessons: Array.isArray(row.lessons) ? [...new Set(row.lessons.filter(lesson => lessons.has(lesson)))].slice(0, lessons.size) : [],
      fresh: whole(row.fresh, row.first) ? row.fresh : 0,
      seenQueued: whole(row.seenQueued, row.first + row.retries) ? row.seenQueued : 0,
      fails: whole(row.fails, row.first) ? row.fails : 0,
      readingIntroductions: whole(row.readingIntroductions, row.first) ? row.readingIntroductions : 0,
      evidenceLessons: Array.isArray(row.evidenceLessons) ? [...new Set(row.evidenceLessons.filter(lesson => lessons.has(lesson)))].slice(0, lessons.size) : [],
      recovered: Array.isArray(row.evidenceLessons) && Array.isArray(row.recovered) ? row.recovered.filter(recovery => materials.has(recovery?.id)
          && modes.has(recovery.mode) && whole(recovery.variant, 500) && whole(recovery.days, 20_000) && recovery.days > 0)
        .slice(0, 100).map(({ id, mode, variant, days, previousDay, method }) => ({ id, mode, variant, days,
          ...(validDay(previousDay) && previousDay < day ? { previousDay } : {}),
          ...(['exact', 'self'].includes(method) ? { method } : {}) })) : []
    }]));
  state.session = normaliseSession(value.session, materials);
  state.parked = normaliseSession(value.parked, materials);
  if (state.parked?.kind === 'queue' || !currentTurn(state.parked)) state.parked = null;
  return state;
}

function normaliseSession(session, materials) {
  const probe = session?.kind === 'focus' && session.diagnosisProbe === true && session.diagnosisRecovery !== true;
  const limit = session?.kind === 'queue' || session?.diagnosisRecovery || probe
    ? dailyQueueBatchLimit : ['extra', 'diagnosis'].includes(session?.kind) ? 12 : dailyLimit;
  if (!session || !validDay(session.day) || !Array.isArray(session.turns)
      || session.turns.length > limit + retryLimit || !whole(session.id)) return null;
  const seen = new Set();
  const retried = new Set();
  const turns = [];
  for (const turn of session.turns) {
    if (!turn || !materials.has(turn.id) || !modes.has(turn.mode)) continue;
    const retry = turn.retry === true;
    if (retry ? !seen.has(turn.id) || retried.has(turn.id) : seen.has(turn.id)) continue;
    (retry ? retried : seen).add(turn.id);
    turns.push({ id: turn.id, retry, mode: turn.mode,
      ...(turn.result === 'remembered' && !requiresRetry(turn) || turn.result === 'again' ? { result: turn.result } : {}),
      ...(reveals.has(turn.reveal) ? { reveal: turn.reveal } : {}),
      ...(validDay(turn.answered) ? { answered: turn.answered } : {}),
      ...(validDay(turn.revealedOn) ? { revealedOn: turn.revealedOn } : {}),
      ...(validDay(turn.exposedOn) ? { exposedOn: turn.exposedOn } : {}),
      ...(validDay(turn.previousExposure) ? { previousExposure: turn.previousExposure } : {}),
      ...(turn.relatedExposure === true ? { relatedExposure: true } : {}),
      ...(reveals.has(turn.reveal) && validDailyReason(turn.reason) ? { reason: turn.reason } : {}),
      ...(validDailyReason(turn.previousReason) ? { previousReason: turn.previousReason } : {}),
      ...(whole(turn.variant, 500) ? { variant: turn.variant } : {}),
      ...(whole(turn.mistake, 500) && (turn.reveal === 'mistake' || turn.reveal === 'missing') ? { mistake: turn.mistake } : {}),
      ...(recastChecked(turn) ? { recast: true } : {}),
      ...(typeof turn.signalKey === 'string' && turn.signalKey.length < 250 && validTimestamp(turn.signalAt)
        ? { signalKey: restoredSignalKey(turn.signalKey), signalAt: turn.signalAt } : {}),
      ...(turn.hinted === true ? { hinted: true } : {}), ...(probe || earlyTurn(turn) ? { early: true } : {}) });
  }
  if (!turns.some(turn => !turn.retry) || turns.filter(turn => !turn.retry).length > limit
      || retried.size > retryLimit) return null;
  const finished = validDay(session.finished) && turns.every(turn => turn.result) ? session.finished : null;
  const kind = ['extra', 'diagnosis', 'focus', 'queue'].includes(session.kind) ? session.kind : 'core';
  const restored = { id: session.id, day: session.day, kind, strategy: dailyStrategies.includes(session.strategy) ? session.strategy : 'balanced', turns, finished,
    ...(kind === 'focus' && session.diagnosisRecovery === true ? { diagnosisRecovery: true } : {}),
    ...(probe ? { diagnosisProbe: true } : {}),
    ...(kind === 'core' && whole(session.dueAtOpen, materials.size) ? { dueAtOpen: session.dueAtOpen } : {}) };
  // If this version of the catalogue removed the unanswered tail, keep the
  // completed practice in the card history and release the old route.
  return !finished && !currentTurn(restored) ? null : restored;
}

export const currentTurn = session => session?.turns.find(turn => !turn.result);
export const resumableSession = state => currentTurn(state.session) ? state.session : currentTurn(state.parked) ? state.parked : null;

export function dailyTurnToken(session, account) {
  const turn = currentTurn(session);
  return turn && Object.freeze({ account, sessionId: session.id, day: session.day, kind: session.kind,
    position: session.turns.indexOf(turn), id: turn.id, retry: turn.retry, mode: turn.mode,
    variant: turn.variant, hinted: turn.hinted, reveal: turn.reveal, revealedOn: turn.revealedOn, mistake: turn.mistake, recast: turn.recast,
    exposedOn: turn.exposedOn, previousExposure: turn.previousExposure, reason: turn.reason, previousReason: turn.previousReason,
    early: earlyTurn(turn), signalKey: turn.signalKey, signalAt: turn.signalAt });
}

export function turnMatches(session, account, expected) {
  const current = dailyTurnToken(session, account);
  return Boolean(expected && current && Object.keys(current).every(key => current[key] === expected[key]));
}

export function dailyCandidates(materials, state, day, cards = {}, corrections = {}) {
  const due = [];
  const fresh = [];
  const weaknesses = [];
  const requested = [];
  const upcoming = [];
  const samples = [];
  const tomorrow = addStudyDays(day, 1);
  const signalsBySource = new Map();
  const queueOrder = new Map(Object.keys(state.queued).map((id, index) => [id, index]));
  const load = reviewLoad(state, day);
  for (const [key, signal] of entries(state.signals)) {
    if (signal.correct || signal.resolvedAt !== undefined) continue;
    const sourceSignals = signalsBySource.get(signal.sourceId) || [];
    sourceSignals.push({ ...signal, key });
    signalsBySource.set(signal.sourceId, sourceSignals);
  }
  for (const material of materials.values()) {
    const { id } = material;
    const card = state.cards[id];
    const legacy = cards[id];
    const explicit = state.flash[id];
    const external = signalsBySource.get(id) || [];
    const records = Object.values(modeRecords(card));
    const tasks = records.map(record => ({
      material, card, record, mode: record.mode, variant: record.variant, dueDay: scheduledSkillDate(record, load), weak: record.weak,
      key: `skill:${id}:${skillKeyFor(material, record.mode, record.variant)}`
    }));
    if (external.length) {
      const mode = material.type === 'grammar' && dailyModes(material).includes('apply') ? 'apply' : chooseMode(material);
      for (const signal of external) tasks.push({
        material, card, record: dailySkill(state, id, mode), mode, dueDay: signal.due, weak: true,
        signal, key: `signal:${signal.key}`
      });
    }
    // A flashcard fault should not be cleared by evidence from a different skill.
    // Bookmark dates alone never reopen an existing attempt.
    if (legacy?.status === 'incorrect' && corrections[id] !== (legacy.lastReviewed || '')
      && (!explicit || corrections[id] !== explicit.stamp) && explicit?.status !== 'correct') {
      const mode = chooseMode(material);
      const record = dailySkill(state, id, mode);
      if (!card || (explicit && (!record || explicit.at > record.last))) tasks.push({
        material, card, record, mode, dueDay: day, weak: true, key: `flash:${id}`
      });
    }
    const known = !card && explicit?.status === 'correct' && legacy?.status === 'correct' && !external.length;
    if (known) tasks.push({ material, mode: chooseMode(material), dueDay: addStudyDays(studyDay(explicit.at), 4), weak: false, key: `flash-known:${id}` });
    weaknesses.push(...tasks.filter(task => task.weak));
    const next = tasks.filter(task => task.dueDay === tomorrow).sort(compareTasks)[0];
    if (next) upcoming.push(next);
    const ready = tasks.filter(task => task.dueDay <= day).sort(compareTasks)[0];
    if (ready) due.push(ready);
    if (!ready && card && !card.weak && !state.queued[id] && material.type === 'vocabulary') {
      const unseen = dailyModes(material).filter(mode => !records.some(record => record.mode === mode));
      if (unseen.length) samples.push({ material, card, unseen });
    }
    if (state.queued[id] && state.queued[id] <= day) {
      const task = ready || tasks.filter(row => row.weak).sort(compareTasks)[0] || { material, card };
      requested.push({ ...task, requestedDay: state.queued[id] });
    } else if (!ready && !card && !known && !tasks.length && !state.queued[id]) fresh.push({ material });
  }
  due.sort((a, b) => a.dueDay.localeCompare(b.dueDay));
  weaknesses.sort((a, b) => a.dueDay.localeCompare(b.dueDay));
  requested.sort((a, b) => a.requestedDay.localeCompare(b.requestedDay)
    || queueOrder.get(a.material.id) - queueOrder.get(b.material.id));
  return { due, fresh, weaknesses, requested, upcoming, samples, spreadRelearning: load.spread };
}

function compareTasks(a, b) {
  return Number(b.weak) - Number(a.weak) || a.dueDay.localeCompare(b.dueDay)
    || Number(Boolean(b.signal)) - Number(Boolean(a.signal));
}

function alternateTurn(material, mode, variant) {
  const variants = dailyVariantCount(material, mode);
  return { id: material.id, mode, retry: false, ...(variants > 1 && variant ? { variant: variant % variants } : {}) };
}

function retest({ material, card, record, mode, signal }) {
  const selected = mode || chooseMode(material, card?.mode);
  const variant = preciseCounter(material, selected) && record?.mode === selected
    ? record.variant || 0 : signal?.variant ?? ((record?.variant || 0) + 1);
  const turn = alternateTurn(material, selected, variant);
  if (record?.mode === selected && record.weak && validDailyReason(record.reason)) turn.previousReason = record.reason;
  return signal ? { ...turn, signalKey: signal.key, signalAt: signal.at } : turn;
}

export function weakTaskAvailable(state, task, day, guided = false) {
  if ((task.dueDay > day && (!guided || (task.record?.lapses || 0) < 4)) || state.parked) return false;
  const active = resumableSession(state);
  return !active || (['core', 'extra'].includes(active.kind)
    && !active.turns.some(turn => !turn.result && turn.id === task.material.id && turn.mode === task.mode
      && (!preciseCounter(task.material, task.mode) || (turn.variant || 0) === (task.variant || 0))));
}

export function planWeakTask(candidate, state, day, key, guided = false) {
  const task = candidate.weaknesses.find(row => row.key === key);
  if (!task || !weakTaskAvailable(state, task, day, guided)) return [];
  const turn = retest(task);
  return [task.dueDay > day ? { ...turn, early: true } : turn];
}

export function planDueTask(candidate, state, day, key) {
  const task = candidate.due.find(row => row.key === key);
  return task && weakTaskAvailable(state, task, day) ? [retest(task)] : [];
}

export const orderedDailyQueue = state => Object.entries(state.queued).sort(([, a], [, b]) => a.localeCompare(b));
export const unpractisedDailyQueue = (state, day) => orderedDailyQueue(state)
  .filter(([id]) => state.queuePractice[id]?.day !== day);

export function planQueuedTask(materials, candidate, state, day, id, protectedSession) {
  const material = materials.get(id);
  const requested = state.queued[id];
  if (!material || !requested) return [];
  const weakness = candidate.weaknesses.find(row => row.material.id === id);
  const task = candidate.due.find(row => row.material.id === id) || weakness || { material, card: state.cards[id] };
  const turn = retest(task);
  if (protectedSession?.turns.some(pending => !pending.result && pending.id === id
    && pending.mode === turn.mode && (pending.variant || 0) === (turn.variant || 0))) return [];
  const nextSkillDate = scheduledSkillDate(dailySkill(state, id, turn.mode, turn.variant), reviewLoad(state, day));
  const early = requested > day || task.dueDay > day || nextSkillDate > day;
  return [early ? { ...turn, early: true } : turn];
}

export function planQueuedBatch(materials, candidate, state, day, protectedSession) {
  const turns = [];
  for (const [id] of unpractisedDailyQueue(state, day)) {
    turns.push(...planQueuedTask(materials, candidate, state, day, id, protectedSession));
    if (turns.length === dailyQueueBatchLimit) break;
  }
  return turns;
}

export function showDailyRecoveryPrompt(state, candidate, day) {
  if (!reviewBreadth(state.strategy) || candidate.due.length < dailyBacklogLimit
    || candidate.due.filter(row => row.weak).length < 6) return false;
  const recent = addStudyDays(day, -6);
  return entries(state.days).filter(([date, result]) => date >= recent && date < day
    && result.dueAtOpen >= dailyBacklogLimit).length >= 3;
}

export function planDaily({ materials, state, day, cards, corrections, recentYear, candidates }) {
  const active = resumableSession(state);
  if (active) return active.turns.filter(turn => !turn.retry);
  if (state.days[day]) return [];
  const { due, fresh, requested, samples = [], spreadRelearning } = candidates || dailyCandidates(materials, state, day, cards, corrections);
  const highBacklog = due.length >= dailyBacklogLimit;
  const allWeak = due.length > 0 && due.every(row => row.weak);
  const broad = reviewBreadth(state.strategy);
  const intermediate = state.strategy === 'intermediate';
  const week = weeklyDailyActivity(state, day);
  // Keep up to two first encounters per week even when the due list is full.
  // A heavy round spends at most one slot here and keeps five for review.
  const reservedDiscovery = broad && (fresh.length > 0 || requested.length > 0) && week.fresh + week.seenQueued < 2 ? 1 : 0;
  const newLimit = highBacklog ? reservedDiscovery : broad ? (due.length < 10 ? 3 : 2)
    : allWeak || due.length < dailyLimit - 1 ? 2 : 1;
  const requestedFirst = newLimit > 0 ? requested[0] : null;
  const reviews = requestedFirst ? due.filter(row => row.material.id !== requestedFirst.material.id) : due;
  const revisitCount = Math.min(reviews.length, Math.max(dailyLimit - fresh.length - Number(Boolean(requestedFirst)), dailyLimit - newLimit));
  const dueWeaknesses = reviews.filter(row => row.weak);
  // Keep a slot for an isolated stubborn skill without displacing more than
  // one of the ordinary due choices. In widespread overload, use due order.
  const prioritySkill = !spreadRelearning && dueWeaknesses.find(row => row.record?.lapses >= 4);
  const priority = (prioritySkill ? [prioritySkill, ...dueWeaknesses.filter(row => row !== prioritySkill)] : dueWeaknesses)
    .slice(0, Math.min(revisitCount, 3));
  const selected = [...priority, ...reviews.filter(row => !priority.includes(row)).slice(0, revisitCount - priority.length)];
  const revisits = selected.map(row => retest(row));
  const seenYears = revisits.map(turn => materials.get(turn.id).year);
  const seenTypes = revisits.map(turn => materials.get(turn.id).type);
  const seenLessons = new Set(revisits.map(turn => materials.get(turn.id).lessonKey));
  const recentLessons = week.lessons;
  const testedLessons = broad ? new Set(Object.values(state.activity).flatMap(row => row.lessons)) : recentLessons;
  const sequence = Object.keys(state.days).length;
  const freshMixedStart = sequence === 0 && !Object.keys(state.cards).length && !due.length && !requested.length && !intermediate;
  const rotation = Math.floor(Date.parse(`${day}T00:00:00Z`) / dayMillis);
  const years = [1, 2, 3, 4];
  const offset = sequence ? rotation % years.length : 0;
  const cycle = [...years.slice(offset), ...years.slice(0, offset)];
  if (recentYear && sequence % 3 === 0) {
    cycle.splice(cycle.indexOf(recentYear), 1);
    cycle.unshift(recentYear);
  }
  const additions = [];
  const vocabularyModes = new Map();
  for (const id of Object.keys(state.cards)) {
    const material = materials.get(id);
    if (material?.type !== 'vocabulary') continue;
    const signature = dailyModes(material).join(':');
    vocabularyModes.set(signature, (vocabularyModes.get(signature) || 0) + 1);
  }
  if (requestedFirst && revisits.length < dailyLimit) {
    const { material, weak, dueDay } = requestedFirst;
    const turn = retest(requestedFirst);
    additions.push(weak && dueDay > day ? { ...turn, early: true } : turn);
    seenYears.push(material.year);
    seenTypes.push(material.type);
    seenLessons.add(material.lessonKey);
  }
  // An unfamiliar direction belongs in its own slot, never on a due item.
  // Leave room for a first encounter and for every due item in a light round.
  if (broad && due.length + additions.length < dailyLimit - 1 && !reservedDiscovery
    && (rotation % 3 === 0 || week.readingIntroductions === 0)) {
    const preferred = week.readingIntroductions < 2 ? 'reading' : 'meaning';
    const ordered = [...samples].sort((a, b) => Number(b.unseen.includes(preferred)) - Number(a.unseen.includes(preferred))
      || a.card.last - b.card.last);
    const sample = ordered[0];
    if (sample) {
      const { material, unseen } = sample;
      const mode = unseen.includes(preferred) ? preferred : unseen[0];
      additions.push(alternateTurn(material, mode, rotation));
      seenYears.push(material.year);
      seenTypes.push(material.type);
      seenLessons.add(material.lessonKey);
    }
  }
  while (additions.length + revisits.length < dailyLimit && fresh.length) {
    const foundationSlot = (rotation + additions.length) % 3 === 0;
    const focused = intermediate ? fresh.filter(row => foundationSlot ? row.material.book !== '中級 I' : intermediateProduction(row)) : [];
    const eligibleFresh = focused.length ? focused : fresh;
    const unseen = broad ? eligibleFresh.filter(row => !testedLessons.has(row.material.lessonKey) && !seenLessons.has(row.material.lessonKey)) : [];
    const available = unseen.length ? unseen : eligibleFresh;
    const year = [...cycle].sort((a, b) => seenYears.filter(value => value === a).length
      - seenYears.filter(value => value === b).length).find(value => available.some(row => row.material.year === value));
    const rows = available.filter(row => row.material.year === year);
    const preferredType = seenTypes.filter(type => type === 'grammar').length <= seenTypes.filter(type => type === 'vocabulary').length
      ? 'grammar' : 'vocabulary';
    const otherLessons = rows.filter(row => !seenLessons.has(row.material.lessonKey));
    const spread = otherLessons.length ? otherLessons : rows;
    const uncovered = spread.filter(row => !recentLessons.has(row.material.lessonKey));
    const eligible = uncovered.length ? uncovered : spread;
    const preferred = eligible.filter(row => row.material.type === preferredType);
    const candidates = preferred.length ? preferred : eligible;
    const featured = sequence === 0 ? candidates.find(row => row.material.featured) : null;
    const firstYearFourApplication = freshMixedStart && year === 4 && !seenYears.includes(4)
      && (rows.find(({ material }) => material.id === 'y4-l5-g004') || rows.find(({ material }) => dailyModes(material).includes('apply')));
    const picked = firstYearFourApplication || featured || candidates[(rotation + year * 31 + additions.length * 17) % candidates.length];
    const { material } = picked;
    let mode = chooseMode(material, null, additions.length % 3 === 1 ? 'meaning' : undefined);
    if (firstYearFourApplication) {
      mode = 'apply';
    } else if (intermediate && intermediateProduction(picked)) {
      mode = material.type === 'grammar' ? 'apply' : 'produce';
    } else if (sequence > 0 && material.type === 'vocabulary') {
      const options = dailyModes(material);
      const signature = options.join(':');
      const position = vocabularyModes.get(signature) || 0;
      const balancedModes = options.length === 3 ? ['reading', 'produce', 'reading', 'meaning'] : options;
      mode = balancedModes[position % balancedModes.length];
      vocabularyModes.set(signature, position + 1);
    }
    additions.push(alternateTurn(material, mode, firstYearFourApplication && material.id === 'y4-l5-g004' ? 0 : rotation + additions.length));
    seenYears.push(year);
    seenTypes.push(material.type);
    seenLessons.add(material.lessonKey);
    fresh.splice(fresh.indexOf(picked), 1);
  }

  // Interleave practice already due with new material instead of putting all
  // difficult items up front.
  return [...Array(Math.max(revisits.length, additions.length)).keys()]
    .flatMap(index => [revisits[index], additions[index]].filter(Boolean));
}

export function planExtra(candidate, mode, year, rotation, limit = extraLimit) {
  const size = extraSizes.has(limit) ? limit : extraLimit;
  const due = candidate.due.filter(row => !year || row.material.year === year);
  if (mode === 'due') {
    const priority = due.filter(row => row.weak).slice(0, 2);
    return [...priority, ...due.filter(row => !priority.includes(row))].slice(0, size).map(row => retest(row));
  }
  const newLimit = Math.min(size, dailyBacklogLimit - candidate.due.length);
  if (newLimit <= 0) return [];
  const filtered = [...candidate.requested.filter(row => !row.card && !row.weak), ...candidate.fresh]
    .filter(row => !year || row.material.year === year);
  if (!filtered.length) return [];
  const pick = type => {
    const rows = filtered.filter(({ material }) => material.type === type);
    const start = rotation % Math.max(1, rows.length);
    return [...rows.slice(start), ...rows.slice(0, start)];
  };
  const grammar = pick('grammar');
  const vocabulary = pick('vocabulary');
  return Array.from({ length: newLimit }, (_, index) => [vocabulary[index], grammar[index]]).flat()
    .filter(Boolean).slice(0, newLimit).map(row => retest(row));
}

export function planDiagnosis({ materials, state, day, cards, corrections }, year, focus, size = 4) {
  const candidates = dailyCandidates(materials, state, day, cards, corrections);
  const reserved = new Set(resumableSession(state)?.turns.map(turn => turn.id));
  const surfaced = new Set([...candidates.due, ...candidates.fresh].map(({ material }) => material.id));
  const rotation = Math.floor(Date.parse(`${day}T00:00:00Z`) / dayMillis);
  const skill = modes.has(focus) ? focus : null;
  const limit = diagnosisSizes.has(size) ? size : 4;
  const tested = new Set(Object.entries(state.cards).flatMap(([id, card]) =>
    !skill || Object.values(modeRecords(card)).some(record => record.mode === skill) ? [materials.get(id)?.lessonKey] : []));
  const eligible = [...materials.values()].filter(material => (!year || material.year === year) && !reserved.has(material.id)
    && (!focus || focus === material.type || skill && dailyModes(material).includes(skill)));
  const used = new Set();
  const turns = [];
  while (turns.length < limit && eligible.length && used.size < eligible.length) {
    const yearCount = y => turns.filter(turn => materials.get(turn.id).year === y).length;
    const varied = eligible.filter(material => !used.has(material.lessonKey));
    const ordered = varied.sort((a, b) => yearCount(a.year) - yearCount(b.year)
      || Number(tested.has(a.lessonKey)) - Number(tested.has(b.lessonKey)) || Number(!surfaced.has(a.id)) - Number(!surfaced.has(b.id)));
    const first = ordered[0];
    if (!first) break;
    const comparable = ordered.filter(material => yearCount(material.year) === yearCount(first.year)
      && tested.has(material.lessonKey) === tested.has(first.lessonKey)
      && surfaced.has(material.id) === surfaced.has(first.id));
    const preferred = comparable.filter(material => material.type === (turns.length % 2 ? 'grammar' : 'vocabulary'));
    const choices = preferred.length ? preferred : comparable;
    const material = choices[(rotation + turns.length * 13) % choices.length];
    used.add(material.lessonKey);
    const mode = skill || chooseMode(material);
    const counterWeakness = preciseCounter(material, mode) && candidates.weaknesses.find(row => row.material.id === material.id
      && row.mode === mode && row.dueDay <= day);
    turns.push(counterWeakness ? retest(counterWeakness) : alternateTurn(material, mode, rotation));
  }
  return turns;
}

export function planDiagnosisRecovery(materials, state, day) {
  const session = state.session;
  if (session?.diagnosisRecovery && currentTurn(session)) return session.turns.filter(turn => !turn.result);
  const active = resumableSession(state);
  if (active && !['core', 'extra'].includes(active.kind)) return [];
  if (!state.diagnosis || state.diagnosis.day > day) return [];
  const load = reviewLoad(state, day);
  return state.diagnosis.outcomes.flatMap(({ id, mode, variant, first }) => {
    const material = materials.get(id);
    const record = dailySkill(state, id, mode, variant);
    if (!material || !needsTargetReview(first) || !record?.weak || state.diagnosis.practice?.[id] === day) return [];
    const due = scheduledSkillDate(record, load);
    const turn = retest({ material, mode, record });
    const parkedSameSkill = active?.turns.some(pending => !pending.result && pending.id === id && pending.mode === mode
      && skillKeyFor(material, mode, pending.variant) === skillKeyFor(material, mode, variant));
    return [parkedSameSkill || record.lastDay >= day || due > day ? { ...turn, early: true } : turn];
  }).slice(0, 4);
}

export function planDiagnosisProbe(materials, state, day) {
  const session = state.session;
  if (session?.diagnosisProbe && currentTurn(session)) return session.turns.filter(turn => !turn.result);
  const active = resumableSession(state);
  if (active && !['core', 'extra'].includes(active.kind)) return [];
  if (!state.diagnosis || state.diagnosis.day > day) return [];
  return state.diagnosis.outcomes.flatMap(({ id, mode, variant, first }) => {
    const material = materials.get(id);
    if (material?.type !== 'vocabulary' || !needsTargetReview(first) || !dailySkill(state, id, mode, variant)?.weak) return [];
    const available = dailyModes(material);
    const alternate = (mode === 'reading' ? ['meaning', 'produce'] : ['reading', 'meaning', 'produce'])
      .find(option => option !== mode && available.includes(option));
    if (!alternate) return [];
    const turn = alternateTurn(material, alternate, 0);
    if (state.exposure?.[id]?.[skillKeyFor(material, alternate, turn.variant)] === day) return [];
    return [{ ...turn, early: true }];
  }).slice(0, 4);
}

export function noteDailyFlash(state, id, status, stamp, at = Date.now()) {
  if (['correct', 'incorrect'].includes(status)) state.flash[id] = { stamp, at, status };
}

export function signalVariant(material, hint, reviewExample) {
  const count = dailyVariantCount(material, 'apply');
  if (count < 2) return;
  const comparable = value => normalizeTyped(value).replace(/[【】「」]/gu, '');
  const variants = Array.from({ length: count }, (_, index) => comparable(dailyPrompt(material, 'apply', index).example?.ja || ''));
  const preferred = reviewExample ? variants.indexOf(comparable(reviewExample)) : -1;
  if (preferred !== -1) return preferred;
  if (typeof hint !== 'string' || !hint.trim()) return;
  const given = comparable(hint);
  const fragments = given.split(/(?:＿+|_+|〔〕|（　）)/u).filter(fragment => fragment.length > 1);
  const duplicate = variants.findIndex(example => example && (given.includes(example)
    || fragments.length >= 2 && fragments.every(fragment => example.includes(fragment))));
  return duplicate < 0 ? undefined : (duplicate + 1) % count;
}

export function noteDailySignal(state, id, { at, correct, origin, variant, questionId, trailId }) {
  if (!validTimestamp(at) || typeof correct !== 'boolean' || !['trail', 'remedial'].includes(origin)) return false;
  const question = normaliseQuestionId(questionId);
  const trail = origin === 'trail' ? normaliseQuestionId(trailId) : undefined;
  const key = signalKey(origin, id, question, trail);
  const previous = state.signals[key];
  if (previous && (previous.at > at || previous.at === at && previous.correct === correct)) return false;
  const day = studyDay(at);
  if (trail && correct && previous?.correct === false && studyDay(previous.at) >= day) return false;
  state.signals[key] = { sourceId: id, questionId: question, at, correct, origin, due: addStudyDays(day, 1),
    ...(trail ? { trailId: trail } : {}),
    ...(whole(variant, 500) ? { variant } : {}) };
}

export function changeDailyQueue(state, id, day, queued) {
  if (queued) state.queued[id] ??= addStudyDays(day, 1);
  else {
    delete state.queued[id];
    delete state.queuePractice[id];
  }
}

function retryVariant(turn, material) {
  const mode = turn.mode;
  const repeatGap = mode === 'gap' && material.alternateGap;
  const variant = (turn.variant || 0) + Number(!repeatGap && !preciseCounter(material, mode));
  const retry = { ...alternateTurn(material, mode, variant), retry: true };
  if (validDailyReason(turn.reason)) retry.previousReason = turn.reason;
  return retry;
}

export function recordDailyExposure(state, turn, material, day) {
  const key = skillKeyFor(material, turn.mode, turn.variant);
  const dates = state.exposure[turn.id] ||= {};
  if (!turn.result && turn.revealedOn === day && relatedDailyExposure(state, turn, material, day)) turn.relatedExposure = true;
  if (!turn.exposedOn) {
    const formal = modeRecords(state.cards[turn.id])[key]?.lastDay;
    const latest = dates[key];
    const prior = latest && (!formal || latest > formal) ? latest : formal;
    if (prior) turn.previousExposure = prior;
    turn.exposedOn = day;
  }
  if (!dates[key] || dates[key] < day) dates[key] = day;
}

export function noteCueExposure(state, day, id, turn) {
  const key = turn ? `${turn.mode}:${turn.variant ?? 0}` : 'source';
  const recent = state.cueExposure ||= {};
  if (recent[day]?.[id]?.includes(key)) return false;
  const sources = recent[day] ||= {};
  if (!sources[id] && Object.keys(sources).length >= 500) return false;
  const kinds = sources[id] ||= [];
  if (kinds.length >= 30) return false;
  kinds.push(key);
  for (const old of Object.keys(recent).sort().reverse().slice(2)) delete recent[old];
}

export function relatedDailyExposure(state, turn, material, day) {
  if (!material) return false;
  const cues = state.cueExposure?.[day]?.[turn.id] || [];
  if (cues.includes('source')) return true;
  const key = skillKeyFor(material, turn.mode, turn.variant);
  if (entries(state.exposure[turn.id]).some(([seen, date]) => seen !== key && date === day
    && !(preciseCounter(material, turn.mode) && seen.startsWith('reading:')))) return true;
  if (!cues.length) return false;
  const prompt = dailyPrompt(material, turn.mode, turn.variant);
  const answers = (prompt.answers || [prompt.answer]).map(normalizeCue).filter(Boolean);
  return cues.some(cue => {
    const [mode, variant] = cue.split(':');
    if (mode === turn.mode) return false;
    const prior = dailyPrompt(material, mode, Number(variant));
    return answers.some(answer => normalizeCue(prior.cue).includes(answer) || normalizeCue(prior.context).includes(answer));
  });
}

function logActivity(state, turn, prior, material, recovered, card, queued) {
  const day = turn.answered;
  const row = state.activity[day] || { first: 0, retries: 0, delayed: 0, delayedRemembered: 0,
    weekLater: 0, weekRemembered: 0, fresh: 0, seenQueued: 0, fails: 0, readingIntroductions: 0, lessons: [], evidenceLessons: [], recovered: [] };
  if (!turn.retry && card && queued) row.seenQueued = (row.seenQueued || 0) + 1;
  if (!turn.retry) {
    const kind = state.session?.diagnosisProbe ? 'probe' : state.session?.kind || 'core';
    const rounds = row.rounds ||= {};
    rounds[kind] = (rounds[kind] || 0) + 1;
  }
  if (turn.relatedExposure) row.relatedExposure = (row.relatedExposure || 0) + 1;
  if (turn.retry || earlyTurn(turn)) {
    row.retries++;
    const kind = earlyTurn(turn) ? 'earlyAttempts' : 'retryAttempts';
    row[kind] = (row[kind] || 0) + 1;
  }
  else {
    row.first++;
    if (!card) row.fresh = (row.fresh || 0) + 1;
    if (turn.result === 'again' || turn.hinted) row.fails = (row.fails || 0) + 1;
    if (turn.mode === 'reading' && !Object.values(modeRecords(card)).some(record => record.mode === 'reading')) {
      row.readingIntroductions = (row.readingIntroductions || 0) + 1;
    }
    const previousExposure = turn.previousExposure || prior?.lastDay;
    if (!turn.hinted && !turn.relatedExposure && prior?.lastDay && previousExposure < day) {
      row.delayed++;
      const remembered = turn.result === 'remembered';
      if (remembered) {
        row.delayedRemembered++;
        const verification = turn.reveal === 'match' ? 'delayedExact' : 'delayedSelf';
        row[verification] = (row[verification] || 0) + 1;
        if (material?.lessonKey && !row.evidenceLessons.includes(material.lessonKey)) row.evidenceLessons.push(material.lessonKey);
      }
      const days = (Date.parse(day) - Date.parse(previousExposure)) / dayMillis;
      if (days >= 7) {
        row.weekLater++;
        if (remembered) row.weekRemembered++;
      }
      if (recovered && !row.recovered.some(recovery => recovery.id === turn.id && recovery.mode === turn.mode
        && (!preciseCounter(material, turn.mode) || recovery.variant === (turn.variant || 0)))) {
        row.recovered.push({ id: turn.id, mode: turn.mode, variant: turn.variant || 0, days,
          previousDay: prior.lastDay, method: turn.reveal === 'match' ? 'exact' : 'self' });
      }
    }
  }
  if (material?.lessonKey && !row.lessons.includes(material.lessonKey)) row.lessons.push(material.lessonKey);
  state.activity[day] = row;
}

export function noteRemedialAttempt(state, date, question, source) {
  const id = normaliseQuestionId(question);
  if (id !== question || Object.hasOwn(state.activity[date]?.remedial || {}, id)) return false;
  const row = state.activity[date] ||= { first: 0, retries: 0, delayed: 0, delayedRemembered: 0,
    lessons: [], evidenceLessons: [], recovered: [] };
  const remedial = row.remedial ||= {};
  if (Object.keys(remedial).length >= 500 || id === 'constructor') return false;
  remedial[id] = source;
}

function reviewLoad(state, when) {
  const recent = weeklyDailyActivity(state, when);
  let chronic = 0;
  let ready = 0;
  for (const card of Object.values(state.cards)) {
    const skills = Object.values(modeRecords(card));
    if (skills.some(skill => skill.weak && skill.lapses >= 4)) chronic++;
    if (skills.some(skill => skill.due <= when)) ready++;
  }
  return {
    pressure: ready >= 2 * dailyBacklogLimit ? 2 : Number(ready >= dailyBacklogLimit),
    spread: recent.firstAttempts < 12 ? chronic >= 2 * dailyBacklogLimit
      : chronic >= dailyBacklogLimit && recent.fails * 2 >= recent.firstAttempts
  };
}

function scheduledSkillDate(record, load) {
  if (!record?.weak || !record.lastDay || load.spread) return record?.due;
  const supportWindow = addStudyDays(record.lastDay, 7);
  return record.due < supportWindow ? record.due : supportWindow;
}

export function gradeDaily(state, result, day, now = Date.now(), material) {
  const session = state.session;
  const turn = currentTurn(session);
  if (!turn?.reveal || !['remembered', 'again'].includes(result) || requiresRetry(turn) && result === 'remembered') return false;
  turn.result = result;
  turn.answered = turn.revealedOn || day;
  // Reference links opened during feedback can affect the next attempt, but
  // should not reclassify an answer already submitted before opening them.
  if ((!turn.revealedOn || !turn.exposedOn) && relatedDailyExposure(state, turn, material, turn.answered)) turn.relatedExposure = true;
  recordDailyExposure(state, turn, material, turn.answered);
  const card = state.cards[turn.id];
  const key = skillKeyFor(material, turn.mode, turn.variant);
  const previous = modeRecords(card)[key];
  const early = earlyTurn(turn);
  const unaided = result === 'remembered' && !turn.hinted && !early;
  const load = reviewLoad(state, turn.answered);
  const dueDate = scheduledSkillDate(previous, load);
  const onTime = dueDate <= turn.answered && (!previous.lastDay || previous.lastDay < turn.answered);
  const staysWeak = unaided && previous?.weak && !onTime;
  const weak = !unaided || Boolean(staysWeak);
  const queued = !session.diagnosisProbe && Boolean(state.queued[turn.id] && (session.kind === 'queue' || state.queued[turn.id] <= turn.answered));
  logActivity(state, turn, previous, material, Boolean(previous?.weak && !weak), card, queued);
  if (session.diagnosisRecovery && state.diagnosis) {
    (state.diagnosis.practice ||= {})[turn.id] = turn.answered;
    (state.diagnosis.practiceResults ||= {})[turn.id] = outcomeFor(turn);
    const exposed = (state.diagnosis.practiceExposed || []).filter(id => id !== turn.id);
    if (turn.relatedExposure) exposed.push(turn.id);
    if (exposed.length || state.diagnosis.practiceExposed) state.diagnosis.practiceExposed = exposed;
  }
  if (session.diagnosisProbe && state.diagnosis) {
    (state.diagnosis.probeResults ||= {})[turn.id] = { day: turn.answered, mode: turn.mode, result: outcomeFor(turn),
      ...(result === 'again' && validDailyReason(turn.reason) ? { reason: turn.reason } : {}),
      ...(turn.relatedExposure ? { exposed: true } : {}) };
  }

  if (!turn.retry && queued) {
    if (unaided && !staysWeak) changeDailyQueue(state, turn.id, turn.answered, false);
    else {
      if (!early) state.queued[turn.id] = addStudyDays(turn.answered, 1);
      const outcome = result === 'remembered' && (turn.hinted || early)
        ? (turn.hinted ? 'assisted' : 'early') : 'attempted';
      state.queuePractice[turn.id] = { day: turn.answered, outcome };
    }
  }
  if (!early && (!turn.retry || previous && turn.answered > (previous.lastDay || session.day))) {
    const lapses = !weak ? 0 : staysWeak ? previous.lapses || 1 : Math.min((previous?.lapses || 0) + 1, 20);
    const advance = turn.reveal === 'match' && !previous ? 2 : 1;
    const streak = weak ? 0 : Math.min((previous?.streak || 0) + advance, intervals.length);
    const spaced = reviewBreadth(session.strategy);
    const relearning = spaced ? breadthIntervals : relearningIntervals;
    const recall = spaced ? breadthRecallIntervals : intervals;
    // Give the oldest work room to move. A new skill still gets its normal
    // reinforcement, while a previously attempted skill can wait longer.
    const pressure = spaced && previous ? load.pressure : 0;
    const scheduled = relearning[Math.min(lapses + pressure, relearning.length) - 1];
    const interval = weak ? (load.spread ? scheduled : Math.min(scheduled, 7))
      : recall[streak - 1] + pressure * Math.max(1, Math.floor(recall[streak - 1] / 3));
    const lastUnaided = unaided ? turn.answered : previous?.lastUnaided;
    const reason = result === 'again' && validDailyReason(turn.reason) ? turn.reason : staysWeak ? previous.reason : undefined;
    const record = {
      weak, streak, lapses, mode: turn.mode, variant: turn.variant || 0, last: now, lastDay: turn.answered,
      ...(lastUnaided ? { lastUnaided } : {}),
      ...(reason ? { reason } : {}),
      ...(weak && (result === 'again' || previous?.missed) ? { missed: true } : {}),
      due: staysWeak ? dueDate : addStudyDays(turn.answered, interval)
    };
    state.cards[turn.id] = aggregateCard(record, { ...modeRecords(card), [key]: record });
    const signal = state.signals[turn.signalKey];
    if (signal && signal.at === turn.signalAt && signal.sourceId === turn.id && signal.due <= turn.answered
      && !signal.correct && signal.resolvedAt === undefined) {
      if (!unaided) signal.due = record.due;
      else signal.resolvedAt = now;
    }
    const remaining = session.turns.filter(entry => !entry.retry && !entry.result).length;
    if (!turn.retry && !session.diagnosisRecovery && !['diagnosis', 'queue'].includes(session.kind) && !unaided && remaining >= 2
      && session.turns.filter(entry => entry.retry).length < retryLimit) {
      session.turns.push(material ? retryVariant(turn, material) : { id: turn.id, mode: turn.mode, retry: true });
    }
  } else if (!early && turn.retry && turn.mode === 'gap' && material?.alternateGap && previous?.lastDay === turn.answered) {
    // Retain the first attempt's result and day while rotating away from the cue seen on retry.
    const variant = turn.variant || 0;
    state.cards[turn.id] = { ...card, ...(card.mode === 'gap' ? { variant } : {}),
      skills: { ...modeRecords(card), [key]: { ...previous, variant } } };
  }
  if (currentTurn(session)) return;
  session.finished = day;
  const summary = dailySummary(session);
  const creditDay = session.day;
  if (session.kind === 'extra') {
    const totals = state.extras[creditDay] || { rounds: 0, total: 0, firstPass: 0, recovered: 0 };
    state.extras[creditDay] = {
      rounds: totals.rounds + 1, total: totals.total + summary.total,
      firstPass: totals.firstPass + summary.firstPass, recovered: totals.recovered + summary.recovered
    };
  } else if (session.kind === 'diagnosis') {
    state.diagnosis = { day, outcomes: dailyOutcomes(session) };
  } else if (!['focus', 'queue'].includes(session.kind)) {
    state.days[creditDay] = { ...summary, earlyUnaided: summary.earlyUnaided || 0, finished: day,
      outcomes: dailyOutcomes(session),
      followUps: followUpTurns(session).map(entry => entry.id),
      ...(session.dueAtOpen !== undefined ? { dueAtOpen: session.dueAtOpen } : {}) };
  }
}

export const followUpTurns = session => session.turns.filter(turn => !turn.retry && (turn.result === 'again' || turn.hinted || earlyTurn(turn)));

function outcomeFor(turn) {
  if (turn.result === 'again' && turn.reveal === 'alternative' && !recastChecked(turn)) return 'meaningOnly';
  if (turn.result !== 'remembered') return 'miss';
  if (recastChecked(turn)) return 'recast';
  const checked = turn.reveal === 'match';
  return turn.hinted ? (checked ? 'helpedExact' : 'helpedSelf') : checked ? 'exact' : 'self';
}

export function dailyOutcomes(session) {
  const retries = new Map(session.turns.filter(turn => turn.retry && turn.result).map(turn => [turn.id, turn]));
  return session.turns.filter(turn => !turn.retry).map(turn => ({ id: turn.id, mode: turn.mode, first: outcomeFor(turn),
    ...(turn.result === 'again' && validDailyReason(turn.reason) ? { reason: turn.reason } : {}),
    ...(validDailyReason(turn.previousReason) ? { previousReason: turn.previousReason } : {}),
    ...(turn.variant !== undefined ? { variant: turn.variant } : {}), ...(earlyTurn(turn) ? { early: true } : {}),
    ...(turn.relatedExposure ? { relatedExposure: true } : {}),
    ...(retries.has(turn.id) ? { retry: outcomeFor(retries.get(turn.id)) } : {}),
    ...(retries.get(turn.id)?.relatedExposure ? { retryExposed: true } : {}),
    ...(retries.get(turn.id)?.result === 'again' && validDailyReason(retries.get(turn.id).reason) ? { retryReason: retries.get(turn.id).reason } : {}) }));
}

export function dailySummary(session) {
  const original = session.turns.filter(turn => !turn.retry);
  const independent = original.filter(turn => turn.result === 'remembered' && !turn.hinted);
  const firstPass = independent.filter(turn => !earlyTurn(turn));
  const typed = independent.filter(turn => turn.reveal === 'match').length;
  const selfReported = independent.length - typed;
  const selfCompared = firstPass.filter(turn => turn.reveal === 'compare' || turn.reveal === 'self').length;
  const assisted = original.filter(turn => turn.result === 'remembered' && turn.hinted);
  const checkedWithHelp = assisted.filter(turn => turn.reveal === 'match' || recastChecked(turn)).length;
  const earlyUnaided = independent.length - firstPass.length;
  return {
    total: original.length,
    firstPass: firstPass.length,
    recovered: session.turns.filter(turn => turn.retry && turn.result === 'remembered' && !turn.hinted && !earlyTurn(turn)).length,
    ...(typed ? { typed } : {}), ...(selfCompared ? { selfCompared } : {}), ...(assisted.length ? { assisted: assisted.length } : {}),
    ...(selfReported ? { selfReported } : {}), ...(assisted.length ? { checkedWithHelp } : {}),
    ...(earlyUnaided ? { earlyUnaided } : {})
  };
}

export function weeklyDailyActivity(state, day) {
  const start = addStudyDays(day, -6);
  const dated = entries(state.activity).filter(([date]) => date >= start && date <= day).sort(([a], [b]) => b.localeCompare(a));
  const rows = dated.map(([, row]) => row);
  return {
    lessons: new Set(rows.flatMap(row => row.lessons)),
    evidenceLessons: new Set(rows.flatMap(row => row.evidenceLessons || [])),
    fresh: rows.reduce((total, row) => total + (row.fresh || 0), 0),
    seenQueued: rows.reduce((total, row) => total + (row.seenQueued || 0), 0),
    firstAttempts: rows.reduce((total, row) => total + row.first, 0),
    fails: rows.reduce((total, row) => total + (row.fails || 0), 0),
    readingIntroductions: rows.reduce((total, row) => total + (row.readingIntroductions || 0), 0),
    delayed: rows.reduce((total, row) => total + row.delayed, 0),
    delayedRemembered: rows.reduce((total, row) => total + row.delayedRemembered, 0),
    relatedExposure: rows.reduce((total, row) => total + (row.relatedExposure || 0), 0),
    delayedExact: rows.reduce((total, row) => total + (row.delayedExact || 0), 0),
    delayedSelf: rows.reduce((total, row) => total + (row.delayedSelf || 0), 0),
    weekLater: rows.reduce((total, row) => total + row.weekLater, 0),
    weekRemembered: rows.reduce((total, row) => total + row.weekRemembered, 0),
    recovered: dated.flatMap(([date, row]) => row.recovered.map(recovery => ({ ...recovery, date })))
  };
}

export function dailyStreak(state, day) {
  const practised = date => Boolean(state.activity[date]?.first || state.activity[date]?.retries
    || state.days[date] && !state.days[date].finished);
  let cursor = practised(day) ? day : addStudyDays(day, -1);
  let count = 0;
  while (practised(cursor)) {
    cursor = addStudyDays(cursor, -1);
    count++;
  }
  return count;
}
