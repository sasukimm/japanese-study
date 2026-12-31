import { dailyStorageKey } from './daily-store.mjs';
import { contrastScope, contrastStorageKey } from './discover-review.mjs';
import { remedialStorageKey } from './remedial-storage.mjs';
import { speakingStorageKey, validSpeakingReviews } from './listening-speaking-store.mjs';
import { listeningReviewKey, validListeningReview } from './listening-review-store.mjs';
import { intermediateChallengeKey, validIntermediateChallenge } from './intermediate-challenge-store.mjs';
import {
  GUEST_PROGRESS_KEY, REVIEW_LAYOUT_KEY, REVIEW_STORAGE_KEY, PROGRESS_OWNER_KEY, readGuestReviewBackupState, withReviewLock
} from './progress-storage.mjs';
import { lessonWorkbookStorageKey, validLessonWorkbooks } from './lesson-workbook-storage.mjs';
import { validDailyReason } from './daily-reasons.mjs';

const format = 'japanese-study-device-records';
const backupVersion = 3;
export const STUDY_BACKUP_MAX_BYTES = 2 * 1024 * 1024;
const encoder = new TextEncoder();
const byteLength = value => encoder.encode(value).length;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const flag = value => typeof value === 'boolean';
const count = (value, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(value) && value >= 0 && value <= max;
const shortText = (value, max) => typeof value === 'string' && value.length <= max;
const text = (value, max) => shortText(value, max) && value.trim().length > 0;
const id = value => text(value, 160) && /^[a-z0-9-]+$/iu.test(value) && value !== 'constructor';
const cardId = value => typeof value === 'string' && /^y[1-4]-l\d{1,2}-[vg]\d{3}$/u.test(value);
const lessonId = value => typeof value === 'string' && /^y[1-4]-(?:beginner-[12]|intermediate-1)-l\d{2}$/u.test(value);
const anchor = value => text(value, 160) && /^[a-z0-9_.:-]+$/iu.test(value);
const timestamp = value => count(value, Date.UTC(9998, 11, 31));
const isoTime = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const stamp = value => value === '' || (typeof value === 'string'
  && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/u.test(value)
  && isoTime(`${value.slice(0, 10)}T00:00:00.000Z`) && Number.isFinite(Date.parse(value)));
const day = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(value)
  && isoTime(`${value}T00:00:00.000Z`);
const oneOf = (...values) => value => values.includes(value);
const nullable = test => value => value === null || test(value);
const list = (test, max) => value => Array.isArray(value) && value.length <= max && value.every(test);
const unique = (test, max) => value => list(test, max)(value) && new Set(value).size === value.length;
const map = (key, test, max = 10_000) => value => object(value) && Object.keys(value).length <= max
  && Object.entries(value).every(([name, entry]) => key(name) && test(entry));
const shape = (required, optional = {}) => value => object(value)
  && Object.entries(required).every(([key, test]) => Object.hasOwn(value, key) && test(value[key]))
  && Object.entries(value).every(([key, entry]) => Object.hasOwn(required, key)
    || (Object.hasOwn(optional, key) && optional[key](entry)));

const mode = oneOf('gap', 'context', 'produce', 'reading', 'meaning', 'apply');
const strategy = oneOf('breadth', 'balanced', 'intermediate');
const dailySkillId = value => mode(value) || /^reading:(?:0|[1-9]\d{0,2})$/u.test(value);
const skillFields = { due: day, last: timestamp, mode, weak: flag, streak: value => count(value, 7) };
const skillOptions = {
  lastDay: day, lastUnaided: day, missed: flag, lapses: value => count(value, 20), variant: value => count(value, 500), reason: validDailyReason
};
const skill = shape(skillFields, skillOptions);
const card = shape(skillFields, { ...skillOptions, skills: map(dailySkillId, skill, 512) });
const reviewSignalKey = value => {
  if (!text(value, 249)) return false;
  const [origin, ...parts] = value.split(':');
  return (origin === 'remedial' && parts.length === 2 || origin === 'trail' && [2, 3].includes(parts.length))
    && parts.every(id) && cardId(parts.at(-2));
};
const signal = shape({ at: timestamp, due: day, correct: flag, origin: oneOf('trail', 'remedial') },
  { sourceId: cardId, questionId: id, trailId: id, variant: skillOptions.variant, resolvedAt: timestamp });
const totals = { total: count, firstPass: count, recovered: count };
const resultType = oneOf('exact', 'self', 'helpedExact', 'helpedSelf', 'recast', 'meaningOnly', 'miss');
const cueExposureKey = value => value === 'source' || /^(?:gap|context|produce|reading|meaning|apply):(?:0|[1-9]\d?|[1-4]\d\d|500)$/u.test(value);
const outcomes = limit => list(shape({ id: cardId, mode, first: resultType },
  { variant: skillOptions.variant, retry: resultType, early: flag, relatedExposure: flag, retryExposed: flag,
    reason: validDailyReason, previousReason: validDailyReason, retryReason: validDailyReason }), limit);
const dailyResult = shape(totals, {
  followUps: unique(cardId, 6), finished: day, typed: count, earlyUnaided: count,
  assisted: count, dueAtOpen: count, selfCompared: count, selfReported: count, checkedWithHelp: count, outcomes: outcomes(6)
});
const activity = shape({ first: count, retries: count, delayed: count, delayedRemembered: count }, {
  weekLater: count, weekRemembered: count, lessons: unique(lessonId, 62), fresh: count,
  seenQueued: count, fails: count, readingIntroductions: count, evidenceLessons: unique(lessonId, 62),
  recovered: list(shape({ id: cardId, mode, variant: skillOptions.variant, days: value => count(value, 20_000) && value > 0 },
    { previousDay: day, method: oneOf('exact', 'self') }), 100),
  earlyAttempts: count, retryAttempts: count, delayedExact: count, delayedSelf: count, relatedExposure: count,
  rounds: shape({}, { core: count, extra: count, diagnosis: count, focus: count, probe: count, queue: count }),
  remedial: map(id, cardId, 500)
});
const turn = shape({ id: cardId, mode }, {
  retry: flag, result: oneOf('remembered', 'again'), reveal: oneOf('match', 'compare', 'self', 'blank', 'mistake', 'missing', 'alternative'),
  answered: day, revealedOn: day, exposedOn: day, previousExposure: day, variant: skillOptions.variant,
  mistake: skillOptions.variant, signalKey: reviewSignalKey, signalAt: timestamp, hinted: flag, early: flag, guided: flag, recast: flag, relatedExposure: flag,
  reason: validDailyReason, previousReason: validDailyReason
});
const sessionShape = shape({ id: count, day, turns: list(turn, 14) }, {
  kind: oneOf('core', 'extra', 'diagnosis', 'focus', 'queue'), strategy, finished: nullable(day), dueAtOpen: count, diagnosisRecovery: flag, diagnosisProbe: flag
});
const dailySession = value => {
  if (!sessionShape(value)) return false;
  if (value.diagnosisProbe && (value.kind !== 'focus' || value.diagnosisRecovery
    || value.turns.some(turn => !turn.early || turn.retry))) return false;
  const seen = new Set(), retried = new Set();
  for (const entry of value.turns) {
    if (entry.retry ? !seen.has(entry.id) || retried.has(entry.id) : seen.has(entry.id)) return false;
    if (Object.hasOwn(entry, 'signalKey') !== Object.hasOwn(entry, 'signalAt')) return false;
    (entry.retry ? retried : seen).add(entry.id);
  }
  const limit = value.kind === 'queue' || value.diagnosisRecovery || value.diagnosisProbe ? 4 : ['extra', 'diagnosis'].includes(value.kind) ? 12 : 6;
  return seen.size > 0 && seen.size <= limit && retried.size <= 2 && (!value.finished || value.turns.every(entry => entry.result));
};
const dailyShape = shape({ version: oneOf(1) }, {
  strategy, cards: map(cardId, card), exposure: map(cardId, map(dailySkillId, day, 512)), cueExposure: map(day, map(cardId, unique(cueExposureKey, 30), 500), 2),
  flash: map(cardId, shape({ at: timestamp, stamp, status: oneOf('correct', 'incorrect') })),
  signals: map(value => cardId(value) || reviewSignalKey(value), signal),
  queued: map(cardId, day), queuePractice: map(cardId, shape({ day, outcome: oneOf('early', 'assisted', 'attempted') })),
  days: map(day, dailyResult), extras: map(day, shape({ ...totals, rounds: count })),
  activity: map(day, activity), diagnosis: shape({ day, outcomes: outcomes(12) },
    { practice: map(cardId, day, 12), practiceResults: map(cardId, resultType, 12), practiceExposed: unique(cardId, 12),
      probeResults: map(cardId, shape({ day, mode, result: resultType }, { reason: validDailyReason, exposed: flag }), 12) }),
  session: nullable(dailySession), parked: nullable(dailySession)
});
function daily(value) {
  if (!dailyShape(value)) return false;
  const validTotals = ({ total, firstPass, recovered }) => firstPass + recovered <= total;
  return Object.values(value.days || {}).every(row => row.total <= 6 && validTotals(row)
    && (row.typed ?? 0) <= row.total && (row.selfCompared ?? 0) <= row.firstPass
    && (row.selfReported ?? 0) <= row.total && (row.checkedWithHelp ?? 0) <= row.total
    && (row.earlyUnaided ?? 0) <= row.total - row.firstPass && (row.assisted ?? 0) <= row.total - row.firstPass)
    && Object.values(value.extras || {}).every(validTotals)
    && Object.values(value.activity || {}).every(row => row.delayedRemembered <= row.delayed && row.delayed <= row.first
      && (row.weekLater ?? 0) <= row.delayed && (row.weekRemembered ?? 0) <= (row.weekLater ?? 0)
      && (row.earlyAttempts ?? 0) + (row.retryAttempts ?? 0) <= row.retries
      && (row.delayedExact ?? 0) + (row.delayedSelf ?? 0) <= row.delayedRemembered
      && (row.relatedExposure ?? 0) <= row.first + row.retries)
    && Object.keys(value.queuePractice || {}).every(key => Object.hasOwn(value.queued || {}, key))
    && Object.entries(value.signals || {}).every(([key, entry]) => entry.sourceId || cardId(key))
    && value.parked?.kind !== 'queue';
}

const contrast = value => object(value) && Object.keys(value).length <= 151 && Object.entries(value).every(([key, record]) =>
  key === 'activity' ? map(day, map(id, unique(id, 150), 150), 90)(record) : id(key) && map(id, day, 150)(record));
const remedialOption = oneOf('o0', 'o1', 'o2', 'o3');
const remedialAnswer = shape({ answerId: remedialOption, correct: flag },
  { kind: oneOf('recall', 'recognition', 'incorrect'), selfChecked: flag });
const remedialChoice = shape({ id: remedialOption, text: value => text(value, 2000) });
const remedialSession = shape({
  ids: unique(id, 5), index: value => count(value, 5), answers: map(id, remedialAnswer, 5)
}, {
  finished: flag, lessonKey: nullable(lessonId), wrongOnly: flag, supplementIds: unique(id, 5),
  mode: oneOf('practice', 'original'), choices: map(id, list(remedialChoice, 4), 5),
  attempts: map(id, value => shortText(value, 300), 5)
});
const remedialShape = shape({ version: oneOf(1) }, {
  wrong: map(id, oneOf(true)), correctedCards: map(cardId, stamp), session: nullable(remedialSession), completed: count
});
function remedial(value) {
  if (!remedialShape(value)) return false;
  const session = value.session;
  if (!session) return true;
  const { ids, index, answers, finished, supplementIds = [], choices = {}, attempts = {} } = session;
  const allowed = ids.slice(0, index + 1);
  return ids.length === 5 && (index === 5) === (finished === true)
    && ids.slice(0, index).every(key => Object.hasOwn(answers, key))
    && [...Object.keys(answers), ...Object.keys(attempts)].every(key => allowed.includes(key))
    && supplementIds.every(key => ids.includes(key))
    && Object.entries(choices).every(([key, options]) => ids.includes(key)
      && options.length >= 3 && new Set(options.map(option => option.id)).size === options.length
      && options.some(option => option.id === 'o0'));
}
const lessonEntry = shape({ key: lessonId, module: oneOf('vocabulary', 'grammar', 'reading', 'listening', 'exercises') }, {
  itemId: nullable(anchor), readerPosition: nullable(anchor)
});
const recent = value => list(lessonEntry, 5)(value) && new Set(value.map(entry => entry.key)).size === value.length;

const taskKinds = ['questions', 'evidence', 'exam-only'];
function taskId(value) {
  if (!text(value, 4096) || !value.startsWith('[')) return false;
  let tuple;
  try { tuple = JSON.parse(value); } catch { return false; }
  if (!Array.isArray(tuple) || !taskKinds.includes(tuple[0])) return false;
  if (tuple[1] === 'id') return tuple.length === 3 && text(tuple[2], 250);
  return tuple[1] === 'source' && tuple.length === 4 && text(tuple[2], 3500) && count(tuple[3], 63);
}
const answerText = value => text(value, 10_000);
const practiceSession = shape({
  steps: unique(taskId, 256), answers: map(taskId, answerText, 256), current: taskId, complete: flag
}, { choiceOrder: map(taskId, unique(answerText, 64), 256) });
function practice(value, name) {
  if (name === 'furigana') return flag(value);
  if (name === 'mistakes') return unique(taskId, 256)(value);
  if (value === null) return true; // Restarting an empty wrong-answer round can store null.
  if (!practiceSession(value)) return false;
  const { steps, answers, current, complete, choiceOrder = {} } = value;
  const kinds = name === 'exam' ? ['questions', 'exam-only'] : name === 'wrong' ? taskKinds : [name];
  return steps.includes(current) && steps.every(step => kinds.includes(JSON.parse(step)[0]))
    && [...Object.keys(answers), ...Object.keys(choiceOrder)].every(key => steps.includes(key))
    && (!complete || steps.every(key => Object.hasOwn(answers, key)))
    && Object.entries(choiceOrder).every(([key, order]) => order.length >= 2
      && (!Object.hasOwn(answers, key) || order.includes(answers[key])));
}

const fixedRecords = { daily, contrast, remedial, recent, speaking:validSpeakingReviews,
  listeningReview:validListeningReview, intermediateChallenge:validIntermediateChallenge, workbooks:validLessonWorkbooks };
const flashCardId = value => cardId(value) || (text(value, 300)
  && /^[1-4]::[^:\u0000-\u001f]{1,25}::\d{1,2}::(?:vocabulary|grammar)::[^\u0000-\u001f]+$/u.test(value));
const flashCard = shape({}, {
  status: nullable(oneOf('correct', 'incorrect')), bookmarked: nullable(flag),
  lastReviewed: nullable(stamp), statusUpdatedAt: nullable(stamp), bookmarkUpdatedAt: nullable(stamp)
});
const flashRecords = {
  flashcards: shape({ cards: map(flashCardId, flashCard) }, { version: oneOf(1) }),
  flashViewed: map(day, count),
  flashGraded: map(day, unique(flashCardId, 10_000))
};
const guestCountsKeys = { flashViewed: 'jp-study-today', flashGraded: 'jp-study-today-graded' };
const flashNames = Object.keys(flashRecords);
const practiceId = /^(y[1-4]-(?:beginner-[12]|intermediate-1)-l\d{2}):(listening|reading|reading:official):(furigana|mistakes|questions|evidence|exam|wrong)$/u;
const readingSuffix = value => {
  const match = practiceId.exec(value);
  return match && (match[2] !== 'listening' || ['furigana', 'mistakes', 'evidence', 'wrong'].includes(match[3])) ? match : null;
};
const scopeId = account => account == null ? 'guest' : `account:${encodeURIComponent(account)}`;
const backupKey = account => `jp-study-backup-before-v1:${scopeId(account)}`;
const quarantineKey = account => `jp-study-backup-damaged-v1:${scopeId(account)}`;
const quarantineFormat = 'japanese-study-damaged-device-records';
const practicePrefix = account => `jp-study-reading-practice-v1:${scopeId(account)}:`;

function fixedKeys(account) {
  return {
    daily: dailyStorageKey(account),
    contrast: contrastStorageKey(account),
    remedial: remedialStorageKey(account),
    speaking: speakingStorageKey(account),
    listeningReview: listeningReviewKey(account),
    intermediateChallenge: intermediateChallengeKey(account),
    workbooks: lessonWorkbookStorageKey(account),
    recent: `jp-study-recent-lessons-v1:${contrastScope(account)}`
  };
}

function physicalKey(name, account) {
  const fixed = fixedKeys(account);
  if (Object.hasOwn(fixed, name)) return fixed[name];
  return practicePrefix(account) + name;
}

function supportedRecord(name, value, allowFlash = false) {
  if (Object.hasOwn(fixedRecords, name)) return fixedRecords[name](value);
  if (allowFlash && Object.hasOwn(flashRecords, name)) return flashRecords[name](value);
  const parts = readingSuffix(name);
  return Boolean(parts && practice(value, parts[3]));
}

const validScope = nullable(value => text(value, 128) && !/[\u0000-\u001f\u007f]/u.test(value));
const scopeKey = account => account ?? null;
const failure = code => Object.assign(new Error(code), { code });

function readStudySnapshot(storage, account) {
  if (!validScope(scopeKey(account))) throw failure('scope');
  try {
    const ids = Object.keys(fixedRecords);
    const prefix = practicePrefix(account);
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index);
      if (!key?.startsWith(prefix)) continue;
      const suffix = key.slice(prefix.length);
      if (readingSuffix(suffix)) ids.push(suffix);
    }
    const records = new Map([...new Set(ids.sort())].flatMap(name => {
      const raw = storage.getItem(physicalKey(name, account));
      return raw === null ? [] : [[name, raw]];
    }));
    const guest = account == null ? readGuestReviewBackupState(storage) : null;
    if (guest) {
      const cards = guest.primary ?? guest.recovered;
      if (cards !== null) records.set('flashcards', cards);
      if (guest.countsOwned) {
        for (const [name, key] of Object.entries(guestCountsKeys)) {
          const raw = storage.getItem(key);
          if (raw !== null) records.set(name, raw);
        }
      }
    }
    return { records, guest };
  } catch {
    throw failure('storage');
  }
}

function inspectSnapshot(snapshot, allowDamaged = false) {
  const records = {};
  const damaged = [];
  let size = 0;
  for (const [name, raw] of snapshot) {
    size += raw.length;
    if (size > STUDY_BACKUP_MAX_BYTES) throw failure('size');
    let record;
    try {
      record = JSON.parse(raw);
    } catch {
      if (!allowDamaged) throw failure('existing');
      damaged.push(name);
      continue;
    }
    if (object(record) && Object.hasOwn(record, 'version') && record.version !== 1) throw failure('local-version');
    if (!supportedRecord(name, record, true)) {
      if (!allowDamaged || (!Object.hasOwn(flashRecords, name) && name !== 'workbooks')) throw failure('existing');
      damaged.push(name);
      continue;
    }
    records[name] = record;
  }
  return { records, damaged };
}

function packRecords(fileFormat, records, account, now) {
  const version = fileFormat === format ? backupVersion : 1;
  const content = JSON.stringify({ format: fileFormat, version, scope: scopeKey(account), createdAt: now.toISOString(), records });
  if (byteLength(content) > STUDY_BACKUP_MAX_BYTES) throw failure('size');
  return content;
}

export function exportStudyBackup(storage, account, now = new Date()) {
  const { records, guest } = readStudySnapshot(storage, account);
  if (!records.size) throw failure('empty');
  // A damaged canonical record can still be exported from a verified guest copy.
  if (guest?.recovered) {
    try { inspectSnapshot(new Map([['flashcards', records.get('flashcards')]])); }
    catch (error) {
      if (error.code === 'local-version') throw error;
      records.set('flashcards', guest.recovered);
    }
  }
  const portable = inspectSnapshot(records).records;
  portable.workbooks ??= {};
  if (guest?.countsOwned) {
    portable.flashViewed ??= {};
    portable.flashGraded ??= {};
  }
  return packRecords(format, portable, account, now);
}

export function parseStudyBackup(content, account) {
  if (typeof content !== 'string' || content.length > STUDY_BACKUP_MAX_BYTES || byteLength(content) > STUDY_BACKUP_MAX_BYTES) {
    throw failure('size');
  }
  let payload;
  try { payload = JSON.parse(content); } catch { throw failure('json'); }
  if (!object(payload) || payload.format !== format) throw failure('format');
  if (![1, 2, backupVersion].includes(payload.version)) throw failure('version');
  if (!shape({ format: oneOf(format), version: oneOf(1, 2, backupVersion), scope: validScope, createdAt: isoTime,
    records: map(() => true, () => true, 1310) })(payload)) throw failure('format');
  if (payload.scope !== scopeKey(account)) throw failure('scope');
  const allowFlash = payload.version >= 2 && payload.scope === null;
  if (payload.version === backupVersion && !Object.hasOwn(payload.records, 'workbooks')) throw failure('data');
  if (!Object.entries(payload.records).every(([name, value]) =>
    (name !== 'speaking' || payload.version >= 2)
    && (!['workbooks', 'listeningReview', 'intermediateChallenge'].includes(name) || payload.version === backupVersion)
    && supportedRecord(name, value, allowFlash))) throw failure('data');
  return payload;
}

export function previewStudyRestore(storage, account, content, now = new Date()) {
  const file = parseStudyBackup(content, account);
  if (!Object.keys(file.records).length) throw failure('empty');
  const { records: before, guest } = readStudySnapshot(storage, account);
  const willRestoreCounts = Object.keys(guestCountsKeys).some(name => Object.hasOwn(file.records, name));
  if (willRestoreCounts && !guest?.countsOwned) throw failure('guest-ownership');
  const { records: current, damaged } = inspectSnapshot(before, true);
  if (guest?.recovered && damaged.includes('flashcards')) {
    const recovered = JSON.parse(guest.recovered);
    if (flashRecords.flashcards(recovered)) current.flashcards = recovered;
  }
  const planned = file.version === 1 ? { ...current, ...file.records } : { ...file.records };
  // Earlier v2 files predate speaking records. Their omission leaves local review plans in place.
  if (!Object.hasOwn(planned, 'speaking') && Object.hasOwn(current, 'speaking')) planned.speaking = current.speaking;
  if (!Object.hasOwn(planned, 'listeningReview') && Object.hasOwn(current, 'listeningReview')) planned.listeningReview = current.listeningReview;
  if (!Object.hasOwn(planned, 'intermediateChallenge') && Object.hasOwn(current, 'intermediateChallenge')) planned.intermediateChallenge = current.intermediateChallenge;
  if (file.version < backupVersion && Object.hasOwn(current, 'workbooks')) planned.workbooks = current.workbooks;
  if (guest) {
    for (const name of flashNames) {
      if (!Object.hasOwn(file.records, name) && Object.hasOwn(current, name)) planned[name] = current[name];
    }
  }
  let quarantine = null;
  if (damaged.length) {
    const raw = Object.fromEntries(before);
    if (guest?.compatibility) raw.flashcardsCompatibility = guest.compatibility;
    if (guest?.primary === null) delete raw.flashcards;
    quarantine = packRecords(quarantineFormat, raw, account, now);
  }
  const copyRecords = { ...current };
  copyRecords.workbooks ??= {};
  if (guest && Object.hasOwn(file.records, 'flashcards')) copyRecords.flashcards ??= { version: 1, cards: {} };
  if (guest?.countsOwned) {
    copyRecords.flashViewed ??= {};
    copyRecords.flashGraded ??= {};
  }
  const copy = quarantine ? null : packRecords(format, copyRecords, account, now);
  return { account: scopeKey(account), file, before, guest, current, planned, damaged, copy, quarantine };
}

function sameSnapshot(first, second) {
  return first.size === second.size && [...first].every(([key, value]) => second.get(key) === value);
}

function sameGuest(first, second) {
  return first === null ? second === null
    : second !== null && Object.keys(first).every(key => first[key] === second[key]);
}

export async function applyStudyRestore(storage, preview, getAccount, {
  locks = globalThis.navigator?.locks, isCurrent = () => true, confirmDamaged = false
} = {}) {
  const { account, file, before, guest, copy, quarantine } = preview;
  const ensureCurrent = () => {
    if (!isCurrent() || scopeKey(getAccount()) !== account) throw failure('stale');
  };
  function restore() {
    ensureCurrent();
    const observed = readStudySnapshot(storage, account);
    if (!sameSnapshot(before, observed.records) || !sameGuest(guest, observed.guest)) throw failure('stale');
    if (quarantine && !confirmDamaged) throw failure('confirm-damaged');
    const after = new Map(file.version === 1 ? before : [...before].filter(([name]) =>
      flashNames.includes(name) || ['speaking', 'listeningReview', 'intermediateChallenge'].includes(name)
      || (name === 'workbooks' && file.version < backupVersion)));
    for (const [name, value] of Object.entries(file.records)) after.set(name, JSON.stringify(value));
    const changes = [...new Set([...before.keys(), ...after.keys()])].flatMap(name => {
      if (name === 'flashcards') return [];
      const old = before.get(name) ?? null;
      const value = after.get(name) ?? null;
      const key = Object.hasOwn(guestCountsKeys, name) ? guestCountsKeys[name] : physicalKey(name, account);
      return old === value ? [] : [{ key, old, value }];
    });
    if (guest && Object.hasOwn(file.records, 'flashcards')) {
      const value = after.get('flashcards');
      if (guest.compatibility !== undefined && guest.compatibility !== value) {
        changes.push({ key: REVIEW_STORAGE_KEY, old: guest.compatibility, value });
      }
      if (guest.primary !== value) changes.push({ key: GUEST_PROGRESS_KEY, old: guest.primary, value });
    }
    if (!changes.length) return false;
    // Free space before larger writes. The appropriate pre-restore copy is retained on failure.
    changes.sort((left, right) => (left.value?.length ?? 0) - (left.old?.length ?? 0)
      - ((right.value?.length ?? 0) - (right.old?.length ?? 0)));
    const recoveryKey = quarantine ? quarantineKey(account) : backupKey(account);
    const recoveryCopy = quarantine || copy;
    try {
      storage.setItem(recoveryKey, recoveryCopy);
      if (storage.getItem(recoveryKey) !== recoveryCopy) throw failure('storage');
    } catch {
      throw failure('checkpoint');
    }
    const write = (key, value) => value === null ? storage.removeItem(key) : storage.setItem(key, value);
    const applied = [];
    try {
      for (const change of changes) {
        if (storage.getItem(change.key) !== change.old) throw failure('stale');
        write(change.key, change.value);
        applied.push(change);
      }
      if (!sameSnapshot(after, readStudySnapshot(storage, account).records)
        || changes.some(change => storage.getItem(change.key) !== change.value)) throw failure('write');
    } catch {
      for (const { key, old, value } of applied.reverse()) {
        // A change from another tab can supersede one of our writes.
        try { if (storage.getItem(key) === value) write(key, old); } catch { /* The backup is available for recovery. */ }
      }
      let rolledBack = false;
      try {
        const restored = readStudySnapshot(storage, account);
        rolledBack = sameSnapshot(before, restored.records) && sameGuest(guest, restored.guest);
      } catch { /* Verification can also fail. */ }
      throw failure(rolledBack ? 'rolled-back' : 'rollback');
    }
    return true;
  }
  ensureCurrent();
  if (!locks?.request) return restore();
  // Reuse the locks that protect live writes and guest ownership migration.
  const keys = [backupKey(account), dailyStorageKey(account), remedialStorageKey(account), speakingStorageKey(account),
    listeningReviewKey(account), intermediateChallengeKey(account), lessonWorkbookStorageKey(account)];
  if (guest) keys.push(REVIEW_LAYOUT_KEY, GUEST_PROGRESS_KEY, ...Object.values(guestCountsKeys));
  return keys.reduceRight((work, key) => () => locks.request(key, work), restore)();
}

export function readPreviousStudyBackup(storage, account) {
  if (!validScope(scopeKey(account))) throw failure('scope');
  const content = storage.getItem(backupKey(account));
  if (content !== null) parseStudyBackup(content, account);
  return content;
}

export function readQuarantinedStudyRecords(storage, account) {
  if (!validScope(scopeKey(account))) throw failure('scope');
  const content = storage.getItem(quarantineKey(account));
  if (content === null) return null;
  if (content.length > STUDY_BACKUP_MAX_BYTES || byteLength(content) > STUDY_BACKUP_MAX_BYTES) throw failure('size');
  let payload;
  try { payload = JSON.parse(content); } catch { throw failure('json'); }
  const rawRecords = map(name => Object.hasOwn(fixedRecords, name) || Boolean(readingSuffix(name))
    || (account == null && (flashNames.includes(name) || name === 'flashcardsCompatibility')),
    value => typeof value === 'string', 1310);
  if (!shape({ format: oneOf(quarantineFormat), version: oneOf(1), scope: validScope, createdAt: isoTime,
    records: rawRecords })(payload)) throw failure('format');
  if (payload.scope !== scopeKey(account)) throw failure('scope');
  return content;
}

const errorMessages = {
  size: '檔案超過 2 MB 上限。',
  json: '未能讀取檔案中的 JSON。',
  format: '請選擇由 Japanese Study 匯出的學習備份。',
  version: '這個備份版本暫未支援。',
  empty: '沒有可備份或還原的學習紀錄。',
  data: '檔案內的學習紀錄格式有誤。',
  scope: '備份屬於另一個帳戶或訪客。請切換至原本的帳戶範圍。',
  existing: '目前的本機紀錄有無法識別的內容，未能安全建立備份。',
  'local-version': '目前的本機紀錄使用未支援的版本。請用支援此版本的 App 開啟紀錄。',
  'guest-ownership': '未能確認此瀏覽器的訪客閃卡統計。請待 App 準備好訪客紀錄後重試。',
  'confirm-damaged': '請先確認保留損壞紀錄副本並繼續還原。',
  stale: '帳戶範圍或本機紀錄已變更。請重新選擇檔案並確認。',
  checkpoint: '未能儲存還原前副本。還原尚未開始，請檢查瀏覽器儲存空間。',
  'rolled-back': '還原時無法寫入。本機紀錄已回復至還原前的狀態。',
  rollback: '未能確認本機紀錄已完整回復。請下載還原前副本，保留原有紀錄。',
  storage: '暫時無法讀取本機紀錄。請檢查瀏覽器儲存設定。'
};

const roundLabels = { core: '今日練習', extra: '額外練習', diagnosis: '程度檢查', focus: '補弱練習', queue: '清單練習' };
const joinCounts = (counts, fallback) => counts.filter(Boolean).join('、') || fallback;
function dailyRound(round, prefix) {
  if (!round || round.finished) return '';
  const turns = round.turns.filter(turn => !turn.retry);
  const answered = turns.filter(turn => turn.result).length;
  const retries = round.turns.filter(turn => turn.retry && !turn.result).length;
  return `${prefix}${roundLabels[round.kind ?? 'core']}，已作答 ${answered}／${turns.length} 題${retries ? `，尚有 ${retries} 題待再試` : ''}`;
}

function backupCounts(records, damaged = []) {
  const entries = value => Object.keys(value || {}).length;
  const { daily, contrast, remedial, recent } = records;
  const { activity: contrastActivity, ...due } = contrast || {};
  const pending = Object.values(due).reduce((total, questions) => total + entries(questions), 0);
  const answeredContrast = Object.values(contrastActivity || {}).flatMap(day => Object.values(day))
    .reduce((total, questions) => total + questions.length, 0);
  const personal = Object.entries(records).flatMap(([name, value]) => {
    const match = readingSuffix(name);
    return match && value !== null ? [{ name: match[3], lesson: match[1], value }] : [];
  });
  const lessons = new Set(personal.filter(entry => entry.name !== 'furigana').map(entry => entry.lesson));
  const readingPrefs = new Set(personal.filter(entry => entry.name === 'furigana').map(entry => entry.lesson));
  const sessions = personal.filter(({ value }) => !value.complete && Array.isArray(value.steps));
  const readingAnswered = sessions.reduce((total, { value }) => total + entries(value.answers), 0);
  const readingQuestions = sessions.reduce((total, { value }) => total + value.steps.length, 0);
  const extraRounds = Object.values(daily?.extras || {}).reduce((total, round) => total + round.rounds, 0);
  const cards = records.flashcards ? Object.values(records.flashcards.cards) : null;
  const workbooks = Object.values(records.workbooks || {}).filter(book => entries(book.status) || book.stars.length);
  const workbookGrades = workbooks.flatMap(book => Object.values(book.status));
  const workbookStars = workbooks.reduce((total, book) => total + book.stars.length, 0);
  const listening = Object.values(records.listeningReview?.lessons || {});
  const counts = {
    daily: joinCounts([
      dailyRound(daily?.session, '進行中：'), dailyRound(daily?.parked, '已暫停：'),
      entries(daily?.days) && `${entries(daily.days)} 日完成紀錄`,
      entries(daily?.queued) && `${entries(daily.queued)} 題待練習`,
      entries(daily?.cards) && `${entries(daily.cards)} 項有重溫紀錄`,
      extraRounds && `${extraRounds} 輪額外練習`,
      daily?.diagnosis && '有程度檢查紀錄'
    ], daily ? '有練習設定或歷史資料' : '沒有紀錄'),
    contrast: joinCounts([pending && `${pending} 題待重溫`, answeredContrast && `${answeredContrast} 筆作答紀錄`], '沒有紀錄'),
    remedial: joinCounts([
      remedial?.session && !remedial.session.finished
        && `進行中，已作答 ${entries(remedial.session.answers)}／${remedial.session.ids.length} 題`,
      remedial?.completed && `${remedial.completed} 組完成紀錄`,
      entries(remedial?.wrong) && `${entries(remedial.wrong)} 題錯題`,
      entries(remedial?.correctedCards) && `${entries(remedial.correctedCards)} 題已訂正`
    ], '沒有紀錄'),
    reading: joinCounts([
      sessions.length && `${sessions.length} 組進行中，合共已作答 ${readingAnswered}／${readingQuestions} 題`,
      lessons.size && `${lessons.size} 課有練習紀錄`,
      readingPrefs.size && `${readingPrefs.size} 課有平假名顯示設定`
    ], '沒有紀錄'),
    speaking: entries(records.speaking?.lessons) ? `${entries(records.speaking.lessons)} 課待重練` : '沒有紀錄',
    listeningReview: listening.length ? `${listening.length} 課，${listening.reduce((total, lesson) => total + entries(lesson.questions), 0)} 題作答紀錄` : '沒有紀錄',
    intermediateChallenge: records.intermediateChallenge ? `${entries(records.intermediateChallenge.history)} 個已完成情境` : '沒有紀錄',
    recent: recent?.length ? `${recent.length} 課` : '沒有紀錄',
    workbooks: workbooks.length ? `${workbooks.length} 個卡組、${workbookGrades.filter(grade => grade === 'right').length} 張答對、${workbookGrades.filter(grade => grade === 'wrong').length} 張答錯、${workbookStars} 張收藏` : '沒有紀錄',
    flashcards: joinCounts([
      cards && `${cards.filter(card => card.status === 'correct').length} 張答對、${cards.filter(card => card.status === 'incorrect').length} 張答錯、${cards.filter(card => card.bookmarked).length} 張收藏`,
      records.flashViewed && `${Object.values(records.flashViewed).reduce((total, value) => total + value, 0)} 次瀏覽`,
      records.flashGraded && `${Object.values(records.flashGraded).reduce((total, value) => total + value.length, 0)} 筆每日作答紀錄`
    ], '沒有紀錄')
  };
  if (damaged.some(name => readingSuffix(name))) {
    counts.reading = counts.reading === '沒有紀錄' ? '有損壞紀錄' : `${counts.reading}，另有損壞紀錄`;
  }
  for (const name of damaged) {
    if (Object.hasOwn(fixedRecords, name)) counts[name] = '紀錄已損壞';
  }
  if (damaged.some(name => flashNames.includes(name))) {
    counts.flashcards = counts.flashcards === '沒有紀錄' ? '紀錄已損壞' : `${counts.flashcards}，另有損壞紀錄`;
  }
  return counts;
}

const backupLabels = {
  daily: '今日練習', contrast: '句型辨析', remedial: '五題補弱', reading: '閱讀及聆聽練習', recent: '最近開啟的課堂',
  speaking: '口說重練',
  listeningReview: '課堂聽力紀錄',
  intermediateChallenge: '中級綜合挑戰',
  flashcards: '訪客跨課閃卡',
  workbooks: '課內生字卡及文法記憶卡'
};

export function initialiseStudyBackup(section, { getAccount, isReady }) {
  const dialog = section.closest('dialog');
  const view = section.ownerDocument.defaultView;
  const storage = () => view.localStorage;
  const target = name => section.querySelector(`[data-study-backup="${name}"]`);
  const scope = target('scope'), status = target('status'), previewPanel = target('preview');
  const exportButton = target('export'), chooseButton = target('choose'), previous = target('previous');
  const confirm = target('confirm'), cancel = target('cancel'), input = target('file');
  const damagedPanel = target('damaged'), damagedConfirmation = target('confirm-damaged'), damagedFile = target('damaged-file');
  const date = new Intl.DateTimeFormat('zh-HK', { dateStyle: 'medium', timeStyle: 'short' });
  let preview, selectedFile = 0, busy = false, reading = false;
  let recovery;

  function download(content, kind = 'backup') {
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = section.ownerDocument.createElement('a');
    link.href = url;
    link.download = `japanese-study-${kind}-${JSON.parse(content).createdAt.slice(0, 10)}.json`;
    section.append(link);
    link.click();
    link.remove();
    view.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  function report(message, error = false) {
    status.textContent = message;
    status.classList.toggle('backup-error', error);
  }

  function reportError(error, fallback) {
    report(errorMessages[error?.code] || fallback, true);
  }

  function previousCopy(account) {
    if (recovery?.account === scopeKey(account) && recovery.copy) return recovery.copy;
    try {
      const copy = readPreviousStudyBackup(storage(), account);
      return copy && Object.keys(JSON.parse(copy).records).length ? copy : null;
    } catch { return null; }
  }

  function damagedCopy(account) {
    if (recovery?.account === scopeKey(account) && recovery.quarantine) return recovery.quarantine;
    try { return readQuarantinedStudyRecords(storage(), account); } catch { return null; }
  }

  function updateControls() {
    const ready = isReady(), account = getAccount();
    scope.textContent = ready ? (account ? '目前範圍：已登入帳戶' : '目前範圍：訪客')
      : '正在確認帳戶範圍…';
    target('coverage').textContent = !ready ? '' : account
      ? '這個帳戶的閃卡答題及收藏由帳戶同步處理。本機備份涵蓋已儲存的練習紀錄。'
      : '訪客備份另外包括已確認屬於訪客的閃卡答題、收藏及統計。';
    exportButton.disabled = chooseButton.disabled = !ready || busy;
    confirm.disabled = !ready || busy || !preview || Boolean(preview.quarantine && !damagedConfirmation.checked);
    cancel.disabled = busy;
    previous.hidden = !ready || !previousCopy(account);
    previous.disabled = busy;
    damagedFile.hidden = !ready || !damagedCopy(account);
    damagedFile.disabled = busy;
    previewPanel.setAttribute('aria-busy', String(busy));
  }

  function resetPreview() {
    ++selectedFile;
    reading = false;
    preview = undefined;
    input.value = '';
    damagedConfirmation.checked = false;
    damagedPanel.hidden = true;
    previewPanel.hidden = true;
    updateControls();
  }

  function invalidate() {
    const hadPreview = preview || busy || reading;
    resetPreview();
    if (hadPreview) report(errorMessages.stale, true);
  }

  exportButton.addEventListener('click', async () => {
    if (!isReady()) return;
    const account = scopeKey(getAccount()), attempt = selectedFile;
    try {
      await withReviewLock(lessonWorkbookStorageKey(account), () => {
        if (attempt !== selectedFile || !dialog.open || account !== scopeKey(getAccount()) || !isReady()) return;
        download(exportStudyBackup(storage(), account));
        report('已要求下載備份檔案。');
      });
    } catch (error) {
      reportError(error, '未能下載備份檔案。');
    }
  });
  previous.addEventListener('click', () => {
    const content = isReady() ? previousCopy(getAccount()) : null;
    if (!content) return report('未能讀取還原前副本。', true);
    try {
      download(content, 'before-restore');
      report('已要求下載還原前副本。');
    } catch {
      report('未能下載還原前副本。', true);
    }
  });
  damagedFile.addEventListener('click', () => {
    const content = isReady() ? damagedCopy(getAccount()) : null;
    if (!content) return report('未能讀取損壞紀錄副本。', true);
    try {
      download(content, 'damaged-records');
      report('已要求下載損壞紀錄副本。');
    } catch {
      report('未能下載損壞紀錄副本。', true);
    }
  });
  chooseButton.addEventListener('click', () => {
    if (isReady() && !busy) input.click();
  });
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file || !isReady()) return;
    resetPreview();
    const attempt = selectedFile, account = scopeKey(getAccount());
    reading = true;
    try {
      if (file.size > STUDY_BACKUP_MAX_BYTES) throw failure('size');
      report('正在讀取備份檔案…');
      const content = await file.text();
      if (attempt !== selectedFile || !dialog.open || account !== scopeKey(getAccount())) return;
      preview = previewStudyRestore(storage(), account, content);
      const output = target('counts');
      const document = section.ownerDocument;
      const current = backupCounts(preview.current, preview.damaged);
      const incoming = backupCounts(preview.planned);
      const labels = Object.entries(backupLabels).filter(([key]) => key !== 'flashcards' || account === null);
      output.replaceChildren(...labels.map(([key, label]) => {
        const item = document.createElement('li');
        const title = document.createElement('strong');
        title.textContent = label;
        const before = document.createElement('span');
        before.textContent = `目前：${current[key]}`;
        const after = document.createElement('span');
        after.textContent = `還原後：${incoming[key]}`;
        item.append(title, before, after);
        return item;
      }));
      target('date').textContent = `備份日期：${date.format(new Date(preview.file.createdAt))}`;
      const replaceNotice = preview.file.version === 1
        ? '這是舊版備份。系統會先保留還原前副本，再取代檔案所包含的紀錄，其餘本機紀錄會保留。'
        : '系統會先保留還原前副本。還原會取代目前的練習紀錄，包括正在進行的練習。'
        + (preview.file.version === 2 ? '第 2 版備份會保留現有的課內卡組。' : '本機的課內卡組會按備份還原。')
        + '備份中沒有的其他練習紀錄會清除。';
      target('replace').textContent = preview.file.version !== 1 && account === null
        ? `${replaceNotice}備份未包括的訪客閃卡或統計會保留。` : replaceNotice;
      damagedPanel.hidden = !preview.quarantine;
      previewPanel.hidden = false;
      report('');
      updateControls();
      target('preview-title').focus();
    } catch (error) {
      if (attempt === selectedFile) reportError(error, '未能讀取備份檔案。');
    } finally {
      if (attempt === selectedFile) reading = false;
    }
  });
  cancel.addEventListener('click', () => {
    resetPreview();
    report('已取消還原。');
    chooseButton.focus();
  });
  damagedConfirmation.addEventListener('change', updateControls);
  confirm.addEventListener('click', async () => {
    if (!preview || busy || !isReady()) return;
    const selection = preview;
    busy = true;
    updateControls();
    try {
      const changed = await applyStudyRestore(storage(), selection, getAccount, {
        isCurrent: () => preview === selection && dialog.open && isReady(),
        confirmDamaged: damagedConfirmation.checked
      });
      if (changed) recovery = undefined;
      if (changed) {
        view.dispatchEvent(new Event('jp-study-backup-restored'));
        if (dialog.open) {
          report('已還原本機紀錄。關閉工具後會重新載入頁面。');
          dialog.addEventListener('close', () => view.location.reload(), { once: true });
        } else {
          view.location.reload();
        }
      } else {
        report('此備份和目前的本機紀錄相同。');
      }
    } catch (error) {
      if (error.code === 'rollback') {
        recovery = { account: selection.account, copy: selection.copy, quarantine: selection.quarantine };
      }
      if (error.code === 'rollback' && selection.quarantine) {
        report('未能確認本機紀錄已完整回復。請下載損壞紀錄副本，保留還原前的原始紀錄。', true);
      } else {
        reportError(error, '還原未能完成，請再試一次。');
      }
    } finally {
      busy = false;
      resetPreview();
      if (dialog.open) status.focus();
    }
  });
  dialog.addEventListener('close', () => {
    resetPreview();
    report('');
  });
  view.addEventListener('jp-study-tools-opened', updateControls);
  view.addEventListener('jp-study-account-changed', invalidate);
  view.addEventListener('jp-study-backup-scope-ready', updateControls);
  view.addEventListener('storage', event => {
    if (!dialog.open || !isReady()) return;
    const account = getAccount();
    const prefix = practicePrefix(account);
    const guestKey = account == null && [GUEST_PROGRESS_KEY, REVIEW_STORAGE_KEY, REVIEW_LAYOUT_KEY, PROGRESS_OWNER_KEY,
      ...Object.values(guestCountsKeys)].includes(event.key);
    if (event.key === null || guestKey || Object.values(fixedKeys(account)).includes(event.key)
      || (event.key.startsWith(prefix) && readingSuffix(event.key.slice(prefix.length)))) {
      invalidate();
    } else if (event.key === backupKey(account) || event.key === quarantineKey(account)) {
      updateControls();
    }
  });
  updateControls();
}
