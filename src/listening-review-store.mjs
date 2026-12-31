import { addStudyDays, studyDay } from './daily-plan.mjs';

const prefix = 'jp-study-listening-review-v1:';
export const listeningReviewKey = account => prefix + (account == null ? 'guest' : `account:${encodeURIComponent(account)}`);
const lessonId = /^(?:y3-intermediate-1-l0[1-4]|y4-intermediate-1-l(?:0[5-9]|1[0-2]))$/u;
const questionId = /^(?!(?:constructor|prototype|__proto__)$)[a-z\d_-]{1,80}$/iu;
const object = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const timestamp = value => Number.isSafeInteger(value) && value >= 0 && value <= 8.64e15;

export function validListeningReview(state) {
  return object(state) && Object.keys(state).length === 2 && state.version === 1 && object(state.lessons)
    && Object.entries(state.lessons).every(([key, record]) => lessonId.test(key) && object(record)
      && Object.keys(record).length === (Object.hasOwn(record, 'lastRetry') ? 3 : 2)
      && (!Object.hasOwn(record, 'lastRetry') || timestamp(record.lastRetry))
      && timestamp(record.updated) && object(record.questions) && Object.keys(record.questions).length <= 40
      && Object.entries(record.questions).every(([id, result]) => questionId.test(id)
        && ['correct', 'missed', 'retry-missed', 'retried'].includes(result)));
}

function read(storage, account) {
  const raw = storage.getItem(listeningReviewKey(account));
  const state = raw === null ? { version:1, lessons:{} } : JSON.parse(raw);
  if (!validListeningReview(state)) throw new Error('Invalid listening review record');
  return state;
}

export function readListeningReview(storage, account) {
  try { return read(storage(), account).lessons; }
  catch { return {}; }
}

export const requiresListeningRetry = result => result === 'missed' || result === 'retry-missed';

export function weeklyListeningReview(lessons, day = studyDay()) {
  const since = addStudyDays(day, -6);
  const inWeek = value => {
    if (!timestamp(value)) return false;
    const date = studyDay(value);
    return date >= since && date <= day;
  };
  let visited = 0;
  let retried = 0;
  for (const record of Object.values(lessons)) {
    if (!Object.keys(record.questions).length) continue;
    const didRetry = inWeek(record.lastRetry);
    if (didRetry) retried++;
    if (didRetry || inWeek(record.updated)) visited++;
  }
  return { visited, retried };
}

export async function updateListeningReview(storage, account, lesson, id, correct, {
  retry = false, isCurrent = () => true, locks = globalThis.navigator?.locks, now = Date.now
} = {}) {
  if (typeof id !== 'string' || typeof correct !== 'boolean' || !lessonId.test(lesson) || !questionId.test(id)) return false;
  const key = listeningReviewKey(account);
  function write() {
    if (!isCurrent()) return false;
    const device = storage();
    const state = read(device, account);
    const record = state.lessons[lesson] ??= { updated:0, questions:{} };
    if (retry && !requiresListeningRetry(record.questions[id])) return false;
    record.questions[id] = retry ? (correct ? 'retried' : 'retry-missed') : (correct ? 'correct' : 'missed');
    record.updated = now();
    if (retry) record.lastRetry = record.updated;
    if (!validListeningReview(state)) return false;
    device.setItem(key, JSON.stringify(state));
    return true;
  }
  try { return locks?.request ? await locks.request(key, write) : write(); }
  catch { return false; }
}
